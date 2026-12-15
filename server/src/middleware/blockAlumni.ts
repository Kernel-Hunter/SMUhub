/**
 * middleware/blockAlumni.ts: limits what alumni accounts (graduates) can do.
 *
 * Where it fits: request -> app.ts -> requireAuth -> blockAlumni or blockAlumniWrites -> route. They must come
 * after requireAuth because they read req.user.role, which requireAuth loads from the database (never from the client).
 * app.ts uses blockAlumni on /api/rentals and blockAlumniWrites on /api/voice.
 */
import type { RequestHandler } from 'express'
import { HttpError } from '../lib/errors.js'

/** Put after requireAuth. Alumni get a 403 on every request to the feature. */
export const blockAlumni: RequestHandler = (req, _res, next) => {
  // 403 Forbidden: we know who they are, but they are not allowed here.
  if (req.user?.role === 'alumni') return next(new HttpError(403, 'forbidden', 'This feature is for current students.'))
  // Not alumni: continue to the route.
  next()
}

/** Put after requireAuth. Alumni can read, but every request that changes something is refused. */
export const blockAlumniWrites: RequestHandler = (req, _res, next) => {
  // GET and HEAD only read data; POST, PUT, PATCH and DELETE change it.
  const reads = req.method === 'GET' || req.method === 'HEAD'
  if (req.user?.role === 'alumni' && !reads) {
    return next(new HttpError(403, 'forbidden', 'Alumni can read Campus Voice, but only current students can post, reply or vote.'))
  }
  next()
}
