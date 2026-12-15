// Express router: a mini app that holds the /api/voice routes.
import { Router } from 'express'
// zod checks the shape of the request body before we use it.
import { z } from 'zod'
// HttpError: thrown with a status and a code; errorHandler (lib/errors.ts) turns it into the JSON error answer.
import { HttpError } from '../lib/errors.js'
// notify: creates an in-app notification. It never throws and does not store the author of anonymous content.
import { notify } from '../lib/notify.js'
// loadPeople: loads the public profile (never the email) of each author.
import { loadPeople } from '../lib/people.js'
// serialize: runs tasks with the same key one after the other (used for the posting limits).
import { serialize } from '../lib/serial.js'
// Helpers shared with Q&A (lib/threads.ts): limits, a "time ago" date, regex escaping, lookups and JSON shapes.
import { LIMITS, ago, escapeRegex, findReply, findThread, replyJson, threadJson } from '../lib/threads.js'
// XP_RULES: how many points each action is worth. award(): the only function that gives XP (lib/xp.ts).
import { XP_RULES, award } from '../lib/xp.js'
// Thread model (voice posts have kind 'voice') and the list of allowed topics.
import { Thread, VOICE_CATEGORIES } from '../models/Thread.js'
// Reply model: replies to voice posts.
import { Reply } from '../models/Reply.js'

/**
 * Campus Voice API, mounted at /api/voice behind requireAuth (see app.ts).
 * Same rules as docs/BACKEND.md: posts and replies can be anonymous,
 * one vote per student, votes are final, no voting on your own posts; posting is rate limited (budget shared with Q&A).
 * An upvoted named post pays its author voiceUp XP through award(). Anonymous posts pay nothing: a visible XP jump
 * right after an upvote would point at the author. Reply upvotes pay nothing. No accepted answers.
 * Anonymous content never carries its author, not even for the author (who gets `mine: true`).
 * Called by the React client through api.threads in client/src/api/client.ts with kind 'voice' (list, get, create,
 * vote, reply, voteReply). app.ts puts blockAlumniWrites in front of this router: alumni can read but not post,
 * reply or vote.
 */

// Body of POST /api/voice.
// - title: trimmed, 8 to 140 characters.
// - body: the post text, trimmed, 10 to 4000 characters.
// - category: one of the allowed topics (VOICE_CATEGORIES in models/Thread.ts).
// - anonymous: optional, false when not sent.
const newPost = z.object({
  title: z.string().trim().min(8).max(140),
  body: z.string().trim().min(10).max(4000),
  category: z.enum(VOICE_CATEGORIES),
  anonymous: z.boolean().default(false),
})
// Body of POST /api/voice/:id/replies: the text (2 to 3000 characters) and an optional anonymous flag.
const newReply = z.object({ body: z.string().trim().min(2).max(3000), anonymous: z.boolean().default(false) })

// 404 messages, used both for a malformed id and for an id that does not exist.
const POST_NOT_FOUND = 'Post not found.'
const REPLY_NOT_FOUND = 'Reply not found.'

// Loads a voice post by id, or throws 404. A Q&A question id gives 404 here too.
const findPost = (id: string) => findThread(id, 'voice', POST_NOT_FOUND)

// Builds the /api/voice router. requireAuth runs before it (app.ts), so req.user is always set.
export function voiceRouter() {
  const router = Router()

  // Browse and search: GET /api/voice?q=&category=&sort=new|top
  // -> { threads: Thread[] }. Any signed-in student, alumni included.
  router.get('/', async (req, res) => {
    // The signed-in student (`!` tells TypeScript requireAuth has set req.user). Used for `mine` and `iVoted`.
    const me = req.user!._id
    // Start with "all voice posts" and add filters from the query string.
    const filter: Record<string, unknown> = { kind: 'voice' }
    // Each value is used only if it is a plain string (a repeated key gives an array), so no MongoDB operator can slip in.
    const { q, category, sort } = req.query
    // Only posts on this topic.
    if (typeof category === 'string' && category) filter.category = category
    // Text search in the title and the body, case-insensitive ('i').
    if (typeof q === 'string' && q.trim()) {
      // escapeRegex makes characters like . or * match literally. The search text is cut to 100 characters.
      const rx = new RegExp(escapeRegex(q.trim().slice(0, 100)), 'i')
      filter.$or = [{ title: rx }, { body: rx }]
    }
    // sort=top: most votes first (newest first on a tie). Otherwise newest first.
    const order: Record<string, 1 | -1> = sort === 'top' ? { votes: -1, createdAt: -1 } : { createdAt: -1 }
    // At most 50 results.
    const threads = await Thread.find(filter).sort(order).limit(50)
    // Load the authors of named posts only. Anonymous authors are never loaded, so they cannot leak into the answer.
    const authors = await loadPeople(threads.filter((t) => !t.anonymous).map((t) => t.author))
    // threadJson sends `author: null` for anonymous posts.
    res.json({ threads: threads.map((t) => threadJson(t, me, authors)) })
  })

  // Post: POST /api/voice { title, body, category, anonymous }
  // -> 201 { thread }. Current students only (alumni get 403 from blockAlumniWrites).
  router.post('/', async (req, res) => {
    const me = req.user!._id
    // Validate the body; one general message on failure.
    const parsed = newPost.safeParse(req.body)
    if (!parsed.success) {
      throw new HttpError(400, 'invalid_input', 'Pick a topic, a title (at least 8 characters) and a description (at least 10 characters).')
    }
    // Same key as Q&A: the budget is shared, and count and insert run one at a time per student (lib/serial.ts).
    const thread = await serialize(`post:${me}`, async () => {
      // How many questions or voice posts this student created in the last hour.
      const recent = await Thread.countDocuments({ author: me, createdAt: { $gte: ago(3_600_000) } })
      // 429 Too Many Requests above the hourly limit, to stop spam.
      if (recent >= LIMITS.threadsPerHour) throw new HttpError(429, 'rate_limited', `Slow down: at most ${LIMITS.threadsPerHour} posts per hour.`)
      // Save it. The real author is always stored (from the session), even for an anonymous post: anonymity only hides it
      // in the answers, and lets the rate limits and the "no self-vote" rule still work.
      return Thread.create({ ...parsed.data, kind: 'voice', author: me })
    })
    // 201 Created with the new post.
    res.status(201).json({ thread: threadJson(thread, me, await loadPeople([me])) })
  })

  // One post with its replies: GET /api/voice/:id
  // -> { thread, replies }. Any signed-in student, alumni included.
  router.get('/:id', async (req, res) => {
    const me = req.user!._id
    // Loads the post, or 404.
    const thread = await findPost(req.params.id)
    // Most upvoted replies first, then the oldest.
    const replies = await Reply.find({ thread: thread._id }).sort({ votes: -1, createdAt: 1 })
    // Load the authors of the named post and named replies only.
    const authors = await loadPeople([thread, ...replies].filter((x) => !x.anonymous).map((x) => x.author))
    res.json({ thread: threadJson(thread, me, authors), replies: replies.map((r) => replyJson(r, me, authors)) })
  })

  // Upvote a post: POST /api/voice/:id/vote. Once per student, final, never your own.
  // -> { thread }. Current students, except the author of the post.
  router.post('/:id/vote', async (req, res) => {
    const me = req.user!._id
    // Loads the post, or 404.
    const thread = await findPost(req.params.id)
    // Anti-cheating: no upvoting your own post (this also works for anonymous posts, because the author is stored).
    if (thread.author.equals(me)) throw new HttpError(403, 'self_vote', 'You cannot vote on your own post.')
    // Conditional update: two parallel clicks cannot both count.
    // The filter only matches when my id is NOT in `voters` yet. $push adds me and $inc adds 1 in one atomic update.
    const done = await Thread.updateOne({ _id: thread._id, voters: { $ne: me } }, { $push: { voters: me }, $inc: { votes: 1 } })
    // Already voted: 409 Conflict. There is no "remove vote" route, so votes are final.
    if (done.modifiedCount === 0) throw new HttpError(409, 'already_voted', 'You already voted on this post.')
    // XP only for a named post, once per voter and post (unique refKey), with the caps of award().
    if (!thread.anonymous) await award({ user: thread.author, actor: me, kind: 'voice_upvoted', points: XP_RULES.points.voiceUp, refKey: `tv:${me}:${thread._id}`, label: 'Post upvoted' })
    // Read it again to answer with the new vote count.
    const fresh = (await Thread.findById(thread._id))!
    // For an anonymous post, no author is loaded at all.
    res.json({ thread: threadJson(fresh, me, await loadPeople(fresh.anonymous ? [] : [fresh.author])) })
  })

  // Reply: POST /api/voice/:id/replies { body, anonymous }
  // -> 201 { reply }. Current students only.
  router.post('/:id/replies', async (req, res) => {
    const me = req.user!._id
    // Validate the body before touching the database.
    const parsed = newReply.safeParse(req.body)
    if (!parsed.success) throw new HttpError(400, 'invalid_input', 'Your reply is too short.')
    // Loads the post, or 404.
    const thread = await findPost(req.params.id)
    // One at a time per student, so parallel requests cannot all pass the count (same key as new posts).
    const reply = await serialize(`post:${me}`, async () => {
      // How many replies or answers this student wrote in the last 10 minutes.
      const recent = await Reply.countDocuments({ author: me, createdAt: { $gte: ago(600_000) } })
      // 429 above the limit, to stop spam.
      if (recent >= LIMITS.repliesPer10Min) throw new HttpError(429, 'rate_limited', 'Too many replies in a short time. Take a break.')
      // Save it. The real author is stored even when anonymous.
      return Reply.create({ ...parsed.data, thread: thread._id, author: me })
    })
    // Keep the reply counter on the post in step ($inc is atomic).
    await Thread.updateOne({ _id: thread._id }, { $inc: { replyCount: 1 } })
    // My public profile, for the notification text and the answer.
    const people = await loadPeople([me])
    // An anonymous reply names nobody, and notify() does not store its author.
    const who = reply.anonymous ? 'Someone' : (people.get(me.toString())?.name ?? 'A classmate')
    // Tell the post's author. `anonymous` tells notify() not to store who replied.
    await notify(thread.author, { kind: 'voice_reply', title: `${who} replied to your post`, body: thread.title, link: `/voice/${thread._id}`, actor: me, anonymous: reply.anonymous })
    // 201 Created with the new reply (replyJson hides the author when it is anonymous).
    res.status(201).json({ reply: replyJson(reply, me, people) })
  })

  // Upvote a reply: POST /api/voice/replies/:replyId/vote. Same rules as posts; pays no XP.
  // -> { reply }. Current students, except the author of the reply.
  router.post('/replies/:replyId/vote', async (req, res) => {
    const me = req.user!._id
    // Loads the reply (it must belong to a voice post), or 404.
    const reply = await findReply(req.params.replyId, 'voice', REPLY_NOT_FOUND)
    // Anti-cheating: no upvoting your own reply.
    if (reply.author.equals(me)) throw new HttpError(403, 'self_vote', 'You cannot vote on your own reply.')
    // Same atomic "only if I have not voted yet" update as for posts.
    const done = await Reply.updateOne({ _id: reply._id, voters: { $ne: me } }, { $push: { voters: me }, $inc: { votes: 1 } })
    // Already voted: 409. Votes are final.
    if (done.modifiedCount === 0) throw new HttpError(409, 'already_voted', 'You already voted on this reply.')
    // Read it again to answer with the new vote count. No XP for reply votes.
    const fresh = (await Reply.findById(reply._id))!
    res.json({ reply: replyJson(fresh, me, await loadPeople(fresh.anonymous ? [] : [fresh.author])) })
  })

  return router
}
