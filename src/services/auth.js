import { supabase } from './supabaseClient.js'

/**
 * Return the configured Supabase client or throw a readable setup error.
 */
function requireSupabase() {
  if (!supabase) {
    throw new Error(
      'Supabase is not configured. Set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY in .env.local.',
    )
  }
  return supabase
}

/**
 * Normalize a 10-digit Indian mobile number (or +91-prefixed number) to E.164 (+91XXXXXXXXXX).
 *
 * @param {string} rawPhone
 * @returns {string}
 */
export function normalizeIndianPhone(rawPhone) {
  const digits = String(rawPhone || '').replace(/[\s\-()]/g, '')

  if (/^\d{10}$/.test(digits)) {
    return `+91${digits}`
  }

  if (/^\+91\d{10}$/.test(digits)) {
    return digits
  }

  if (/^91\d{10}$/.test(digits)) {
    return `+${digits}`
  }

  throw new Error('Enter a valid 10-digit Indian mobile number.')
}

/**
 * Format a Postgres error/Supabase error into a readable message.
 */
function formatAuthError(error, fallback) {
  if (!error) return fallback
  return error.message || fallback
}

/**
 * Fetch the signed-in user's profile, membership, and (only when allowed by RLS)
 * society, house, and guard shift status.
 *
 * Note: Pending/rejected users and off-shift guards cannot read the societies
 * or houses tables, so this function never queries them for those states.
 *
 * @param {import('@supabase/supabase-js').User} authUser
 * @returns {Promise<import('./types.js').UserProfile>}
 */
async function buildUserProfile(authUser) {
  const client = requireSupabase()

  const { data: profile, error: profileError } = await client
    .from('profiles')
    .select('id, name, phone')
    .eq('id', authUser.id)
    .maybeSingle()

  if (profileError) {
    throw new Error(formatAuthError(profileError, 'Could not load your profile.'))
  }

  const { data: membership, error: membershipError } = await client
    .from('memberships')
    .select('id, society_id, role, house_id, status, note, created_at')
    .eq('user_id', authUser.id)
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle()

  if (membershipError) {
    throw new Error(formatAuthError(membershipError, 'Could not load your membership.'))
  }

  let societyName = null
  let societyCode = null
  let flatLabel = null
  let isOnShift = null

  if (membership && membership.status === 'approved') {
    let canReadSociety = membership.role === 'secretary' || membership.role === 'resident'

    if (membership.role === 'guard') {
      const { data: onShift, error: shiftCheckError } = await client.rpc('is_guard_on_shift', {
        p_society_id: membership.society_id,
      })
      if (shiftCheckError) {
        throw new Error(formatAuthError(shiftCheckError, 'Could not check your shift status.'))
      }
      isOnShift = Boolean(onShift)
      canReadSociety = isOnShift
    }

    if (canReadSociety) {
      const { data: society, error: societyError } = await client
        .from('societies')
        .select('name, code')
        .eq('id', membership.society_id)
        .maybeSingle()

      if (societyError) {
        throw new Error(formatAuthError(societyError, 'Could not load society details.'))
      }

      if (society) {
        societyName = society.name
        societyCode = society.code
      }

      if (membership.house_id) {
        const { data: house, error: houseError } = await client
          .from('houses')
          .select('block, flat')
          .eq('id', membership.house_id)
          .maybeSingle()

        if (houseError) {
          throw new Error(formatAuthError(houseError, 'Could not load house details.'))
        }

        if (house) {
          flatLabel = `${house.block}-${house.flat}`
        }
      }
    }
  }

  return {
    id: authUser.id,
    name: profile?.name || '',
    phone: profile?.phone || authUser.phone || '',
    role: membership?.role || null,
    societyId: membership?.society_id || null,
    societyName,
    societyCode,
    houseId: membership?.house_id || null,
    flatLabel,
    membershipId: membership?.id || null,
    membershipStatus: membership?.status || null,
    membershipNote: membership?.note || null,
    isOnShift,
  }
}

/**
 * Send a Supabase phone OTP to a 10-digit Indian mobile number (sent as +91XXXXXXXXXX).
 *
 * @param {Object} input
 * @param {string} input.phone - 10-digit Indian number or +91 E.164 number.
 * @returns {Promise<{
 *   sent: boolean,
 *   phone: string
 * }>}
 */
export async function sendOtp({ phone }) {
  const client = requireSupabase()
  const normalizedPhone = normalizeIndianPhone(phone)

  const { error } = await client.auth.signInWithOtp({
    phone: normalizedPhone,
  })

  if (error) {
    throw new Error(formatAuthError(error, 'Failed to send OTP. Please try again.'))
  }

  return {
    sent: true,
    phone: normalizedPhone,
  }
}

/**
 * Verify a phone SMS OTP code with Supabase Auth.
 *
 * @param {Object} input
 * @param {string} input.phone - 10-digit Indian number or +91 E.164 number.
 * @param {string} input.code - 6-digit OTP code.
 * @returns {Promise<{
 *   verified: boolean,
 *   token: string | null,
 *   user: {
 *     id: string,
 *     name: string,
 *     phone: string,
 *     role: 'secretary' | 'guard' | 'resident' | null,
 *     societyId: string | null,
 *     societyName: string | null,
 *     societyCode: string | null,
 *     houseId: string | null,
 *     flatLabel: string | null,
 *     membershipId: string | null,
 *     membershipStatus: 'pending' | 'approved' | 'rejected' | null,
 *     membershipNote: string | null,
 *     isOnShift: boolean | null
 *   } | null,
 *   error: string | null
 * }>}
 */
export async function verifyOtp({ phone, code }) {
  const client = requireSupabase()
  const normalizedPhone = normalizeIndianPhone(phone)
  const cleanCode = String(code || '').trim()

  if (!/^\d{6}$/.test(cleanCode)) {
    return {
      verified: false,
      token: null,
      user: null,
      error: 'Enter the 6-digit OTP code.',
    }
  }

  const { data, error } = await client.auth.verifyOtp({
    phone: normalizedPhone,
    token: cleanCode,
    type: 'sms',
  })

  if (error || !data?.user) {
    return {
      verified: false,
      token: null,
      user: null,
      error: formatAuthError(error, 'Invalid or expired OTP code.'),
    }
  }

  const user = await buildUserProfile(data.user)

  return {
    verified: true,
    token: data.session?.access_token || null,
    user,
    error: null,
  }
}

/**
 * Fetch the currently authenticated user's profile and membership state from Supabase.
 *
 * @returns {Promise<{
 *   user: {
 *     id: string,
 *     name: string,
 *     phone: string,
 *     role: 'secretary' | 'guard' | 'resident' | null,
 *     societyId: string | null,
 *     societyName: string | null,
 *     societyCode: string | null,
 *     houseId: string | null,
 *     flatLabel: string | null,
 *     membershipId: string | null,
 *     membershipStatus: 'pending' | 'approved' | 'rejected' | null,
 *     membershipNote: string | null,
 *     isOnShift: boolean | null
 *   } | null
 * }>}
 */
export async function getCurrentUser() {
  const client = requireSupabase()

  const { data, error } = await client.auth.getUser()
  if (error) {
    // No active session is a normal signed-out state.
    if (error.name === 'AuthSessionMissingError' || error.status === 400 || error.status === 401) {
      return { user: null }
    }
    throw new Error(formatAuthError(error, 'Could not verify current session.'))
  }

  if (!data?.user) {
    return { user: null }
  }

  const user = await buildUserProfile(data.user)
  return { user }
}

/**
 * Sign out the current user from Supabase Auth.
 *
 * @returns {Promise<{ signedOut: boolean }>}
 */
export async function signOut() {
  const client = requireSupabase()
  const { error } = await client.auth.signOut()
  if (error) {
    throw new Error(formatAuthError(error, 'Failed to sign out.'))
  }
  return { signedOut: true }
}
