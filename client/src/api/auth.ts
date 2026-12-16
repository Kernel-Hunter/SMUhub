/**
 * Account calls: sign up, check the email code, log in, log out, reset the password, and "who am I".
 * Also the quick checks of the email and password fields that run in the browser before anything is sent.
 *
 * Where it fits: main.tsx -> providers (AuthContext) -> App routes -> pages (Login, Signup, Verify, Forgot)
 * -> api/auth.ts (this file) -> http.ts -> server/src/routes/auth.ts.
 * The session itself is a cookie that the server sets. It is HttpOnly, so JavaScript can never read it:
 * the app never sees or stores a login token.
 * Used by auth/AuthContext.tsx and the four sign-in pages.
 */
// http sends the request. HttpError lets us read the status code of a failed request.
import { HttpError, http } from './http'

/** A student as the server returns them (server/src/models/User.ts, function toPublicUser). */
export type AuthUser = {
  /** Database id of the account. */
  id: string
  /** SMU email address, used to sign in. */
  email: string
  /** Given name. */
  firstName: string
  /** Family name. */
  lastName: string
  /** Study programme, e.g. "Computer Science". */
  major: string
  /** Year of study (1, 2, 3...). */
  year: number
  /** When the account was created, as an ISO date string (e.g. "2026-09-01T10:00:00.000Z"). */
  createdAt: string
}

/**
 * Email domains allowed to sign up. Same list as ALLOWED_EMAIL_DOMAINS on the server.
 * This check only gives quick feedback in the browser; the server makes the real decision.
 */
// Read from the .env file, with the three SMU schools as the default. Then, step by step:
// split on commas, trim spaces, lowercase, remove a leading "@", and drop empty entries.
// So "@SMU.tn, msb.tn," still becomes ['smu.tn', 'msb.tn'].
export const ALLOWED_DOMAINS = (import.meta.env.VITE_ALLOWED_EMAIL_DOMAINS ?? 'smu.tn,medtech.tn,msb.tn')
  .split(',').map((d) => d.trim().toLowerCase().replace(/^@/, '')).filter(Boolean)

/**
 * Simple email shape (a regular expression, i.e. a text pattern): some text, "@", some text, ".", some text,
 * with no spaces and no extra "@". It is not a full email standard check, on purpose: the code sent by email
 * proves the address is real.
 */
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

/** Returns an error message, or null when the email looks like an SMU address. */
export function checkSmuEmail(raw: string): string | null {
  // Compare in lowercase without outer spaces, the same way the server stores emails.
  const email = raw.trim().toLowerCase()
  // Each check returns the first problem found, in the order the student should fix them.
  // Empty field.
  if (!email) return 'Enter your email address.'
  // Not shaped like an email.
  if (!EMAIL_RE.test(email)) return 'Enter a valid email address.'
  // The part after "@". The "!" tells TypeScript the value exists: the pattern above guarantees an "@".
  const domain = email.split('@').pop()!
  // Not an SMU domain: list the allowed ones, e.g. "Use your SMU address (@smu.tn, @medtech.tn, @msb.tn)."
  if (!ALLOWED_DOMAINS.includes(domain)) return `Use your SMU address (${ALLOWED_DOMAINS.map((d) => '@' + d).join(', ')}).`
  // "name+1@smu.tn" goes to the same inbox as "name@smu.tn". Refusing "+" before the "@" stops one student
  // from making many accounts with one inbox.
  if (email.split('@')[0].includes('+')) return 'Use your plain SMU address, without a + tag.'
  // No problem found.
  return null
}

/** Same password rules as the server (server/src/lib/password.ts). Returns an error message, or null when it is fine. */
export function checkNewPassword(p: string): string | null {
  // Length matters most for password strength, so 10 characters is the minimum.
  if (p.length < 10) return 'Use at least 10 characters.'
  // An upper limit stops someone sending a huge string to slow down the server's password hashing.
  if (p.length > 128) return 'Use 128 characters at most.'
  // Digits only (like a phone number or a birthday) are easy to guess.
  if (/^\d+$/.test(p)) return 'Add some letters or symbols, not only digits.'
  // The password is acceptable.
  return null
}

/** What the sign-up form sends. Major and year are optional ("?") and can be filled in later in Settings. */
export type SignupInput = { email: string; password: string; firstName: string; lastName: string; major?: string; year?: number }

/**
 * The password typed on the sign-up or login page, kept only in a JavaScript variable (never in the URL,
 * the browser history or localStorage), so the code screen can send it without asking again.
 * It is lost on page refresh; the code screen then asks for it again.
 */
let pendingPassword = ''
/** Saves the password in the variable above (called by Login and Signup before going to /verify). */
export const rememberPendingPassword = (p: string) => { pendingPassword = p }
/** Reads it back (called by the Verify page). */
export const readPendingPassword = () => pendingPassword

/** One function per auth endpoint. Each trims the email, so a stray space never causes "account not found". */
export const authApi = {
  /**
   * POST /api/auth/register: creates the account (or refreshes one that is not verified yet) and emails a 6-digit code.
   * The answer is the same whether or not the email is already taken, so nobody can test which emails exist.
   */
  async register(input: SignupInput): Promise<void> {
    // Send every sign-up field, with the email trimmed.
    await http('/api/auth/register', { method: 'POST', body: { ...input, email: input.email.trim() } })
  },
  /** POST /api/auth/verify: confirms the email with the code and the password chosen at sign-up, and starts the session. */
  async verify(email: string, code: string, password: string): Promise<AuthUser> {
    // The answer is { user }. We take the user out of it directly.
    const { user } = await http<{ user: AuthUser }>('/api/auth/verify', { method: 'POST', body: { email: email.trim(), code: code.trim(), password } })
    // The password is no longer needed: wipe it from memory.
    pendingPassword = ''
    return user
  },
  /** POST /api/auth/resend: emails a new sign-up code (at most one per minute; a faster request sends no email). */
  async resend(email: string): Promise<void> {
    await http('/api/auth/resend', { method: 'POST', body: { email: email.trim() } })
  },
  /** POST /api/auth/forgot: emails a password reset code if the account exists. The answer is the same either way. */
  async forgot(email: string): Promise<void> {
    await http('/api/auth/forgot', { method: 'POST', body: { email: email.trim() } })
  },
  /** POST /api/auth/reset: sets a new password using the reset code, and starts the session. */
  async reset(email: string, code: string, password: string): Promise<AuthUser> {
    const { user } = await http<{ user: AuthUser }>('/api/auth/reset', { method: 'POST', body: { email: email.trim(), code: code.trim(), password } })
    return user
  },
  /**
   * POST /api/auth/login: checks email and password.
   * On success the server sets the session cookie and returns the student.
   */
  async login(email: string, password: string): Promise<AuthUser> {
    const { user } = await http<{ user: AuthUser }>('/api/auth/login', { method: 'POST', body: { email: email.trim(), password } })
    return user
  },
  /**
   * POST /api/auth/logout: asks the server to end the session and clear the cookie.
   * JavaScript cannot delete an HttpOnly cookie itself, so the server has to do it.
   */
  async logout(): Promise<void> {
    await http<void>('/api/auth/logout', { method: 'POST' })
  },
  /** GET /api/auth/me: the signed-in student, or null when there is no valid session. */
  async me(): Promise<AuthUser | null> {
    try {
      const { user } = await http<{ user: AuthUser }>('/api/auth/me')
      return user
    } catch (e) {
      // 401 just means "not signed in", which is a normal answer, not an error.
      if (e instanceof HttpError && e.status === 401) return null
      // Anything else (for example the server is down) is a real error: let React Query report it.
      throw e
    }
  },
}
