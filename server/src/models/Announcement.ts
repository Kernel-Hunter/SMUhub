/**
 * models/Announcement.ts: the Mongoose model for announcements (short notices shown in the events feed).
 *
 * Where it fits: routes/announcements.ts creates, lists and deletes them; lib/notify.ts tells course followers
 * about new ones. A Mongoose model is the bridge between our code and one MongoDB collection ("announcements").
 * The schema says which fields a document has, their types and their limits; Mongoose checks them before saving.
 */
// Schema describes the document shape; model creates the class used to query the collection.
import { Schema, model } from 'mongoose'

/** A short dated notice ("Library closed Friday", "Lab moved to room B12"). Not a calendar entry: see Event for those. */
const announcementSchema = new Schema(
  {
    // Headline. Required, spaces trimmed, at most 120 characters so cards stay readable.
    title: { type: String, required: true, trim: true, maxlength: 120 },
    // Full text. Required, at most 2000 characters (limits abuse and page size).
    body: { type: String, required: true, trim: true, maxlength: 2000 },
    // Optional course (e.g. "CS224"), stored upper-case so "cs224" and "CS224" are the same. Empty means campus-wide.
    courseCode: { type: String, trim: true, uppercase: true },
    // Who wrote it: a reference (ref) to a User document. Indexed to find a user's announcements quickly.
    author: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    // Only an admin or an alumni can pin (checked in routes/announcements.ts). Pinned notices stay on top of the feed.
    pinned: { type: Boolean, default: false },
    // Hidden from the feed after this date. No date: shown until deleted.
    expiresAt: { type: Date },
  },
  // timestamps: Mongoose adds and maintains createdAt and updatedAt. versionKey: false removes the internal "__v" field.
  { timestamps: true, versionKey: false },
)
// Compound index matching the feed order: pinned first, then newest first. The database can read it already sorted.
announcementSchema.index({ pinned: -1, createdAt: -1 })

// The model: Announcement.find(), Announcement.create()... work on the "announcements" collection.
export const Announcement = model('Announcement', announcementSchema)
