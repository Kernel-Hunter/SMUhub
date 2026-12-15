// Express router: a mini app that holds the /api/notifications routes.
import { Router } from 'express'
// isValidObjectId checks an id looks like a MongoDB ObjectId; Types gives us the ObjectId type for TypeScript.
import { isValidObjectId, type Types } from 'mongoose'
// zod checks the shape of the request body before we use it.
import { z } from 'zod'
// HttpError: thrown with a status and a code; errorHandler (lib/errors.ts) turns it into the JSON error answer.
import { HttpError } from '../lib/errors.js'
// Notification model: one row per notification, with `user` = the student who receives it.
import { Notification } from '../models/Notification.js'

/**
 * Notifications API (US-23), mounted at /api/notifications behind requireAuth (see app.ts).
 * Every query is scoped to the signed-in student: ids that belong to someone else are ignored (read) or 404 (delete), never touched.
 * Rows are written by lib/notify.ts. The actor is never sent, so an anonymous reply cannot be traced from here.
 * Called by the React client through api.notifications in client/src/api/client.ts (list, read, remove).
 */

// list: how many notifications the bell shows at most. idsPerRead: the most ids one "mark as read" call may send.
// Exported for the tests.
export const LIMITS = { list: 30, idsPerRead: 100 }

// Body of POST /api/notifications/read: an optional list of at most 100 ids. No list means "all of mine".
const readInput = z.object({ ids: z.array(z.string()).max(LIMITS.idsPerRead).optional() })

// The 404 message, used for a malformed id, a missing one and someone else's alike.
const NOT_FOUND = 'Notification not found.'

// Short name for the MongoDB id type.
type Id = Types.ObjectId
// The fields of a notification this file reads, as stored in MongoDB.
type NotificationDoc = { _id: Id; kind: string; title: string; body?: string | null; link: string; readAt?: Date | null; createdAt: Date }

// In notificationJson below, `read` is true once readAt has a date. Dates are sent as numbers (milliseconds).
/** The client's AppNotification shape (client/src/api/types.ts). No actor, no recipient. */
const notificationJson = (n: NotificationDoc) => ({
  id: n._id.toString(), kind: n.kind, title: n.title, body: n.body ?? undefined, link: n.link, read: !!n.readAt, createdAt: n.createdAt.getTime(),
})

// How many of my notifications have not been read yet (readAt is still null).
const unreadCount = (me: Id) => Notification.countDocuments({ user: me, readAt: null })

// Builds the /api/notifications router. requireAuth runs before it (app.ts), so req.user is always set.
export function notificationsRouter() {
  const router = Router()

  // Newest first, with the unread count for the bell: GET /api/notifications
  // -> { notifications: AppNotification[], unread: number }. Signed-in student, own notifications only.
  router.get('/', async (req, res) => {
    // The signed-in student. Every query below filters on `user: me`.
    const me = req.user!._id
    // The list and the unread count are read at the same time (Promise.all).
    const [list, unread] = await Promise.all([Notification.find({ user: me }).sort({ createdAt: -1, _id: -1 }).limit(LIMITS.list), unreadCount(me)])
    res.json({ notifications: list.map(notificationJson), unread })
  })

  // Mark as read: POST /api/notifications/read { ids? }. Without ids, all of mine. Answers the new unread count.
  // -> { unread: number }. Signed-in student, own notifications only.
  router.post('/read', async (req, res) => {
    const me = req.user!._id
    // `?? {}` lets the client send no body at all.
    const parsed = readInput.safeParse(req.body ?? {})
    if (!parsed.success) throw new HttpError(400, 'invalid_input', 'Invalid notification list.')
    const { ids } = parsed.data
    // Only my notifications that are still unread. This `user: me` is what stops anyone from touching someone else's rows.
    const filter: Record<string, unknown> = { user: me, readAt: null }
    // Keep only well-formed ids; malformed ones are skipped instead of making MongoDB throw.
    if (ids) filter._id = { $in: ids.filter((id) => isValidObjectId(id)) }
    // Set readAt to now on every matching row in one query.
    await Notification.updateMany(filter, { readAt: new Date() })
    // Send back the new unread count so the bell updates at once.
    res.json({ unread: await unreadCount(me) })
  })

  // Dismiss one: DELETE /api/notifications/:id -> 204. Mine only; anything else is 404.
  // Signed-in student, own notifications only.
  router.delete('/:id', async (req, res) => {
    const id = req.params.id
    // A malformed id cannot exist, so 404 straight away.
    if (!isValidObjectId(id)) throw new HttpError(404, 'not_found', NOT_FOUND)
    // The filter has both the id AND `user: me`: someone else's notification simply matches nothing.
    const done = await Notification.deleteOne({ _id: id, user: req.user!._id })
    // Nothing deleted: it does not exist or it is not mine. Both give the same 404, so ids of other students' rows reveal nothing.
    if (done.deletedCount === 0) throw new HttpError(404, 'not_found', NOT_FOUND)
    res.status(204).end()
  })

  return router
}
