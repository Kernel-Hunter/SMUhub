/**
 * lib/codes.ts: the 6-digit email codes used to confirm a sign-up and to reset a password.
 *
 * Where it fits: the auth routes call issueCode() and mail the result with lib/mailer.ts, then call checkCode()
 * when the student types the code. The codes live in MongoDB in the VerificationCode collection, and the
 * daily wrong-guess counter lives in CodeBudget (both in models/VerificationCode.ts).
 *
 * Security ideas in this file:
 *   - Codes are random (crypto.randomInt), not predictable.
 *   - Only an HMAC hash of the code is stored, never the code itself, so a database leak reveals no codes.
 *   - A code expires after 15 minutes and can be guessed at most 5 times; then it is burned.
 *   - At most 15 wrong guesses per email per day across all codes, so asking for new codes does not give unlimited tries.
 *   - At most one email per minute, so nobody can flood a student's inbox.
 *   - Every limit is enforced with atomic database operations and unique indexes, so parallel requests cannot cheat it.
 */
// createHmac: keyed hash. randomInt: secure random number. timingSafeEqual: compare without leaking timing.
import { createHmac, randomInt, timingSafeEqual } from 'node:crypto'
// The two collections used here and the type of the purpose ('signup' or 'reset').
import { CodeBudget, VerificationCode, type CodePurpose } from '../models/VerificationCode.js'

// A code is valid for 15 minutes (in milliseconds).
export const CODE_TTL_MS = 15 * 60 * 1000
// Wrong guesses allowed on one code. With 1,000,000 possible codes, 5 guesses give a 0.0005% chance.
export const MAX_CODE_ATTEMPTS = 5
/** Wrong guesses allowed per email and purpose in 24 hours, across all codes. Then no new code is mailed until the day is over. */
export const MAX_DAILY_FAILURES = 15
// One day in milliseconds: the window of the daily budget.
const DAY_MS = 24 * 60 * 60 * 1000
/** At most one mail per email and purpose per minute. */
export const RESEND_INTERVAL_MS = 60 * 1000

/** A random code from 000000 to 999999. randomInt uses the operating system's secure random source, unlike Math.random. */
export const generateCode = () => randomInt(0, 1_000_000).toString().padStart(6, '0')

/** HMAC keyed with the server secret, bound to the purpose and email: a sign-up code never works for a reset. */
// Without the secret, someone who reads the database cannot test the million possible codes against the hash.
const hashCode = (secret: string, purpose: CodePurpose, email: string, code: string) =>
  createHmac('sha256', secret).update(`${purpose}:${email}:${code}`).digest('hex')

/**
 * Creates a fresh code for this email and purpose, replacing the previous one, and returns it so the caller can mail it.
 * Returns null when a code was already mailed less than a minute ago (that one stays valid).
 */
export async function issueCode(secret: string, email: string, purpose: CodePurpose): Promise<string | null> {
  if (await budgetSpent(email, purpose)) return null // no more codes to guess at until the day is over
  const now = new Date()
  const code = generateCode()
  try {
    // Matches only a code that may be replaced. A recent one is left alone, so the upsert collides with the
    // unique { email, purpose } index and fails: the throttle holds even under parallel requests.
    // "upsert" means: update the matching document, or insert a new one if none matches.
    await VerificationCode.findOneAndUpdate(
      // Filter: same email and purpose, and the old code was sent over a minute ago or has already expired.
      { email, purpose, $or: [{ sentAt: { $lte: new Date(now.getTime() - RESEND_INTERVAL_MS) } }, { expiresAt: { $lte: now } }] },
      // New values: the hashed code, a fresh 15-minute expiry, zero attempts, and the send time.
      { $set: { codeHash: hashCode(secret, purpose, email, code), expiresAt: new Date(now.getTime() + CODE_TTL_MS), attempts: 0, sentAt: now } },
      { upsert: true },
    )
  } catch (err) {
    // 11000 is MongoDB's "duplicate key" error: a recent code exists, so we do not send another one yet.
    if ((err as { code?: number }).code === 11000) return null
    throw err
  }
  // The plain code goes back to the caller only to be mailed; it is never stored.
  return code
}

/** Result of checkCode (see the list above checkCode). */
export type CodeCheck = 'ok' | 'invalid' | 'locked' | 'blocked'

/** True when this email and purpose used up its wrong guesses for the last 24 hours. */
async function budgetSpent(email: string, purpose: CodePurpose) {
  const b = await CodeBudget.findOne({ email, purpose })
  // Spent only if the counter reached the limit and its 24-hour window has not ended yet.
  return !!b && b.failures >= MAX_DAILY_FAILURES && Date.now() - b.since.getTime() < DAY_MS
}

/** Counts one wrong guess. A row older than 24 hours that the TTL sweep has not removed yet starts a new window. */
async function spendBudget(email: string, purpose: CodePurpose) {
  const now = new Date()
  // Remove an expired window ourselves (MongoDB's TTL cleanup only runs about once a minute).
  await CodeBudget.deleteOne({ email, purpose, since: { $lte: new Date(now.getTime() - DAY_MS) } })
  try {
    // Atomic +1 ($inc). If no row exists, upsert creates it and $setOnInsert sets the window start to now.
    await CodeBudget.updateOne({ email, purpose }, { $inc: { failures: 1 }, $setOnInsert: { since: now } }, { upsert: true })
  } catch (err) {
    // Two first guesses at once: the other insert won, count on it.
    // (The unique { email, purpose } index made our insert fail with 11000; any other error is real.)
    if ((err as { code?: number }).code !== 11000) throw err
    await CodeBudget.updateOne({ email, purpose }, { $inc: { failures: 1 } })
  }
}

/**
 * Checks a code and consumes it on success (single use).
 *   ok      -> the code matched and is now deleted
 *   invalid -> no code, expired, or wrong (the wrong guess is counted)
 *   locked  -> MAX_CODE_ATTEMPTS wrong guesses: the code is burned, even the right one is refused
 *   blocked -> MAX_DAILY_FAILURES wrong guesses in 24 hours for this email: every code is refused until the day is over
 */
export async function checkCode(secret: string, email: string, purpose: CodePurpose, code: string): Promise<CodeCheck> {
  // Daily budget used up: refuse without even looking at the code.
  if (await budgetSpent(email, purpose)) return 'blocked'
  // Claim one attempt atomically BEFORE comparing: parallel guesses each take their own slot, so no more than
  // MAX_CODE_ATTEMPTS comparisons can ever happen for one code (a read-then-increment let a burst through).
  const doc = await VerificationCode.findOneAndUpdate(
    // Only a code that is not expired and still has attempts left.
    { email, purpose, expiresAt: { $gt: new Date() }, attempts: { $lt: MAX_CODE_ATTEMPTS } },
    { $inc: { attempts: 1 } },
    // Return the document after the increment, so doc.attempts includes this attempt.
    { returnDocument: 'after' },
  )
  // No usable code: find out whether it is because the code is burned (locked) or simply missing or expired.
  if (!doc) {
    const burned = await VerificationCode.exists({ email, purpose, expiresAt: { $gt: new Date() }, attempts: { $gte: MAX_CODE_ATTEMPTS } })
    return burned ? 'locked' : 'invalid'
  }

  // Hash what the student typed the same way, then compare the two hashes as bytes.
  const expected = Buffer.from(doc.codeHash, 'hex')
  const given = Buffer.from(hashCode(secret, purpose, email, code), 'hex')
  // timingSafeEqual takes the same time whether the first byte or the last byte differs, so response time leaks nothing.
  // It throws if the lengths differ, hence the length check first.
  if (expected.length === given.length && timingSafeEqual(expected, given)) {
    // Atomic: two parallel requests with the right code cannot both succeed.
    const used = await VerificationCode.findOneAndDelete({ _id: doc._id, codeHash: doc.codeHash })
    // A correct code clears the daily wrong-guess counter.
    if (used) await CodeBudget.deleteOne({ email, purpose })
    return used ? 'ok' : 'invalid'
  }
  // Wrong code: count it in the daily budget too.
  await spendBudget(email, purpose)
  // If that was the last allowed attempt, the code is now burned.
  return doc.attempts >= MAX_CODE_ATTEMPTS ? 'locked' : 'invalid'
}
