import { supabase } from './supabaseClient.js'

function requireSupabase() {
  if (!supabase) {
    throw new Error(
      'Supabase is not configured. Set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY in .env.local.',
    )
  }
  return supabase
}

function formatVisitError(error, fallback) {
  const message = error?.message || ''
  if (message.includes('unexpected') || message.includes('visit_houses_status_check')) {
    return 'Database does not support "Wasn\'t expecting this" yet. Run supabase/004_live_wire.sql in Supabase first.'
  }
  return message || fallback
}

function normalizeRequestedHouses(houses = []) {
  const seen = new Set()
  const normalized = []

  for (const h of houses) {
    const block = String(h?.block || '').trim().toUpperCase()
    const flat = String(h?.flat || '').trim()
    if (!block || !flat) continue
    const key = `${block}::${flat.toLowerCase()}`
    if (seen.has(key)) continue
    seen.add(key)
    normalized.push({ block, flat })
  }

  return normalized
}

async function resolveHouseIds(client, societyId, requestedHouses) {
  const { data: societyHouses, error } = await client
    .from('houses')
    .select('id, block, flat')
    .eq('society_id', societyId)

  if (error) {
    throw new Error(formatVisitError(error, 'Could not look up society flats.'))
  }

  const lookup = new Map(
    (societyHouses || []).map((h) => [
      `${String(h.block).trim().toUpperCase()}::${String(h.flat).trim().toLowerCase()}`,
      h,
    ]),
  )

  const resolved = []
  const missing = []

  for (const req of requestedHouses) {
    const match = lookup.get(`${req.block}::${req.flat.toLowerCase()}`)
    if (match) {
      resolved.push(match)
    } else {
      missing.push(`${req.block}-${req.flat}`)
    }
  }

  if (missing.length > 0) {
    throw new Error(
      `Flat(s) not registered in this society yet: ${missing.join(', ')}. Ask the resident to join or the secretary to add the flat first.`,
    )
  }

  return resolved
}

function mapVisitHouseRow(row, houseMap) {
  const house = houseMap.get(row.house_id)
  return {
    houseId: row.house_id,
    block: house?.block || '',
    flat: house?.flat || '',
    status: row.status,
    respondedBy: row.responded_by ?? null,
    respondedAt: row.responded_at ?? null,
    note: row.note ?? null,
    createdAt: row.created_at,
  }
}

async function hydrateVisits(client, visitRows, { houseId = null, includeGeneral = false } = {}) {
  if (!visitRows || visitRows.length === 0) {
    return []
  }

  const visitIds = visitRows.map((v) => v.id)
  const { data: vhRows, error: vhError } = await client
    .from('visit_houses')
    .select('visit_id, house_id, status, responded_by, responded_at, note, created_at')
    .in('visit_id', visitIds)
    .order('created_at', { ascending: true })

  if (vhError) {
    throw new Error(formatVisitError(vhError, 'Could not load flat responses for visits.'))
  }

  const houseIds = [...new Set((vhRows || []).map((r) => r.house_id).filter(Boolean))]
  let houseMap = new Map()
  if (houseIds.length > 0) {
    const { data: houseRows, error: houseError } = await client
      .from('houses')
      .select('id, block, flat')
      .in('id', houseIds)

    if (houseError) {
      throw new Error(formatVisitError(houseError, 'Could not load flat details.'))
    }
    houseMap = new Map((houseRows || []).map((h) => [h.id, h]))
  }

  // Only guards/secretaries can read public.visitors; residents receive an empty set silently.
  const visitorIds = [
    ...new Set(visitRows.filter((v) => v.visitor_id).map((v) => v.visitor_id)),
  ]
  const visitorOtpMap = new Map()
  if (visitorIds.length > 0) {
    const { data: visitorRows } = await client
      .from('visitors')
      .select('id, otp_verified, otp_verified_at')
      .in('id', visitorIds)

    if (Array.isArray(visitorRows)) {
      for (const vr of visitorRows) {
        visitorOtpMap.set(vr.id, {
          otpVerified: Boolean(vr.otp_verified),
          otpVerifiedAt: vr.otp_verified_at ?? null,
        })
      }
    }
  }

  const housesByVisit = new Map()
  for (const row of vhRows || []) {
    const list = housesByVisit.get(row.visit_id) || []
    list.push(mapVisitHouseRow(row, houseMap))
    housesByVisit.set(row.visit_id, list)
  }

  const hydrated = visitRows.map((v) => {
    const otpInfo = v.visitor_id ? visitorOtpMap.get(v.visitor_id) : null
    return {
      id: v.id,
      societyId: v.society_id,
      visitorId: v.visitor_id ?? null,
      visitorName: v.visitor_name,
      visitorPhone: v.visitor_phone || '',
      visitorPhotoPath: v.visitor_photo_path ?? null,
      purpose: v.purpose,
      company: v.company ?? null,
      vehicleNumber: v.vehicle_number ?? null,
      visitType: v.visit_type,
      houses: v.visit_type === 'general' ? [] : housesByVisit.get(v.id) || [],
      gateStatus: v.gate_status,
      createdByGuardId: v.created_by_guard_id,
      createdAt: v.created_at,
      inAt: v.in_at ?? null,
      outAt: v.out_at ?? null,
      rawTranscript: v.raw_transcript ?? null,
      visitorOtpVerified: otpInfo ? otpInfo.otpVerified : null,
      visitorOtpVerifiedAt: otpInfo ? otpInfo.otpVerifiedAt : null,
    }
  })

  if (houseId) {
    return hydrated.filter((v) => {
      if (includeGeneral && v.visitType === 'general') return true
      return v.houses.some((h) => h.houseId === houseId)
    })
  }

  return hydrated
}

const VISIT_SELECT =
  'id, society_id, visitor_id, visitor_name, visitor_phone, visitor_photo_path, purpose, company, vehicle_number, visit_type, gate_status, created_by_guard_id, in_at, out_at, raw_transcript, created_at'

/**
 * Create a new gate visit in Supabase.
 * - For 'houses' visits: verifies every requested flat exists in public.houses
 *   before inserting, then inserts visit_houses rows (return-visit trigger auto-approves
 *   only flats previously verified for that visitor).
 * - For 'general' visits: creates no visit_houses rows.
 */
export async function createVisit({
  societyId,
  visitorId,
  visitorName,
  visitorPhone = '',
  purpose,
  company = null,
  vehicleNumber = null,
  visitType = 'houses',
  houses = [],
  rawTranscript = null,
  visitorPhotoPath = null,
}) {
  const client = requireSupabase()

  if (!societyId) throw new Error('Society ID is required to create a visit.')
  if (!visitorId) throw new Error('Visitor must be saved before creating a visit.')

  const cleanPurpose = String(purpose || '').trim()
  if (!cleanPurpose) throw new Error('Visitor occupation / purpose is required.')

  const isGeneral = visitType === 'general'
  let resolvedHouses = []
  if (!isGeneral) {
    const normalized = normalizeRequestedHouses(houses)
    if (normalized.length === 0) {
      throw new Error('Select at least one block and flat, or choose General.')
    }
    resolvedHouses = await resolveHouseIds(client, societyId, normalized)
  }

  const { data: authData, error: authError } = await client.auth.getUser()
  if (authError || !authData?.user) {
    throw new Error('You must be signed in as an on-shift guard to create a visit.')
  }

  const insertPayload = {
    society_id: societyId,
    visitor_id: visitorId,
    visitor_name: String(visitorName || '').trim() || 'Visitor',
    visitor_phone: String(visitorPhone || '').trim(),
    purpose: cleanPurpose,
    company: company ? String(company).trim() : null,
    vehicle_number: vehicleNumber ? String(vehicleNumber).trim() : null,
    visit_type: isGeneral ? 'general' : 'houses',
    created_by_guard_id: authData.user.id,
    raw_transcript: rawTranscript ? String(rawTranscript).trim() : null,
  }
  if (visitorPhotoPath) {
    insertPayload.visitor_photo_path = visitorPhotoPath
  }

  const { data: visitRow, error: visitError } = await client
    .from('visits')
    .insert(insertPayload)
    .select(VISIT_SELECT)
    .single()

  if (visitError) {
    throw new Error(formatVisitError(visitError, 'Could not create visit.'))
  }

  if (!isGeneral && resolvedHouses.length > 0) {
    const vhPayload = resolvedHouses.map((h) => ({
      society_id: societyId,
      visit_id: visitRow.id,
      house_id: h.id,
    }))

    const { error: vhError } = await client.from('visit_houses').insert(vhPayload)
    if (vhError) {
      throw new Error(formatVisitError(vhError, 'Visit created, but could not send flat request(s).'))
    }
  }

  const [hydrated] = await hydrateVisits(client, [visitRow])
  return { visit: hydrated }
}

/**
 * Fetch a single visit with its house statuses (scoped by RLS).
 */
export async function getVisit({ visitId }) {
  const client = requireSupabase()
  if (!visitId) throw new Error('Visit ID is required.')

  const { data: visitRow, error } = await client
    .from('visits')
    .select(VISIT_SELECT)
    .eq('id', visitId)
    .maybeSingle()

  if (error) {
    throw new Error(formatVisitError(error, 'Could not load visit details.'))
  }

  if (!visitRow) {
    return { visit: null }
  }

  const [hydrated] = await hydrateVisits(client, [visitRow])
  return { visit: hydrated || null }
}

/**
 * Record a single house's response via respond_to_visit RPC.
 * Status may be 'approved' (Accept), 'rejected' (Decline), or 'unexpected' ("Wasn't expecting this").
 */
export async function respondToVisit({ visitId, houseId, status, note = null }) {
  const client = requireSupabase()
  if (!visitId) throw new Error('Visit ID is required.')
  if (!houseId) throw new Error('House ID is required.')
  if (!['approved', 'rejected', 'unexpected'].includes(status)) {
    throw new Error('Invalid response status.')
  }

  const { data, error } = await client.rpc('respond_to_visit', {
    p_visit_id: visitId,
    p_house_id: houseId,
    p_status: status,
    p_note: note ? String(note).trim() : null,
  })

  if (error) {
    throw new Error(formatVisitError(error, 'Could not submit your response.'))
  }

  return data
}

/**
 * Mark a visitor as entered at the gate.
 * Database enforces: at least one approved flat for 'houses', or otp_verified = true for 'general'.
 */
export async function markIn({ visitId }) {
  const client = requireSupabase()
  if (!visitId) throw new Error('Visit ID is required.')

  const { data, error } = await client
    .from('visits')
    .update({ gate_status: 'in' })
    .eq('id', visitId)
    .select('id, gate_status, in_at')
    .single()

  if (error) {
    throw new Error(formatVisitError(error, 'Could not mark visitor IN.'))
  }

  return {
    visitId: data.id,
    gateStatus: data.gate_status,
    inAt: data.in_at,
  }
}

/**
 * Mark a visitor as exited at the gate.
 */
export async function markOut({ visitId }) {
  const client = requireSupabase()
  if (!visitId) throw new Error('Visit ID is required.')

  const { data, error } = await client
    .from('visits')
    .update({ gate_status: 'out' })
    .eq('id', visitId)
    .select('id, gate_status, out_at')
    .single()

  if (error) {
    throw new Error(formatVisitError(error, 'Could not mark visitor OUT.'))
  }

  return {
    visitId: data.id,
    gateStatus: data.gate_status,
    outAt: data.out_at,
  }
}

/**
 * List visits scoped by RLS (guard sees society visits on shift; resident sees last 7 days
 * for their flat and general visits).
 */
export async function listVisits({
  societyId,
  houseId = null,
  includeGeneral = false,
  visitType = null,
  gateStatus = null,
  limit = 50,
  offset = 0,
} = {}) {
  const client = requireSupabase()
  const safeLimit = Math.max(1, Math.min(200, Number(limit) || 50))
  const safeOffset = Math.max(0, Number(offset) || 0)

  let query = client
    .from('visits')
    .select(VISIT_SELECT)
    .order('created_at', { ascending: false })
    .range(safeOffset, safeOffset + safeLimit - 1)

  if (societyId) {
    query = query.eq('society_id', societyId)
  }
  if (visitType) {
    query = query.eq('visit_type', visitType)
  }
  if (gateStatus) {
    query = query.eq('gate_status', gateStatus)
  }

  const { data: visitRows, error } = await query
  if (error) {
    throw new Error(formatVisitError(error, 'Could not load visits.'))
  }

  const rawCount = (visitRows || []).length
  const visits = await hydrateVisits(client, visitRows || [], { houseId, includeGeneral })
  return { visits, hasMore: rawCount === safeLimit, nextOffset: safeOffset + rawCount }
}

/**
 * Fetch approved residents (with phone numbers) for the flats requested on a visit
 * via get_visit_target_residents RPC (on-shift guard only).
 */
export async function listVisitTargetResidents({ visitId }) {
  const client = requireSupabase()
  if (!visitId) throw new Error('Visit ID is required.')

  const { data, error } = await client.rpc('get_visit_target_residents', {
    p_visit_id: visitId,
  })

  if (error) {
    throw new Error(formatVisitError(error, 'Could not load resident contact details.'))
  }

  return {
    residents: (data || []).map((row) => ({
      userId: row.user_id,
      name: row.name || 'Resident',
      phone: row.phone || '',
      houseId: row.house_id,
      block: row.block || '',
      flat: row.flat || '',
      houseStatus: row.house_status,
    })),
  }
}

/**
 * Subscribe to real-time updates for a single visit (visits + visit_houses).
 * Calls onUpdate with the freshly hydrated visit whenever either table changes.
 */
export function subscribeToVisit({ visitId, onUpdate }) {
  const client = requireSupabase()
  const channelName = `visit:${visitId}:${Math.random().toString(36).slice(2, 8)}`
  let active = true

  const refresh = () => {
    if (!active || typeof onUpdate !== 'function') return
    getVisit({ visitId })
      .then(({ visit }) => {
        if (active && visit) onUpdate(visit)
      })
      .catch(() => {
        // Ignore transient refresh errors; next event or manual refresh will recover.
      })
  }

  const channel = client
    .channel(channelName)
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'visits', filter: `id=eq.${visitId}` },
      refresh,
    )
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'visit_houses', filter: `visit_id=eq.${visitId}` },
      refresh,
    )
    .subscribe()

  return {
    visitId,
    channel: channelName,
    unsubscribe: () => {
      active = false
      client.removeChannel(channel)
    },
  }
}

/**
 * Subscribe to real-time updates for all visits visible in a society (guard/resident lists).
 */
export function subscribeToVisits({ societyId, onChange }) {
  const client = requireSupabase()
  const channelName = `visits:${societyId || 'all'}:${Math.random().toString(36).slice(2, 8)}`
  let active = true

  const notify = () => {
    if (active && typeof onChange === 'function') {
      onChange()
    }
  }

  const filter = societyId ? `society_id=eq.${societyId}` : undefined
  // Listen to visit_houses without a non-PK filter so UPDATE events are delivered
  // reliably even when REPLICA IDENTITY is default; RLS strictly scopes rows to the society.
  const channel = client
    .channel(channelName)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'visits', filter }, notify)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'visit_houses' }, notify)
    .subscribe()

  return {
    channel: channelName,
    unsubscribe: () => {
      active = false
      client.removeChannel(channel)
    },
  }
}
