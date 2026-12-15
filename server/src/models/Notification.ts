/**
 * models/Notification.ts: in-app notifications (collection "notifications").
 *
 * Where it fits: lib/notify.ts is the only writer. routes/notifications.ts lists a student's own notifications,
 * counts the unread ones and marks them read. Old rows delete themselves after 60 days (TTL index below).
 */
import { Schema, model } from 'mongoose'

/** What a notification is about. Same values as NotificationKind in client/src/api/types.ts. */
export const NOTIFICATION_KINDS = [
  'answer', 'voice_reply', 'answer_accepted', 'resource_helpful', 'resource_verified',
  'rental_request', 'rental_accepted', 'rental_declined', 'announcement',
] as const
// TypeScript type: one of the strings above.
export type NotificationKind = (typeof NOTIFICATION_KINDS)[number]

// How long a notification is kept, in days. Keeps the collection small.
export const NOTIFICATION_TTL_DAYS = 60

/**
 * An in-app notification for one student (US-23). Written only through lib/notify.ts.
 * `actor` is who caused it, for moderation only: it is never sent to the client, and it is null for anonymous content and the system.
 * Deleted by MongoDB 60 days after creation (TTL index).
 */
const notificationSchema = new Schema(
  {
    user: { type: Schema.Types.ObjectId, ref: 'User', required: true }, // the recipient
    // Category (one of NOTIFICATION_KINDS), used by the client for the icon.
    kind: { type: String, enum: NOTIFICATION_KINDS, required: true },
    // Main line, at most 200 characters (lib/notify.ts shortens longer text).
    title: { type: String, required: true, maxlength: 200 },
    // Optional second line, at most 300 characters.
    body: { type: String, maxlength: 300 },
    link: { type: String, required: true, maxlength: 200 }, // a client path, e.g. /qa/<id>
    // Who caused it (see the comment above the schema). null for anonymous content and system events.
    actor: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    // When the student read it. null means unread.
    readAt: { type: Date, default: null },
  },
  // Only createdAt is needed (rows are not edited except readAt). No "__v" field.
  { timestamps: { createdAt: true, updatedAt: false }, versionKey: false },
)
// The list and the unread count are both "this student's notifications": the compound index serves them (and any query on `user`).
notificationSchema.index({ user: 1, createdAt: -1 })
// TTL (time to live) index: MongoDB deletes each row automatically 60 days after its createdAt.
notificationSchema.index({ createdAt: 1 }, { expireAfterSeconds: NOTIFICATION_TTL_DAYS * 86_400 })

export const Notification = model('Notification', notificationSchema)
