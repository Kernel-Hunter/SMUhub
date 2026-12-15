/**
 * lib/password.ts: password rules and password hashing.
 *
 * Where it fits: the auth routes (sign-up, login, reset) call these helpers; the User model stores only the
 * resulting hash in passwordHash. We never store or log the plain password.
 *
 * Why bcrypt: it is a slow, salted hash made for passwords. "Salted" means each hash includes random data, so two
 * students with the same password get different hashes. "Slow" means that if the database leaks, guessing
 * passwords from the hashes costs an attacker a lot of time per guess.
 */
// bcryptjs is a pure JavaScript bcrypt implementation (no native compilation needed).
import bcrypt from 'bcryptjs'

// Cost factor: bcrypt repeats its work 2^12 = 4096 times. Higher is safer but slower; 12 takes a fraction of a second.
const ROUNDS = 12

// Minimum password length. Length matters more than complexity for resisting guessing.
export const PASSWORD_MIN = 10
// Maximum length, so nobody can send a huge password to make the server hash megabytes of text.
export const PASSWORD_MAX = 128

/** Sign-up and reset policy. Returns a message for the student, or null when the password is acceptable. */
export function checkPasswordPolicy(plain: string): string | null {
  if (plain.length < PASSWORD_MIN) return `Use at least ${PASSWORD_MIN} characters.`
  if (plain.length > PASSWORD_MAX) return `Use ${PASSWORD_MAX} characters at most.`
  // Only digits (like a phone number or a birth date) is easy to guess, so ask for something else in it.
  if (/^\d+$/.test(plain)) return 'Add some letters or symbols, not only digits.'
  return null
}

/** Hashes a plain password with a new random salt. The result is what we save in User.passwordHash. */
export const hashPassword = (plain: string) => bcrypt.hash(plain, ROUNDS)

/** Checks a login attempt: true if the plain password matches the stored hash. The salt is read from the hash itself. */
export const verifyPassword = (plain: string, hash: string) => bcrypt.compare(plain, hash)

// Compared against when the email is unknown, so a wrong email takes as long as a wrong password
// and response time does not reveal which accounts exist.
// Computed once when the server starts (hashSync), then reused.
const DUMMY_HASH = bcrypt.hashSync('smuhub-timing-equaliser', ROUNDS)
/** Does the same slow work as verifyPassword, for an email with no account. The result is ignored. */
export const burnPasswordCheck = (plain: string) => bcrypt.compare(plain, DUMMY_HASH)
