/**
 * config/env.ts: reads the environment variables (from server/.env or the hosting platform) and checks them.
 *
 * Where it fits: it runs once at start-up, before anything else. index.ts calls loadConfig(), then passes the
 * resulting Config object to createApp() in app.ts, which stores it in app.locals.config so every middleware
 * and route can read it (requireAuth, auth routes, mailer, session cookies).
 *
 * Why validate: if a value is missing or wrong (no database URL, a short JWT secret) the server stops at once
 * with a clear message, instead of crashing later in the middle of a request.
 */
// zod is a validation library: we describe the expected shape once and it checks the real values against it.
import { z } from 'zod'

// The expected environment variables. Every value in process.env is a string, so z.coerce turns numbers into numbers.
const schema = z.object({
  // Which mode the server runs in. Production turns on HTTPS-only cookies and serving the built web app.
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  // TCP port the HTTP server listens on. Must be a positive whole number; 4000 by default.
  PORT: z.coerce.number().int().positive().default(4000),
  // Connection string of the MongoDB database. Required.
  MONGODB_URI: z
    .string()
    // Empty is not allowed.
    .min(1, 'MONGODB_URI is required')
    // Must look like a MongoDB URL (local mongodb:// or Atlas mongodb+srv://).
    .regex(/^mongodb(\+srv)?:\/\//, 'MONGODB_URI must start with mongodb:// or mongodb+srv://')
    // Catches the common mistake of pasting the Atlas example URL without replacing the placeholders.
    .refine((v) => !/<db_(username|password)>/.test(v), 'MONGODB_URI still contains <db_username> or <db_password>: replace them with your Atlas credentials'),
  // Secret key used to sign session tokens (JWT). At least 32 characters so it cannot be guessed by brute force.
  JWT_SECRET: z.string().min(32, 'JWT_SECRET must be at least 32 characters'),
  // How many days a login lasts before the student must sign in again. Capped at 30 days to limit the risk of a stolen cookie.
  SESSION_DAYS: z.coerce.number().positive().max(30).default(7),
  // Comma-separated list of email domains allowed to sign up (for example "smu.tn,medtech.tn"). Keeps SMUhub for SMU only.
  ALLOWED_EMAIL_DOMAINS: z.string().min(1, 'ALLOWED_EMAIL_DOMAINS is required'),
  // Address of the front end. Used for CORS and for the CSRF Origin check in app.ts.
  CLIENT_URL: z.url().default('http://localhost:5173'),
  // Max failed login attempts per IP and email per 15 minutes (slows down password guessing). Each IP also has a cap of ten times this.
  LOGIN_RATE_LIMIT: z.coerce.number().int().positive().default(10),
  // Max sign-up, resend, forgot, verify and reset requests per IP per 15 minutes (stops spam and code guessing).
  AUTH_RATE_LIMIT: z.coerce.number().int().positive().default(50),
  // Empty values in .env count as unset.
  // SMTP server used to send verification codes by email. Optional: without it, codes are printed in the console.
  SMTP_URL: z.string().trim().optional().transform((v) => v || undefined),
  // "From" address of those emails.
  MAIL_FROM: z.string().trim().optional().transform((v) => v || undefined),
  // Number of reverse proxies in front of the API (1 on Render, Railway, Fly, Nginx). 0 when the API faces the internet.
  TRUST_PROXY: z.coerce.number().int().min(0).max(5).default(0),
  // Folder with the built web app (client/dist). Defaults to ../client/dist in production.
  CLIENT_DIST: z.string().trim().optional().transform((v) => v || undefined),
})

/** The clean, typed configuration the rest of the server uses (camelCase names, values already converted). */
export type Config = {
  /** Running mode: development, production or test. */
  env: 'development' | 'production' | 'test'
  /** Port the HTTP server listens on. */
  port: number
  /** MongoDB connection string. Secret: contains the database password. */
  mongoUri: string
  /** Secret used to sign and verify session JWTs. Whoever knows it could forge sessions, so it never leaves the server. */
  jwtSecret: string
  /** Session length in milliseconds (SESSION_DAYS converted), used for the JWT expiry and the cookie maxAge. */
  sessionMs: number
  /** Lower-case email domains allowed to sign up and stay signed in, without the "@". */
  allowedDomains: string[]
  /** Front-end origin without a trailing slash, compared exactly with the Origin header. */
  clientUrl: string
  /** Max login attempts per IP per 15 minutes. */
  loginRateLimit: number
  /** Max sign-up, resend, forgot, verify and reset requests per IP per 15 minutes, per group. */
  authRateLimit: number
  /** SMTP connection string for nodemailer (smtp://user:pass@host:587). Unset: codes are logged in development. */
  smtpUrl?: string
  /** Sender of the verification mails, e.g. "SMUhub <no-reply@smu.tn>". Required with SMTP_URL. */
  mailFrom?: string
  /** Reverse proxies to trust for the client IP (rate limits, Secure cookies). 0 = none. */
  trustProxy: number
  /** Built web app to serve next to the API, from CLIENT_DIST. */
  clientDist?: string
}

/** Reads and validates the environment. Throws with a readable message when something is missing. */
export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  // safeParse does not throw: it returns success or a list of problems.
  const parsed = schema.safeParse(env)
  if (!parsed.success) {
    // List every problem on its own line, so the developer can fix them all at once.
    const lines = parsed.error.issues.map((i) => `  - ${i.path.join('.')}: ${i.message}`)
    throw new Error(`Invalid server configuration (check server/.env):\n${lines.join('\n')}`)
  }
  // e holds the validated values with the right types.
  const e = parsed.data
  // Split "smu.tn, @Medtech.tn" into ["smu.tn", "medtech.tn"]: trim spaces, lower-case, drop a leading "@", drop empty entries.
  const allowedDomains = e.ALLOWED_EMAIL_DOMAINS.split(',').map((d) => d.trim().toLowerCase().replace(/^@/, '')).filter(Boolean)
  // A list like "," would give zero domains, which would lock everyone out: refuse it.
  if (allowedDomains.length === 0) throw new Error('ALLOWED_EMAIL_DOMAINS must list at least one domain')
  // Emails need a sender address, so SMTP without MAIL_FROM is a configuration error.
  if (e.SMTP_URL && !e.MAIL_FROM) throw new Error('MAIL_FROM is required when SMTP_URL is set')
  // Build the Config object the rest of the code uses.
  return {
    env: e.NODE_ENV,
    port: e.PORT,
    mongoUri: e.MONGODB_URI,
    jwtSecret: e.JWT_SECRET,
    // days * hours * minutes * seconds * milliseconds.
    sessionMs: e.SESSION_DAYS * 24 * 60 * 60 * 1000,
    allowedDomains,
    // Remove a trailing "/" so it matches the browser's Origin header exactly (which never ends with "/").
    clientUrl: e.CLIENT_URL.replace(/\/$/, ''),
    loginRateLimit: e.LOGIN_RATE_LIMIT,
    authRateLimit: e.AUTH_RATE_LIMIT,
    smtpUrl: e.SMTP_URL,
    mailFrom: e.MAIL_FROM,
    trustProxy: e.TRUST_PROXY,
    clientDist: e.CLIENT_DIST,
  }
}
