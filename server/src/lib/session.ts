/**
 * lib/session.ts: how a student stays signed in.
 *
 * After a successful login, the server creates a JWT (JSON Web Token): a small text that contains the user id and
 * is signed with JWT_SECRET. Only the server knows the secret, so nobody can create or change a token without it
 * being detected. The token is stored in an httpOnly cookie, so the browser sends it with every request.
 *
 * Where it fits: the auth routes call startSession and endSession; requireAuth calls readSession on every
 * protected request to find out who is calling.
 */
// jsonwebtoken creates (sign) and checks (verify) JWTs.
import jwt from 'jsonwebtoken'
// Express types: the cookie options object and the response object.
import type { CookieOptions, Response } from 'express'
// The validated configuration (secret, session length, environment).
import type { Config } from '../config/env.js'

/** Name of the session cookie in the browser. */
export const SESSION_COOKIE = 'smuhub_session'

/** Cookie settings shared by setting and clearing the cookie. They must match, or the browser would not clear it. */
function baseCookie(config: Config): CookieOptions {
  return {
    httpOnly: true, // not readable from JavaScript, so an XSS cannot steal it
    secure: config.env === 'production', // HTTPS only in production
    sameSite: 'lax', // not sent on cross-site POSTs (basic CSRF protection)
    // Sent for every path of the site, so all /api routes receive it.
    path: '/',
  }
}

/** tokenVersion: the user's current tokenVersion, so a later password reset can end this session. */
export function startSession(res: Response, config: Config, userId: string, tokenVersion = 0) {
  // The payload holds only "tv" (token version); the user id goes in the standard "sub" (subject) claim.
  // No password or personal data goes in the token: a JWT is signed, not encrypted, so anyone holding it can read it.
  const token = jwt.sign({ tv: tokenVersion }, config.jwtSecret, {
    // HMAC with SHA-256: the same secret signs and verifies.
    algorithm: 'HS256',
    subject: userId,
    // The token stops being valid after SESSION_DAYS (expiresIn is in seconds).
    expiresIn: Math.floor(config.sessionMs / 1000),
  })
  // Send the token as a cookie that lasts as long as the token itself.
  res.cookie(SESSION_COOKIE, token, { ...baseCookie(config), maxAge: config.sessionMs })
}

/** Logs the browser out by asking it to delete the session cookie. */
export function endSession(res: Response, config: Config) {
  res.clearCookie(SESSION_COOKIE, baseCookie(config))
}

/**
 * Returns the user id and token version stored in a valid token, or null if the token is missing, expired or forged.
 * Tokens without a "tv" claim (issued before it existed) count as version 0.
 */
export function readSession(token: unknown, config: Config): { userId: string; tokenVersion: number } | null {
  // No cookie, or not a string: not signed in.
  if (typeof token !== 'string' || token.length === 0) return null
  try {
    // verify checks the signature and the expiry date. Forcing algorithms to HS256 blocks the known attack where a
    // forged token claims "alg: none" or another algorithm to skip the signature check.
    const payload = jwt.verify(token, config.jwtSecret, { algorithms: ['HS256'] })
    // The payload must be an object with a user id in "sub".
    if (typeof payload !== 'object' || typeof payload.sub !== 'string') return null
    return { userId: payload.sub, tokenVersion: typeof payload.tv === 'number' ? payload.tv : 0 }
  } catch {
    // verify throws for a bad signature, an expired token or a malformed one: all mean "not signed in".
    return null
  }
}
