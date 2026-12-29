/**
 * Browser Web Speech API helpers (recognition + synthesis) for Android Chrome.
 */

export function getSpeechRecognitionConstructor() {
  if (typeof window === 'undefined') return null
  return window.SpeechRecognition || window.webkitSpeechRecognition || null
}

export function getSpeechErrorMessage(errorCode) {
  switch (errorCode) {
    case 'not-allowed':
    case 'service-not-allowed':
    case 'permission-denied':
      return 'Microphone permission was denied. Allow microphone access in browser settings and try again, or enter the details by hand.'
    case 'no-speech':
      return 'No speech was detected. Please tap the mic and speak clearly, or enter the details by hand.'
    case 'audio-capture':
      return 'No microphone was found on this device. Please enter the details by hand.'
    case 'network':
      return 'Speech recognition needs an internet connection. Check your network and try again.'
    case 'aborted':
      return 'Listening was stopped before speech finished. Tap the mic to try again.'
    default:
      return 'Could not capture speech. Please try again or enter the details by hand.'
  }
}

const DEVANAGARI_DIGITS = {
  '०': '0',
  '१': '1',
  '२': '2',
  '३': '3',
  '४': '4',
  '५': '5',
  '६': '6',
  '७': '7',
  '८': '8',
  '९': '9',
}

const NUMBER_WORDS = {
  zero: '0',
  oh: '0',
  shunya: '0',
  sunya: '0',
  शून्य: '0',
  जीरो: '0',
  one: '1',
  ek: '1',
  एक: '1',
  two: '2',
  do: '2',
  दो: '2',
  three: '3',
  teen: '3',
  tin: '3',
  तीन: '3',
  four: '4',
  char: '4',
  chaar: '4',
  चार: '4',
  five: '5',
  panch: '5',
  paanch: '5',
  पांच: '5',
  पाँच: '5',
  six: '6',
  chhe: '6',
  che: '6',
  chah: '6',
  छह: '6',
  छे: '6',
  seven: '7',
  saat: '7',
  sat: '7',
  सात: '7',
  eight: '8',
  aath: '8',
  ath: '8',
  आठ: '8',
  nine: '9',
  nau: '9',
  no: '9',
  नौ: '9',
}

/**
 * Convert spoken Hindi/English/Devanagari digits into ASCII digit characters.
 */
export function extractDigitsFromSpeech(text) {
  if (!text) return ''
  let out = ''
  const normalized = String(text).toLowerCase()
  const tokens = normalized.split(/[\s,.\-_/]+/).filter(Boolean)

  for (const token of tokens) {
    if (Object.prototype.hasOwnProperty.call(NUMBER_WORDS, token)) {
      out += NUMBER_WORDS[token]
      continue
    }
    for (const ch of token) {
      if (ch >= '0' && ch <= '9') {
        out += ch
      } else if (DEVANAGARI_DIGITS[ch]) {
        out += DEVANAGARI_DIGITS[ch]
      }
    }
  }

  return out
}

const HINDI_DIGIT_WORDS = {
  0: 'शून्य',
  1: 'एक',
  2: 'दो',
  3: 'तीन',
  4: 'चार',
  5: 'पांच',
  6: 'छह',
  7: 'सात',
  8: 'आठ',
  9: 'नौ',
}

const HINDI_LETTER_WORDS = {
  A: 'ए',
  B: 'बी',
  C: 'सी',
  D: 'डी',
  E: 'ई',
  F: 'एफ',
  G: 'जी',
  H: 'एच',
  I: 'आई',
  J: 'जे',
  K: 'के',
  L: 'एल',
  M: 'एम',
  N: 'एन',
  O: 'ओ',
  P: 'पी',
  Q: 'क्यू',
  R: 'आर',
  S: 'एस',
  T: 'टी',
  U: 'यू',
  V: 'वी',
  W: 'डब्ल्यू',
  X: 'एक्स',
  Y: 'वाई',
  Z: 'ज़ेड',
}

const COMMON_OCCUPATION_HI = {
  delivery: 'डिलीवरी',
  'delivery boy': 'डिलीवरी बॉय',
  'delivery man': 'डिलीवरी मैन',
  'delivery person': 'डिलीवरी',
  plumber: 'प्लंबर',
  electrician: 'इलेक्ट्रीशियन',
  carpenter: 'कारपेंटर',
  painter: 'पेंटर',
  maid: 'मेड',
  cook: 'कुक',
  driver: 'ड्राइवर',
  guest: 'मेहमान',
  relative: 'रिश्तेदार',
  friend: 'दोस्त',
  visitor: 'विज़िटर',
  cleaner: 'सफाईकर्मी',
  housekeeping: 'हाउसकीपिंग',
  gardener: 'माली',
  mechanic: 'मैकेनिक',
  courier: 'कूरियर',
  'water tanker': 'पानी का टैंकर',
  tanker: 'टैंकर',
  technician: 'टेक्नीशियन',
  security: 'सिक्योरिटी',
  guard: 'गार्ड',
  milkman: 'दूधवाला',
  newspaper: 'अखबारवाला',
  laundry: 'लॉन्ड्री',
  ironing: 'प्रेसवाला',
  doctor: 'डॉक्टर',
  nurse: 'नर्स',
  tutor: 'ट्यूटर',
  teacher: 'टीचर',
  cab: 'कैब',
  taxi: 'टैक्सी',
  auto: 'ऑटो',
}

function isDevanagari(text) {
  return /[\u0900-\u097F]/.test(String(text || ''))
}

function stripPauses(text) {
  return String(text || '')
    .replace(/[.,;:!?|।\-–—_/\\()[\]{}"']+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

function phoneToSpeechDigits(phone, isHindi) {
  const digits = String(phone || '').replace(/\D/g, '')
  if (!digits) return stripPauses(phone)
  if (isHindi) {
    return digits
      .split('')
      .map((d) => HINDI_DIGIT_WORDS[d] || d)
      .join(' ')
  }
  return digits.split('').join(' ')
}

function blockToHindiSpeech(block) {
  const clean = String(block || '')
    .trim()
    .toUpperCase()
  if (!clean) return ''
  return clean
    .split('')
    .map((ch) => HINDI_LETTER_WORDS[ch] || HINDI_DIGIT_WORDS[ch] || ch)
    .join(' ')
}

function flatToHindiSpeech(flat) {
  const clean = String(flat || '').trim()
  if (!clean) return ''
  return clean
    .split('')
    .map((ch) => {
      const upper = ch.toUpperCase()
      return HINDI_DIGIT_WORDS[ch] || HINDI_LETTER_WORDS[upper] || ch
    })
    .join(' ')
}

function getOccupationForHindiSpeech(occupation, occupationHi) {
  const hiCandidate = String(occupationHi || '').trim()
  if (hiCandidate && isDevanagari(hiCandidate)) {
    return stripPauses(hiCandidate)
  }
  const clean = String(occupation || '').trim()
  const mapped = COMMON_OCCUPATION_HI[clean.toLowerCase()]
  if (mapped) return mapped
  return stripPauses(clean)
}

function getNameForHindiSpeech(name, nameHi) {
  const hiCandidate = String(nameHi || '').trim()
  if (hiCandidate && isDevanagari(hiCandidate)) {
    return stripPauses(hiCandidate)
  }
  return stripPauses(name)
}

/**
 * Build one continuous read-back sentence with no pause punctuation.
 * Hindi mode uses hi-IN with Devanagari text strictly for SpeechSynthesis.
 */
export function buildReadbackSpeech({
  language = 'en-IN',
  name,
  nameHi = null,
  phone,
  occupation,
  occupationHi = null,
  visitType,
  houses = [],
}) {
  const isHindi = String(language || '').toLowerCase().startsWith('hi')
  const isGeneral = visitType === 'general'
  const validHouses = Array.isArray(houses)
    ? houses
        .map((h) => ({
          block: String(h?.block || '').trim().toUpperCase(),
          flat: String(h?.flat || '').trim(),
        }))
        .filter((h) => h.block && h.flat)
    : []

  if (isHindi) {
    const nameSpeech = getNameForHindiSpeech(name, nameHi)
    const phoneSpeech = phoneToSpeechDigits(phone, true)
    const occupationSpeech = getOccupationForHindiSpeech(occupation, occupationHi)
    const destinationSpeech = isGeneral
      ? 'जनरल विज़िट'
      : `फ्लैट ${validHouses
          .map((h) => `${blockToHindiSpeech(h.block)} ${flatToHindiSpeech(h.flat)}`.trim())
          .join(' और ')}`
    const otpSpeech = isGeneral
      ? 'यह जनरल विज़िट है फोन ओटीपी सत्यापन अनिवार्य है'
      : 'क्या आप फोन नंबर ओटीपी से सत्यापित करना चाहते हैं'

    return {
      lang: 'hi-IN',
      text: stripPauses(
        `कृपया विवरण की पुष्टि करें नाम ${nameSpeech} फोन ${phoneSpeech} काम ${occupationSpeech} जगह ${destinationSpeech} ${otpSpeech}`,
      ),
    }
  }

  const nameSpeech = stripPauses(name)
  const phoneSpeech = phoneToSpeechDigits(phone, false)
  const occupationSpeech = stripPauses(occupation)
  const destinationSpeech = isGeneral
    ? 'general visit'
    : `flat ${validHouses.map((h) => `${h.block} ${h.flat}`).join(' and ')}`
  const otpSpeech = isGeneral
    ? 'this is a general visit phone OTP verification is required'
    : 'do you want to verify the phone number by OTP'

  return {
    lang: 'en-IN',
    text: stripPauses(
      `Please confirm visitor details name ${nameSpeech} phone ${phoneSpeech} occupation ${occupationSpeech} destination ${destinationSpeech} ${otpSpeech}`,
    ),
  }
}

function pickPreferredVoice(targetLang) {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return null
  let voices
  try {
    voices = window.speechSynthesis.getVoices() || []
  } catch {
    return null
  }
  if (!voices.length) return null

  const normalized = String(targetLang || 'en-IN').toLowerCase()
  const baseLang = normalized.split('-')[0]

  return (
    voices.find((v) => String(v.lang || '').toLowerCase() === normalized) ||
    voices.find((v) => String(v.lang || '').toLowerCase().startsWith(`${baseLang}-`)) ||
    voices.find((v) => String(v.lang || '').toLowerCase() === baseLang) ||
    null
  )
}

export function stopSpeaking() {
  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    try {
      window.speechSynthesis.cancel()
    } catch {
      // Ignore synthesis cancel errors.
    }
  }
}

/**
 * Speak text aloud using browser SpeechSynthesis. Resolves cleanly even if
 * synthesis is unsupported or interrupted so UI flow is never blocked.
 */
export function speakText(text, lang = 'en-IN', rate = 1.2) {
  return new Promise((resolve) => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window) || !text) {
      resolve(false)
      return
    }

    try {
      window.speechSynthesis.cancel()
      const utterance = new SpeechSynthesisUtterance(text)
      utterance.lang = lang
      utterance.rate = rate
      const preferredVoice = pickPreferredVoice(lang)
      if (preferredVoice) {
        utterance.voice = preferredVoice
      }
      utterance.onend = () => resolve(true)
      utterance.onerror = () => resolve(false)
      window.speechSynthesis.speak(utterance)
    } catch {
      resolve(false)
    }
  })
}
