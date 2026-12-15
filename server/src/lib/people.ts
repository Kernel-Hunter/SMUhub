/**
 * lib/people.ts: loads the public profile of several students at once.
 *
 * Where it fits: routes that list content (questions, Campus Voice, resources...) collect the author ids, call
 * loadPeople() once, then look each author up in the returned Map. One query for the whole page instead of one
 * query per item (this avoids the "N+1 queries" performance problem).
 */
import type { Types } from 'mongoose'
// toClientUser turns a User document into the safe public shape (no email, no password hash).
import { User, toClientUser, type ClientUser } from '../models/User.js'

/** The public shape of a student (client/src/api/types.ts PublicUser). The email is never sent. */
export type PublicPerson = ClientUser

/** Loads the public profiles of the given users, keyed by id. Deleted users are simply missing. */
export async function loadPeople(ids: Types.ObjectId[]) {
  // Remove duplicate ids (the same author may appear many times on one page).
  const unique = [...new Set(ids.map((i) => i.toString()))]
  // One query: every user whose id is in the list.
  const users = await User.find({ _id: { $in: unique } })
  // Map from id string to public profile, for fast lookups.
  return new Map<string, PublicPerson>(users.map((u) => [u._id.toString(), toClientUser(u)]))
}

/** The person for `id`, or a neutral placeholder when the account was deleted (the client always expects someone). */
export const personOr = (people: Map<string, PublicPerson>, id: Types.ObjectId): PublicPerson =>
  people.get(id.toString()) ?? { id: id.toString(), name: 'Former student', major: '', year: 1 }
