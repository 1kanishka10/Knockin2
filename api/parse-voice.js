import { createClient } from '@supabase/supabase-js'

/**
 * Vercel Serverless Function: POST /api/parse-voice
 *
 * Security rules:
 * - GEMINI_API_KEY (and GEMINI_MODEL) are read exclusively on the server via process.env.
 * - Only a signed-in, approved guard who is currently on shift (verified via Supabase Auth
 *   and is_guard_on_shift RPC using the caller's JWT) may invoke this endpoint.
 * - Returns Roman-script structured fields without inventing missing values.
 */

const DEFAULT_GEMINI_MODEL = 'gemini-3.5-flash-lite'
const FALLBACK_GEMINI_MODEL = 'gemini-3.1-flash-lite'
const GEMINI_TIMEOUT_MS = 15000
const RETRY_DELAY_MS = 1000
const RETRYABLE_STATUSES = new Set([429, 500, 503])
const NON_RETRYABLE_STATUSES = new Set([400, 401, 403])
const BUSY_ERROR_MESSAGE = 'AI is busy. Tap Parse again or type the details'
const MAX_TRANSCRIPT_LENGTH = 2000

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

async function callGeminiOnce({ model, apiKey, requestBody }) {
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`
  const controller = new AbortController()
  const timeoutId = setTimeout(() => controller.abort(), GEMINI_TIMEOUT_MS)

  try {
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': apiKey,
      },
      body: requestBody,
      signal: controller.signal,
    })
    const payload = await response.json().catch(() => null)

    if (response.ok) {
      return { ok: true, status: response.status, payload }
    }

    const retryable =
      !NON_RETRYABLE_STATUSES.has(response.status) && RETRYABLE_STATUSES.has(response.status)
    return { ok: false, retryable, status: response.status, payload }
  } catch (err) {
    if (err?.name === 'AbortError') {
      return { ok: false, retryable: true, status: 504, payload: null, isTimeout: true }
    }
    return { ok: false, retryable: false, status: 502, payload: null, networkError: true }
  } finally {
    clearTimeout(timeoutId)
  }
}

function getBearerToken(req) {
  const header = req.headers?.authorization || req.headers?.Authorization || ''
  if (typeof header !== 'string') return null
  const match = header.match(/^Bearer\s+(.+)$/i)
  return match ? match[1].trim() : null
}

function getSupabaseConfig() {
  const url = process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL
  const anonKey = process.env.VITE_SUPABASE_ANON_KEY || process.env.SUPABASE_ANON_KEY
  if (!url || !anonKey) return null
  return { url, anonKey }
}

function cleanNullableString(value) {
  if (typeof value !== 'string') return null
  const trimmed = value.trim()
  if (!trimmed || trimmed.toLowerCase() === 'null' || trimmed.toLowerCase() === 'n/a') {
    return null
  }
  return trimmed
}

function normalizeParsedPhone(value) {
  const raw = cleanNullableString(value)
  if (!raw) return null
  const digits = raw.replace(/\D/g, '')
  if (digits.length === 10) return digits
  if (digits.length === 12 && digits.startsWith('91')) return digits.slice(2)
  if (digits.length > 0) return raw.replace(/[^\d+]/g, '')
  return null
}

function normalizeHouses(rawHouses) {
  if (!Array.isArray(rawHouses)) return []
  const seen = new Set()
  const houses = []

  for (const item of rawHouses) {
    if (!item || typeof item !== 'object') continue
    const block = cleanNullableString(item.block)?.toUpperCase() || null
    const flat = cleanNullableString(item.flat) || null
    if (!block && !flat) continue
    const normalizedBlock = block || ''
    const normalizedFlat = flat || ''
    if (!normalizedBlock || !normalizedFlat) continue
    const key = `${normalizedBlock}-${normalizedFlat.toLowerCase()}`
    if (seen.has(key)) continue
    seen.add(key)
    houses.push({ block: normalizedBlock, flat: normalizedFlat })
  }

  return houses
}

function normalizeParsedOutput(raw) {
  const data = raw && typeof raw === 'object' ? raw : {}
  const houses = normalizeHouses(data.houses)
  const rawType = cleanNullableString(data.visitType)?.toLowerCase() || null

  let visitType = null
  if (houses.length > 0) {
    visitType = 'houses'
  } else if (rawType === 'general') {
    visitType = 'general'
  }

  return {
    name: cleanNullableString(data.name),
    nameHi: cleanNullableString(data.nameHi),
    phone: normalizeParsedPhone(data.phone),
    occupation: cleanNullableString(data.occupation),
    occupationHi: cleanNullableString(data.occupationHi),
    visitType,
    houses: visitType === 'houses' ? houses : [],
  }
}

async function verifyOnShiftGuard(token, requestedSocietyId) {
  const config = getSupabaseConfig()
  if (!config) {
    return {
      ok: false,
      status: 500,
      error: 'Server auth configuration is missing (VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY).',
    }
  }

  const supabase = createClient(config.url, config.anonKey, {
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

  const { data: userData, error: userError } = await supabase.auth.getUser(token)
  if (userError || !userData?.user) {
    return {
      ok: false,
      status: 401,
      error: 'Please sign in again to use voice entry.',
    }
  }

  let membershipQuery = supabase
    .from('memberships')
    .select('society_id, role, status')
    .eq('user_id', userData.user.id)
    .eq('role', 'guard')
    .eq('status', 'approved')

  if (requestedSocietyId) {
    membershipQuery = membershipQuery.eq('society_id', requestedSocietyId)
  }

  const { data: memberships, error: membershipError } = await membershipQuery
  if (membershipError) {
    return {
      ok: false,
      status: 500,
      error: 'Could not verify guard membership.',
    }
  }

  if (!memberships || memberships.length === 0) {
    return {
      ok: false,
      status: 403,
      error: 'Only approved guards can use voice entry.',
    }
  }

  for (const membership of memberships) {
    const { data: onShift, error: shiftError } = await supabase.rpc('is_guard_on_shift', {
      p_society_id: membership.society_id,
    })
    if (shiftError) {
      return {
        ok: false,
        status: 500,
        error: 'Could not verify guard shift status.',
      }
    }
    if (onShift) {
      return { ok: true, userId: userData.user.id, societyId: membership.society_id }
    }
  }

  return {
    ok: false,
    status: 403,
    error: 'You are off shift. Voice entry is only available during your active shift.',
  }
}

const SYSTEM_INSTRUCTION = [
  'You extract visitor gate-entry details from a short guard speech transcript.',
  'The transcript may be in Hindi, English, or mixed Hinglish (Devanagari or Roman script).',
  'Rules:',
  '1. Return ALL text values strictly in Roman (English/Latin) script. Transliterate Hindi/Devanagari words into natural Roman script.',
  '2. NEVER invent, guess, or assume missing values. If a field was not explicitly spoken, return null (or [] for houses).',
  '3. name: visitor person name in Roman script, or null if not mentioned. Do NOT put generic roles like "delivery wale" or "plumber" in name.',
  '4. phone: spoken mobile number digits only (convert Hindi/English number words like "nau aath" / "nine eight" to digits), or null if not mentioned. Do not pad or invent digits.',
  '5. occupation: visitor role, job, company, or reason in short English/Roman script, or null if not mentioned. Translate spoken Hindi/Hinglish role phrases into concise English — e.g. "डिलीवरी वाले" / "डिलीवरी बॉय" / "डिलीवरी मैन" / "delivery wale" -> "Delivery" (keep a spoken brand only if explicitly said, e.g. "Swiggy delivery"), "प्लंबर" -> "Plumber", "इलेक्ट्रीशियन" -> "Electrician", "पानी का टैंकर" -> "Water tanker", "मेहमान" -> "Guest". Never invent a brand, name, or occupation that was not spoken.',
  '6. Destination:',
  '   - If one or more specific flats/houses are mentioned (e.g. "A 302", "A-302 aur B-104", "block B flat 104"), set visitType to "houses" and list each as { block: uppercase Roman wing/block, flat: flat number }.',
  '   - If the visit is clearly for the society in general / common area (e.g. "general", "society", "water tanker", "clubhouse", "garden", "office", "tanker", "common area", "mandir"), set visitType to "general" and houses to [].',
  '   - If NO destination is mentioned at all, set visitType to null and houses to [].',
  '7. nameHi and occupationHi (for Hindi voice read-back ONLY):',
  '   - nameHi: Devanagari Hindi spelling of name, or null if name is null.',
  '   - occupationHi: concise natural Devanagari Hindi phrase for occupation (e.g. "डिलीवरी", "प्लंबर", "इलेक्ट्रीशियन", "पानी का टैंकर", "मेहमान"), or null if occupation is null.',
  '8. Return strictly valid JSON matching the requested schema.',
].join('\n')

const RESPONSE_SCHEMA = {
  type: 'OBJECT',
  properties: {
    name: { type: 'STRING', nullable: true },
    nameHi: { type: 'STRING', nullable: true },
    phone: { type: 'STRING', nullable: true },
    occupation: { type: 'STRING', nullable: true },
    occupationHi: { type: 'STRING', nullable: true },
    visitType: { type: 'STRING', nullable: true, enum: ['houses', 'general'] },
    houses: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        properties: {
          block: { type: 'STRING' },
          flat: { type: 'STRING' },
        },
        required: ['block', 'flat'],
      },
    },
  },
  required: ['name', 'phone', 'occupation', 'visitType', 'houses'],
}

function parseGeminiErrorMessage(status, payload) {
  const apiMessage = payload?.error?.message || ''
  const apiStatus = payload?.error?.status || ''

  if (status === 429 || apiStatus === 'RESOURCE_EXHAUSTED') {
    return 'Gemini limit reached. Please wait a minute and try again, or enter the details by hand.'
  }
  if (status === 401 || status === 403) {
    return 'Gemini API key is invalid or unauthorized. Check GEMINI_API_KEY on the server.'
  }
  if (status === 404) {
    return 'Configured Gemini model was not found. Check GEMINI_MODEL on the server.'
  }
  if (apiMessage) {
    return `Voice parsing failed: ${apiMessage}`
  }
  return 'Voice parsing failed. Please try again or enter the details by hand.'
}

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' })
  }

  const token = getBearerToken(req)
  if (!token) {
    return res.status(401).json({ error: 'Please sign in to use voice entry.' })
  }

  const body = req.body && typeof req.body === 'object' ? req.body : {}
  const transcript = typeof body.transcript === 'string' ? body.transcript.trim() : ''
  const language = typeof body.language === 'string' ? body.language.trim() || 'hi-IN' : 'hi-IN'
  const societyId = typeof body.societyId === 'string' ? body.societyId.trim() || null : null

  const authCheck = await verifyOnShiftGuard(token, societyId)
  if (!authCheck.ok) {
    return res.status(authCheck.status).json({ error: authCheck.error })
  }

  if (!transcript) {
    return res.status(400).json({ error: 'No speech transcript received. Please speak again.' })
  }

  if (transcript.length > MAX_TRANSCRIPT_LENGTH) {
    return res.status(400).json({ error: 'Transcript is too long. Please keep it short.' })
  }

  const apiKey = process.env.GEMINI_API_KEY
  if (!apiKey) {
    return res.status(500).json({
      error: 'Gemini API key is not configured. Set GEMINI_API_KEY in .env.local.',
    })
  }

  const primaryModel = (process.env.GEMINI_MODEL || DEFAULT_GEMINI_MODEL).trim() || DEFAULT_GEMINI_MODEL
  const requestBody = JSON.stringify({
    systemInstruction: {
      parts: [{ text: SYSTEM_INSTRUCTION }],
    },
    contents: [
      {
        role: 'user',
        parts: [{ text: `Language hint: ${language}\nTranscript: ${transcript}` }],
      },
    ],
    generationConfig: {
      temperature: 0,
      responseMimeType: 'application/json',
      responseSchema: RESPONSE_SCHEMA,
    },
  })

  // Raw fetch() is used directly (no Gemini SDK retries stacked underneath).
  let usedModel = primaryModel
  let result = await callGeminiOnce({ model: primaryModel, apiKey, requestBody })

  if (!result.ok && result.retryable) {
    await sleep(RETRY_DELAY_MS)
    result = await callGeminiOnce({ model: primaryModel, apiKey, requestBody })
  }

  if (!result.ok && result.retryable && primaryModel !== FALLBACK_GEMINI_MODEL) {
    usedModel = FALLBACK_GEMINI_MODEL
    result = await callGeminiOnce({ model: FALLBACK_GEMINI_MODEL, apiKey, requestBody })
  }

  if (!result.ok) {
    if (result.retryable) {
      return res.status(result.isTimeout ? 504 : result.status).json({
        error: BUSY_ERROR_MESSAGE,
      })
    }
    if (result.networkError) {
      return res.status(502).json({
        error: 'Could not reach Gemini service. Check internet connection or enter details by hand.',
      })
    }
    const statusCode = result.status >= 500 ? 502 : result.status
    return res.status(statusCode).json({
      error: parseGeminiErrorMessage(result.status, result.payload),
    })
  }

  const geminiPayload = result.payload

  const textOutput = geminiPayload?.candidates?.[0]?.content?.parts
    ?.map((part) => (typeof part.text === 'string' ? part.text : ''))
    .join('')
    .trim()

  if (!textOutput) {
    return res.status(502).json({
      error: 'Gemini returned an empty response. Please try again or enter details by hand.',
    })
  }

  let parsedRaw
  try {
    parsedRaw = JSON.parse(textOutput)
  } catch {
    return res.status(502).json({
      error: 'Could not read structured details from Gemini. Please enter details by hand.',
    })
  }

  const parsed = normalizeParsedOutput(parsedRaw)

  return res.status(200).json({
    transcript,
    language,
    model: usedModel,
    parsed,
  })
}
