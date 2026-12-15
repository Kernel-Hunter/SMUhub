/**
 * Account calls: sign up, verify the email code, log in, log out, reset the password, and "who am I".
 * Also the quick client-side checks for the email and password fields.
 *
 * Where it fits: main.tsx -> providers (AuthContext) -> App routes -> pages (Login, Signup, Verify, Forgot)
 * -> api/auth.ts (this file) -> http.ts -> server/src/routes/auth.ts. The session itself is an HttpOnly
 * cookie set by the server; JavaScript never sees or stores a token.
 * Used by auth/AuthContext.tsx and the four sign-in pages.
 */
// http sends the request; HttpError lets us read the status code of a failed request.
import { HttpError, http } from './http'

/** Student as returned by the server (server/src/models/User.ts, toPublicUser). */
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
  /** When the account was created, as an ISO date string. */
  createdAt: string
}

/** Mirrors ALLOWED_EMAIL_DOMAINS on the server. Client-side check is for quick feedback only; the server decides. */
// Read from the .env file, with the three SMU schools as the default. Each entry is trimmed, lowercased and
// stripped of a leading "@", and empty entries are dropped, so "@SMU.tn, msb.tn," still works.
export const ALLOWED_DOMAINS = (import.meta.env.VITE_ALLOWED_EMAIL_DOMAINS ?? 'smu.tn,medtech.tn,msb.tn')
  .split(',').map((d) => d.trim().toLowerCase().replace(/^@/, '')).filter(Boolean)

/** Simple email shape: something, "@", something, ".", something, with no spaces. Not a full RFC check on purpose. */
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

/** Returns an error message, or null when the email looks like an SMU address. */
export function checkSmuEmail(raw: string): string | null {
  // Compare in lowercase without spaces, the same way the server stores emails.
  const email = raw.trim().toLowerCase()
  // Each check returns the first problem found, in the order the student should fix them.
  if (!email) return 'Enter your email address.'
  if (!EMAIL_RE.test(email)) return 'Enter a valid email address.'
  // The part after "@". The "!" is safe because the regex above guarantees an "@".
  const domain = email.split('@').pop()!
  if (!ALLOWED_DOMAINS.includes(domain)) return `Use your SMU address (${ALLOWED_DOMAINS.map((d) => '@' + d).join(', ')}).`
  // "name+1@smu.tn" goes to the same inbox as "name@smu.tn". Refusing "+" stops one student making many accounts.
  if (email.split('@')[0].includes('+')) return 'Use your plain SMU address, without a + tag.'
  return null
}

/** Mirrors the server password policy (server/src/lib/password.ts). Returns an error message, or null when acceptable. */
export function checkNewPassword(p: string): string | null {
  // Length matters most for password strength, so 10 characters is the minimum.
  if (p.length < 10) return 'Use at least 10 characters.'
  // An upper limit stops someone sending a huge string to slow down the server's password hashing.
  if (p.length > 128) return 'Use 128 characters at most.'
  // Digits only (like a phone number or birthday) are easy to guess.
  if (/^\d+$/.test(p)) return 'Add some letters or symbols, not only digits.'
  return null
}

/** What the sign-up form sends. Major and year are optional and can be filled in later in Settings. */
export type SignupInput = { email: string; password: string; firstName: string; lastName: string; major?: string; year?: number }

/**
 * The password typed on the sign-up or login page, kept in memory only (never in history state, storage or the URL)
 * so the code screen can send it along without asking again. Lost on refresh; the code screen then asks for it.
 */
let pendingPassword = ''
/** Saves the password in the variable above (called by Login and Signup before going to /verify). */
export const rememberPendingPassword = (p: string) => { pendingPassword = p }
/** Reads it back (called by the Verify page). */
export const readPendingPassword = () => pendingPassword

/** One function per auth endpoint. Each trims the email so a stray space never causes "account not found". */
export const authApi = {
  /** Creates the account (or refreshes an unverified one) and mails a 6-digit code. Never says whether the email is taken. */
  async register(input: SignupInput): Promise<void> {
    await http('/api/auth/register', { method: 'POST', body: { ...input, email: input.email.trim() } })
  },
  /** Confirms the email with the code and the password chosen at sign-up, and starts the session. */
  async verify(email: string, code: string, password: string): Promise<AuthUser> {
    const { user } = await http<{ user: AuthUser }>('/api/auth/verify', { method: 'POST', body: { email: email.trim(), code: code.trim(), password } })
    // The password is no longer needed: wipe it from memory.
    pendingPassword = ''
    return user
  },
  /** Mails a new sign-up code (at most one per minute; the server stays silent otherwise). */
  async resend(email: string): Promise<void> {
    await http('/api/auth/resend', { method: 'POST', body: { email: email.trim() } })
  },
  /** Mails a password reset code if the account exists. Same answer either way. */
  async forgot(email: string): Promise<void> {
    await http('/api/auth/forgot', { method: 'POST', body: { email: email.trim() } })
  },
  /** Sets a new password with the reset code and starts the session. */
  async reset(email: string, code: string, password: string): Promise<AuthUser> {
    const { user } = await http<{ user: AuthUser }>('/api/auth/reset', { method: 'POST', body: { email: email.trim(), code: code.trim(), password } })
    return user
  },
  /** Checks email and password. On success the server sets the session cookie and returns the student. */
  async login(email: string, password: string): Promise<AuthUser> {
    const { user } = await http<{ user: AuthUser }>('/api/auth/login', { method: 'POST', body: { email: email.trim(), password } })
    return user
  },
  /** Asks the server to end the session and clear the cookie (JavaScript cannot delete an HttpOnly cookie itself). */
  async logout(): Promise<void> {
    await http<void>('/api/auth/logout', { method: 'POST' })
  },
  /** The signed-in student, or null when there is no valid session. */
  async me(): Promise<AuthUser | null> {
    try {
      const { user } = await http<{ user: AuthUser }>('/api/auth/me')
      return user
    } catch (e) {
      // 401 just means "not signed in", which is a normal answer, not an error.
      if (e instanceof HttpError && e.status === 401) return null
      // Anything else (server down) is a real error: let React Query report it.
      throw e
    }
  },
}
