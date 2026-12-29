import { supabase } from './supabaseClient.js'

function requireSupabase() {
  if (!supabase) {
    throw new Error(
      'Supabase is not configured. Set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY in .env.local.',
    )
  }
  return supabase
}

/**
 * Parse a guard's voice transcript into Roman-script structured visitor fields
 * via the authenticated serverless endpoint POST /api/parse-voice.
 *
 * Security rule: GEMINI_API_KEY and GEMINI_MODEL are read exclusively on the server.
 * Only a signed-in, on-shift guard's Bearer token is accepted.
 * Missing fields are returned as null (or [] for houses) — never invented.
 *
 * @param {Object} input
 * @param {string} input.transcript - Raw speech-to-text transcript (Hindi/English/Hinglish).
 * @param {string} [input.language='hi-IN'] - BCP-47 language tag.
 * @param {string | null} [input.societyId=null] - Guard's active society ID.
 * @returns {Promise<{
 *   rawTranscript: string,
 *   language: string,
 *   model: string | null,
 *   name: string | null,
 *   nameHi: string | null,
 *   phone: string | null,
 *   occupation: string | null,
 *   occupationHi: string | null,
 *   visitType: 'houses' | 'general' | null,
 *   houses: Array<{ block: string, flat: string }>
 * }>}
 */
export async function parseVoice({ transcript, language = 'hi-IN', societyId = null }) {
  const client = requireSupabase()
  const cleanTranscript = String(transcript || '').trim()

  if (!cleanTranscript) {
    throw new Error('No speech was captured. Please tap the mic and speak again.')
  }

  const { data: sessionData, error: sessionError } = await client.auth.getSession()
  const accessToken = sessionData?.session?.access_token

  if (sessionError || !accessToken) {
    throw new Error('Please sign in again to use voice entry.')
  }

  let response
  let payload
  try {
    response = await fetch('/api/parse-voice', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${accessToken}`,
      },
      body: JSON.stringify({
        transcript: cleanTranscript,
        language,
        societyId: societyId || null,
      }),
    })
    payload = await response.json().catch(() => null)
  } catch {
    throw new Error('Could not reach the voice parsing service. Check your connection and try again.')
  }

  if (!response.ok) {
    if (
      response.status === 429 ||
      response.status === 500 ||
      response.status === 503 ||
      response.status === 504
    ) {
      throw new Error(payload?.error || 'AI is busy. Tap Parse again or type the details')
    }
    throw new Error(payload?.error || 'Could not parse voice details. Please enter them by hand.')
  }

  const parsed = payload?.parsed && typeof payload.parsed === 'object' ? payload.parsed : {}

  return {
    rawTranscript: payload?.transcript || cleanTranscript,
    language: payload?.language || language,
    model: payload?.model || null,
    name: parsed.name ?? null,
    nameHi: parsed.nameHi ?? null,
    phone: parsed.phone ?? null,
    occupation: parsed.occupation ?? null,
    occupationHi: parsed.occupationHi ?? null,
    visitType: parsed.visitType === 'houses' || parsed.visitType === 'general' ? parsed.visitType : null,
    houses: Array.isArray(parsed.houses) ? parsed.houses : [],
  }
}
