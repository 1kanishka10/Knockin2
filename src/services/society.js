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
 * Request to join an existing society as a resident or guard via the join_society RPC.
 * Requires society name (case-insensitive) AND code, applicant name, and personal photo
 * path (members/<uid>/...). Residents provide block, flat, and optional residentsCount;
 * guards are never asked for block or flat. Secretary approves all requests.
 * Rejected users can call this again to reset their row to pending.
 *
 * @param {Object} input
 * @param {string} input.societyName - Exact society name (matched case-insensitively).
 * @param {string} input.societyCode - Society invite/join code.
 * @param {string} input.name - Applicant display name.
 * @param {string} input.photoPath - Uploaded photo path (members/<userId>/...).
 * @param {'resident' | 'guard'} [input.role='resident'] - Requested role.
 * @param {string | null} [input.block=null] - Building/wing code (residents only).
 * @param {string | null} [input.flat=null] - Flat/house number (residents only).
 * @param {number | null} [input.residentsCount=null] - Optional count of residents in the flat.
 * @returns {Promise<{
 *   requestId: string,
 *   societyId: string,
 *   societyName: string,
 *   role: 'resident' | 'guard',
 *   applicantName: string,
 *   photoPath: string,
 *   block: string | null,
 *   flat: string | null,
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
  role = 'resident',
  block = null,
  flat = null,
  residentsCount = null,
}) {
  const client = requireSupabase()

  const cleanSocietyName = String(societyName || '').trim()
  const cleanCode = String(societyCode || '').trim().toUpperCase()
  const cleanName = String(name || '').trim()
  const cleanPhoto = String(photoPath || '').trim()
  const cleanRole = String(role || 'resident').trim().toLowerCase()

  if (cleanRole !== 'resident' && cleanRole !== 'guard') {
    throw new Error('Choose Resident or Guard.')
  }
  if (!cleanSocietyName) throw new Error('Enter the society name.')
  if (!cleanCode) throw new Error('Enter the society join code.')
  if (!cleanName) throw new Error('Enter your name.')
  if (!cleanPhoto) throw new Error('Capture a live photo first.')

  let cleanBlock = null
  let cleanFlat = null
  let parsedCount = null

  if (cleanRole === 'resident') {
    cleanBlock = String(block || '').trim()
    cleanFlat = String(flat || '').trim()
    if (!cleanBlock || !cleanFlat) throw new Error('Enter both block and flat number.')

    if (
      residentsCount !== null &&
      residentsCount !== undefined &&
      String(residentsCount).trim() !== ''
    ) {
      parsedCount = Number(residentsCount)
      if (!Number.isInteger(parsedCount) || parsedCount < 1) {
        throw new Error('Number of residents must be at least 1.')
      }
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
    p_role: cleanRole,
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
  const validShifts = ['morning', 'evening', 'day', 'night']
  if (!validShifts.includes(shift)) {
    throw new Error('Choose a valid shift slot (day/night for 2 shifts, or morning/evening/night for 3 shifts).')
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
      'id, society_id, guard_user_id, gate_name, shift_start, shift_end, shift_start_time, shift_end_time, is_active, assigned_by, change_note, updated_at, created_at',
    )
    .eq('society_id', societyId)
    .order('created_at', { ascending: false })

  if (error) {
    throw new Error(error.message || 'Could not load guard shifts.')
  }

  if (!rows || rows.length === 0) {
    return { shifts: [] }
  }

  const profileIds = [
    ...new Set(rows.flatMap((r) => [r.guard_user_id, r.assigned_by]).filter(Boolean)),
  ]
  const { data: profiles, error: profilesError } = await client
    .from('profiles')
    .select('id, name, phone')
    .in('id', profileIds)

  if (profilesError) {
    throw new Error(profilesError.message || 'Could not load guard profiles.')
  }

  const profileMap = new Map((profiles || []).map((p) => [p.id, p]))

  return {
    shifts: rows.map((row) => {
      const profile = profileMap.get(row.guard_user_id)
      const assignedByProfile = row.assigned_by ? profileMap.get(row.assigned_by) : null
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
        assignedBy: row.assigned_by ?? null,
        assignedByName: assignedByProfile?.name || null,
        changeNote: row.change_note ?? null,
        updatedAt: row.updated_at ?? row.created_at,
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
      'id, society_id, gate_name, shift_start, shift_end, shift_start_time, shift_end_time, is_active, change_note, updated_at, created_at',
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
      changeNote: row.change_note ?? null,
      updatedAt: row.updated_at ?? row.created_at,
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

/**
 * Set or change the signed-in approved guard's own daily repeating shift (IST).
 * Uses set_my_guard_shift RPC (requires supabase/009_guard_self_service.sql).
 */
export async function setMyGuardShift({
  societyId = null,
  shift = null,
  gateName = 'Main Gate',
  shiftStartTime = null,
  shiftEndTime = null,
}) {
  const client = requireSupabase()

  const cleanShift = shift ? String(shift).trim().toLowerCase() : null
  let startTime = null
  let endTime = null
  if (!cleanShift || cleanShift === 'custom') {
    startTime = normalizeTimeValue(shiftStartTime)
    endTime = normalizeTimeValue(shiftEndTime)
    if (startTime === endTime) {
      throw new Error('Shift start time and end time must be different.')
    }
  }

  const { data, error } = await client.rpc('set_my_guard_shift', {
    p_society_id: societyId || null,
    p_shift: cleanShift,
    p_gate_name: String(gateName || '').trim() || 'Main Gate',
    p_shift_start_time: startTime,
    p_shift_end_time: endTime,
  })

  if (error) {
    throw new Error(error.message || 'Could not update your shift.')
  }

  return data
}

/**
 * List approved guards and their active daily shifts for cover/swap requests.
 * Works for approved guards (even off shift) and secretaries.
 */
export async function listSocietyGuards({ societyId }) {
  const client = requireSupabase()
  if (!societyId) throw new Error('Society ID is required.')

  const { data, error } = await client.rpc('list_society_guards', {
    p_society_id: societyId,
  })

  if (error) {
    throw new Error(error.message || 'Could not load society guards.')
  }

  return {
    guards: Array.isArray(data) ? data : [],
  }
}

/**
 * List shift cover/swap requests visible to the signed-in guard or secretary.
 */
export async function listGuardShiftRequests({ societyId }) {
  const client = requireSupabase()
  if (!societyId) throw new Error('Society ID is required.')

  const { data, error } = await client.rpc('list_guard_shift_requests', {
    p_society_id: societyId,
  })

  if (error) {
    throw new Error(error.message || 'Could not load shift requests.')
  }

  return {
    requests: Array.isArray(data) ? data : [],
  }
}

/**
 * Ask another approved guard to cover or swap a shift (remains pending until accepted).
 */
export async function requestShiftCoverOrSwap({
  societyId,
  targetGuardId,
  requestType,
  requesterShiftId,
  targetShiftId = null,
  note = null,
}) {
  const client = requireSupabase()
  if (!societyId) throw new Error('Society ID is required.')
  if (!targetGuardId) throw new Error('Select another guard.')
  if (!requesterShiftId) throw new Error('Select one of your active shifts.')
  if (requestType !== 'cover' && requestType !== 'swap') {
    throw new Error('Request type must be cover or swap.')
  }
  if (requestType === 'swap' && !targetShiftId) {
    throw new Error("Select the other guard's shift to swap with.")
  }

  const { data, error } = await client.rpc('request_shift_cover_or_swap', {
    p_society_id: societyId,
    p_target_guard_id: targetGuardId,
    p_request_type: requestType,
    p_requester_shift_id: requesterShiftId,
    p_target_shift_id: requestType === 'swap' ? targetShiftId : null,
    p_note: note ? String(note).trim() : null,
  })

  if (error) {
    throw new Error(error.message || 'Could not send shift request.')
  }

  return data
}

/**
 * Accept, decline (target guard only), or cancel (requester only) a pending shift request.
 * Shift changes apply in the database only after the target guard accepts.
 */
export async function respondShiftRequest({ requestId, decision, note = null }) {
  const client = requireSupabase()
  if (!requestId) throw new Error('Shift request ID is required.')
  if (decision !== 'accept' && decision !== 'decline' && decision !== 'cancel') {
    throw new Error('Decision must be accept, decline, or cancel.')
  }

  const { data, error } = await client.rpc('respond_shift_request', {
    p_request_id: requestId,
    p_decision: decision,
    p_note: note ? String(note).trim() : null,
  })

  if (error) {
    throw new Error(error.message || 'Could not respond to shift request.')
  }

  return data
}

/**
 * Fetch the society's shift schedule mode (2 or 3 shifts per day; default 3).
 * Does not expose the society join code.
 */
export async function getSocietyShiftConfig({ societyId }) {
  const client = requireSupabase()
  if (!societyId) throw new Error('Society ID is required.')

  const { data, error } = await client.rpc('get_society_shift_config', {
    p_society_id: societyId,
  })

  if (error) {
    throw new Error(error.message || 'Could not load society shift settings.')
  }

  return {
    societyId: data?.societyId || societyId,
    shiftsPerDay: data?.shiftsPerDay === 2 ? 2 : 3,
  }
}

/**
 * Update the society's shifts per day (2: Day/Night 12h, or 3: Morning/Evening/Night 8h).
 * Secretary only; existing guard shifts are preserved unchanged.
 */
export async function setSocietyShiftCount({ societyId, shiftsPerDay }) {
  const client = requireSupabase()
  if (!societyId) throw new Error('Society ID is required.')
  const count = Number(shiftsPerDay)
  if (count !== 2 && count !== 3) {
    throw new Error('Shifts per day must be 2 or 3.')
  }

  const { data, error } = await client.rpc('set_society_shift_count', {
    p_society_id: societyId,
    p_shifts_per_day: count,
  })

  if (error) {
    throw new Error(error.message || 'Could not update shifts per day.')
  }

  return {
    societyId: data?.societyId || societyId,
    shiftsPerDay: data?.shiftsPerDay === 2 ? 2 : 3,
  }
}
