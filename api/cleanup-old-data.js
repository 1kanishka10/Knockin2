import crypto from 'node:crypto'
import { createClient } from '@supabase/supabase-js'

/**
 * Vercel Serverless Function: GET / POST /api/cleanup-old-data
 *
 * Retention rule: delete a visitor's entry/exit data one year after their LAST
 * visit (and orphaned visits with visitor_id IS NULL one year after that visit).
 * Never deletes a visitor/visit currently inside (gate_status = 'in').
 *
 * Security rules:
 * - Protected by CRON_SECRET via Authorization: Bearer <CRON_SECRET>.
 * - Uses server-only SUPABASE_SERVICE_ROLE_KEY (never VITE_ prefixed).
 * - GET (used by Vercel Cron) runs live unless ?dryRun=true is passed.
 * - POST (manual runs) defaults to dry-run; deletes ONLY with dryRun=false.
 * - Live delete enforces cutoff <= now() - 1 year inside SQL itself.
 * - Photo paths are queued in public.pending_photo_deletions in the same DB
 *   transaction as row deletion, then deleted via the Supabase Storage API.
 *   Paths are removed from the queue only after Storage deletion succeeds.
 */

const STORAGE_REMOVE_BATCH_SIZE = 100

function getBearerToken(req) {
  const header = req.headers?.authorization || req.headers?.Authorization || ''
  if (typeof header !== 'string') return null
  const match = header.match(/^Bearer\s+(.+)$/i)
  return match ? match[1].trim() : null
}

function constantTimeEquals(a, b) {
  const aBuf = Buffer.from(String(a || ''), 'utf8')
  const bBuf = Buffer.from(String(b || ''), 'utf8')
  if (aBuf.length === 0 || aBuf.length !== bBuf.length) return false
  return crypto.timingSafeEqual(aBuf, bBuf)
}

function getQueryParams(req) {
  if (req.query && typeof req.query === 'object') {
    return req.query
  }
  const rawUrl = typeof req.url === 'string' ? req.url : ''
  const qIndex = rawUrl.indexOf('?')
  if (qIndex === -1) return {}
  return Object.fromEntries(new URLSearchParams(rawUrl.slice(qIndex + 1)).entries())
}

function parseBooleanFlag(value) {
  if (typeof value === 'boolean') return value
  if (typeof value === 'string') {
    const clean = value.trim().toLowerCase()
    if (clean === 'true' || clean === '1') return true
    if (clean === 'false' || clean === '0') return false
  }
  return undefined
}

function parseOptionalCutoff(rawValue) {
  if (rawValue === undefined || rawValue === null || String(rawValue).trim() === '') {
    return { ok: true, iso: null }
  }
  const parsed = new Date(String(rawValue).trim())
  if (Number.isNaN(parsed.getTime())) {
    return { ok: false, error: 'cutoff must be a valid ISO timestamp.' }
  }
  return { ok: true, iso: parsed.toISOString() }
}

function getServerConfig() {
  const supabaseUrl = process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY
  const cronSecret = process.env.CRON_SECRET

  if (!cronSecret) {
    return { ok: false, status: 500, error: 'Server is missing CRON_SECRET.' }
  }
  if (!supabaseUrl || !serviceRoleKey) {
    return {
      ok: false,
      status: 500,
      error: 'Server is missing SUPABASE_SERVICE_ROLE_KEY or Supabase URL.',
    }
  }
  return { ok: true, supabaseUrl, serviceRoleKey, cronSecret }
}

function isSafeVisitorPhotoPath(photoPath) {
  return (
    typeof photoPath === 'string' &&
    photoPath.startsWith('visitors/') &&
    photoPath.length > 'visitors/'.length &&
    !photoPath.includes('..')
  )
}

async function processPendingPhotoDeletions(adminClient) {
  const { data: queueRows, error: queueError } = await adminClient
    .from('pending_photo_deletions')
    .select('photo_path, attempts')
    .order('created_at', { ascending: true })
    .limit(1000)

  if (queueError) {
    console.error('[cleanup-old-data] failed to load pending_photo_deletions:', queueError.message)
    return {
      pendingAttempted: 0,
      deletedPhotos: 0,
      failedPhotos: 0,
      remainingPhotos: null,
      errors: [queueError.message],
    }
  }

  const rows = queueRows || []
  if (rows.length === 0) {
    return {
      pendingAttempted: 0,
      deletedPhotos: 0,
      failedPhotos: 0,
      remainingPhotos: 0,
      errors: [],
    }
  }

  const attemptsByPath = new Map(rows.map((r) => [r.photo_path, Number(r.attempts || 0)]))
  const safePaths = rows.map((r) => r.photo_path).filter(isSafeVisitorPhotoPath)
  let deletedPhotos = 0
  let failedPhotos = 0
  const errors = []

  for (let i = 0; i < safePaths.length; i += STORAGE_REMOVE_BATCH_SIZE) {
    const batch = safePaths.slice(i, i + STORAGE_REMOVE_BATCH_SIZE)
    const { error: removeError } = await adminClient.storage.from('photos').remove(batch)

    if (removeError) {
      failedPhotos += batch.length
      const message = removeError.message || 'Storage API delete failed.'
      errors.push(message)
      console.error('[cleanup-old-data] storage remove batch failed:', message)

      const attemptedAt = new Date().toISOString()
      await Promise.all(
        batch.map((photoPath) =>
          adminClient
            .from('pending_photo_deletions')
            .update({
              attempts: (attemptsByPath.get(photoPath) || 0) + 1,
              last_error: message,
              last_attempt_at: attemptedAt,
            })
            .eq('photo_path', photoPath),
        ),
      )
      continue
    }

    const { error: dequeueError } = await adminClient
      .from('pending_photo_deletions')
      .delete()
      .in('photo_path', batch)

    if (dequeueError) {
      failedPhotos += batch.length
      const message = dequeueError.message || 'Could not dequeue deleted photo paths.'
      errors.push(message)
      console.error('[cleanup-old-data] dequeue failed:', message)
    } else {
      deletedPhotos += batch.length
    }
  }

  const { count: remainingCount } = await adminClient
    .from('pending_photo_deletions')
    .select('photo_path', { count: 'exact', head: true })

  return {
    pendingAttempted: safePaths.length,
    deletedPhotos,
    failedPhotos,
    remainingPhotos: typeof remainingCount === 'number' ? remainingCount : null,
    errors,
  }
}

export default async function handler(req, res) {
  if (req.method !== 'GET' && req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' })
  }

  const config = getServerConfig()
  if (!config.ok) {
    return res.status(config.status).json({ error: config.error })
  }

  const token = getBearerToken(req)
  if (!token || !constantTimeEquals(token, config.cronSecret)) {
    return res.status(401).json({ error: 'Unauthorized.' })
  }

  const query = getQueryParams(req)
  const body = req.body && typeof req.body === 'object' ? req.body : {}

  // GET (Vercel Cron) stays live unless ?dryRun=true is passed.
  // POST (manual runs) defaults to dry-run; deletes ONLY with dryRun=false.
  const dryRunFlag = parseBooleanFlag(
    req.method === 'POST'
      ? (body.dryRun !== undefined ? body.dryRun : query.dryRun)
      : query.dryRun,
  )
  const dryRun = req.method === 'POST' ? dryRunFlag !== false : dryRunFlag === true

  const rawCutoff = req.method === 'POST'
    ? (body.cutoff !== undefined ? body.cutoff : query.cutoff)
    : query.cutoff
  const cutoffCheck = parseOptionalCutoff(rawCutoff)
  if (!cutoffCheck.ok) {
    return res.status(400).json({ error: cutoffCheck.error })
  }

  const adminClient = createClient(config.supabaseUrl, config.serviceRoleKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
  })

  if (dryRun) {
    const rpcArgs = cutoffCheck.iso ? { p_cutoff: cutoffCheck.iso } : {}
    const { data, error } = await adminClient.rpc('preview_retention_cleanup', rpcArgs)
    if (error) {
      console.error('[cleanup-old-data] preview error:', error.message)
      return res.status(500).json({ error: error.message || 'Dry-run cleanup preview failed.' })
    }
    return res.status(200).json(data)
  }

  // Live mode: pass custom cutoff through only so SQL's >= 1 year guard rejects newer cutoffs.
  const rpcArgs = cutoffCheck.iso ? { p_cutoff: cutoffCheck.iso } : {}
  const { data: dbSummary, error: dbError } = await adminClient.rpc(
    'delete_expired_visitor_data',
    rpcArgs,
  )

  if (dbError) {
    const status = dbError.code === '22023' ? 400 : 500
    console.error('[cleanup-old-data] delete error:', dbError.message)
    return res.status(status).json({ error: dbError.message || 'Retention cleanup failed.' })
  }

  const storageSummary = await processPendingPhotoDeletions(adminClient)

  return res.status(200).json({
    ...dbSummary,
    ...storageSummary,
  })
}
