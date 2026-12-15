/**
 * lib/notify.ts: creates in-app notifications (the bell icon).
 *
 * Where it fits: a route finishes its real work (for example an answer is posted, a file is verified, an
 * announcement is published), then calls notify(), notifyMany() or notifyAnnouncement(). These write rows in the
 * Notification collection, and routes/notifications.ts lets each student read their own rows.
 */
// ObjectId type for user ids.
import type { Types } from 'mongoose'
// The Notification model and the list of allowed kinds (answer, announcement...).
import { Notification, type NotificationKind } from '../models/Notification.js'
// The User model, to find who follows a course.
import { User } from '../models/User.js'

/**
 * In-app notifications (US-23), written after an action succeeded. Same rules as docs/BACKEND.md:
 * never about your own action, never an error for the request that triggered it (failures are logged, the action stands),
 * and anonymous content never stores its author: the row's actor is null and the text names nobody.
 */

// Short alias for the ObjectId type.
type Id = Types.ObjectId

// Maximum number of notifications one action can create, so one announcement cannot write thousands of rows at once.
export const FANOUT_CAP = 500

/** What a caller describes; row() turns it into a database document. */
export type NotifyInput = {
  /** Category, used by the client for the icon and filtering. */
  kind: NotificationKind
  /** Main text line. */
  title: string
  /** Optional second line (an excerpt). */
  body?: string
  /** Client path the notification opens, e.g. /qa/<id>. */
  link: string
  /** Who caused it. Used for the self check; 'system' for nobody (a verified file). */
  actor?: Id | 'system' | null
  /** The actor posted anonymously: checked against the recipient, then not stored. */
  anonymous?: boolean
}

// Cuts long text to max characters and adds "...", so a huge title cannot bloat the notification list.
const short = (s: string, max: number) => (s.length > max ? `${s.slice(0, max - 3).trimEnd()}...` : s)

/** Builds the document to insert for one recipient. */
function row(user: Id, { kind, title, body, link, actor, anonymous }: NotifyInput) {
  return {
    user, kind, title: short(title, 200), body: body === undefined ? undefined : short(body, 300), link,
    // Store no actor for anonymous content or system events, so the author of an anonymous post can never be found from it.
    actor: anonymous || !actor || actor === 'system' ? null : actor,
  }
}

// True when the recipient is the person who did the action: nobody is notified about their own action.
const isSelf = (user: Id, actor: NotifyInput['actor']) => !!actor && actor !== 'system' && actor.equals(user)

/** One notification for one student. Never throws. */
export async function notify(user: Id, input: NotifyInput): Promise<void> {
  try {
    if (isSelf(user, input.actor)) return
    await Notification.create(row(user, input))
  } catch (err) {
    // A failed notification must not turn a successful action (the answer was saved) into an error for the student.
    console.error('[notify] could not save a notification:', err)
  }
}

/** The same notification for several students, in one insertMany. The actor is left out, at most FANOUT_CAP rows. Never throws. */
export async function notifyMany(users: Id[], input: NotifyInput): Promise<void> {
  try {
    // Remove the actor and duplicates (seen.add returns the Set, which is truthy), then keep at most FANOUT_CAP.
    const seen = new Set<string>()
    const to = users.filter((u) => !isSelf(u, input.actor) && !seen.has(u.toString()) && seen.add(u.toString())).slice(0, FANOUT_CAP)
    // One database call for all rows. ordered: false keeps inserting the others if one row fails.
    if (to.length) await Notification.insertMany(to.map((u) => row(u, input)), { ordered: false })
  } catch (err) {
    console.error('[notify] could not save notifications:', err)
  }
}

/** A new announcement: everyone following its course, or everyone when it is pinned, never its author. Capped at FANOUT_CAP. */
export async function notifyAnnouncement(a: { title: string; body: string; courseCode?: string | null; pinned?: boolean | null; author: Id }): Promise<void> {
  try {
    // Not pinned and no course: nobody in particular to tell.
    if (!a.pinned && !a.courseCode) return
    // Pinned: every user except the author. Course announcement: only users whose courses list contains that course.
    const filter = a.pinned ? { _id: { $ne: a.author } } : { _id: { $ne: a.author }, courses: a.courseCode }
    // Load only the ids (projection { _id: 1 }), newest accounts first, at most FANOUT_CAP of them.
    const users = await User.find(filter, { _id: 1 }).sort({ _id: -1 }).limit(FANOUT_CAP)
    const title = a.pinned ? `Pinned: ${a.title}` : `New in ${a.courseCode}: ${a.title}`
    await notifyMany(users.map((u) => u._id as Id), { kind: 'announcement', title, body: a.body, link: '/events', actor: a.author })
  } catch (err) {
    console.error('[notify] could not reach announcement followers:', err)
  }
}
