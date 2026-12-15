/**
 * lib/xp.ts: the XP (experience points) system behind the leaderboard, and its anti-gaming rules.
 *
 * How XP is stored: there is no "xp" number on the user. Every point ever given or taken is one row in the Ledger
 * collection (models/Ledger.ts), like a bank statement. A student's XP is the sum of their rows. Rows are only
 * added, never edited, so the history is always auditable; removed content is undone with a new negative row.
 *
 * Where it fits: routes call award() when something good happens (an answer accepted, a file rated helpful,
 * an upvote) and compensate() when content is removed. routes/leaderboard.ts uses standings(), and the profile
 * routes use xpOf() and rankOf().
 *
 * Anti-gaming rules (so students cannot farm points with friends or fake accounts):
 *   1. No self-award: you never earn XP from your own action.
 *   2. One payment per event: every award has a unique refKey (unique index in the Ledger), so it cannot pay twice.
 *   3. Pair cap: one person can make you earn XP at most 3 times per 7 days.
 *   4. Daily cap: at most 120 XP per student per 24 hours.
 * Rules 3 and 4 are "read, check, then write", which parallel requests could break, so each student's awards
 * run one at a time through serialize() (lib/serial.ts).
 */
// Types.ObjectId is the type of user ids.
import { Types } from 'mongoose'
// The Ledger model and the list of allowed kinds of XP rows.
import { Ledger, type XpKind } from '../models/Ledger.js'
// The per-key queue that prevents race conditions.
import { serialize } from './serial.js'

/** Gamification constants. Keep in sync with client/src/api/rules.ts (the client only displays them). */
export const XP_RULES = {
  // Maximum XP a student can earn in any 24-hour window.
  dailyXpCap: 120,
  pairWeeklyCap: 3, // max XP-earning interactions from one actor to one student per 7 days
  // Points per event: rated helpful, file verified, answer accepted, answer upvoted, question upvoted, voice post upvoted.
  points: { helpful: 5, verified: 30, accepted: 15, answerUp: 2, questionUp: 1, voiceUp: 1 },
} as const

// One day and one week in milliseconds.
export const DAY = 86_400_000
export const WEEK = 7 * DAY

// Short alias for the ObjectId type.
type Id = Types.ObjectId
// True for MongoDB's "duplicate key" error (code 11000), raised when a unique index refuses an insert.
const isDuplicateKey = (err: unknown) => (err as { code?: number } | null)?.code === 11000

// Awards for one student run one at a time (serialize, single process), so parallel requests cannot all pass a cap check before any of them writes.
const oneAtATime = <T>(user: Id, fn: () => Promise<T>) => serialize(`xp:${user}`, fn)

/** Everything award() needs to know about one possible payment. */
export type AwardInput = {
  /** The student who would receive the points. */
  user: Id
  /** Who caused the award. 'system' is for bonuses nobody gave (e.g. a verified resource); it skips the self and pair checks. */
  actor: Id | 'system'
  /** Category of the ledger row (for example 'answer_accepted'). */
  kind: XpKind
  /** Points requested. Fewer may be paid if the daily cap is close. */
  points: number
  /** Unique name of the event, e.g. `helpful:<rater>:<file>`. The same refKey can only pay once. */
  refKey: string
  /** Human-readable text shown in the student's XP history. */
  label: string
  /** Server-side only (seed): when the event happened. Caps are counted in the windows ending then. */
  at?: Date
  /**
   * Checked in the student's queue right before paying; false pays nothing. compensate() runs in the same queue, so
   * content removed (then compensated) before this check pays nothing, and content removed after it is taken back.
   */
  onlyIf?: () => Promise<boolean>
}

/**
 * Single choke point for points, same rules as docs/BACKEND.md and client/src/api/rules.ts:
 * no self-award, one payment per refKey, at most XP_RULES.pairWeeklyCap paying interactions
 * from one actor to one student per 7 days, at most XP_RULES.dailyXpCap points per student per 24 h
 * (the last award is clamped). Returns the points actually written (0 when nothing was paid). Never throws on a repeat.
 */
// (The block above describes award(), defined just after pairCapSpent.)
/** True when `actor` already gave `user` XP_RULES.pairWeeklyCap paying interactions in the last 7 days. */
export async function pairCapSpent(user: Types.ObjectId, actor: Types.ObjectId) {
  // Count the paying rows (points > 0) from this actor to this user created in the last 7 days.
  const pair = await Ledger.countDocuments({ actor, user, points: { $gt: 0 }, createdAt: { $gt: new Date(Date.now() - WEEK) } })
  return pair >= XP_RULES.pairWeeklyCap
}

// Public entry point: queue the award behind any other award or compensation for the same student.
export function award(input: AwardInput): Promise<number> {
  return oneAtATime(input.user, () => awardNow(input))
}

/** The real award logic. Only called inside the student's queue, so the checks and the write cannot interleave. */
async function awardNow({ user, actor, kind, points, refKey, label, at = new Date(), onlyIf }: AwardInput): Promise<number> {
  // Zero, negative or NaN points: nothing to pay.
  if (!(points > 0)) return 0
  const system = actor === 'system'
  // Rule 1: no self-award (you cannot upvote yourself into the leaderboard).
  if (!system && actor.equals(user)) return 0
  // Rule 2: this event was already paid.
  if (await Ledger.exists({ refKey })) return 0
  // The moment of the event, in milliseconds, for the time windows below.
  const t = at.getTime()
  // Rule 3: pair cap, skipped for system bonuses because no person gave them.
  if (!system) {
    const pair = await Ledger.countDocuments({ actor, user, points: { $gt: 0 }, createdAt: { $gt: new Date(t - WEEK), $lte: at } })
    if (pair >= XP_RULES.pairWeeklyCap) return 0
  }
  // Rule 4: add up the positive points this student earned in the 24 hours before the event.
  const [today] = await Ledger.aggregate<{ sum: number }>([
    { $match: { user, points: { $gt: 0 }, createdAt: { $gt: new Date(t - DAY), $lte: at } } },
    { $group: { _id: null, sum: { $sum: '$points' } } },
  ])
  // Pay what was asked, but never more than what is left under the daily cap (never below 0).
  const pts = Math.min(points, Math.max(0, XP_RULES.dailyXpCap - (today?.sum ?? 0)))
  // Daily cap already reached.
  if (pts <= 0) return 0
  // Last check by the caller, for example "does the file still exist?".
  if (onlyIf && !(await onlyIf())) return 0
  try {
    // Write the ledger row. System awards store a null actor.
    await Ledger.create({ user, actor: system ? null : actor, kind, points: pts, refKey, label, createdAt: at })
  } catch (err) {
    // The unique refKey index is the final guarantee against double payment, even across server processes.
    if (isDuplicateKey(err)) return 0 // a parallel request paid this event first
    throw err
  }
  return pts
}

/**
 * Compensating row for removed content: takes back every point the student earned from rows whose refKey
 * matches `match` (e.g. /:<resourceId>$/), as one negative row. The ledger itself is never edited.
 * `refKey` (e.g. `remove:<id>`) makes it run once. Returns the (negative) points written, 0 when nothing was due.
 */
export function compensate(input: { user: Id; match: RegExp; refKey: string; label: string }): Promise<number> {
  // Same queue as award(), so an award and a removal for the same student never run at the same time.
  return oneAtATime(input.user, () => compensateNow(input))
}

/** The real compensation logic, run inside the student's queue. */
async function compensateNow({ user, match, refKey, label }: { user: Id; match: RegExp; refKey: string; label: string }): Promise<number> {
  // Already compensated: do nothing.
  if (await Ledger.exists({ refKey })) return 0
  // Total of the positive points the content earned (rows whose refKey matches the pattern).
  const [earned] = await Ledger.aggregate<{ sum: number }>([
    { $match: { user, refKey: match, points: { $gt: 0 } } },
    { $group: { _id: null, sum: { $sum: '$points' } } },
  ])
  const sum = earned?.sum ?? 0
  // It earned nothing: nothing to take back.
  if (sum <= 0) return 0
  try {
    // One negative row that cancels exactly what was earned.
    await Ledger.create({ user, actor: null, kind: 'removal_penalty', points: -sum, refKey, label })
  } catch (err) {
    // A parallel removal already wrote it.
    if (isDuplicateKey(err)) return 0
    throw err
  }
  return -sum
}

/** XP of every student with a positive total since `since`, highest first (ties by id, so the order is stable). */
export async function standings(since?: Date, limit?: number) {
  // An aggregation pipeline: MongoDB runs these steps in order and does the summing itself.
  const pipeline: Parameters<typeof Ledger.aggregate>[0] = [
    // Optional: only rows since a date (for example this week's leaderboard).
    ...(since ? [{ $match: { createdAt: { $gte: since } } }] : []),
    // One result per student, with the sum of their points.
    { $group: { _id: '$user', xp: { $sum: '$points' } } },
    // Hide students at 0 or below.
    { $match: { xp: { $gt: 0 } } },
    // Most XP first; equal XP ordered by id so the list does not jump around between requests.
    { $sort: { xp: -1, _id: 1 } },
    // Optional: only the top N.
    ...(limit ? [{ $limit: limit }] : []),
  ]
  return Ledger.aggregate<{ _id: Id; xp: number }>(pipeline)
}

/** Sum of a student's rows since `since` (all time by default). */
export async function xpOf(user: Id, since?: Date) {
  const [row] = await Ledger.aggregate<{ xp: number }>([
    // This student's rows, optionally only since a date. Negative rows are included, so removals lower the total.
    { $match: { user, ...(since ? { createdAt: { $gte: since } } : {}) } },
    { $group: { _id: null, xp: { $sum: '$points' } } },
  ])
  // No rows at all: 0 XP.
  return row?.xp ?? 0
}

/** All-time rank: 1 + number of students with strictly more XP. 0 = not ranked yet (no positive XP). */
export async function rankOf(xp: number) {
  if (xp <= 0) return 0
  const [row] = await Ledger.aggregate<{ n: number }>([
    // Total per student, keep those above this XP, then count them.
    { $group: { _id: '$user', xp: { $sum: '$points' } } },
    { $match: { xp: { $gt: xp } } },
    { $count: 'n' },
  ])
  // Students with equal XP share the same rank.
  return (row?.n ?? 0) + 1
}
