/**
 * middleware/requireAuth.ts: the gate in front of every protected API route.
 *
 * Where it fits: request -> app.ts middleware -> requireAuth -> route. app.ts puts it before every router except
 * /api/auth and /api/health. It reads the session cookie, checks the JWT (lib/session.ts), loads the student from
 * MongoDB and stores them in req.user, so the routes know who is calling without trusting anything the client says.
 */
// Checks that a string is a valid MongoDB ObjectId before we query with it.
import { isValidObjectId } from 'mongoose'
// Express types for middleware and responses.
import type { RequestHandler, Response } from 'express'
import type { Config } from '../config/env.js'
// Our error type, turned into a JSON 401 by errorHandler.
import { HttpError } from '../lib/errors.js'
// Checks that an email belongs to an allowed SMU domain.
import { isAllowedDomain } from '../lib/email.js'
// Cookie name and the helpers that read and clear the session.
import { SESSION_COOKIE, endSession, readSession } from '../lib/session.js'
// The User model, to load the student from the database.
import { User, type UserDoc } from '../models/User.js'

// TypeScript "declaration merging": adds a user property to Express's Request type, so req.user type-checks in routes.
declare global {
  namespace Express {
    interface Request {
      /** Set by requireAuth. Always defined inside a protected route. */
      user?: UserDoc
    }
  }
}

/**
 * Protects a route: put it before any handler that needs a signed-in SMU student.
 *   router.get('/resources', requireAuth, handler)
 *   router.use(requireAuth)            // every route of this router
 * Responds 401 when the cookie is missing, invalid or expired, when the user no longer exists,
 * when the user's email domain is no longer allowed, or when the session predates a password reset. On success, req.user is the student.
 */
export const requireAuth: RequestHandler = async (req, res, next) => {
  // The config that app.ts stored on the app.
  const config = req.app.locals.config as Config
  // Verify the JWT in the cookie. null means missing, expired or forged.
  const session = readSession(req.cookies?.[SESSION_COOKIE], config)
  // Reject a bad token or a user id that is not a valid ObjectId. Clear the cookie only if there was one.
  if (!session || !isValidObjectId(session.userId)) return next(unauthenticated(res, config, !!req.cookies?.[SESSION_COOKIE]))

  // Load the user fresh from the database on every request, so a deleted or changed account takes effect at once.
  const user = await User.findById(session.userId)
  // Re-check the domain on every request: removing a domain from ALLOWED_EMAIL_DOMAINS locks those users out at once.
  if (!user || !isAllowedDomain(user.email, config.allowedDomains)) return next(unauthenticated(res, config, true))
  // A password reset raises tokenVersion, which ends every session started before it.
  // An account whose email is not verified yet cannot use the app either.
  if ((user.tokenVersion ?? 0) !== session.tokenVersion || user.emailVerified === false) return next(unauthenticated(res, config, true))

  // Success: attach the student to the request and continue to the route handler.
  req.user = user
  next()
}

/** Builds the 401 error and, when asked, clears the bad cookie so the browser stops sending it. */
function unauthenticated(res: Response, config: Config, clear: boolean) {
  if (clear) endSession(res, config)
  return new HttpError(401, 'unauthenticated', 'Sign in to continue.')
}
