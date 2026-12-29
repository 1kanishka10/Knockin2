import { supabase } from './supabaseClient.js'

function requireSupabase() {
  if (!supabase) {
    throw new Error(
      'Supabase is not configured. Set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY in .env.local.',
    )
  }
  return supabase
}

function makeUniqueId() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID()
  }
  return Math.random().toString(36).slice(2, 12)
}

function formatVisitorError(error, fallback) {
  const message = error?.message || ''
  if (message.toLowerCase().includes('occupation')) {
    return 'Database column "occupation" is missing. Run supabase/003_voice.sql in Supabase first.'
  }
  return message || fallback
}

function mapVisitorRow(row) {
  return {
    id: row.id,
    societyId: row.society_id,
    name: row.name,
    phone: row.phone,
    occupation: row.occupation ?? null,
    purpose: row.purpose,
    company: row.company ?? null,
    vehicleNumber: row.vehicle_number ?? null,
    photoUrl: row.photo_url ?? null,
    isFrequent: Boolean(row.is_frequent),
    otpVerified: Boolean(row.otp_verified),
    otpVerifiedAt: row.otp_verified_at ?? null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

const VISITOR_SELECT =
  'id, society_id, name, phone, occupation, purpose, company, vehicle_number, photo_url, is_frequent, otp_verified, otp_verified_at, created_at, updated_at'

function matchesVisitorQuery(visitor, rawQuery) {
  const clean = String(rawQuery || '').trim().toLowerCase()
  if (!clean) return true

  const queryDigits = clean.replace(/\D/g, '')
  const phoneDigits = String(visitor.phone || '').replace(/\D/g, '')
  if (queryDigits.length >= 3 && queryDigits.length === clean.replace(/[\s+\-()]/g, '').length) {
    return phoneDigits.includes(queryDigits)
  }

  const haystack = [
    visitor.name,
    visitor.occupation,
    visitor.purpose,
    visitor.phone,
    visitor.company,
    visitor.vehicleNumber,
  ]
    .filter(Boolean)
    .join(' ')
    .toLowerCase()

  if (haystack.includes(clean)) return true
  if (queryDigits.length >= 4 && phoneDigits.includes(queryDigits)) return true

  const tokens = clean
    .split(/[\s,.\-_/]+/)
    .map((t) => t.trim())
    .filter(Boolean)
  if (tokens.length > 1) {
    return tokens.every((token) => haystack.includes(token))
  }

  return false
}

async function hydrateVisitorSummaries(client, rows) {
  if (!rows || rows.length === 0) return []

  const visitorIds = rows.map((r) => r.id)
  const societyId = rows[0].society_id

  const [vhvRes, activeVisitsRes, latestVisitsRes] = await Promise.all([
    client
      .from('visitor_house_verifications')
      .select('visitor_id, house_id, verified_at')
      .eq('society_id', societyId)
      .in('visitor_id', visitorIds),
    client
      .from('visits')
      .select('id, visitor_id, visit_type, gate_status, in_at, created_at')
      .eq('society_id', societyId)
      .eq('gate_status', 'in')
      .in('visitor_id', visitorIds)
      .order('in_at', { ascending: false }),
    client
      .from('visits')
      .select('id, visitor_id, visit_type, gate_status, created_at')
      .eq('society_id', societyId)
      .in('visitor_id', visitorIds)
      .order('created_at', { ascending: false }),
  ])

  if (vhvRes.error) {
    throw new Error(formatVisitorError(vhvRes.error, 'Could not load visitor verifications.'))
  }
  if (activeVisitsRes.error) {
    throw new Error(formatVisitorError(activeVisitsRes.error, 'Could not load visitor gate status.'))
  }
  if (latestVisitsRes.error) {
    throw new Error(formatVisitorError(latestVisitsRes.error, 'Could not load visitor visit history.'))
  }

  const houseIds = [...new Set((vhvRes.data || []).map((row) => row.house_id).filter(Boolean))]
  let houseMap = new Map()
  if (houseIds.length > 0) {
    const { data: houses, error: houseError } = await client
      .from('houses')
      .select('id, block, flat')
      .in('id', houseIds)

    if (houseError) {
      throw new Error(formatVisitorError(houseError, 'Could not load verified flats.'))
    }
    houseMap = new Map((houses || []).map((h) => [h.id, h]))
  }

  const verifiedByVisitor = new Map()
  for (const row of vhvRes.data || []) {
    const house = houseMap.get(row.house_id)
    const list = verifiedByVisitor.get(row.visitor_id) || []
    list.push({
      houseId: row.house_id,
      block: house?.block || '',
      flat: house?.flat || '',
      verifiedAt: row.verified_at,
    })
    verifiedByVisitor.set(row.visitor_id, list)
  }

  const activeVisitByVisitor = new Map()
  for (const v of activeVisitsRes.data || []) {
    if (!activeVisitByVisitor.has(v.visitor_id)) {
      activeVisitByVisitor.set(v.visitor_id, {
        id: v.id,
        visitType: v.visit_type,
        gateStatus: v.gate_status,
        inAt: v.in_at ?? null,
        createdAt: v.created_at,
      })
    }
  }

  const latestVisitByVisitor = new Map()
  for (const v of latestVisitsRes.data || []) {
    if (!latestVisitByVisitor.has(v.visitor_id)) {
      latestVisitByVisitor.set(v.visitor_id, {
        id: v.id,
        visitType: v.visit_type,
        gateStatus: v.gate_status,
        createdAt: v.created_at,
      })
    }
  }

  return rows.map((row) => {
    const base = mapVisitorRow(row)
    const verifiedHouses = (verifiedByVisitor.get(row.id) || []).sort((a, b) =>
      `${a.block}-${a.flat}`.localeCompare(`${b.block}-${b.flat}`),
    )
    const activeVisit = activeVisitByVisitor.get(row.id) || null
    const latestVisit = latestVisitByVisitor.get(row.id) || null
    return {
      ...base,
      verifiedHouses,
      activeVisit,
      lastVisitType: latestVisit?.visitType ?? null,
      isGeneralVisitor: verifiedHouses.length === 0 && latestVisit?.visitType === 'general',
    }
  })
}

/**
 * Look up saved visitor profiles in Supabase by name, phone, occupation, or vehicle number.
 * Supports multi-word queries such as "Maid Sunita" (even if OTP is still pending).
 *
 * @param {Object} input
 * @param {string} input.societyId - Active society ID (on-shift guard).
 * @param {string} [input.query=''] - Search text.
 * @returns {Promise<{
 *   visitors: Array<ReturnType<typeof mapVisitorRow> & {
 *     verifiedHouses: Array<{ houseId: string, block: string, flat: string, verifiedAt: string }>,
 *     activeVisit: { id: string, visitType: string, gateStatus: string, inAt: string | null, createdAt: string } | null,
 *     lastVisitType: 'houses' | 'general' | null,
 *     isGeneralVisitor: boolean
 *   }>
 * }>}
 */
export async function findVisitor({ societyId, query = '' } = {}) {
  const client = requireSupabase()
  if (!societyId) {
    throw new Error('Society ID is required to search visitors.')
  }

  const { data, error } = await client
    .from('visitors')
    .select(VISITOR_SELECT)
    .eq('society_id', societyId)
    .order('updated_at', { ascending: false })
    .limit(100)

  if (error) {
    throw new Error(formatVisitorError(error, 'Could not search visitor profiles.'))
  }

  const mapped = (data || []).map(mapVisitorRow)
  const matched = mapped.filter((v) => matchesVisitorQuery(v, query))
  if (matched.length === 0) {
    return { visitors: [] }
  }

  const matchedIds = new Set(matched.map((v) => v.id))
  const matchedRows = (data || []).filter((r) => matchedIds.has(r.id))
  const hydrated = await hydrateVisitorSummaries(client, matchedRows)

  return { visitors: hydrated }
}

/**
 * Load a single saved visitor profile with verified flats, active IN visit,
 * and last visit type (to support general visitor return IN/OUT).
 */
export async function getVisitorProfile({ visitorId }) {
  const client = requireSupabase()
  if (!visitorId) {
    throw new Error('Visitor ID is required.')
  }

  const { data, error } = await client
    .from('visitors')
    .select(VISITOR_SELECT)
    .eq('id', visitorId)
    .maybeSingle()

  if (error) {
    throw new Error(formatVisitorError(error, 'Could not load visitor profile.'))
  }

  if (!data) {
    return { visitor: null }
  }

  const [hydrated] = await hydrateVisitorSummaries(client, [data])
  return { visitor: hydrated || null }
}

/**
 * Fetch approved residents (with phone numbers) for flats that have accepted/verified
 * this visitor via get_visitor_verified_residents RPC (on-shift guard only).
 */
export async function listVerifiedResidents({ visitorId }) {
  const client = requireSupabase()
  if (!visitorId) {
    throw new Error('Visitor ID is required.')
  }

  const { data, error } = await client.rpc('get_visitor_verified_residents', {
    p_visitor_id: visitorId,
  })

  if (error) {
    throw new Error(error.message || 'Could not load resident contact details.')
  }

  return {
    residents: (data || []).map((row) => ({
      userId: row.user_id,
      name: row.name || 'Resident',
      phone: row.phone || '',
      houseId: row.house_id,
      block: row.block || '',
      flat: row.flat || '',
    })),
  }
}

/**
 * Upload a live visitor photo to the private 'photos' bucket under
 * visitors/<societyId>/ without overwriting any existing object (upsert: false).
 *
 * @param {Object} input
 * @param {string} input.societyId - Society identifier.
 * @param {Blob | File} input.file - Captured JPEG/PNG image from the live camera.
 * @returns {Promise<{ path: string }>}
 */
export async function uploadVisitorPhoto({ societyId, file }) {
  const client = requireSupabase()

  if (!societyId) {
    throw new Error('Society ID is required to upload a visitor photo.')
  }
  if (!file) {
    throw new Error('Capture a live photo of the visitor first.')
  }

  const contentType = file.type || 'image/jpeg'
  const extension = contentType === 'image/png' ? 'png' : 'jpg'
  const path = `visitors/${societyId}/visitor-${Date.now()}-${makeUniqueId()}.${extension}`

  const { error } = await client.storage.from('photos').upload(path, file, {
    contentType,
    upsert: false,
  })

  if (error) {
    throw new Error(error.message || 'Could not upload visitor photo.')
  }

  return { path }
}

/**
 * Create or update a visitor profile in Supabase public.visitors (live).
 * Never invents missing values and never writes otp_verified columns directly.
 *
 * @param {Object} input
 * @param {string} [input.id] - Existing visitor ID when updating; omit to create.
 * @param {string} input.societyId - Society ID (required when creating).
 * @param {string} input.name - Visitor full name (Roman script).
 * @param {string} input.phone - Visitor phone number.
 * @param {string | null} [input.occupation=null] - Visitor occupation/role (Roman script).
 * @param {string | null} [input.purpose=null] - Optional visit purpose (falls back to occupation if provided).
 * @param {string | null} [input.company=null] - Organization or delivery platform.
 * @param {string | null} [input.vehicleNumber=null] - Vehicle registration number.
 * @param {string | null} [input.photoUrl=null] - Storage path under visitors/<societyId>/.
 * @param {boolean} [input.isFrequent=false] - Whether this visitor is a saved frequent visitor.
 * @returns {Promise<{
 *   visitor: {
 *     id: string,
 *     societyId: string,
 *     name: string,
 *     phone: string,
 *     occupation: string | null,
 *     purpose: string,
 *     company: string | null,
 *     vehicleNumber: string | null,
 *     photoUrl: string | null,
 *     isFrequent: boolean,
 *     otpVerified: boolean,
 *     otpVerifiedAt: string | null,
 *     createdAt: string,
 *     updatedAt: string
 *   }
 * }>}
 */
export async function saveVisitor({
  id = null,
  societyId,
  name,
  phone,
  occupation = null,
  purpose = null,
  company = null,
  vehicleNumber = null,
  photoUrl = null,
  isFrequent = false,
}) {
  const client = requireSupabase()

  const cleanName = String(name || '').trim()
  const cleanPhone = String(phone || '').trim()
  const cleanOccupation = occupation ? String(occupation).trim() : null
  const cleanPurpose = purpose ? String(purpose).trim() : cleanOccupation
  const cleanCompany = company ? String(company).trim() : null
  const cleanVehicle = vehicleNumber ? String(vehicleNumber).trim() : null
  const cleanPhotoUrl = photoUrl ? String(photoUrl).trim() : null

  if (!cleanName) throw new Error('Enter the visitor name before saving.')
  if (!cleanPhone) throw new Error('Enter the visitor phone number before saving.')

  if (id) {
    const updatePayload = {
      name: cleanName,
      phone: cleanPhone,
      occupation: cleanOccupation,
      company: cleanCompany,
      vehicle_number: cleanVehicle,
      photo_url: cleanPhotoUrl,
      is_frequent: Boolean(isFrequent),
      updated_at: new Date().toISOString(),
    }
    if (cleanPurpose) {
      updatePayload.purpose = cleanPurpose
    }

    const { data, error } = await client
      .from('visitors')
      .update(updatePayload)
      .eq('id', id)
      .select(VISITOR_SELECT)
      .single()

    if (error) {
      throw new Error(formatVisitorError(error, 'Could not update visitor profile.'))
    }

    return { visitor: mapVisitorRow(data) }
  }

  if (!societyId) {
    throw new Error('Society ID is required to save a visitor.')
  }
  const expectedPrefix = `visitors/${societyId}/`
  if (!cleanPhotoUrl || !cleanPhotoUrl.startsWith(expectedPrefix)) {
    throw new Error('Capture and upload a live visitor photo before saving.')
  }

  const { data: authData, error: authError } = await client.auth.getUser()
  if (authError || !authData?.user) {
    throw new Error('You must be signed in as an on-shift guard to save a visitor.')
  }

  const insertPayload = {
    society_id: societyId,
    name: cleanName,
    phone: cleanPhone,
    occupation: cleanOccupation,
    company: cleanCompany,
    vehicle_number: cleanVehicle,
    photo_url: cleanPhotoUrl,
    is_frequent: Boolean(isFrequent),
    created_by: authData.user.id,
  }
  if (cleanPurpose) {
    insertPayload.purpose = cleanPurpose
  }

  const { data, error } = await client
    .from('visitors')
    .insert(insertPayload)
    .select(VISITOR_SELECT)
    .single()

  if (error) {
    throw new Error(formatVisitorError(error, 'Could not save visitor profile.'))
  }

  return { visitor: mapVisitorRow(data) }
}

/**
 * Mark a saved visitor as OTP-verified via the mark_visitor_otp_verified RPC.
 * Restricted by the database to the guard currently on shift.
 *
 * @param {Object} input
 * @param {string} input.visitorId - Saved visitor ID.
 * @returns {Promise<{
 *   visitorId: string,
 *   otpVerified: boolean,
 *   otpVerifiedAt: string | null
 * }>}
 */
export async function markVisitorOtpVerified({ visitorId }) {
  const client = requireSupabase()
  if (!visitorId) {
    throw new Error('Visitor ID is required to verify OTP.')
  }

  const { data, error } = await client.rpc('mark_visitor_otp_verified', {
    p_visitor_id: visitorId,
  })

  if (error) {
    throw new Error(error.message || 'Could not mark visitor OTP as verified.')
  }

  return {
    visitorId: data?.visitorId || visitorId,
    otpVerified: Boolean(data?.otpVerified),
    otpVerifiedAt: data?.otpVerifiedAt || null,
  }
}

/**
 * Remove a saved visitor profile from Supabase (on-shift guard only via RLS).
 * Historical visits remain intact because visits.visitor_id uses ON DELETE SET NULL
 * and keeps snapshot name, phone, and photo path.
 *
 * @param {Object} input
 * @param {string} input.visitorId - Visitor identifier to delete.
 * @returns {Promise<{
 *   removed: boolean,
 *   visitorId: string
 * }>}
 */
export async function removeVisitor({ visitorId }) {
  const client = requireSupabase()
  if (!visitorId) {
    throw new Error('Visitor ID is required to remove profile.')
  }

  const { data, error } = await client
    .from('visitors')
    .delete()
    .eq('id', visitorId)
    .select('id')
    .maybeSingle()

  if (error) {
    throw new Error(formatVisitorError(error, 'Could not remove visitor profile.'))
  }
  if (!data) {
    throw new Error('Visitor profile could not be removed (not found or off shift).')
  }

  return {
    removed: true,
    visitorId: data.id,
  }
}
