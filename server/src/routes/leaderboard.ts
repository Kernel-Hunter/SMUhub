// Express router: a mini app that holds the /api/leaderboard route.
import { Router } from 'express'
// Types gives us the ObjectId type for TypeScript.
import type { Types } from 'mongoose'
// zod checks the query string before we use it.
import { z } from 'zod'
// HttpError: thrown with a status and a code; errorHandler (lib/errors.ts) turns it into the JSON error answer.
import { HttpError } from '../lib/errors.js'
// WEEK is 7 days in milliseconds. standings() adds up the XP ledger per student and sorts them.
import { WEEK, standings } from '../lib/xp.js'
// User model and toClientUser, the public shape of a student (name, major, year, never the email).
import { User, toClientUser } from '../models/User.js'
// Resource model, to count how many files each student shared.
import { Resource } from '../models/Resource.js'

/** Leaderboard, mounted at /api/leaderboard behind requireAuth (see app.ts). Built from the XP ledger only. */
/**
 * Called by the React client through api.leaderboard.get in client/src/api/client.ts.
 * XP is never stored as a number on the user: it is always the sum of the rows in the XP ledger (models/Ledger.ts),
 * so nobody can edit their score directly, and points taken back (removed files) lower it automatically.
 */

// Query string of GET /api/leaderboard: period is 'week' or 'all', 'week' when not sent. Anything else is a 400.
const query = z.object({ period: z.enum(['week', 'all']).default('week') })

// Builds the /api/leaderboard router. requireAuth runs before it (app.ts).
export function leaderboardRouter() {
  const router = Router()

  // GET /api/leaderboard?period=week|all -> { rows: LeaderRow[] }, top 50 by XP over the period
  // Any signed-in student.
  router.get('/', async (req, res) => {
    // Validate ?period=. req.query is untrusted text from the URL.
    const parsed = query.safeParse(req.query)
    if (!parsed.success) throw new HttpError(400, 'invalid_input', 'Invalid period: use week or all.')
    // The signed-in student, to mark their own row with isMe.
    const me = req.user!._id
    // 'week': only ledger rows from the last 7 days. 'all': no start date.
    const since = parsed.data.period === 'week' ? new Date(Date.now() - WEEK) : undefined
    // Top 50 students by XP over the period (highest first, ties ordered by id so the order is stable).
    const top = await standings(since, 50)
    // Load those 50 students in one query and index them by id for quick lookup.
    const users = new Map((await User.find({ _id: { $in: top.map((r) => r._id) } })).map((u) => [u._id.toString(), u]))
    // Count uploaded files per student, again in one aggregate for all 50 instead of 50 separate queries.
    const uploads = new Map((await Resource.aggregate<{ _id: Types.ObjectId; n: number }>([{ $match: { uploader: { $in: top.map((r) => r._id) } } }, { $group: { _id: '$uploader', n: { $sum: 1 } } }])).map((c) => [c._id.toString(), c.n]))
    // The rows we send back, built in the loop below.
    const rows: { user: ReturnType<typeof toClientUser>; xp: number; rank: number; uploads: number; isMe: boolean }[] = []
    for (const r of top) {
      const u = users.get(r._id.toString())
      // Skip ledger rows whose account was deleted.
      if (!u) continue
      // Same XP, same rank (like rankOf in lib/xp.ts, so /api/me and the board agree).
      // The row before this one.
      const prev = rows[rows.length - 1]
      // Same XP as the previous row: same rank. Otherwise the rank is the position in the list (1, 2, 2, 4, ...).
      const rank = prev && prev.xp === r.xp ? prev.rank : rows.length + 1
      // isMe lets the client highlight the signed-in student's row.
      rows.push({ user: toClientUser(u), xp: r.xp, rank, uploads: uploads.get(r._id.toString()) ?? 0, isMe: r._id.equals(me) })
    }
    // -> { rows: LeaderRow[] }
    res.json({ rows })
  })

  return router
}
