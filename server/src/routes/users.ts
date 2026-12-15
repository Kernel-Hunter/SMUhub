// Express router: a mini app that holds the /api/users route.
import { Router } from 'express'
// isValidObjectId checks an id looks like a MongoDB ObjectId.
import { isValidObjectId } from 'mongoose'
// HttpError: thrown with a status and a code; errorHandler (lib/errors.ts) turns it into the JSON error answer.
import { HttpError } from '../lib/errors.js'
// rankOf: all-time position on the leaderboard. xpOf: sum of a student's XP ledger rows.
import { rankOf, xpOf } from '../lib/xp.js'
// Reply and Thread models, for the student's posts and accepted answers.
import { Reply } from '../models/Reply.js'
// User model and toClientUser, the public shape of a student (name, major, year, never the email).
import { Thread } from '../models/Thread.js'
// loadPeople: loads public profiles by id.
import { User, toClientUser } from '../models/User.js'
// threadJson: the client's Thread shape, shared with the Q&A and Campus Voice routes.
import { loadPeople } from '../lib/people.js'
// Resource model, for the student's shared files.
import { threadJson } from '../lib/threads.js'
// resourcesJson: the client's Resource shape, from routes/resources.ts.
import { Resource } from '../models/Resource.js'
import { resourcesJson } from './resources.js'

/**
 * Public student profiles, mounted at /api/users behind requireAuth (see app.ts).
 * Same shape as api.users.profile in client/src/api/client.ts. Never returns an email,
 * and never lists anonymous content (docs/BACKEND.md, Privacy).
 * Read only: nothing can be changed here. A student edits their own profile through /api/me.
 */

// The 404 message, used both for a malformed id and for an id that does not exist.
const NOT_FOUND = 'Student not found.'

// Builds the /api/users router. requireAuth runs before it (app.ts), so only signed-in students can view profiles.
export function usersRouter() {
  const router = Router()

  // GET /api/users/:id -> { user, resources, threads, acceptedAnswers }
  // Any signed-in student can view any student's public profile.
  router.get('/:id', async (req, res) => {
    // The viewer, for `mine` and `iVoted` in the lists below.
    const me = req.user!._id
    // A malformed id cannot exist, so 404 straight away (it would make MongoDB throw).
    if (!isValidObjectId(req.params.id)) throw new HttpError(404, 'not_found', NOT_FOUND)
    const u = await User.findById(req.params.id)
    if (!u) throw new HttpError(404, 'not_found', NOT_FOUND)
    // Total XP from the ledger, needed to compute the rank.
    const xp = await xpOf(u._id)
    // Three reads at the same time:
    // - rank: their position on the all-time leaderboard.
    // - threads: their last 50 questions and voice posts, but never the anonymous ones: listing them on a profile would
    //   reveal who wrote them.
    // - acceptedAnswers: how many of their answers were accepted, again without anonymous replies.
    const [rank, threads, acceptedAnswers] = await Promise.all([
      rankOf(xp),
      Thread.find({ author: u._id, kind: { $in: ['question', 'voice'] }, anonymous: { $ne: true } }).sort({ createdAt: -1 }).limit(50),
      Reply.countDocuments({ author: u._id, accepted: true, anonymous: { $ne: true } }),
    ])
    // Only this student's public profile is needed to show the author of these threads.
    const authors = await loadPeople([u._id])
    // The answer. user: public fields only (no email), plus bio, join date, XP and rank.
    // resources: their last 50 shared files, as seen by the viewer.
    res.json({
      user: { ...toClientUser(u), bio: u.bio ?? '', joinedAt: (u.createdAt ?? new Date()).getTime(), xp, rank },
      resources: await resourcesJson(await Resource.find({ uploader: u._id }).sort({ createdAt: -1, _id: -1 }).limit(50), me),
      threads: threads.map((t) => threadJson(t, me, authors)),
      acceptedAnswers,
    })
  })

  return router
}
