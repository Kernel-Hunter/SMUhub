/**
 * lib/email.ts: small helpers for email addresses.
 *
 * Where it fits: the auth routes normalise and check the email at sign-up and login, and requireAuth calls
 * isAllowedDomain on every request so only SMU addresses (ALLOWED_EMAIL_DOMAINS) can use the app.
 */
// Basic shape check. The real proof that an address belongs to the student comes with US-01 (email verification).
// Means: some characters without spaces or "@", then "@", then a domain that contains a dot.
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

/** Removes spaces around the address and lower-cases it, so "Ali@SMU.tn " and "ali@smu.tn" are the same account. */
export const normalizeEmail = (email: string) => email.trim().toLowerCase()

/** True when the text looks like an email address. */
export const isEmail = (email: string) => EMAIL_RE.test(email)

/** The part after the last "@", normalised. Empty string if there is none. */
export const domainOf = (email: string) => normalizeEmail(email).split('@').pop() ?? ''

/** Exact match only: "medtech.tn" does not allow "evil-medtech.tn" or "x.medtech.tn". */
export function isAllowedDomain(email: string, allowed: readonly string[]) {
  const d = domainOf(email)
  // A non-empty domain that is exactly one of the allowed ones (no "ends with" check, which attackers could abuse).
  return d.length > 0 && allowed.includes(d)
}
