// Plain rules and words for signing in. No React here, so the tests can check them directly.

// How long a code works. Set "Email OTP Expiration" in the Supabase dashboard to the same
// (600 seconds). Supabase gives the same error for a wrong code and an expired one, so the app
// tells them apart by the time since the code was sent.
export const CODE_LIFETIME_MS = 10 * 60 * 1000
export const RESEND_AFTER_S = 60
export const CODE_LENGTH = 6
export const NAME_MAX = 40

export const ERROR_TEXT = {
  email: 'Enter your email address, like ama@gmail.com.',
  code: `Enter the ${CODE_LENGTH}-digit code from the email.`,
  wrong: 'That code isn’t right. Check the email and try again.',
  expired: 'That code has expired. Send a new code.',
  tooMany: 'Too many tries. Wait a few minutes, then try again.',
  offline: 'We couldn’t reach ChopPlan. Check your internet connection.',
  notReady: 'Signing in isn’t switched on yet.',
  name: 'Enter your first name.',
  phone: 'Enter a Ghana number: 10 digits starting with 0, like 024 123 4567.',
  save: 'We couldn’t save your details. Try again.',
  other: 'Something went wrong. Try again.',
}

export const isEmail = (s) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test((s || '').trim())

// Digits only, at most 6: pasting "Your code: 123 456" still works.
export const cleanCode = (s) => (s || '').replace(/\D/g, '').slice(0, CODE_LENGTH)

// A Ghana number as 10 digits starting with 0. Spaces and dashes are fine, and +233 / 233 at the
// start becomes 0. Anything else returns null.
export function cleanPhone(s) {
  let d = (s || '').replace(/[\s\-().]/g, '')
  if (/^\+?233\d{9}$/.test(d)) d = '0' + d.replace(/^\+?233/, '')
  return /^0\d{9}$/.test(d) ? d : null
}

export function cleanName(s) {
  const name = (s || '').trim().replace(/\s+/g, ' ')
  return name.length >= 1 && name.length <= NAME_MAX ? name : null
}

export const profileComplete = (p) => Boolean(p && cleanName(p.full_name) && cleanPhone(p.phone))

// Which plain message an error from Supabase Auth gets.
//   sentAt: when the code was sent (ms), to tell an expired code from a wrong one.
export function authErrorKind(error, { sentAt = null, now = Date.now(), verifying = false } = {}) {
  if (!error) return null
  const code = error.code || ''
  const status = error.status || 0
  if (status === 429 || /rate_limit|over_.*limit/.test(code)) return 'tooMany'
  if (error.name === 'AuthRetryableFetchError' || (status === 0 && /fetch|network/i.test(error.message || ''))) return 'offline'
  if (verifying && (code === 'otp_expired' || status === 403 || /expired|invalid/i.test(error.message || ''))) {
    return sentAt && now - sentAt > CODE_LIFETIME_MS ? 'expired' : 'wrong'
  }
  if (code === 'email_address_invalid' || code === 'validation_failed') return 'email'
  return 'other'
}
