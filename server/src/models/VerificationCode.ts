/**
 * models/VerificationCode.ts: storage for the 6-digit email codes and for the daily wrong-guess counter.
 *   VerificationCode (collection "verificationcodes"): the current code of one email for one purpose.
 *   CodeBudget       (collection "codebudgets"): how many wrong guesses that email made in the last 24 hours.
 *
 * Where it fits: only lib/codes.ts reads and writes these, called by routes/auth.ts during sign-up and password
 * reset. The unique indexes are what make the "one code at a time" and "one mail per minute" rules hold under
 * parallel requests, and the TTL indexes make MongoDB delete old rows by itself.
 */
import { Schema, model } from 'mongoose'

// What a code is for. A sign-up code can never be used to reset a password (the purpose is part of the hash too).
export const CODE_PURPOSES = ['signup', 'reset'] as const
// TypeScript type: 'signup' | 'reset'.
export type CodePurpose = (typeof CODE_PURPOSES)[number]

/**
 * One-time 6-digit code mailed to a student, for sign-up verification or password reset.
 * The code itself is never stored, only an HMAC of it (lib/codes.ts). One active code per email and purpose:
 * a new code replaces the old one. MongoDB deletes expired codes through the TTL index, but its sweep runs about
 * once a minute, so the routes also check expiresAt themselves.
 */
const verificationCodeSchema = new Schema(
  {
    // The address the code was sent to, normalised like User.email.
    email: { type: String, required: true, lowercase: true, trim: true, maxlength: 254 },
    // 'signup' or 'reset'.
    purpose: { type: String, enum: CODE_PURPOSES, required: true },
    // HMAC-SHA256 of the code in hex. Useless to an attacker without the server secret.
    codeHash: { type: String, required: true },
    // The code stops working at this time (15 minutes after sending).
    expiresAt: { type: Date, required: true },
    // Guesses already made on this code. At MAX_CODE_ATTEMPTS (5) the code is burned.
    attempts: { type: Number, default: 0, min: 0 },
    // When the last mail went out, for the one-mail-per-minute throttle.
    sentAt: { type: Date, required: true },
  },
  { versionKey: false },
)

// Unique pair: at most one code per email and purpose. lib/codes.ts relies on this index to refuse a second mail within a minute.
verificationCodeSchema.index({ email: 1, purpose: 1 }, { unique: true })
// TTL with 0 seconds: MongoDB deletes the row as soon as expiresAt is in the past.
verificationCodeSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 })

export const VerificationCode = model('VerificationCode', verificationCodeSchema)

/**
 * Wrong guesses per email and purpose over 24 hours, across every code. Each code allows 5 guesses, but a new code
 * can be asked for every minute, so without this budget someone could keep guessing all day (lib/codes.ts).
 * The TTL index deletes the row 24 hours after the first wrong guess.
 */
const codeBudgetSchema = new Schema(
  {
    // Same email and purpose as the codes.
    email: { type: String, required: true, lowercase: true, trim: true, maxlength: 254 },
    purpose: { type: String, enum: CODE_PURPOSES, required: true },
    // Wrong guesses so far in this window (increased atomically with $inc).
    failures: { type: Number, default: 0, min: 0 },
    // Start of the 24-hour window (time of the first wrong guess).
    since: { type: Date, required: true },
  },
  { versionKey: false },
)

// Unique pair: one counter per email and purpose, so parallel wrong guesses all add to the same row.
codeBudgetSchema.index({ email: 1, purpose: 1 }, { unique: true })
// TTL: MongoDB deletes the counter 24 hours after `since`, which resets the budget.
codeBudgetSchema.index({ since: 1 }, { expireAfterSeconds: 24 * 60 * 60 })

export const CodeBudget = model('CodeBudget', codeBudgetSchema)
