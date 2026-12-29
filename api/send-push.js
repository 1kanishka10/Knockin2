import { createClient } from '@supabase/supabase-js'
import { sendNotification, setVapidDetails } from 'web-push'

/**
 * Vercel Serverless Function: POST /api/send-push
 *
 * Security rules:
 * - VAPID_PRIVATE_KEY, VAPID_SUBJECT, and SUPABASE_SERVICE_ROLE_KEY are strictly
 *   server-only (never VITE_ prefixed, never exposed to client code).
 * - Only a signed-in, approved guard currently on shift for the visit's society
 *   may trigger push notifications for that visit.
 * - Sends Web Push alerts only to approved residents of pending flats linked to
 *   the visit, and deletes expired/gone subscriptions (404 / 410).
 */

function getBearerToken(req) {
  const header = req.headers?.authorization || req.headers?.Authorization || ''
  if (typeof header !== 'string') return null
  const match = header.match(/^Bearer\s+(.+)$/i)
  return match ? match[1].trim() : null
}

function getPublicSupabaseConfig() {
  const url = process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL
  const anonKey = process.env.VITE_SUPABASE_ANON_KEY || process.env.SUPABASE_ANON_KEY
  if (!url || !anonKey) return null
  return { url, anonKey }
}

function getServerConfig() {
  const supabaseUrl = process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY
  const vapidPublicKey = process.env.VAPID_PUBLIC_KEY || process.env.VITE_VAPID_PUBLIC_KEY
  const vapidPrivateKey = process.env.VAPID_PRIVATE_KEY
  const vapidSubject = process.env.VAPID_SUBJECT

  if (!supabaseUrl || !serviceRoleKey) {
    return {
      ok: false,
      error: 'Push server is missing SUPABASE_SERVICE_ROLE_KEY or Supabase URL.',
    }
  }
  if (!vapidPublicKey || !vapidPrivateKey || !vapidSubject) {
    return {
      ok: false,
      error:
        'Push server is missing VAPID keys. Set VITE_VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, and VAPID_SUBJECT.',
    }
  }

  return {
    ok: true,
    supabaseUrl,
    serviceRoleKey,
    vapidPublicKey,
    vapidPrivateKey,
    vapidSubject,
  }
}

async function verifyOnShiftGuardForSociety(token, societyId) {
  const config = getPublicSupabaseConfig()
  if (!config) {
    return {
      ok: false,
      status: 500,
      error: 'Server auth configuration is missing (VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY).',
    }
  }

  const userClient = createClient(config.url, config.anonKey, {
    global: {
      headers: {
        Authorization: `Bearer ${token}`,
      },
    },
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
  })

  const { data: userData, error: userError } = await userClient.auth.getUser(token)
  if (userError || !userData?.user) {
    return {
      ok: false,
      status: 401,
      error: 'Please sign in again to send visit notifications.',
    }
  }

  const { data: membership, error: membershipError } = await userClient
    .from('memberships')
    .select('society_id, role, status')
    .eq('user_id', userData.user.id)
    .eq('society_id', societyId)
    .eq('role', 'guard')
    .eq('status', 'approved')
    .maybeSingle()

  if (membershipError) {
    return {
      ok: false,
      status: 500,
      error: 'Could not verify guard membership.',
    }
  }

  if (!membership) {
    return {
      ok: false,
      status: 403,
      error: 'Only approved guards of this society can send visit notifications.',
    }
  }

  const { data: onShift, error: shiftError } = await userClient.rpc('is_guard_on_shift', {
    p_society_id: societyId,
  })

  if (shiftError) {
    return {
      ok: false,
      status: 500,
      error: 'Could not verify guard shift status.',
    }
  }

  if (!onShift) {
    return {
      ok: false,
      status: 403,
      error: 'You are off shift. Notifications can only be sent during your active shift.',
    }
  }

  return { ok: true, userId: userData.user.id }
}

const ALLOWED_EVENTS = new Set(['request', 'return_in', 'return_out'])
const EXPECTED_GATE_STATUS_BY_EVENT = {
  request: 'waiting',
  return_in: 'in',
  return_out: 'out',
}

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' })
  }

  const token = getBearerToken(req)
  if (!token) {
    return res.status(401).json({ error: 'Please sign in to send visit notifications.' })
  }

  const body = req.body && typeof req.body === 'object' ? req.body : {}
  const visitId = typeof body.visitId === 'string' ? body.visitId.trim() : ''
  const event = typeof body.event === 'string' ? body.event.trim() : 'request'
  if (!visitId) {
    return res.status(400).json({ error: 'visitId is required.' })
  }
  if (!ALLOWED_EVENTS.has(event)) {
    return res.status(400).json({ error: 'event must be request, return_in, or return_out.' })
  }

  const serverConfig = getServerConfig()
  if (!serverConfig.ok) {
    return res.status(500).json({ error: serverConfig.error })
  }

  const adminClient = createClient(serverConfig.supabaseUrl, serverConfig.serviceRoleKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
  })

  const { data: visit, error: visitError } = await adminClient
    .from('visits')
    .select('id, society_id, visitor_id, visitor_name, purpose, visit_type, gate_status, visitor_photo_path')
    .eq('id', visitId)
    .maybeSingle()

  if (visitError) {
    return res.status(500).json({ error: 'Could not load visit for push notification.' })
  }
  if (!visit) {
    return res.status(404).json({ error: 'Visit not found.' })
  }

  const authCheck = await verifyOnShiftGuardForSociety(token, visit.society_id)
  if (!authCheck.ok) {
    return res.status(authCheck.status).json({ error: authCheck.error })
  }

  if (visit.visit_type === 'general') {
    return res.status(200).json({
      sent: 0,
      failed: 0,
      removed: 0,
      totalSubscriptions: 0,
      skipped: 'general_visit',
    })
  }

  const expectedGateStatus = EXPECTED_GATE_STATUS_BY_EVENT[event]
  if (visit.gate_status !== expectedGateStatus) {
    return res.status(409).json({
      error: `Push event "${event}" requires gate_status "${expectedGateStatus}", but visit is "${visit.gate_status}".`,
    })
  }

  let houseIds
  if (event === 'request') {
    const { data: pendingHouses, error: vhError } = await adminClient
      .from('visit_houses')
      .select('house_id, status')
      .eq('visit_id', visit.id)
      .eq('society_id', visit.society_id)
      .eq('status', 'pending')

    if (vhError) {
      return res.status(500).json({ error: 'Could not load target flats for notification.' })
    }

    houseIds = [...new Set((pendingHouses || []).map((row) => row.house_id).filter(Boolean))]
    if (houseIds.length === 0) {
      return res.status(200).json({
        sent: 0,
        failed: 0,
        removed: 0,
        totalSubscriptions: 0,
        skipped: 'no_pending_houses',
      })
    }
  } else {
    if (!visit.visitor_id) {
      return res.status(200).json({
        sent: 0,
        failed: 0,
        removed: 0,
        totalSubscriptions: 0,
        skipped: 'no_visitor',
      })
    }

    const { data: verifiedHouses, error: vhvError } = await adminClient
      .from('visitor_house_verifications')
      .select('house_id')
      .eq('visitor_id', visit.visitor_id)
      .eq('society_id', visit.society_id)

    if (vhvError) {
      return res.status(500).json({ error: 'Could not load verified flats for notification.' })
    }

    houseIds = [...new Set((verifiedHouses || []).map((row) => row.house_id).filter(Boolean))]
    if (houseIds.length === 0) {
      return res.status(200).json({
        sent: 0,
        failed: 0,
        removed: 0,
        totalSubscriptions: 0,
        skipped: 'no_verified_houses',
      })
    }
  }

  const { data: residents, error: residentError } = await adminClient
    .from('memberships')
    .select('user_id')
    .eq('society_id', visit.society_id)
    .eq('role', 'resident')
    .eq('status', 'approved')
    .in('house_id', houseIds)

  if (residentError) {
    return res.status(500).json({ error: 'Could not load residents for notification.' })
  }

  const userIds = [...new Set((residents || []).map((row) => row.user_id).filter(Boolean))]
  if (userIds.length === 0) {
    return res.status(200).json({
      sent: 0,
      failed: 0,
      removed: 0,
      totalSubscriptions: 0,
      skipped: 'no_residents',
    })
  }

  const { data: subscriptions, error: subError } = await adminClient
    .from('push_subscriptions')
    .select('id, endpoint, p256dh, auth')
    .in('user_id', userIds)

  if (subError) {
    return res.status(500).json({ error: 'Could not load push subscriptions.' })
  }

  if (!subscriptions || subscriptions.length === 0) {
    return res.status(200).json({
      sent: 0,
      failed: 0,
      removed: 0,
      totalSubscriptions: 0,
      skipped: 'no_subscriptions',
    })
  }

  try {
    setVapidDetails(
      serverConfig.vapidSubject,
      serverConfig.vapidPublicKey,
      serverConfig.vapidPrivateKey,
    )
  } catch (err) {
    console.error('[send-push] invalid VAPID configuration:', err?.message || err)
    return res.status(500).json({
      error: `Invalid VAPID configuration: ${err?.message || 'check VAPID keys and VAPID_SUBJECT.'}`,
    })
  }

  let signedImageUrl = null
  if (event !== 'request' && visit.visitor_photo_path) {
    const { data: signedData, error: signedError } = await adminClient.storage
      .from('photos')
      .createSignedUrl(visit.visitor_photo_path, 3600)
    if (signedError) {
      console.error('[send-push] could not sign visitor photo:', signedError.message)
    } else {
      signedImageUrl = signedData?.signedUrl || null
    }
  }

  let title = `Knockin: ${visit.visitor_name}`
  let messageBody = `${visit.purpose} is waiting at the gate. Tap to respond.`
  if (event === 'return_in') {
    title = `Knockin: ${visit.visitor_name} is IN`
    messageBody = `${visit.purpose} checked in at the gate.`
  } else if (event === 'return_out') {
    title = `Knockin: ${visit.visitor_name} is OUT`
    messageBody = `${visit.purpose} left through the gate.`
  }

  const notificationPayload = JSON.stringify({
    title,
    body: messageBody,
    ...(signedImageUrl ? { image: signedImageUrl } : {}),
    data: {
      url: `/resident/visit/${visit.id}`,
      visitId: visit.id,
      event,
    },
  })

  let sent = 0
  let failed = 0
  const staleIds = []

  await Promise.all(
    subscriptions.map(async (sub) => {
      const pushSubscription = {
        endpoint: sub.endpoint,
        keys: {
          p256dh: sub.p256dh,
          auth: sub.auth,
        },
      }
      try {
        await sendNotification(pushSubscription, notificationPayload, {
          TTL: 300,
          urgency: 'high',
        })
        sent += 1
      } catch (err) {
        const statusCode = err?.statusCode
        if (statusCode === 404 || statusCode === 410) {
          staleIds.push(sub.id)
        } else {
          failed += 1
          console.error(
            '[send-push] delivery failed:',
            sub.id,
            statusCode || 'no-status',
            err?.body || err?.message || err,
          )
        }
      }
    }),
  )

  if (staleIds.length > 0) {
    await adminClient.from('push_subscriptions').delete().in('id', staleIds)
  }

  return res.status(200).json({
    sent,
    failed,
    removed: staleIds.length,
    totalSubscriptions: subscriptions.length,
  })
}
