/**
 * models/Event.ts: the Mongoose model for calendar entries (collection "events").
 *
 * Where it fits: routes/events.ts lists upcoming events, creates them and lets students join ("going").
 * The schema validates every field before MongoDB stores it.
 */
import { Schema, model } from 'mongoose'

/** A calendar entry: a campus event, an exam or project deadline, or a club meetup. */
const eventSchema = new Schema(
  {
    // Name of the event. Required, at most 100 characters.
    title: { type: String, required: true, trim: true, maxlength: 100 },
    // Type of entry. enum: only these three values are accepted, anything else fails validation.
    kind: { type: String, enum: ['event', 'deadline', 'club'], required: true },
    // Date and time it starts. Indexed because the calendar filters and sorts by date.
    startsAt: { type: Date, required: true, index: true },
    // Where it happens. "TBA" (to be announced) when not given.
    location: { type: String, trim: true, maxlength: 80, default: 'TBA' },
    // Optional related course, stored upper-case.
    courseCode: { type: String, trim: true, uppercase: true },
    // Optional details, at most 500 characters.
    description: { type: String, trim: true, maxlength: 500, default: '' },
    // Who created it. Indexed to list a user's events and check ownership quickly.
    author: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    // Who joined, so a student counts once. `going` mirrors goers.length so lists can show it cheaply.
    goers: [{ type: Schema.Types.ObjectId, ref: 'User' }],
    // Number of students going (kept equal to goers.length by the route).
    going: { type: Number, default: 0 },
  },
  // Automatic createdAt and updatedAt, no "__v" field.
  { timestamps: true, versionKey: false },
)

// The model used by the routes to query the "events" collection.
export const Event = model('Event', eventSchema)
