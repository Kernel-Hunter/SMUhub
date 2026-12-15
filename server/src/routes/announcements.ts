// Express router: a mini app that holds the /api/announcements routes.
import { Router } from 'express'
// isValidObjectId checks an id looks like a MongoDB ObjectId; Types gives us the ObjectId type for TypeScript.
import { isValidObjectId, type Types } from 'mongoose'
// zod checks the shape of the request body before we use it.
import { z } from 'zod'
// HttpError: thrown with a status and a code; errorHandler (lib/errors.ts) turns it into the JSON error answer.
import { HttpError } from '../lib/errors.js'
// isCourseCode: true only for a course that exists in the catalogue (lib/courses.ts).
import { isCourseCode } from '../lib/courses.js'
// notifyAnnouncement: sends the in-app notifications for a new announcement.
import { notifyAnnouncement } from '../lib/notify.js'
// loadPeople and personOr: load the public profile (name, major, year, never the email) of each author.
import { loadPeople, personOr, type PublicPerson } from '../lib/people.js'
// serialize: runs tasks with the same key one after the other (used for the daily limit below).
import { serialize } from '../lib/serial.js'
// Announcement model: the MongoDB collection of announcements.
import { Announcement } from '../models/Announcement.js'

/**
 * Announcements API, mounted at /api/announcements behind requireAuth (see app.ts).
 * Any signed-in student can post a short notice, at most 3 per 24 hours. Only an admin or an alumni account can pin one.
 * The author or an admin can delete it. Expired notices are hidden. Posting earns no XP.
 * Called by the React client through api.announcements in client/src/api/client.ts (list, create, remove).
 * A pinned announcement, or one tied to a course, also creates in-app notifications (lib/notify.ts).
 */

// One day in milliseconds (24 * 60 * 60 * 1000).
const DAY = 86_400_000
// perDay: how many announcements one student may post in 24 hours. feed: how many the list returns at most.
// Exported so the tests use the same numbers.
export const LIMITS = { perDay: 3, feed: 50 }

// Body of POST /api/announcements.
// - title: trimmed, 5 to 120 characters.
// - body: the message, trimmed, 10 to 2000 characters.
// - courseCode: optional. Upper-cased, an empty string becomes "no course", and any other value must be a real course.
// - pinned: optional, false when not sent. Who may pin is checked in the handler.
// - expiresAt: optional end date as a timestamp in milliseconds; null or absent means it never expires.
const newAnnouncement = z.object({
  title: z.string().trim().min(5).max(120),
  body: z.string().trim().min(10).max(2000),
  courseCode: z.string().trim().toUpperCase().optional().transform((c) => c || undefined).refine((c) => c === undefined || isCourseCode(c)),
  pinned: z.boolean().default(false),
  expiresAt: z.number().int().nullable().optional(),
})
// A clear message for each field that can fail, picked from the first zod error.
const INPUT_ERRORS: Record<string, string> = {
  title: 'Add a title between 5 and 120 characters.',
  body: 'Write a message between 10 and 2000 characters.',
  courseCode: 'Pick a valid course, or leave it empty.',
}

// The 404 message, used both for a malformed id and for an id that does not exist.
const NOT_FOUND = 'Announcement not found.'

// Short name for the MongoDB id type.
type Id = Types.ObjectId
// The fields of an announcement this file reads, as stored in MongoDB.
type AnnouncementDoc = { _id: Id; title: string; body: string; courseCode?: string | null; author: Id; pinned?: boolean | null; createdAt: Date; expiresAt?: Date | null }

/** The client's Announcement shape (client/src/api/types.ts). */
function announcementJson(a: AnnouncementDoc, me: Id, author: PublicPerson) {
  // Turns a database row into the JSON the client expects. `me` is the signed-in student, so `mine` tells the client
  // whether to show the delete button. Dates are sent as numbers (milliseconds).
  return {
    id: a._id.toString(), title: a.title, body: a.body, courseCode: a.courseCode ?? undefined, author, pinned: !!a.pinned,
    createdAt: a.createdAt.getTime(), expiresAt: a.expiresAt?.getTime(), mine: a.author.equals(me),
  }
}

// Builds the /api/announcements router. requireAuth runs before it (app.ts), so req.user is always set.
export function announcementsRouter() {
  const router = Router()

  // GET /api/announcements?course=CODE -> { announcements: Announcement[] }. Any signed-in student.
  // The feed: GET /api/announcements?course=CS324. Pinned first, then newest. Expired ones are hidden.
  router.get('/', async (req, res) => {
    // The signed-in student's id (set by requireAuth; `!` tells TypeScript it is defined).
    const me = req.user!._id
    // Only announcements with no end date, or an end date still in the future.
    const filter: Record<string, unknown> = { $or: [{ expiresAt: null }, { expiresAt: { $gt: new Date() } }] }
    // Optional course filter from the query string. Used only if it is a plain string (a repeated key gives an array).
    const { course } = req.query
    if (typeof course === 'string' && course.trim()) {
      const code = course.trim().toUpperCase()
      // An unknown course code is a 400 Bad Request, not an empty list, so the client sees its mistake.
      if (!isCourseCode(code)) throw new HttpError(400, 'bad_course', 'Unknown course.')
      filter.courseCode = code
    }
    // Newest pinned first, then the rest newest first, at most LIMITS.feed rows.
    const list = await Announcement.find(filter).sort({ pinned: -1, createdAt: -1 }).limit(LIMITS.feed)
    // Load all authors in one query instead of one query per announcement.
    const people = await loadPeople(list.map((a) => a.author))
    // personOr shows "Former student" when the author's account was deleted.
    res.json({ announcements: list.map((a) => announcementJson(a, me, personOr(people, a.author))) })
  })

  // POST /api/announcements { title, body, courseCode?, expiresAt?, pinned? } -> 201 { announcement }. Any signed-in student.
  // Post: POST /api/announcements { title, body, courseCode?, expiresAt?, pinned? }
  router.post('/', async (req, res) => {
    const user = req.user!
    // Validate the body. On failure, answer with the message for the first field that failed.
    const parsed = newAnnouncement.safeParse(req.body)
    if (!parsed.success) {
      const field = String(parsed.error.issues[0]?.path[0] ?? '')
      throw new HttpError(400, 'invalid_input', INPUT_ERRORS[field] ?? 'Add a title and a message.')
    }
    // Split out the fields that need extra checks; `rest` holds title, body and courseCode.
    const { expiresAt, pinned, ...rest } = parsed.data
    // Permission check: a normal student cannot pin (a pinned notice notifies everyone, so it must not be abused).
    if (pinned && user.role !== 'admin' && user.role !== 'alumni') throw new HttpError(403, 'forbidden', 'Only admins and alumni can pin announcements.')
    const now = Date.now()
    // The end date must be in the future and at most one year ahead.
    if (expiresAt != null && expiresAt <= now) throw new HttpError(400, 'bad_date', 'Pick an end date in the future.')
    if (expiresAt != null && expiresAt > now + 365 * DAY) throw new HttpError(400, 'bad_date', 'Pick an end date within the next 12 months.')
    // Count and insert one at a time per student, so parallel requests cannot all pass the count (lib/serial.ts).
    // serialize makes two requests from the same student run one after the other. Without it, 5 requests sent at the same
    // time could all count 2 recent posts and all be accepted. The key `post:<id>` is the same one the other posting routes use.
    const a = await serialize(`post:${user._id}`, async () => {
      // How many announcements this student posted in the last 24 hours.
      const recent = await Announcement.countDocuments({ author: user._id, createdAt: { $gte: new Date(now - DAY) } })
      // 429 Too Many Requests once the daily limit is reached.
      if (recent >= LIMITS.perDay) throw new HttpError(429, 'rate_limited', `You can post ${LIMITS.perDay} announcements per day. Try again tomorrow.`)
      // Save it. The author always comes from the session (req.user), never from the body, so nobody can post as someone else.
      return Announcement.create({ ...rest, pinned, expiresAt: expiresAt == null ? undefined : new Date(expiresAt), author: user._id })
    })
    // Send the in-app notifications (course followers, or everyone when pinned). It never throws.
    await notifyAnnouncement(a)
    // 201 Created with the new announcement.
    res.status(201).json({ announcement: announcementJson(a, user._id, personOr(await loadPeople([user._id]), user._id)) })
  })

  // DELETE /api/announcements/:id -> 204 No Content. Only the author or an admin.
  // Delete: DELETE /api/announcements/:id -> 204. The author or an admin.
  router.delete('/:id', async (req, res) => {
    const user = req.user!
    const id = req.params.id
    // A malformed id would make MongoDB throw, so answer 404 straight away.
    if (!isValidObjectId(id)) throw new HttpError(404, 'not_found', NOT_FOUND)
    const a = await Announcement.findById(id)
    if (!a) throw new HttpError(404, 'not_found', NOT_FOUND)
    // Permission check: someone else's announcement can only be deleted by an admin.
    if (!a.author.equals(user._id) && user.role !== 'admin') throw new HttpError(403, 'forbidden', 'You can only delete your own announcements.')
    await Announcement.deleteOne({ _id: a._id })
    res.status(204).end()
  })

  return router
}
