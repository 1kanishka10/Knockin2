/**
 * Strip non-digits from a phone input, removing a leading India country code (91)
 * when a 12-digit number is pasted or spoken, and cap at 10 digits.
 */
export function sanitizePhoneDigits(value) {
  const digits = String(value || '').replace(/\D/g, '')
  if (digits.length >= 12 && digits.startsWith('91')) {
    return digits.slice(2, 12)
  }
  return digits.slice(0, 10)
}
