import type { RequestHandler } from 'express'
import { HttpError } from '../lib/errors.js'

/** Put after requireAuth. Alumni get a 403 on every request to the feature. */
export const blockAlumni: RequestHandler = (req, _res, next) => {
  if (req.user?.role === 'alumni') return next(new HttpError(403, 'forbidden', 'This feature is for current students.'))
  next()
}

/** Put after requireAuth. Alumni can read, but every request that changes something is refused. */
export const blockAlumniWrites: RequestHandler = (req, _res, next) => {
  const reads = req.method === 'GET' || req.method === 'HEAD'
  if (req.user?.role === 'alumni' && !reads) {
    return next(new HttpError(403, 'forbidden', 'Alumni can read Campus Voice, but only current students can post, reply or vote.'))
  }
  next()
}
