/**
 * lib/threads.ts: code shared by the two discussion features, Q&A questions and Campus Voice posts.
 *
 * Where it fits: routes/questions.ts and routes/voice.ts use the limits, the JSON converters and the find helpers.
 * Both features store their posts in the same Thread collection (with kind 'question' or 'voice') and their answers
 * in the same Reply collection.
 */
// isValidObjectId: check an id from the URL before querying. Types: ObjectId type.
import { isValidObjectId, type Types } from 'mongoose'
import { HttpError } from './errors.js'
import type { PublicPerson } from './people.js'
import { Reply } from '../models/Reply.js'
import { Thread } from '../models/Thread.js'

/**
 * Shared by the Q&A (routes/questions.ts) and Campus Voice (routes/voice.ts) APIs, and by profiles (routes/users.ts).
 * Anonymous content never carries its author: `author` is null for everyone, the author included, who only gets `mine: true`.
 */

// Per student, counted across both kinds (a question and a voice post share the same budget).
// These are anti-spam rate limits, checked inside serialize(`post:<user>`) so parallel requests cannot pass them together.
export const LIMITS = {
  // New questions or voice posts per hour.
  threadsPerHour: 5,
  // Replies per 10 minutes.
  repliesPer10Min: 8,
}

// Short type aliases.
type Id = Types.ObjectId
type Kind = 'question' | 'voice'

/** Escapes regex special characters, so a search for "C++" is treated as text and not as a (possibly very slow) regex. */
export const escapeRegex = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
/** The date `ms` milliseconds ago, used for "in the last hour" queries. */
export const ago = (ms: number) => new Date(Date.now() - ms)

/** Fields of a Thread document that the JSON converter reads. */
export type ThreadDoc = { _id: Id; kind: string; title: string; body: string; courseCode?: string | null; category?: string | null; author: Id; anonymous: boolean; voters: Id[]; votes: number; replyCount: number; solved: boolean; createdAt: Date }
/** Fields of a Reply document that the JSON converter reads. */
export type ReplyDoc = { _id: Id; thread: Id; body: string; author: Id; anonymous: boolean; voters: Id[]; votes: number; accepted: boolean; createdAt: Date }

/** What the client receives for a thread. `me` is the signed-in student, used for mine and iVoted. */
export function threadJson(t: ThreadDoc, me: Id, authors: Map<string, PublicPerson>) {
  return {
    // ?? undefined turns a stored null into "field absent" in the JSON.
    id: t._id.toString(), kind: t.kind, title: t.title, body: t.body, courseCode: t.courseCode ?? undefined, category: t.category ?? undefined,
    // Anonymous: no author at all, even for admins. Otherwise the public profile, or null if the account is gone.
    author: t.anonymous ? null : (authors.get(t.author.toString()) ?? null),
    // mine lets the author edit or delete their own anonymous post without the author being revealed to others.
    mine: t.author.equals(me), createdAt: t.createdAt.getTime(),
    // The voters list itself is never sent, only whether the current student voted.
    votes: t.votes, iVoted: t.voters.some((v) => v.equals(me)), replyCount: t.replyCount, solved: t.solved,
  }
}

/** What the client receives for a reply. Same anonymity rules as threadJson. */
export function replyJson(r: ReplyDoc, me: Id, authors: Map<string, PublicPerson>) {
  return {
    id: r._id.toString(), threadId: r.thread.toString(), body: r.body,
    author: r.anonymous ? null : (authors.get(r.author.toString()) ?? null),
    mine: r.author.equals(me), createdAt: r.createdAt.getTime(),
    votes: r.votes, iVoted: r.voters.some((v) => v.equals(me)), accepted: r.accepted,
  }
}

/** A thread of the given kind, or 404: a question id never opens a voice post and the other way round. */
export async function findThread(id: string, kind: Kind, message: string) {
  // An invalid id would make Mongoose throw a CastError (500); answer 404 instead.
  if (!isValidObjectId(id)) throw new HttpError(404, 'not_found', message)
  const t = await Thread.findOne({ _id: id, kind })
  if (!t) throw new HttpError(404, 'not_found', message)
  return t
}

/** A reply whose thread is of the given kind, or 404. */
export async function findReply(id: string, kind: Kind, message: string) {
  if (!isValidObjectId(id)) throw new HttpError(404, 'not_found', message)
  const r = await Reply.findById(id)
  // The reply must exist and belong to a thread of the right kind.
  if (!r || !(await Thread.exists({ _id: r.thread, kind }))) throw new HttpError(404, 'not_found', message)
  return r
}
