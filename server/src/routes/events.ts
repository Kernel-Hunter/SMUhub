// Express router: a mini app that holds the /api/events routes.
import { Router } from 'express'
// isValidObjectId checks an id looks like a MongoDB ObjectId; Types gives us the ObjectId type for TypeScript.
import { isValidObjectId, type Types } from 'mongoose'
// zod checks the shape of the request body before we use it.
import { z } from 'zod'
// HttpError: thrown with a status and a code; errorHandler (lib/errors.ts) turns it into the JSON error answer.
import { HttpError } from '../lib/errors.js'
// isCourseCode: true only for a course that exists in the catalogue.
import { isCourseCode } from '../lib/courses.js'
// loadPeople and personOr: load the public profile (never the email) of each author.
import { loadPeople, personOr, type PublicPerson } from '../lib/people.js'
// serialize: runs tasks with the same key one after the other (used for the per-student limit below).
import { serialize } from '../lib/serial.js'
// Event model: the MongoDB collection of calendar events.
import { Event } from '../models/Event.js'

/**
 * Calendar API, mounted at /api/events behind requireAuth (see app.ts).
 * Same rules as docs/BACKEND.md: anyone can add an event in the future,
 * at most a few upcoming ones per student, and joining is a toggle that counts each student once.
 * Called by the React client through api.events in client/src/api/client.ts (list, create, toggleGoing).
 * Events earn no XP.
 */

// One day in milliseconds.
const DAY = 86_400_000
// upcomingPerStudent: how many upcoming events one student may have at the same time. Exported for the tests.
export const LIMITS = { upcomingPerStudent: 5 }

// Body of POST /api/events.
// - title: trimmed, 5 to 100 characters.
// - kind: only one of these three values.
// - startsAt: the date and time as a timestamp in milliseconds. The range is checked in the handler.
// - location: optional, 80 characters max, '' when not sent.
// - description: optional, 500 characters max, '' when not sent.
// - courseCode: optional. Upper-cased, empty means "no course", any other value must be a real course.
const newEvent = z.object({
  title: z.string().trim().min(5).max(100),
  kind: z.enum(['event', 'deadline', 'club']),
  startsAt: z.number(),
  location: z.string().trim().max(80).default(''),
  description: z.string().trim().max(500).default(''),
  courseCode: z.string().trim().toUpperCase().optional().transform((c) => c || undefined).refine((c) => c === undefined || isCourseCode(c)),
})

// The 404 message, used both for a malformed id and for an id that does not exist.
const EVENT_NOT_FOUND = 'Event not found.'

// Short name for the MongoDB id type.
type Id = Types.ObjectId
// The fields of an event this file reads, as stored in MongoDB.
type EventDoc = { _id: Id; title: string; kind: string; startsAt: Date; location?: string | null; courseCode?: string | null; description?: string | null; author: Id; goers: Id[]; going: number }

/** The client's CampusEvent shape (client/src/api/types.ts). */
function eventJson(e: EventDoc, me: Id, author: PublicPerson) {
  // Turns a database row into the JSON the client expects. `iGo` tells the signed-in student whether they joined.
  // `goers` (the list of student ids) is never sent, only the number `going` and my own `iGo`.
  return {
    id: e._id.toString(), title: e.title, kind: e.kind, startsAt: e.startsAt.getTime(), location: e.location ?? '',
    courseCode: e.courseCode ?? undefined, description: e.description ?? '', author, going: e.going, iGo: e.goers.some((g) => g.equals(me)),
  }
}

// Builds the /api/events router. requireAuth runs before it (app.ts), so req.user is always set.
export function eventsRouter() {
  const router = Router()

  // Upcoming events, soonest first (yesterday's stay visible for a day): GET /api/events
  // -> { events: CampusEvent[] }. Any signed-in student.
  router.get('/', async (req, res) => {
    // The signed-in student's id (`!` tells TypeScript requireAuth has set req.user).
    const me = req.user!._id
    // Events that start after "now minus one day", soonest first, 200 at most.
    const events = await Event.find({ startsAt: { $gt: new Date(Date.now() - DAY) } }).sort({ startsAt: 1 }).limit(200)
    // Load all authors in one query.
    const people = await loadPeople(events.map((e) => e.author))
    res.json({ events: events.map((e) => eventJson(e, me, personOr(people, e.author))) })
  })

  // Add an event: POST /api/events { title, kind, startsAt, location, description, courseCode? }. The author goes by default.
  // -> 201 { event }. Any signed-in student.
  router.post('/', async (req, res) => {
    const me = req.user!._id
    // Validate the body; one general message on failure.
    const parsed = newEvent.safeParse(req.body)
    if (!parsed.success) throw new HttpError(400, 'invalid_input', 'Add a title (at least 5 characters), a type and a valid date.')
    // `rest` holds title, kind, description and courseCode.
    const { startsAt, location, ...rest } = parsed.data
    const now = Date.now()
    // One hour of slack, so an event typed in a few minutes ago is still accepted. Older dates are refused.
    if (startsAt < now - 3_600_000) throw new HttpError(400, 'bad_date', 'Pick a date in the future.')
    // And no further than one year ahead.
    if (startsAt > now + 365 * DAY) throw new HttpError(400, 'bad_date', 'Pick a date within the next 12 months.')
    // Count and insert one at a time per student, so parallel requests cannot all pass the count (lib/serial.ts).
    const event = await serialize(`post:${me}`, async () => {
      // Counted over the same window the feed shows (from one day ago), so events dated in the past hour still count.
      // How many events this student has created that are still on the calendar.
      const upcoming = await Event.countDocuments({ author: me, startsAt: { $gt: new Date(now - DAY) } })
      // 429 Too Many Requests at the limit, so one student cannot flood the calendar.
      if (upcoming >= LIMITS.upcomingPerStudent) throw new HttpError(429, 'rate_limited', `You already have ${LIMITS.upcomingPerStudent} upcoming events.`)
      // Save it. The author comes from the session, never from the body. They are counted as the first goer.
      return Event.create({ ...rest, startsAt: new Date(startsAt), location: location || 'TBA', author: me, goers: [me], going: 1 })
    })
    // 201 Created with the new event.
    res.status(201).json({ event: eventJson(event, me, personOr(await loadPeople([me]), me)) })
  })

  // Join or leave: POST /api/events/:id/going. Conditional updates, so `going` always equals goers.length.
  // Any signed-in student; the same request joins if I am not going and leaves if I am.
  router.post('/:id/going', async (req, res) => {
    const me = req.user!._id
    const id = req.params.id
    // A malformed id would make MongoDB throw, so answer 404 straight away.
    if (!isValidObjectId(id)) throw new HttpError(404, 'not_found', EVENT_NOT_FOUND)
    // Try to join: only matches when I am NOT in goers yet. $push adds me and $inc adds 1 to the counter, in one atomic update,
    // so two quick clicks cannot add me twice.
    const joined = await Event.updateOne({ _id: id, goers: { $ne: me } }, { $push: { goers: me }, $inc: { going: 1 } })
    // Nothing changed: either I was already going, or the event does not exist.
    if (joined.modifiedCount === 0) {
      // Try to leave: only matches when I AM in goers. $pull removes me and the counter goes down by 1.
      const left = await Event.updateOne({ _id: id, goers: me }, { $pull: { goers: me }, $inc: { going: -1 } })
      // Neither update matched anything: the event does not exist.
      if (left.matchedCount === 0) throw new HttpError(404, 'not_found', EVENT_NOT_FOUND)
    }
    // Read the event again to answer with the fresh counts.
    const fresh = await Event.findById(id)
    if (!fresh) throw new HttpError(404, 'not_found', EVENT_NOT_FOUND)
    res.json({ event: eventJson(fresh, me, personOr(await loadPeople([fresh.author]), fresh.author)) })
  })

  return router
}
