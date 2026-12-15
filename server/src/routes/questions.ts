// Express router: a mini app that holds the /api/questions routes.
import { Router } from 'express'
// zod checks the shape of the request body before we use it.
import { z } from 'zod'
// HttpError: thrown with a status and a code; errorHandler (lib/errors.ts) turns it into the JSON error answer.
import { HttpError } from '../lib/errors.js'
// isCourseCode: true only for a course that exists in the catalogue.
import { isCourseCode } from '../lib/courses.js'
// notify: creates an in-app notification. It never throws and skips notifications about your own action.
import { notify } from '../lib/notify.js'
// loadPeople: loads the public profile (never the email) of each author.
import { loadPeople } from '../lib/people.js'
// serialize: runs tasks with the same key one after the other (used for the posting limits).
import { serialize } from '../lib/serial.js'
// Helpers shared with Campus Voice (lib/threads.ts): limits, a "time ago" date, regex escaping, lookups and JSON shapes.
import { LIMITS, ago, escapeRegex, findReply, findThread, replyJson, threadJson } from '../lib/threads.js'
// XP_RULES: how many points each action is worth. award(): the only function that gives XP (lib/xp.ts).
import { XP_RULES, award } from '../lib/xp.js'
// Thread model: questions (kind 'question') and Campus Voice posts (kind 'voice') share one collection.
import { Thread } from '../models/Thread.js'
// Reply model: answers to questions and replies to voice posts.
import { Reply } from '../models/Reply.js'

/**
 * Q&A API, mounted at /api/questions behind requireAuth (see app.ts).
 * Same rules as docs/BACKEND.md:
 * one vote per student, votes are final, no voting on your own posts,
 * only the asker accepts, once, and not their own answer; posting is rate limited.
 * XP goes to the author through award() (lib/xp.ts): question upvoted, answer upvoted, answer accepted.
 * Called by the React client through api.threads in client/src/api/client.ts (list, get, create, vote, reply,
 * voteReply, accept with kind 'question').
 * Why these rules: XP decides the leaderboard, so every way to farm XP is closed. You cannot upvote yourself, you
 * cannot vote twice, a vote cannot be taken back and given again, and award() adds caps per day and per pair of students.
 */

// Re-exported so the tests can import the limits from this file.
// Limits, per student, shared with Campus Voice (lib/threads.ts). The client shows the same limits (client/src/api/rules.ts).
export { LIMITS }

// Body of POST /api/questions.
// - title: trimmed, 8 to 140 characters.
// - body: the question text, trimmed, 10 to 4000 characters.
// - courseCode: required, upper-cased, must be a real course.
const newQuestion = z.object({
  title: z.string().trim().min(8).max(140),
  body: z.string().trim().min(10).max(4000),
  courseCode: z.string().trim().toUpperCase().refine(isCourseCode),
})
// Body of POST /api/questions/:id/replies: the answer text, trimmed, 2 to 3000 characters.
const newReply = z.object({ body: z.string().trim().min(2).max(3000) })

// 404 messages, used both for a malformed id and for an id that does not exist.
const QUESTION_NOT_FOUND = 'Question not found.'
const REPLY_NOT_FOUND = 'Answer not found.'

// Loads a question by id, or throws 404. A Campus Voice post id gives 404 here too.
const findQuestion = (id: string) => findThread(id, 'question', QUESTION_NOT_FOUND)
// Loads an answer by id, or throws 404 when it does not belong to a question.
const findAnswer = (id: string) => findReply(id, 'question', REPLY_NOT_FOUND)

// Builds the /api/questions router. requireAuth runs before it (app.ts), so req.user is always set.
export function questionsRouter() {
  const router = Router()

  // Browse and search: GET /api/questions?q=&course=&sort=new|top&unsolved=1
  // -> { threads: Thread[] }. Any signed-in student.
  router.get('/', async (req, res) => {
    // The signed-in student (`!` tells TypeScript requireAuth has set req.user). Used for `mine` and `iVoted`.
    const me = req.user!._id
    // Start with "all questions" and add filters from the query string.
    const filter: Record<string, unknown> = { kind: 'question' }
    // Each value is used only if it is a plain string (a repeated key gives an array), so no MongoDB operator can slip in.
    const { q, course, sort, unsolved } = req.query
    // Only questions of this course.
    if (typeof course === 'string' && course.trim()) filter.courseCode = course.trim().toUpperCase()
    // Text search in the title and the body, case-insensitive ('i').
    if (typeof q === 'string' && q.trim()) {
      // escapeRegex makes characters like . or * match literally, so a search cannot run a costly or broken regular
      // expression on the database. The search text is also cut to 100 characters.
      const rx = new RegExp(escapeRegex(q.trim().slice(0, 100)), 'i')
      filter.$or = [{ title: rx }, { body: rx }]
    }
    // ?unsolved=1: only questions without an accepted answer.
    if (unsolved === '1') filter.solved = false
    // sort=top: most votes first (newest first on a tie). Otherwise newest first.
    const order: Record<string, 1 | -1> = sort === 'top' ? { votes: -1, createdAt: -1 } : { createdAt: -1 }
    // At most 50 results.
    const threads = await Thread.find(filter).sort(order).limit(50)
    // Load all authors in one query.
    const authors = await loadPeople(threads.map((t) => t.author))
    res.json({ threads: threads.map((t) => threadJson(t, me, authors)) })
  })

  // Ask: POST /api/questions { title, body, courseCode }
  // -> 201 { thread }. Any signed-in student.
  router.post('/', async (req, res) => {
    const me = req.user!._id
    // Validate the body; one general message on failure.
    const parsed = newQuestion.safeParse(req.body)
    if (!parsed.success) {
      throw new HttpError(400, 'invalid_input', 'Pick a course, a title (at least 8 characters) and a description (at least 10 characters).')
    }
    // Count and insert one at a time per student, so parallel requests cannot all pass the count (lib/serial.ts).
    const thread = await serialize(`post:${me}`, async () => {
      // How many questions or voice posts this student created in the last hour (3_600_000 ms).
      const recent = await Thread.countDocuments({ author: me, createdAt: { $gte: ago(3_600_000) } })
      // 429 Too Many Requests above the hourly limit, to stop spam.
      if (recent >= LIMITS.threadsPerHour) throw new HttpError(429, 'rate_limited', `Slow down: at most ${LIMITS.threadsPerHour} questions per hour.`)
      // Save it. The author always comes from the session, never from the body.
      return Thread.create({ ...parsed.data, kind: 'question', author: me })
    })
    // 201 Created with the new question.
    res.status(201).json({ thread: threadJson(thread, me, await loadPeople([me])) })
  })

  // One question with its answers: GET /api/questions/:id
  // -> { thread, replies }. Any signed-in student.
  router.get('/:id', async (req, res) => {
    const me = req.user!._id
    // Loads the question, or 404.
    const thread = await findQuestion(req.params.id)
    // The accepted answer first, then the most upvoted, then the oldest.
    const replies = await Reply.find({ thread: thread._id }).sort({ accepted: -1, votes: -1, createdAt: 1 })
    // Load the question's author and every answer's author in one query.
    const authors = await loadPeople([thread.author, ...replies.map((r) => r.author)])
    res.json({ thread: threadJson(thread, me, authors), replies: replies.map((r) => replyJson(r, me, authors)) })
  })

  // Upvote a question: POST /api/questions/:id/vote. Once per student, final, never your own.
  // -> { thread }. Any signed-in student except the author of the question.
  router.post('/:id/vote', async (req, res) => {
    const me = req.user!._id
    const thread = await findQuestion(req.params.id)
    // Anti-cheating: no upvoting your own question (it would give you XP).
    if (thread.author.equals(me)) throw new HttpError(403, 'self_vote', 'You cannot vote on your own question.')
    // Conditional update: two parallel clicks cannot both count.
    // The filter only matches when my id is NOT in `voters` yet. $push adds me and $inc adds 1 in one atomic update.
    const done = await Thread.updateOne({ _id: thread._id, voters: { $ne: me } }, { $push: { voters: me }, $inc: { votes: 1 } })
    // Nothing changed: I am already in `voters`. 409 Conflict. There is no "remove vote" route, so votes are final
    // (otherwise a student could vote, unvote and vote again to pay XP several times).
    if (done.modifiedCount === 0) throw new HttpError(409, 'already_voted', 'You already voted on this question.')
    // Give XP to the question's author. refKey is unique in the ledger, so this voter can pay for this question only once.
    // award() also refuses self-awards and applies the weekly cap per pair of students and the daily XP cap.
    await award({ user: thread.author, actor: me, kind: 'question_upvoted', points: XP_RULES.points.questionUp, refKey: `tv:${me}:${thread._id}`, label: 'Question upvoted' })
    // Read it again to answer with the new vote count. The `!` is safe: we just found it.
    const fresh = (await Thread.findById(thread._id))!
    res.json({ thread: threadJson(fresh, me, await loadPeople([fresh.author])) })
  })

  // Answer: POST /api/questions/:id/replies { body }
  // -> 201 { reply }. Any signed-in student, including the asker.
  router.post('/:id/replies', async (req, res) => {
    const me = req.user!._id
    // Validate the body before touching the database.
    const parsed = newReply.safeParse(req.body)
    if (!parsed.success) throw new HttpError(400, 'invalid_input', 'Your answer is too short.')
    // Loads the question, or 404.
    const thread = await findQuestion(req.params.id)
    // One at a time per student, so parallel requests cannot all pass the count (same key as new questions).
    const reply = await serialize(`post:${me}`, async () => {
      // How many answers or replies this student wrote in the last 10 minutes (600_000 ms).
      const recent = await Reply.countDocuments({ author: me, createdAt: { $gte: ago(600_000) } })
      // 429 above the limit, to stop spam.
      if (recent >= LIMITS.repliesPer10Min) throw new HttpError(429, 'rate_limited', 'Too many answers in a short time. Take a break.')
      // Save it. The author comes from the session.
      return Reply.create({ ...parsed.data, thread: thread._id, author: me })
    })
    // Keep the reply counter on the question in step ($inc is atomic).
    await Thread.updateOne({ _id: thread._id }, { $inc: { replyCount: 1 } })
    // My public profile, for the notification text and the answer.
    const people = await loadPeople([me])
    // Tell the asker. notify() does nothing when I answer my own question.
    await notify(thread.author, { kind: 'answer', title: `${people.get(me.toString())?.name ?? 'A classmate'} answered your question`, body: thread.title, link: `/qa/${thread._id}`, actor: me })
    // 201 Created with the new answer.
    res.status(201).json({ reply: replyJson(reply, me, people) })
  })

  // Upvote an answer: POST /api/questions/replies/:replyId/vote. Same rules as questions.
  // -> { reply }. Any signed-in student except the author of the answer.
  router.post('/replies/:replyId/vote', async (req, res) => {
    const me = req.user!._id
    // Loads the answer (it must belong to a question), or 404.
    const reply = await findAnswer(req.params.replyId)
    // Anti-cheating: no upvoting your own answer.
    if (reply.author.equals(me)) throw new HttpError(403, 'self_vote', 'You cannot vote on your own answer.')
    // Same atomic "only if I have not voted yet" update as for questions.
    const done = await Reply.updateOne({ _id: reply._id, voters: { $ne: me } }, { $push: { voters: me }, $inc: { votes: 1 } })
    // Already voted: 409. Votes are final.
    if (done.modifiedCount === 0) throw new HttpError(409, 'already_voted', 'You already voted on this answer.')
    // Give XP to the answer's author, once per voter and answer (unique refKey), with the caps of award().
    await award({ user: reply.author, actor: me, kind: 'answer_upvoted', points: XP_RULES.points.answerUp, refKey: `rv:${me}:${reply._id}`, label: 'Answer upvoted' })
    // Read it again to answer with the new vote count.
    const fresh = (await Reply.findById(reply._id))!
    res.json({ reply: replyJson(fresh, me, await loadPeople([fresh.author])) })
  })

  // Accept an answer: POST /api/questions/replies/:replyId/accept. Only the asker, once, not their own answer.
  // -> { reply, solved: true }. Only the student who asked the question.
  router.post('/replies/:replyId/accept', async (req, res) => {
    const me = req.user!._id
    // Loads the answer, or 404.
    const reply = await findAnswer(req.params.replyId)
    // Loads the question it belongs to.
    const thread = await Thread.findOne({ _id: reply.thread, kind: 'question' })
    if (!thread) throw new HttpError(404, 'not_found', QUESTION_NOT_FOUND)
    // Permission check: only the asker decides which answer solved their question.
    if (!thread.author.equals(me)) throw new HttpError(403, 'forbidden', 'Only the author of the question can accept an answer.')
    // Anti-cheating: the asker cannot accept their own answer to earn the "accepted" XP.
    if (reply.author.equals(me)) throw new HttpError(403, 'own_answer', 'You cannot accept your own answer.')
    // Conditional update: a question can only be solved once, even with parallel requests.
    const done = await Thread.updateOne({ _id: thread._id, solved: false }, { solved: true })
    // Already solved: 409. Only one answer per question can ever be accepted.
    if (done.modifiedCount === 0) throw new HttpError(409, 'already_solved', 'This question already has an accepted answer.')
    // Mark this answer as the accepted one.
    await Reply.updateOne({ _id: reply._id }, { accepted: true })
    // Give XP to the answer's author. refKey `accept:<questionId>` makes it payable once per question.
    await award({ user: reply.author, actor: me, kind: 'answer_accepted', points: XP_RULES.points.accepted, refKey: `accept:${thread._id}`, label: `Answer accepted: ${thread.title}` })
    // Tell the answer's author.
    await notify(reply.author, { kind: 'answer_accepted', title: 'Your answer was accepted', body: thread.title, link: `/qa/${thread._id}`, actor: me })
    // Read it again to answer with the fresh answer.
    const fresh = (await Reply.findById(reply._id))!
    res.json({ reply: replyJson(fresh, me, await loadPeople([fresh.author])), solved: true })
  })

  return router
}
