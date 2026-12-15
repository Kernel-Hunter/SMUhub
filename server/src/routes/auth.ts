/**
 * Authentication API: sign-up, email confirmation, sign-in, sign-out and password reset.
 *
 * URL prefix: /api/auth (mounted in app.ts WITHOUT requireAuth, because a visitor who is not signed in must be able to
 * reach these routes). Called by the React client in client/src/api/auth.ts (register, verify, resend, forgot, reset,
 * login, logout, me); client/src/api/client.ts reads the full profile from /api/me instead.
 *
 * How a session works: after a successful sign-in the server puts a signed JWT in an httpOnly cookie (lib/session.ts).
 * The browser sends that cookie with every request and requireAuth (middleware/requireAuth.ts) checks it.
 *
 * Main rules enforced here:
 * - Only SMU email addresses (the allowed domains in the config) can sign up or sign in, and no "+tag" aliases.
 * - A new account must confirm its email with a 6-digit code before it can sign in.
 * - Passwords are hashed with bcrypt (lib/password.ts); the plain password is never stored.
 * - Failed sign-ins, code guesses and mail-sending routes are rate limited, so nobody can guess passwords or codes
 *   by brute force, or use SMUhub to spam an inbox.
 * - Answers never reveal whether an email already has an account (same answer and same timing in every case).
 * - A password reset ends every other open session (tokenVersion + 1).
 */
// Express router: a mini app that holds the /api/auth routes.
import { Router } from 'express'
// express-rate-limit counts requests per key and answers 429 once a limit is reached. ipKeyGenerator turns the
// client IP into a key (it groups IPv6 addresses by network, so one machine cannot dodge the limit by changing address).
import { ipKeyGenerator, rateLimit } from 'express-rate-limit'
// zod checks the shape of the request body (types, lengths, formats) before we use it.
import { isValidObjectId } from 'mongoose'
import { z } from 'zod'
// Config: the settings read from environment variables (config/env.ts), e.g. rate limits and allowed domains.
import type { Config } from '../config/env.js'
// HttpError: an error with an HTTP status and a code. Express 5 passes any thrown error to errorHandler (lib/errors.ts),
// which sends it to the client as { error: { code, message } }.
import { HttpError } from '../lib/errors.js'
// Email helpers: shape check, allowed SMU domain check, and normalisation (trim + lower case).
import { isAllowedDomain, isEmail, normalizeEmail } from '../lib/email.js'
// 6-digit verification codes: issueCode creates and stores one (hashed), checkCode checks a guess and consumes it.
import { checkCode, issueCode } from '../lib/codes.js'
// Sends the code emails (sign-up confirmation and password reset).
import { createMailer } from '../lib/mailer.js'
// Password helpers: max length, policy check, bcrypt hash and compare, and a fake compare used to equalise timing.
import { PASSWORD_MAX, burnPasswordCheck, checkPasswordPolicy, hashPassword, verifyPassword } from '../lib/password.js'
// startSession sets the signed session cookie; endSession clears it.
import { SESSION_COOKIE, endSession, readSession, startSession } from '../lib/session.js'
// requireAuth: only lets the request through when the session cookie is valid; sets req.user.
import { requireAuth } from '../middleware/requireAuth.js'
// User model (MongoDB collection) and toPublicUser, the only user shape this file sends back (never the password hash).
import { User, toPublicUser } from '../models/User.js'
// The two purposes a code can have: 'signup' or 'reset'. A code made for one never works for the other.
import type { CodePurpose } from '../models/VerificationCode.js'

// Body of POST /api/auth/login.
// - email: any non-empty text up to 254 characters (the longest legal email). The real format check comes later.
// - password: 1 to 128 characters. The max stops someone sending a huge string to make bcrypt work for nothing.
const loginBody = z.object({
  email: z.string().trim().min(1).max(254),
  password: z.string().min(1).max(128),
})

// One message for "unknown email" and "wrong password", so an attacker cannot learn which emails have an account.
const BAD_CREDENTIALS = 'Wrong email or password.'

// Reusable field rules for the sign-up and reset bodies below.
// email: trimmed, 1 to 254 characters.
const emailField = z.string().trim().min(1).max(254)
// First and last name: trimmed, 1 to 50 characters (same max as the User model).
const nameField = z.string().trim().min(1).max(50)
// Any string up to the max here: the policy (checkPasswordPolicy) gives the precise message.
const newPasswordField = z.string().max(PASSWORD_MAX * 2)
// A verification code: exactly 6 digits, nothing else.
const codeField = z.string().trim().regex(/^\d{6}$/)

// Body of POST /api/auth/register.
// - email: must be an SMU address (checked by smuEmail below).
// - password: the new password; the length and content rules come from checkPasswordPolicy.
// - firstName and lastName: required, shown to other students.
// - major: optional, at most 60 characters.
// - year: optional study year from 1 to 6. z.coerce turns "2" into 2, in case it arrives as text.
const registerBody = z.object({
  email: emailField,
  password: newPasswordField,
  firstName: nameField,
  lastName: nameField,
  major: z.string().trim().max(60).optional(),
  year: z.coerce.number().int().min(1).max(6).optional(),
})
// Body of POST /api/auth/resend and /forgot: just the email.
const emailBody = z.object({ email: emailField })
// Body of POST /api/auth/verify: email, the mailed code, and the password the student chose at sign-up.
const verifyBody = z.object({ email: emailField, code: codeField, password: z.string().min(1).max(PASSWORD_MAX) })
// Body of POST /api/auth/reset: email, the mailed code, and the new password.
const resetBody = z.object({ email: emailField, code: codeField, password: newPasswordField })

// The answer of register, resend and forgot. Always the same, so it reveals nothing about existing accounts.
// 202 Accepted means "we took your request; check your inbox".
const PENDING = { pending: true }

// Builds the /api/auth router. It takes the config because it needs the secrets, limits and allowed domains.
export function authRouter(config: Config) {
  const router = Router()

  // Failed sign-ins only. Per IP and email: LOGIN_RATE_LIMIT failures per 15 minutes (10 by default), so one student
  // typing a wrong password behind the campus network does not lock out everyone sharing that IP. Per IP alone, a
  // ceiling ten times higher still stops one machine from trying many accounts.
  // Sends the 429 "Too Many Requests" answer in the same JSON error shape as every other error.
  const tooManyLogins = (_req: unknown, res: { status(n: number): { json(b: unknown): void } }) => {
    res.status(429).json({ error: { code: 'rate_limited', message: 'Too many sign-in attempts. Try again in 15 minutes.' } })
  }
  // Rate-limit key for sign-ins: the client IP plus the normalised email it tries, e.g. "1.2.3.4|ali@smu.tn".
  const loginKey = (req: { ip?: string; body?: { email?: unknown } }) =>
    `${ipKeyGenerator(req.ip ?? '')}|${typeof req.body?.email === 'string' ? normalizeEmail(req.body.email).slice(0, 254) : ''}`
  // Limit 1: per IP and email. skipSuccessfulRequests means only failed sign-ins count.
  // 'draft-8' sends standard RateLimit headers so the client can see how many tries are left.
  const loginPerAccount = rateLimit({
    windowMs: 15 * 60 * 1000, limit: config.loginRateLimit, skipSuccessfulRequests: true, keyGenerator: loginKey,
    standardHeaders: 'draft-8', legacyHeaders: false, handler: tooManyLogins,
  })
  // Limit 2: per IP only (the default key), ten times higher. Stops one machine from trying many different accounts.
  const loginPerIp = rateLimit({
    windowMs: 15 * 60 * 1000, limit: config.loginRateLimit * 10, skipSuccessfulRequests: true,
    standardHeaders: false, legacyHeaders: false, handler: tooManyLogins,
  })

  // Sign-up and password reset (US-01). Mail-sending routes count every request; code checks count failures only.
  // The mail sender, built once from the config. mailer.available is false when no mail server is set up.
  const mailer = createMailer(config)
  // Builds a limiter: config.authRateLimit requests per IP per 15 minutes. Like the login limiters, the counts
  // live in this server's memory (express-rate-limit's default store) and start again from zero after a restart.
  const authLimiter = (skipSuccessfulRequests: boolean) => rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: config.authRateLimit,
    skipSuccessfulRequests,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    handler: (_req, res) => {
      res.status(429).json({ error: { code: 'rate_limited', message: 'Too many requests. Try again in 15 minutes.' } })
    },
  })
  // mailLimiter counts every request, because each one may send an email (we must not let anyone spam an inbox).
  const mailLimiter = authLimiter(false)
  // codeLimiter counts only failed requests, so a student who types the right code is never slowed down.
  const codeLimiter = authLimiter(true)

  // smuEmail throws an HttpError (Express 5 sends it as the error answer) instead of returning a value when the email is bad.
  /** Normalised SMU email, or a 400/403 like login. */
  const smuEmail = (raw: string) => {
    // Trim and lower case, so "Ali@SMU.tn " and "ali@smu.tn" are the same account.
    const email = normalizeEmail(raw)
    // 400 Bad Request when it does not look like an email at all.
    if (!isEmail(email)) throw new HttpError(400, 'invalid_email', 'Enter a valid email address.')
    // 403 Forbidden when the domain is not one of the SMU domains in the config (exact match only).
    if (!isAllowedDomain(email, config.allowedDomains)) {
      throw new HttpError(403, 'domain_not_allowed', `SMUhub is only for SMU students. Use your SMU address (${config.allowedDomains.map((d) => '@' + d).join(', ')}).`)
    }
    // name+anything@smu.tn reaches the same inbox on most mail servers: one student could open many accounts and
    // vote for themselves. Only the plain address can sign up.
    if (email.split('@')[0].includes('+')) throw new HttpError(400, 'invalid_email', 'Use your plain SMU address, without a + tag.')
    return email
  }
  // 503 Service Unavailable when no mail server is configured: sign-up and reset are impossible without email.
  const requireMailer = () => {
    if (!mailer.available) throw new HttpError(503, 'mail_unavailable', 'Email sending is not set up yet. Try again later.')
  }
  // 400 with the policy message (too short, too long, only digits) when the new password is too weak.
  const weakPassword = (password: string) => {
    const problem = checkPasswordPolicy(password)
    if (problem) throw new HttpError(400, 'weak_password', problem)
  }
  /** Mails a fresh code unless one went out less than a minute ago. Sent after the response, so timing reveals nothing. */
  const sendCode = async (email: string, purpose: CodePurpose) => {
    // issueCode returns null when a code was mailed less than a minute ago or the daily guess budget is spent.
    const code = await issueCode(config.jwtSecret, email, purpose)
    // Nothing to send: the earlier code stays valid. The caller answers 202 anyway.
    if (!code) return
    // Not awaited: the mail is sent in the background and a failure is only logged, so a slow or broken mail server
    // does not slow the answer down or reveal anything.
    mailer.sendCode(email, purpose, code).catch((err) => console.error(`[mail] could not send the ${purpose} code to ${email}:`, err))
  }
  // Turns a failed code check into the right error: 'blocked' (too many wrong codes today), 'locked' (this code
  // had too many wrong guesses and is burned) or 'invalid' (wrong or expired).
  const codeError = (result: 'invalid' | 'locked' | 'blocked') =>
    result === 'blocked'
      ? new HttpError(429, 'too_many_attempts', 'Too many wrong codes for this email today. Try again tomorrow.')
      : result === 'locked'
        ? new HttpError(429, 'too_many_attempts', 'Too many wrong codes. Ask for a new code.')
        : new HttpError(400, 'invalid_code', 'Wrong or expired code.')

  // POST /api/auth/register { email, password, firstName, lastName, major?, year? } -> 202 { pending: true }.
  // Anyone may call it (no sign-in needed). Creates an unconfirmed account and mails a sign-up code.
  // 202 { pending } in every case: a verified account with this email gets no mail and is left untouched,
  // so the answer never tells whether the address is already registered.
  router.post('/register', mailLimiter, async (req, res) => {
    // safeParse checks the body against the schema without throwing; parsed.success tells us if it matched.
    const parsed = registerBody.safeParse(req.body)
    if (!parsed.success) throw new HttpError(400, 'invalid_input', 'Email, password, first name and last name are required (50 characters max).')
    const { password, firstName, lastName, major, year } = parsed.data
    // Checks the email is a valid, plain SMU address (throws 400 or 403 otherwise).
    const email = smuEmail(parsed.data.email)
    // Rejects a weak password before doing any work.
    weakPassword(password)
    // No mail server means no code could be sent, so stop here with 503.
    requireMailer()

    const passwordHash = await hashPassword(password) // on every path, so timing does not reveal existing accounts
    // Look for an account that already uses this email.
    const existing = await User.findOne({ email })
    // Already a confirmed account: do not touch it and do not mail anything, but give the same answer as a new sign-up.
    if (existing && existing.emailVerified !== false) {
      res.status(202).json(PENDING)
      return
    }
    // The fields to save. The `...(cond && { key })` trick only adds major and year when they were sent.
    const fields = { passwordHash, firstName, lastName, ...(major !== undefined && { major }), ...(year !== undefined && { year }) }
    // An unconfirmed account already exists (someone signed up but never confirmed): overwrite it with the new details.
    if (existing) {
      existing.set(fields)
      await existing.save()
    } else {
      // Otherwise create a new account, marked as not confirmed yet.
      try {
        await User.create({ email, emailVerified: false, ...fields })
      } catch (err) {
        // Two sign-ups for the same email at once: the other one won, answer the same way.
        // 11000 is MongoDB's "duplicate key" error: the unique index on email refused the second insert.
        if ((err as { code?: number }).code !== 11000) throw err
        res.status(202).json(PENDING)
        return
      }
    }
    // Mail the sign-up code, then answer 202.
    await sendCode(email, 'signup')
    res.status(202).json(PENDING)
  })

  // POST /api/auth/verify { email, code, password } -> { user }. Anyone may call it.
  // Confirms the email with the mailed code and signs the student in. codeLimiter counts the failed attempts.
  router.post('/verify', codeLimiter, async (req, res) => {
    const parsed = verifyBody.safeParse(req.body)
    // Any malformed body gets the same vague "wrong code" answer.
    if (!parsed.success) throw new HttpError(400, 'invalid_code', 'Wrong or expired code.')
    const email = smuEmail(parsed.data.email)

    // The code alone is not enough: re-registering an unconfirmed email replaces its password, so whoever confirms
    // must also know the password that is on the account now. Otherwise a stranger could re-register, wait for the
    // owner to type the mailed code, and keep an account carrying the stranger's password.
    // Find the unconfirmed account and also load its password hash (hidden by default in the User schema).
    const pending = await User.findOne({ email, emailVerified: false }).select('+passwordHash')
    // No such account: still run a bcrypt compare (burnPasswordCheck) so this answer takes as long as a real one.
    if (!pending) {
      await burnPasswordCheck(parsed.data.password)
      throw new HttpError(400, 'invalid_code', 'Wrong code or password.')
    }
    // Wrong password: same error message as a wrong code, so the attacker cannot tell which one was wrong.
    if (!(await verifyPassword(parsed.data.password, pending.passwordHash))) throw new HttpError(400, 'invalid_code', 'Wrong code or password.')
    // Check the code. checkCode also counts wrong guesses and deletes the code once it is used (single use).
    const result = await checkCode(config.jwtSecret, email, 'signup', parsed.data.code)
    if (result !== 'ok') throw codeError(result)
    // Mark the account as confirmed. The filter also requires the same password hash we just checked, so if someone
    // re-registered in the meantime (new hash), this update matches nothing and fails safely.
    const user = await User.findOneAndUpdate({ _id: pending._id, passwordHash: pending.passwordHash }, { $set: { emailVerified: true } }, { returnDocument: 'after' })
    if (!user) throw new HttpError(400, 'invalid_code', 'Wrong code or password.')

    // Signed in: set the session cookie with the account id and its current tokenVersion.
    startSession(res, config, user._id.toString(), user.tokenVersion ?? 0)
    // Answer with the public user (no password hash).
    res.json({ user: toPublicUser(user) })
  })

  // POST /api/auth/resend { email } -> 202 { pending: true }. Anyone may call it. mailLimiter counts every request.
  // Always 202. Mails a new sign-up code only to an account still waiting for verification.
  router.post('/resend', mailLimiter, async (req, res) => {
    const parsed = emailBody.safeParse(req.body)
    if (!parsed.success) throw new HttpError(400, 'invalid_email', 'Enter a valid email address.')
    const email = smuEmail(parsed.data.email)
    requireMailer()

    // Only an account still waiting for confirmation gets a new code. Unknown or confirmed emails get nothing, same answer.
    const user = await User.findOne({ email })
    if (user && user.emailVerified === false) await sendCode(email, 'signup')
    res.status(202).json(PENDING)
  })

  // POST /api/auth/forgot { email } -> 202 { pending: true }. Anyone may call it. Starts a password reset.
  // Always 202, whether or not the account exists. Only verified accounts get a reset code.
  router.post('/forgot', mailLimiter, async (req, res) => {
    const parsed = emailBody.safeParse(req.body)
    if (!parsed.success) throw new HttpError(400, 'invalid_email', 'Enter a valid email address.')
    const email = smuEmail(parsed.data.email)
    requireMailer()

    // Unconfirmed accounts get no reset code: they must finish sign-up first.
    const user = await User.findOne({ email })
    if (user && user.emailVerified !== false) await sendCode(email, 'reset')
    res.status(202).json(PENDING)
  })

  // POST /api/auth/reset { email, code, password } -> { user }. Anyone holding a valid reset code may call it.
  // Sets the new password, ends every other session (tokenVersion + 1) and signs the student in.
  router.post('/reset', codeLimiter, async (req, res) => {
    const parsed = resetBody.safeParse(req.body)
    if (!parsed.success) throw new HttpError(400, 'invalid_input', 'Email, code and new password are required.')
    const email = smuEmail(parsed.data.email)
    weakPassword(parsed.data.password) // before the code check, so a weak password does not use up the code

    // The reset code must be right (wrong guesses are counted and limited by checkCode and codeLimiter).
    const result = await checkCode(config.jwtSecret, email, 'reset', parsed.data.code)
    if (result !== 'ok') throw codeError(result)
    // Hash the new password with bcrypt before saving it.
    const passwordHash = await hashPassword(parsed.data.password)
    // Save the new hash and add 1 to tokenVersion. requireAuth compares tokenVersion with the one inside each session
    // cookie, so every session opened before the reset (for example on a stolen laptop) stops working at once.
    const user = await User.findOneAndUpdate({ email }, { $set: { passwordHash }, $inc: { tokenVersion: 1 } }, { returnDocument: 'after' })
    if (!user) throw new HttpError(400, 'invalid_code', 'Wrong or expired code.')

    // Sign the student in on this device with the new tokenVersion.
    startSession(res, config, user._id.toString(), user.tokenVersion ?? 0)
    res.json({ user: toPublicUser(user) })
  })

  // POST /api/auth/login { email, password } -> { user }. Anyone may call it.
  // Both rate limiters run first: loginPerIp, then loginPerAccount. Only failed sign-ins are counted.
  router.post('/login', loginPerIp, loginPerAccount, async (req, res) => {
    const parsed = loginBody.safeParse(req.body)
    if (!parsed.success) throw new HttpError(400, 'invalid_input', 'Email and password are required.')
    // Normalise the email (trim + lower case) the same way it was saved.
    const email = normalizeEmail(parsed.data.email)
    const { password } = parsed.data

    // Same email checks as sign-up: valid shape (400) and an SMU domain (403).
    if (!isEmail(email)) throw new HttpError(400, 'invalid_email', 'Enter a valid email address.')
    if (!isAllowedDomain(email, config.allowedDomains)) {
      throw new HttpError(403, 'domain_not_allowed', `SMUhub is only for SMU students. Use your SMU address (${config.allowedDomains.map((d) => '@' + d).join(', ')}).`)
    }

    // Load the account with its password hash (hidden by default).
    const user = await User.findOne({ email }).select('+passwordHash')
    // Unknown email: still spend the time of a bcrypt compare, then give the same error as a wrong password.
    // This way neither the message nor the response time tells an attacker that the email has no account.
    if (!user) {
      await burnPasswordCheck(password)
      throw new HttpError(401, 'invalid_credentials', BAD_CREDENTIALS)
    }
    // bcrypt compares the typed password with the stored hash. Wrong password -> 401 Unauthorized.
    if (!(await verifyPassword(password, user.passwordHash))) throw new HttpError(401, 'invalid_credentials', BAD_CREDENTIALS)
    // Only after the password check, so this answer does not reveal which emails have an account.
    if (user.emailVerified === false) throw new HttpError(403, 'email_not_verified', 'Confirm your email address with the code we sent you, then sign in.')

    // Correct password and confirmed email: set the session cookie and return the public user.
    startSession(res, config, user._id.toString(), user.tokenVersion ?? 0)
    res.json({ user: toPublicUser(user) })
  })

  // POST /api/auth/logout -> 204 No Content. Ends the session on the server and clears the cookie.
  // No requireAuth: logging out must always work, even with an expired cookie.
  router.post('/logout', async (req, res) => {
    // If the cookie holds a valid session, add 1 to the student's tokenVersion. requireAuth then refuses every
    // token signed with the old version, so a copied cookie stops working too. This signs the student out on
    // every device, the same way a password reset does.
    const session = readSession(req.cookies?.[SESSION_COOKIE], config)
    if (session && isValidObjectId(session.userId)) {
      try {
        await User.updateOne({ _id: session.userId }, { $inc: { tokenVersion: 1 } })
      } catch (err) {
        // The cookie is still cleared below, so this device is signed out either way. Log it so the failure is visible.
        console.error('logout: could not revoke the session', err)
      }
    }
    // Remove the cookie from this browser.
    endSession(res, config)
    res.status(204).end()
  })

  // GET /api/auth/me -> { user }. Signed-in students only (requireAuth answers 401 otherwise).
  // The client calls it on start-up and when the tab regains focus, to know if the session is still valid.
  router.get('/me', requireAuth, (req, res) => {
    // req.user was set by requireAuth; the `!` tells TypeScript it is never undefined here.
    res.json({ user: toPublicUser(req.user!) })
  })

  return router
}
