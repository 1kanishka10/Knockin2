import { supabase } from './supabaseClient.js'

function requireSupabase() {
  if (!supabase) {
    throw new Error(
      'Supabase is not configured. Set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY in .env.local.',
    )
  }
  return supabase
}

function normalizeTimeValue(timeValue) {
  const clean = String(timeValue || '').trim()
  if (/^\d{2}:\d{2}$/.test(clean)) {
    return `${clean}:00`
  }
  if (/^\d{2}:\d{2}:\d{2}$/.test(clean)) {
    return clean
  }
  throw new Error('Enter valid shift times in HH:MM format.')
}

function formatTimeShort(timeValue) {
  if (!timeValue) return null
  return String(timeValue).slice(0, 5)
}

/**
 * Upload the signed-in user's own profile/join selfie to the private 'photos' bucket.
 * Path format required by storage RLS and join_society RPC: members/<userId>/<filename>.
 *
 * @param {Object} input
 * @param {Blob | File} input.file - Captured JPEG/PNG image from the live camera.
 * @returns {Promise<{
 *   path: string
 * }>}
 */
export async function uploadMemberPhoto({ file }) {
  const client = requireSupabase()

  if (!file) {
    throw new Error('Capture a live photo before submitting.')
  }

  const { data: authData, error: authError } = await client.auth.getUser()
  if (authError || !authData?.user) {
    throw new Error('You must be signed in to upload a photo.')
  }

  const contentType = file.type || 'image/jpeg'
  const extension = contentType === 'image/png' ? 'png' : 'jpg'
  const path = `members/${authData.user.id}/selfie-${Date.now()}.${extension}`

  const { error } = await client.storage.from('photos').upload(path, file, {
    contentType,
    upsert: true,
  })

  if (error) {
    throw new Error(error.message || 'Could not upload photo.')
  }

  return { path }
}

/**
 * Create a short-lived signed URL for an object in the private 'photos' bucket.
 *
 * @param {Object} input
 * @param {string} input.path - Storage object path inside 'photos'.
 * @param {number} [input.expiresInSeconds=3600] - Link validity in seconds.
 * @returns {Promise<{
 *   url: string | null
 * }>}
 */
export async function getSignedPhotoUrl({ path, expiresInSeconds = 3600 }) {
  const client = requireSupabase()
  if (!path) return { url: null }

  const { data, error } = await client.storage
    .from('photos')
    .createSignedUrl(path, expiresInSeconds)

  if (error) {
    throw new Error(error.message || 'Could not load photo.')
  }

  return { url: data?.signedUrl || null }
}

/**
 * Create a new housing society via the create_society RPC and save the creator's
 * name to profiles.name. Phone is never written from the client (auth.users only).
 *
 * @param {Object} input
 * @param {string} input.userName - Creator's display name (saved to profiles.name).
 * @param {string} input.name - Society display name.
 * @param {string} input.address - Street address and city.
 * @param {number} [input.totalFlats=0] - Optional total unit count.
 * @param {string | null} [input.secretaryFlat=null] - Optional flat label (e.g. "A-101").
 * @returns {Promise<{
 *   society: {
 *     id: string,
 *     name: string,
 *     code: string,
 *     address: string,
 *     totalFlats: number,
 *     createdAt: string
 *   },
 *   membershipRole: 'secretary',
 *   membershipStatus: 'approved'
 * }>}
 */
export async function createSociety({
  userName,
  name,
  address,
  totalFlats = 0,
  secretaryFlat = null,
}) {
  const client = requireSupabase()

  const cleanUserName = String(userName || '').trim()
  const cleanName = String(name || '').trim()
  const cleanAddress = String(address || '').trim()

  if (!cleanUserName) throw new Error('Enter your name.')
  if (!cleanName) throw new Error('Enter the society name.')
  if (!cleanAddress) throw new Error('Enter the society address.')

  const parsedTotalFlats = Number(totalFlats || 0)
  if (!Number.isInteger(parsedTotalFlats) || parsedTotalFlats < 0) {
    throw new Error('Total flats must be a whole number zero or greater.')
  }

  const { data: authData, error: authError } = await client.auth.getUser()
  if (authError || !authData?.user) {
    throw new Error('You must be signed in to create a society.')
  }

  const { data, error } = await client.rpc('create_society', {
    p_name: cleanName,
    p_address: cleanAddress,
    p_total_flats: parsedTotalFlats,
    p_secretary_flat: secretaryFlat ? String(secretaryFlat).trim() : null,
  })

  if (error) {
    throw new Error(error.message || 'Could not create society.')
  }

  const { error: profileError } = await client
    .from('profiles')
    .update({ name: cleanUserName })
    .eq('id', authData.user.id)

  if (profileError) {
    throw new Error(profileError.message || 'Society created, but could not save your name.')
  }

  return data
}

/**
 * Request to join an existing society as a resident via the join_society RPC.
 * Requires society name (case-insensitive) AND code, applicant name, personal photo
 * path (members/<uid>/...), block, flat, and optional residentsCount.
 * Rejected users can call this again to reset their row to pending.
 *
 * @param {Object} input
 * @param {string} input.societyName - Exact society name (matched case-insensitively).
 * @param {string} input.societyCode - Society invite/join code.
 * @param {string} input.name - Applicant display name.
 * @param {string} input.photoPath - Uploaded photo path (members/<userId>/...).
 * @param {string} input.block - Building/wing code.
 * @param {string} input.flat - Flat/house number.
 * @param {number | null} [input.residentsCount=null] - Optional count of residents in the flat.
 * @returns {Promise<{
 *   requestId: string,
 *   societyId: string,
 *   societyName: string,
 *   role: 'resident',
 *   applicantName: string,
 *   photoPath: string,
 *   block: string,
 *   flat: string,
 *   residentsCount: number | null,
 *   status: 'pending',
 *   requestedAt: string
 * }>}
 */
export async function joinSociety({
  societyName,
  societyCode,
  name,
  photoPath,
  block,
  flat,
  residentsCount = null,
}) {
  const client = requireSupabase()

  const cleanSocietyName = String(societyName || '').trim()
  const cleanCode = String(societyCode || '').trim().toUpperCase()
  const cleanName = String(name || '').trim()
  const cleanPhoto = String(photoPath || '').trim()
  const cleanBlock = String(block || '').trim()
  const cleanFlat = String(flat || '').trim()

  if (!cleanSocietyName) throw new Error('Enter the society name.')
  if (!cleanCode) throw new Error('Enter the society join code.')
  if (!cleanName) throw new Error('Enter your name.')
  if (!cleanPhoto) throw new Error('Capture a live photo first.')
  if (!cleanBlock || !cleanFlat) throw new Error('Enter both block and flat number.')

  let parsedCount = null
  if (residentsCount !== null && residentsCount !== undefined && String(residentsCount).trim() !== '') {
    parsedCount = Number(residentsCount)
    if (!Number.isInteger(parsedCount) || parsedCount < 1) {
      throw new Error('Number of residents must be at least 1.')
    }
  }

  const { data, error } = await client.rpc('join_society', {
    p_society_name: cleanSocietyName,
    p_society_code: cleanCode,
    p_name: cleanName,
    p_photo_path: cleanPhoto,
    p_block: cleanBlock,
    p_flat: cleanFlat,
    p_residents_count: parsedCount,
  })

  if (error) {
    throw new Error(error.message || 'Could not submit join request.')
  }

  return data
}

/**
 * List membership join requests for the secretary's society.
 *
 * @param {Object} input
 * @param {string} input.societyId - Society identifier.
 * @param {'pending' | 'approved' | 'rejected' | 'all'} [input.status='pending'] - Filter status.
 * @returns {Promise<{
 *   requests: Array<{
 *     id: string,
 *     userId: string,
 *     name: string,
 *     phone: string,
 *     photoPath: string | null,
 *     requestedRole: 'secretary' | 'resident' | 'guard',
 *     houseId: string | null,
 *     block: string | null,
 *     flat: string | null,
 *     residentsCount: number | null,
 *     status: 'pending' | 'approved' | 'rejected',
 *     note: string | null,
 *     requestedAt: string,
 *     respondedAt: string | null
 *   }>
 * }>}
 */
export async function listJoinRequests({ societyId, status = 'pending' }) {
  const client = requireSupabase()

  if (!societyId) {
    throw new Error('Society ID is required to list join requests.')
  }

  let query = client
    .from('memberships')
    .select('id, user_id, role, house_id, residents_count, status, note, created_at, responded_at')
    .eq('society_id', societyId)
    .order('created_at', { ascending: false })

  if (status && status !== 'all') {
    query = query.eq('status', status)
  }

  const { data: rows, error } = await query
  if (error) {
    throw new Error(error.message || 'Could not load join requests.')
  }

  if (!rows || rows.length === 0) {
    return { requests: [] }
  }

  const userIds = [...new Set(rows.map((r) => r.user_id))]
  const houseIds = [...new Set(rows.map((r) => r.house_id).filter(Boolean))]

  const [{ data: profiles, error: profilesError }, housesResult] = await Promise.all([
    client.from('profiles').select('id, name, phone, photo_path').in('id', userIds),
    houseIds.length > 0
      ? client.from('houses').select('id, block, flat').in('id', houseIds)
      : Promise.resolve({ data: [], error: null }),
  ])

  if (profilesError) {
    throw new Error(profilesError.message || 'Could not load applicant profiles.')
  }
  if (housesResult.error) {
    throw new Error(housesResult.error.message || 'Could not load applicant houses.')
  }

  const profileMap = new Map((profiles || []).map((p) => [p.id, p]))
  const houseMap = new Map((housesResult.data || []).map((h) => [h.id, h]))

  const requests = rows.map((row) => {
    const profile = profileMap.get(row.user_id)
    const house = row.house_id ? houseMap.get(row.house_id) : null
    return {
      id: row.id,
      userId: row.user_id,
      name: profile?.name || 'Unnamed User',
      phone: profile?.phone || '',
      photoPath: profile?.photo_path || null,
      requestedRole: row.role,
      houseId: row.house_id,
      block: house?.block || null,
      flat: house?.flat || null,
      residentsCount: row.residents_count,
      status: row.status,
      note: row.note,
      requestedAt: row.created_at,
      respondedAt: row.responded_at,
    }
  })

  return { requests }
}

/**
 * Approve or reject a member's society join request.
 * Sets status, responded_by, responded_at, and optional note.
 *
 * @param {Object} input
 * @param {string} input.requestId - Membership row ID.
 * @param {'approve' | 'reject'} input.decision - Secretary decision.
 * @param {string | null} [input.note=null] - Optional reason or welcome note.
 * @returns {Promise<{
 *   requestId: string,
 *   status: 'approved' | 'rejected',
 *   respondedBy: string,
 *   respondedAt: string,
 *   note: string | null
 * }>}
 */
export async function respondToJoin({ requestId, decision, note = null }) {
  const client = requireSupabase()

  if (!requestId) throw new Error('Request ID is required.')
  if (decision !== 'approve' && decision !== 'reject') {
    throw new Error('Decision must be approve or reject.')
  }

  const { data: authData, error: authError } = await client.auth.getUser()
  if (authError || !authData?.user) {
    throw new Error('You must be signed in as secretary to respond to requests.')
  }

  const nextStatus = decision === 'approve' ? 'approved' : 'rejected'
  const respondedAt = new Date().toISOString()
  const cleanNote = note && String(note).trim() ? String(note).trim() : null

  const { data, error } = await client
    .from('memberships')
    .update({
      status: nextStatus,
      responded_by: authData.user.id,
      responded_at: respondedAt,
      note: cleanNote,
    })
    .eq('id', requestId)
    .select('id, status, responded_by, responded_at, note')
    .single()

  if (error) {
    throw new Error(error.message || 'Could not update join request.')
  }

  return {
    requestId: data.id,
    status: data.status,
    respondedBy: data.responded_by,
    respondedAt: data.responded_at,
    note: data.note,
  }
}

/**
 * List approved non-secretary members in a society (for secretary's appoint-as-guard dropdown).
 *
 * @param {Object} input
 * @param {string} input.societyId - Society identifier.
 * @returns {Promise<{
 *   members: Array<{
 *     userId: string,
 *     name: string,
 *     phone: string,
 *     role: 'resident' | 'guard',
 *     houseId: string | null,
 *     block: string | null,
 *     flat: string | null,
 *     photoPath: string | null
 *   }>
 * }>}
 */
export async function listApprovedMembers({ societyId }) {
  const client = requireSupabase()

  if (!societyId) throw new Error('Society ID is required.')

  const { data: rows, error } = await client
    .from('memberships')
    .select('user_id, role, house_id')
    .eq('society_id', societyId)
    .eq('status', 'approved')
    .neq('role', 'secretary')

  if (error) {
    throw new Error(error.message || 'Could not load approved members.')
  }

  if (!rows || rows.length === 0) {
    return { members: [] }
  }

  const userIds = rows.map((r) => r.user_id)
  const houseIds = [...new Set(rows.map((r) => r.house_id).filter(Boolean))]

  const [{ data: profiles, error: profilesError }, housesResult] = await Promise.all([
    client.from('profiles').select('id, name, phone, photo_path').in('id', userIds),
    houseIds.length > 0
      ? client.from('houses').select('id, block, flat').in('id', houseIds)
      : Promise.resolve({ data: [], error: null }),
  ])

  if (profilesError) {
    throw new Error(profilesError.message || 'Could not load member profiles.')
  }
  if (housesResult.error) {
    throw new Error(housesResult.error.message || 'Could not load member houses.')
  }

  const profileMap = new Map((profiles || []).map((p) => [p.id, p]))
  const houseMap = new Map((housesResult.data || []).map((h) => [h.id, h]))

  return {
    members: rows.map((row) => {
      const profile = profileMap.get(row.user_id)
      const house = row.house_id ? houseMap.get(row.house_id) : null
      return {
        userId: row.user_id,
        name: profile?.name || 'Unnamed Member',
        phone: profile?.phone || '',
        role: row.role,
        houseId: row.house_id,
        block: house?.block || null,
        flat: house?.flat || null,
        photoPath: profile?.photo_path || null,
      }
    }),
  }
}

/**
 * Appoint an approved non-secretary member as a guard with a daily repeating
 * shift via the appoint_guard RPC: morning (06-14), evening (14-22), or night (22-06) IST.
 * Replaces any previous shifts for that guard.
 *
 * @param {Object} input
 * @param {string} input.societyId - Society identifier.
 * @param {string} input.userId - Approved non-secretary member user ID.
 * @param {'morning' | 'evening' | 'night'} input.shift - Shift slot in Asia/Kolkata.
 * @param {string} [input.gateName='Main Gate'] - Gate name.
 * @returns {Promise<{
 *   userId: string,
 *   role: 'guard',
 *   shift: {
 *     id: string,
 *     societyId: string,
 *     guardUserId: string,
 *     guardName: string,
 *     gateName: string,
 *     shiftName: 'morning' | 'evening' | 'night',
 *     shiftStartTime: string,
 *     shiftEndTime: string,
 *     isActive: boolean,
 *     assignedAt: string
 *   }
 * }>}
 */
export async function appointGuard({ societyId, userId, shift, gateName = 'Main Gate' }) {
  const client = requireSupabase()

  if (!societyId) throw new Error('Society ID is required.')
  if (!userId) throw new Error('Select an approved member.')
  if (shift !== 'morning' && shift !== 'evening' && shift !== 'night') {
    throw new Error('Choose morning, evening, or night shift.')
  }

  const { data, error } = await client.rpc('appoint_guard', {
    p_society_id: societyId,
    p_user_id: userId,
    p_shift: shift,
    p_gate_name: String(gateName || '').trim() || 'Main Gate',
  })

  if (error) {
    throw new Error(error.message || 'Could not appoint guard.')
  }

  return data
}

/**
 * List approved guards in a society.
 *
 * @param {Object} input
 * @param {string} input.societyId - Society identifier.
 * @returns {Promise<{
 *   guards: Array<{
 *     userId: string,
 *     name: string,
 *     phone: string
 *   }>
 * }>}
 */
export async function listApprovedGuards({ societyId }) {
  const client = requireSupabase()

  if (!societyId) throw new Error('Society ID is required.')

  const { data: rows, error } = await client
    .from('memberships')
    .select('user_id')
    .eq('society_id', societyId)
    .eq('role', 'guard')
    .eq('status', 'approved')

  if (error) {
    throw new Error(error.message || 'Could not load approved guards.')
  }

  if (!rows || rows.length === 0) {
    return { guards: [] }
  }

  const userIds = rows.map((r) => r.user_id)
  const { data: profiles, error: profilesError } = await client
    .from('profiles')
    .select('id, name, phone')
    .in('id', userIds)

  if (profilesError) {
    throw new Error(profilesError.message || 'Could not load guard profiles.')
  }

  return {
    guards: (profiles || []).map((p) => ({
      userId: p.id,
      name: p.name || 'Unnamed Guard',
      phone: p.phone || '',
    })),
  }
}

/**
 * Assign a guard to a custom daily repeating gate shift (shift_start_time / shift_end_time in Asia/Kolkata).
 *
 * @param {Object} input
 * @param {string} input.societyId - Society identifier.
 * @param {string} input.guardUserId - Approved guard user ID.
 * @param {string} [input.gateName='Main Gate'] - Gate identifier.
 * @param {string} input.shiftStartTime - Daily start time (HH:mm, Asia/Kolkata).
 * @param {string} input.shiftEndTime - Daily end time (HH:mm, Asia/Kolkata).
 * @param {boolean} [input.isActive=true] - Whether the shift is active.
 * @returns {Promise<{
 *   shift: {
 *     id: string,
 *     societyId: string,
 *     guardUserId: string,
 *     guardName: string,
 *     gateName: string,
 *     shiftStartTime: string | null,
 *     shiftEndTime: string | null,
 *     shiftStart: string | null,
 *     shiftEnd: string | null,
 *     isActive: boolean,
 *     assignedAt: string
 *   }
 * }>}
 */
export async function assignGuard({
  societyId,
  guardUserId,
  gateName = 'Main Gate',
  shiftStartTime,
  shiftEndTime,
  isActive = true,
}) {
  const client = requireSupabase()

  if (!societyId) throw new Error('Society ID is required.')
  if (!guardUserId) throw new Error('Select a guard.')

  const cleanGate = String(gateName || '').trim() || 'Main Gate'
  const startTime = normalizeTimeValue(shiftStartTime)
  const endTime = normalizeTimeValue(shiftEndTime)

  if (startTime === endTime) {
    throw new Error('Shift start time and end time must be different.')
  }

  const { data: authData, error: authError } = await client.auth.getUser()
  if (authError || !authData?.user) {
    throw new Error('You must be signed in as secretary to assign shifts.')
  }

  const { data, error } = await client
    .from('guard_shifts')
    .insert({
      society_id: societyId,
      guard_user_id: guardUserId,
      gate_name: cleanGate,
      shift_start: null,
      shift_end: null,
      shift_start_time: startTime,
      shift_end_time: endTime,
      is_active: Boolean(isActive),
      assigned_by: authData.user.id,
    })
    .select(
      'id, society_id, guard_user_id, gate_name, shift_start, shift_end, shift_start_time, shift_end_time, is_active, created_at',
    )
    .single()

  if (error) {
    throw new Error(error.message || 'Could not assign guard shift.')
  }

  const { data: profile } = await client
    .from('profiles')
    .select('name')
    .eq('id', guardUserId)
    .maybeSingle()

  return {
    shift: {
      id: data.id,
      societyId: data.society_id,
      guardUserId: data.guard_user_id,
      guardName: profile?.name || 'Unnamed Guard',
      gateName: data.gate_name,
      shiftStartTime: formatTimeShort(data.shift_start_time),
      shiftEndTime: formatTimeShort(data.shift_end_time),
      shiftStart: data.shift_start,
      shiftEnd: data.shift_end,
      isActive: data.is_active,
      assignedAt: data.created_at,
    },
  }
}

/**
 * List all guard shifts in a society (for secretary management).
 *
 * @param {Object} input
 * @param {string} input.societyId - Society identifier.
 * @returns {Promise<{
 *   shifts: Array<{
 *     id: string,
 *     societyId: string,
 *     guardUserId: string,
 *     guardName: string,
 *     guardPhone: string,
 *     gateName: string,
 *     shiftStartTime: string | null,
 *     shiftEndTime: string | null,
 *     shiftStart: string | null,
 *     shiftEnd: string | null,
 *     isActive: boolean,
 *     assignedAt: string
 *   }>
 * }>}
 */
export async function listGuardShifts({ societyId }) {
  const client = requireSupabase()

  if (!societyId) throw new Error('Society ID is required.')

  const { data: rows, error } = await client
    .from('guard_shifts')
    .select(
      'id, society_id, guard_user_id, gate_name, shift_start, shift_end, shift_start_time, shift_end_time, is_active, created_at',
    )
    .eq('society_id', societyId)
    .order('created_at', { ascending: false })

  if (error) {
    throw new Error(error.message || 'Could not load guard shifts.')
  }

  if (!rows || rows.length === 0) {
    return { shifts: [] }
  }

  const guardIds = [...new Set(rows.map((r) => r.guard_user_id))]
  const { data: profiles, error: profilesError } = await client
    .from('profiles')
    .select('id, name, phone')
    .in('id', guardIds)

  if (profilesError) {
    throw new Error(profilesError.message || 'Could not load guard profiles.')
  }

  const profileMap = new Map((profiles || []).map((p) => [p.id, p]))

  return {
    shifts: rows.map((row) => {
      const profile = profileMap.get(row.guard_user_id)
      return {
        id: row.id,
        societyId: row.society_id,
        guardUserId: row.guard_user_id,
        guardName: profile?.name || 'Unnamed Guard',
        guardPhone: profile?.phone || '',
        gateName: row.gate_name,
        shiftStartTime: formatTimeShort(row.shift_start_time),
        shiftEndTime: formatTimeShort(row.shift_end_time),
        shiftStart: row.shift_start,
        shiftEnd: row.shift_end,
        isActive: row.is_active,
        assignedAt: row.created_at,
      }
    }),
  }
}

/**
 * Remove a guard shift by ID (secretary only).
 *
 * @param {Object} input
 * @param {string} input.shiftId - Guard shift identifier.
 * @returns {Promise<{
 *   removed: boolean,
 *   shiftId: string
 * }>}
 */
export async function removeGuardShift({ shiftId }) {
  const client = requireSupabase()

  if (!shiftId) throw new Error('Shift ID is required.')

  const { error } = await client.from('guard_shifts').delete().eq('id', shiftId)

  if (error) {
    throw new Error(error.message || 'Could not remove guard shift.')
  }

  return {
    removed: true,
    shiftId,
  }
}

/**
 * List the currently signed-in guard's own assigned shifts (works off shift too).
 *
 * @returns {Promise<{
 *   shifts: Array<{
 *     id: string,
 *     societyId: string,
 *     gateName: string,
 *     shiftStartTime: string | null,
 *     shiftEndTime: string | null,
 *     shiftStart: string | null,
 *     shiftEnd: string | null,
 *     isActive: boolean,
 *     assignedAt: string
 *   }>
 * }>}
 */
export async function getMyGuardShifts() {
  const client = requireSupabase()

  const { data: authData, error: authError } = await client.auth.getUser()
  if (authError || !authData?.user) {
    throw new Error('You must be signed in to view your shifts.')
  }

  const { data: rows, error } = await client
    .from('guard_shifts')
    .select(
      'id, society_id, gate_name, shift_start, shift_end, shift_start_time, shift_end_time, is_active, created_at',
    )
    .eq('guard_user_id', authData.user.id)
    .order('created_at', { ascending: false })

  if (error) {
    throw new Error(error.message || 'Could not load your shifts.')
  }

  return {
    shifts: (rows || []).map((row) => ({
      id: row.id,
      societyId: row.society_id,
      gateName: row.gate_name,
      shiftStartTime: formatTimeShort(row.shift_start_time),
      shiftEndTime: formatTimeShort(row.shift_end_time),
      shiftStart: row.shift_start,
      shiftEnd: row.shift_end,
      isActive: row.is_active,
      assignedAt: row.created_at,
    })),
  }
}

/**
 * Fetch the name and phone of guard(s) currently on shift via get_on_shift_guards RPC.
 * Accessible to approved residents, secretaries, and on-shift guards.
 *
 * @param {Object} input
 * @param {string} input.societyId - Society identifier.
 * @returns {Promise<{
 *   guards: Array<{
 *     guardUserId: string,
 *     name: string,
 *     phone: string,
 *     gateName: string,
 *     shiftStartTime: string | null,
 *     shiftEndTime: string | null
 *   }>
 * }>}
 */
export async function getOnShiftGuards({ societyId }) {
  const client = requireSupabase()
  if (!societyId) throw new Error('Society ID is required.')

  const { data, error } = await client.rpc('get_on_shift_guards', {
    p_society_id: societyId,
  })

  if (error) {
    throw new Error(error.message || 'Could not load on-shift guards.')
  }

  return {
    guards: (data || []).map((row) => ({
      guardUserId: row.guard_user_id,
      name: row.name || 'Unnamed Guard',
      phone: row.phone || '',
      gateName: row.gate_name,
      shiftStartTime: formatTimeShort(row.shift_start_time),
      shiftEndTime: formatTimeShort(row.shift_end_time),
    })),
  }
}
