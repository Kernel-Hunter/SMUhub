// Express router: a mini app that holds the /api/courses routes.
import { Router } from 'express'
// HttpError: thrown with a status and a code; errorHandler (lib/errors.ts) turns it into the JSON error answer.
import { HttpError } from '../lib/errors.js'
// COURSES: the fixed catalogue as [code, name, department] rows. COURSE_CODES: just the codes.
import { COURSES, COURSE_CODES } from '../lib/courses.js'
// The four collections we count from: events, files, Q&A threads and students.
import { Event } from '../models/Event.js'
import { Resource } from '../models/Resource.js'
import { Thread } from '../models/Thread.js'
import { User } from '../models/User.js'

/**
 * Course catalogue with live counts, mounted at /api/courses behind requireAuth (see app.ts).
 * One aggregate per collection, so the counts stay right however many questions and files there are.
 * Called by the React client through api.courses in client/src/api/client.ts (list, get).
 * Read only: there is no way to create or change a course through the API; the catalogue lives in lib/courses.ts.
 */

// One day in milliseconds.
const DAY = 86_400_000

// A Map from course code to a number, e.g. "CS324" -> 12.
type Counts = Map<string, number>
// Turns aggregate rows like { _id: 'CS324', n: 12 } into that Map.
const tally = (rows: { _id: string; n: number }[]): Counts => new Map(rows.map((r) => [r._id, r.n]))

/** Questions, open questions, files, events still on the calendar and students following, per course code. */
async function countAll(codes: readonly string[]) {
  // MongoDB filter "courseCode is one of these codes".
  const course = { $in: codes }
  // The five counts run at the same time (Promise.all), each as one MongoDB aggregate grouped by course code.
  // - All questions per course ($match keeps the rows we want, $group counts them per course).
  // - Questions still waiting for an accepted answer.
  // - Shared files per course.
  // - Students following each course. `courses` is an array on the user, so $unwind makes one row per followed course,
  //   then the second $match drops the courses we did not ask about before counting.
  const [questions, open, resources, events, students] = await Promise.all([
    Thread.aggregate([{ $match: { kind: 'question', courseCode: course } }, { $group: { _id: '$courseCode', n: { $sum: 1 } } }]),
    Thread.aggregate([{ $match: { kind: 'question', solved: false, courseCode: course } }, { $group: { _id: '$courseCode', n: { $sum: 1 } } }]),
    Resource.aggregate([{ $match: { courseCode: course } }, { $group: { _id: '$courseCode', n: { $sum: 1 } } }]),
    // Same window as GET /api/events: upcoming, plus yesterday's for one more day.
    Event.aggregate([{ $match: { courseCode: course, startsAt: { $gt: new Date(Date.now() - DAY) } } }, { $group: { _id: '$courseCode', n: { $sum: 1 } } }]),
    User.aggregate([{ $match: { courses: course } }, { $unwind: '$courses' }, { $match: { courses: course } }, { $group: { _id: '$courses', n: { $sum: 1 } } }]),
  ])
  // One Map per kind of count.
  return { questions: tally(questions), open: tally(open), resources: tally(resources), events: tally(events), students: tally(students) }
}

/** The client's Course shape (client/src/api/types.ts). */
function courseJson([code, name, dept]: readonly [string, string, string], c: Awaited<ReturnType<typeof countAll>>) {
  // Count for this course, or 0 when the aggregate returned no row for it.
  const n = (m: Counts) => m.get(code) ?? 0
  return { code, name, dept, questions: n(c.questions), open: n(c.open), resources: n(c.resources), events: n(c.events), students: n(c.students) }
}

// Builds the /api/courses router. requireAuth runs before it (app.ts), so only signed-in students can call it.
export function coursesRouter() {
  const router = Router()

  // Every course in the catalogue, with its counts: GET /api/courses
  // -> { courses: Course[] }. Any signed-in student.
  router.get('/', async (_req, res) => {
    const counts = await countAll(COURSE_CODES)
    res.json({ courses: COURSES.map((c) => courseJson(c, counts)) })
  })

  // One course: GET /api/courses/:code (case-insensitive)
  // -> { course: Course } or 404. Any signed-in student.
  router.get('/:code', async (req, res) => {
    // "cs324" and "CS324" are the same course.
    const code = req.params.code.trim().toUpperCase()
    // Look the code up in the fixed catalogue, not in the database.
    const course = COURSES.find(([c]) => c === code)
    if (!course) throw new HttpError(404, 'not_found', 'Course not found.')
    // Counts for this one course only.
    res.json({ course: courseJson(course, await countAll([code])) })
  })

  return router
}
