// Express router: a mini app that holds the /api/me routes.
import { Router } from 'express'
// zod checks the shape of the request body before we use it.
import { z } from 'zod'
// HttpError: thrown with a status and a code; errorHandler (lib/errors.ts) turns it into the JSON error answer.
import { HttpError } from '../lib/errors.js'
// isCourseCode: true only for a course that exists in the catalogue.
import { isCourseCode } from '../lib/courses.js'
// XP helpers: WEEK (7 days in ms), xpOf (sum of a student's ledger rows), rankOf (position on the all-time board).
import { WEEK, rankOf, xpOf } from '../lib/xp.js'
// Ledger model: the XP ledger, one row per XP gain or loss.
import { Ledger } from '../models/Ledger.js'
// Resource model, to count the files this student shared.
import { Resource } from '../models/Resource.js'
// toClientUser: the public part of a user. UserDoc: the TypeScript type of a user loaded from MongoDB.
import { toClientUser, type UserDoc } from '../models/User.js'

/**
 * The signed-in student's own profile, mounted at /api/me behind requireAuth (see app.ts).
 * Same shapes as api.me in client/src/api/client.ts (Me and XpRow in client/src/api/types.ts).
 * Called by the React client through api.me in client/src/api/client.ts (get, update, xp) and by api.auth.session.
 * A student can only ever read or change their OWN profile here: every route uses req.user (set by requireAuth from the
 * session cookie), never an id from the URL or the body.
 */

// Collapses every run of spaces, tabs and new lines into one space (for one-line fields like the major).
const oneLine = (s: string) => s.replace(/\s+/g, ' ').trim()
// Removes \r, keeps at most one empty line in a row, and trims (for the multi-line bio).
const block = (s: string) => s.replace(/\r/g, '').replace(/\n{3,}/g, '\n\n').trim()

// The name comes from the account and is read-only here: an unknown key like `name` is dropped, not saved.
// Body of PATCH /api/me. Every field is optional: only the ones sent are changed.
// - major: up to 200 characters arrive, are cleaned to one line, then must be 60 characters or fewer (the same limit as sign-up and models/User.ts).
// - year: a whole number from 1 to 6.
// - bio: cleaned like a text block, then at most 240 characters (the same max as the User model).
// - courses: at most 12 course codes, each upper-cased and checked against the catalogue.
const updateMe = z.object({
  major: z.string().max(200).transform(oneLine).pipe(z.string().max(60)).optional(),
  year: z.number().int().min(1).max(6).optional(),
  bio: z.string().max(2000).transform(block).pipe(z.string().max(240)).optional(),
  courses: z.array(z.string().trim().toUpperCase().refine(isCourseCode)).max(12).optional(),
})

// Exported so other code can build the same Me shape.
/** The Me shape: public user + bio, joinedAt, role, XP (all time and last 7 days), all-time rank, uploads, courses. */
export async function meJson(u: UserDoc) {
  // Three reads at the same time: all-time XP, XP over the last 7 days, and the number of shared files.
  const [xp, weeklyXp, uploads] = await Promise.all([xpOf(u._id), xpOf(u._id, new Date(Date.now() - WEEK)), Resource.countDocuments({ uploader: u._id })])
  // The answer: the public fields plus the private ones only the student sees about themselves (bio, join date, role).
  // Missing values get safe defaults.
  // XP and rank are computed from the ledger on every request, never stored on the user.
  // courses: a copy of the followed courses as a plain array.
  return {
    ...toClientUser(u), bio: u.bio ?? '', joinedAt: (u.createdAt ?? new Date()).getTime(), role: u.role ?? 'student',
    xp, weeklyXp, rank: await rankOf(xp),
    uploads,
    courses: [...(u.courses ?? [])],
  }
}

// Builds the /api/me router. requireAuth runs before it (app.ts), so req.user is always the signed-in student.
export function meRouter() {
  const router = Router()

  // GET /api/me -> { me: Me }
  // Signed-in student only; returns their own profile.
  router.get('/', async (req, res) => {
    res.json({ me: await meJson(req.user!) })
  })

  // PATCH /api/me { major?, year?, bio?, courses? } -> { me: Me }
  // Signed-in student only; changes their own profile.
  router.patch('/', async (req, res) => {
    // Validate the body. Unknown keys (like email, role or xp) are not in the schema, so zod drops them: they can never be changed here.
    const parsed = updateMe.safeParse(req.body)
    if (!parsed.success) {
      throw new HttpError(400, 'invalid_input', 'Invalid profile: major (60 characters max), year from 1 to 6, bio (240 characters max) and at most 12 existing courses.')
    }
    const p = parsed.data
    // The signed-in student's own document, loaded by requireAuth.
    const u = req.user!
    if (p.major) u.major = p.major // an empty major keeps the current one
    if (p.year !== undefined) u.year = p.year
    if (p.bio !== undefined) u.bio = p.bio
    // new Set removes duplicates, so the same course cannot be followed twice.
    if (p.courses) u.courses = [...new Set(p.courses)]
    // save() also runs the User model's validation before writing to MongoDB.
    await u.save()
    // Answer with the updated profile.
    res.json({ me: await meJson(u) })
  })

  // GET /api/me/xp -> { rows: XpRow[] }, newest first, 50 max
  // Signed-in student only; their own XP history.
  router.get('/xp', async (req, res) => {
    // Newest first. _id breaks ties between rows created in the same millisecond, so the order is stable.
    const rows = await Ledger.find({ user: req.user!._id }).sort({ createdAt: -1, _id: -1 }).limit(50)
    // Only the fields the client shows; the date is sent as a number (milliseconds).
    res.json({ rows: rows.map((l) => ({ id: l._id.toString(), points: l.points, kind: l.kind, label: l.label, at: l.createdAt.getTime() })) })
  })

  return router
}
