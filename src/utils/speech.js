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
export function speakText(text, lang = 'en-IN') {
  return new Promise((resolve) => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window) || !text) {
      resolve(false)
      return
    }

    try {
      window.speechSynthesis.cancel()
      const utterance = new SpeechSynthesisUtterance(text)
      utterance.lang = lang
      utterance.rate = 0.95
      utterance.onend = () => resolve(true)
      utterance.onerror = () => resolve(false)
      window.speechSynthesis.speak(utterance)
    } catch {
      resolve(false)
    }
  })
}
