/**
 * models/Thread.ts: questions (Q&A) and Campus Voice posts, stored together in the "threads" collection.
 *
 * Where it fits: routes/questions.ts works with kind 'question', routes/voice.ts with kind 'voice'. lib/threads.ts
 * makes sure one feature can never open the other's threads, and turns them into JSON. Answers are in models/Reply.ts.
 */
import { Schema, model } from 'mongoose'

/** Campus Voice topics. Same values as VoiceCategory in client/src/api/types.ts. */
export const VOICE_CATEGORIES = ['academics', 'facilities', 'admin', 'campus-life', 'praise', 'idea'] as const

/** A Q&A question (kind 'question', has a courseCode) or a Campus Voice post (kind 'voice', has a category). */
const threadSchema = new Schema(
  {
    // Which feature it belongs to. Indexed because every list query filters on kind.
    kind: { type: String, enum: ['question', 'voice'], default: 'question', index: true },
    // Short title, at most 140 characters.
    title: { type: String, required: true, trim: true, maxlength: 140 },
    // Full text, at most 4000 characters.
    body: { type: String, required: true, trim: true, maxlength: 4000 },
    // Course of a question, upper-case. Indexed to filter questions by course.
    courseCode: { type: String, trim: true, uppercase: true, index: true },
    // Topic of a voice post. Required only when kind is 'voice' (the function decides per document).
    category: { type: String, enum: VOICE_CATEGORIES, required: function (this: { kind?: string }) { return this.kind === 'voice' } },
    // Who wrote it. Always stored, even when anonymous, so the author can edit or delete it. Indexed for profiles.
    author: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    // Hides the author from everyone else (docs/BACKEND.md, Privacy). Only voice posts can be anonymous.
    anonymous: { type: Boolean, default: false },
    // Who upvoted, so a student can vote once. `votes` mirrors voters.length so lists can sort on it.
    voters: [{ type: Schema.Types.ObjectId, ref: 'User' }],
    votes: { type: Number, default: 0 },
    // Number of replies, kept as a counter so lists do not have to count the Reply collection.
    replyCount: { type: Number, default: 0 },
    // True when a question has an accepted answer.
    solved: { type: Boolean, default: false },
  },
  // Automatic createdAt and updatedAt, no "__v" field.
  { timestamps: true, versionKey: false },
)

export const Thread = model('Thread', threadSchema)
