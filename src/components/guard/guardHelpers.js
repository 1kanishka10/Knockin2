import { sanitizePhoneDigits } from '../../utils/phone.js'

const DEVANAGARI_RE = /[\u0900-\u097F]/

const HINGLISH_WORDS = new Set([
  'hai',
  'hain',
  'ho',
  'ka',
  'ki',
  'ke',
  'ko',
  'se',
  'me',
  'mein',
  'par',
  'pe',
  'aur',
  'ya',
  'ke',
  'liye',
  'wala',
  'wale',
  'wali',
  'aaya',
  'aayi',
  'aaye',
  'bhejo',
  'bhejna',
  'batao',
  'bataiye',
  'naam',
  'mera',
  'meri',
  'mere',
  'unhe',
  'unka',
  'unki',
  'unka',
  'kaam',
  'ghar',
  'flat',
  'flaat',
  'ji',
  'bhai',
  'sahab',
  'kripya',
  'nahi',
  'haan',
  'yeh',
  'ye',
  'woh',
  'wo',
  'mandir',
  'tanki',
  'paani',
  'doodh',
  'sabji',
  'kagaz',
  'saman',
  'saaman',
])

/**
 * Detect whether the speaker used Hindi/Hinglish ('hi-IN') or English ('en-IN')
 * from a transcript produced by Web Speech API (hi-IN).
 */
export function detectSpeakerLanguage(transcript) {
  const clean = String(transcript || '').trim()
  if (!clean) return 'hi-IN'
  if (DEVANAGARI_RE.test(clean)) return 'hi-IN'

  const tokens = clean
    .toLowerCase()
    .split(/[^a-z]+/)
    .filter(Boolean)

  if (tokens.length === 0) return 'hi-IN'
  let hindiHits = 0
  for (const token of tokens) {
    if (HINGLISH_WORDS.has(token)) {
      hindiHits += 1
    }
  }
  return hindiHits >= 1 ? 'hi-IN' : 'en-IN'
}

/**
 * Check which required visitor fields are missing.
 */
export function getMissingVisitorFields({ name, phone, occupation, visitType, houses }, speakerLang = 'en-IN') {
  const isHi = String(speakerLang || '').toLowerCase().startsWith('hi')
  const missing = []

  if (!String(name || '').trim()) {
    missing.push(isHi ? 'नाम' : 'Visitor Name')
  }
  if (sanitizePhoneDigits(phone).length !== 10) {
    missing.push(isHi ? '10 अंकों का फ़ोन नंबर' : '10-Digit Phone Number')
  }
  if (!String(occupation || '').trim()) {
    missing.push(isHi ? 'काम या उद्देश्य' : 'Occupation / Purpose')
  }

  const hasValidHouse =
    visitType === 'houses' &&
    Array.isArray(houses) &&
    houses.some((h) => String(h?.block || '').trim() && String(h?.flat || '').trim())

  if (visitType !== 'general' && !hasValidHouse) {
    missing.push(isHi ? 'फ़्लैट नंबर या जनरल' : 'Flat or General')
  }

  return missing
}

export function buildMissingPrompt(missingFields, speakerLang = 'en-IN') {
  const isHi = String(speakerLang || '').toLowerCase().startsWith('hi')
  if (!missingFields || missingFields.length === 0) return ''
  if (isHi) {
    return `कृपया बताइए: ${missingFields.join(', ')}`
  }
  return `Please tell: ${missingFields.join(', ')}`
}

function parseTimeToMinutes(timeStr) {
  const parts = String(timeStr || '').trim().split(':')
  const h = Number(parts[0])
  const m = Number(parts[1] || 0)
  if (!Number.isFinite(h) || !Number.isFinite(m) || h < 0 || h > 23 || m < 0 || m > 59) {
    return null
  }
  return h * 60 + m
}

function getCurrentIstMinutes(now = new Date()) {
  try {
    const parts = new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Kolkata',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).formatToParts(now)
    const hour = Number(parts.find((p) => p.type === 'hour')?.value)
    const minute = Number(parts.find((p) => p.type === 'minute')?.value)
    if (Number.isFinite(hour) && Number.isFinite(minute)) {
      return (hour % 24) * 60 + minute
    }
  } catch {
    // Fallback to UTC+05:30 offset.
  }
  const istMs = now.getTime() + (now.getTimezoneOffset() + 330) * 60000
  const ist = new Date(istMs)
  return ist.getHours() * 60 + ist.getMinutes()
}

/**
 * Determine whether the guard is currently on shift based on actual assigned
 * shift times (IST), including shifts that cross midnight.
 * Falls back to the server-provided flag if no timed shift rows exist.
 */
export function isCurrentlyOnShift(shifts, fallbackOnShift = false, now = new Date()) {
  if (!Array.isArray(shifts) || shifts.length === 0) {
    return Boolean(fallbackOnShift)
  }

  const activeShifts = shifts.filter((s) => s && s.isActive)
  if (activeShifts.length === 0) {
    return false
  }

  const nowMinutes = getCurrentIstMinutes(now)
  const nowMs = now.getTime()
  let evaluatedAny = false

  for (const shift of activeShifts) {
    const startMin = parseTimeToMinutes(shift.shiftStartTime)
    const endMin = parseTimeToMinutes(shift.shiftEndTime)
    if (startMin !== null && endMin !== null) {
      evaluatedAny = true
      if (startMin === endMin) {
        return true
      }
      if (startMin < endMin) {
        if (nowMinutes >= startMin && nowMinutes < endMin) return true
      } else if (nowMinutes >= startMin || nowMinutes < endMin) {
        // Overnight shift crossing midnight (e.g. 22:00 - 06:00 or 18:00 - 06:00)
        return true
      }
      continue
    }

    if (shift.shiftStart && shift.shiftEnd) {
      const startMs = Date.parse(shift.shiftStart)
      const endMs = Date.parse(shift.shiftEnd)
      if (Number.isFinite(startMs) && Number.isFinite(endMs)) {
        evaluatedAny = true
        if (nowMs >= startMs && nowMs < endMs) return true
      }
    }
  }

  return evaluatedAny ? false : Boolean(fallbackOnShift)
}

export function formatShiftSummary(shifts, t) {
  if (!Array.isArray(shifts) || shifts.length === 0) {
    return t ? t('gui.noShiftSet') : 'No Shift Set'
  }
  const active = shifts.find((s) => s.isActive) || shifts[0]
  if (active.shiftStartTime && active.shiftEndTime) {
    return `${formatTime12(active.shiftStartTime)} – ${formatTime12(active.shiftEndTime)}`
  }
  if (active.shiftStart && active.shiftEnd) {
    return `${active.shiftStart} – ${active.shiftEnd}`
  }
  return active.gateName || (t ? t('gui.shiftSetFallback') : 'Shift Set')
}

function formatTime12(timeStr) {
  const parts = String(timeStr || '').split(':')
  const h = Number(parts[0])
  const m = Number(parts[1] || 0)
  if (!Number.isFinite(h) || !Number.isFinite(m)) return timeStr
  const suffix = h >= 12 ? 'PM' : 'AM'
  const hour12 = h % 12 === 0 ? 12 : h % 12
  return m === 0 ? `${hour12} ${suffix}` : `${hour12}:${String(m).padStart(2, '0')} ${suffix}`
}

export function formatShortDateTime(value, lang = 'en') {
  if (!value) return ''
  try {
    const locale = lang === 'hi' ? 'hi-IN' : 'en-IN'
    return new Date(value).toLocaleString(locale, {
      hour: '2-digit',
      minute: '2-digit',
      day: '2-digit',
      month: 'short',
    })
  } catch {
    return ''
  }
}

export function translateOccupation(value, t) {
  const clean = String(value || '').trim()
  if (!clean) return ''
  const match = OCCUPATION_OPTIONS.find((opt) => opt.toLowerCase() === clean.toLowerCase())
  if (match && typeof t === 'function') {
    return t(`occ.${match}`)
  }
  return clean
}

export function formatDestinationShort(visitType, houses) {
  if (visitType === 'general') return 'General'
  const valid = (houses || [])
    .map((h) => ({
      block: String(h?.block || '').trim().toUpperCase(),
      flat: String(h?.flat || '').trim(),
    }))
    .filter((h) => h.block && h.flat)
  return valid.map((h) => `${h.block}-${h.flat}`).join(', ')
}

export function matchVisitorByPhone(visitors, rawPhone) {
  const target = sanitizePhoneDigits(rawPhone)
  if (target.length !== 10 || !Array.isArray(visitors)) return null
  return visitors.find((v) => sanitizePhoneDigits(v.phone) === target) || null
}

export const OCCUPATION_OPTIONS = [
  'Delivery',
  'Maid',
  'Cook',
  'Driver',
  'Guest',
  'Electrician',
  'Plumber',
  'Carpenter',
  'Milkman',
  'Newspaper',
  'Laundry',
  'Gardener',
  'Courier',
  'Cab',
  'Tutor',
  'Technician',
  'Other',
]
