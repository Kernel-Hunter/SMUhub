/**
 * models/Reply.ts: answers to Q&A questions and replies to Campus Voice posts (collection "replies").
 *
 * Where it fits: routes/questions.ts and routes/voice.ts create, vote on and accept replies; lib/threads.ts
 * turns them into JSON and hides the author when anonymous.
 */
import { Schema, model } from 'mongoose'

/** An answer to a question, or a reply to a Campus Voice post (only those can be anonymous). */
const replySchema = new Schema(
  {
    // The Thread (question or voice post) this reply belongs to. Indexed to load all replies of a thread.
    thread: { type: Schema.Types.ObjectId, ref: 'Thread', required: true, index: true },
    // The text, at most 3000 characters.
    body: { type: String, required: true, trim: true, maxlength: 3000 },
    // Who wrote it. Always stored (for moderation and "mine"), even when anonymous. Indexed for profile pages.
    author: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    // True: the author is never shown to other students.
    anonymous: { type: Boolean, default: false },
    // Who upvoted, so each student can vote only once.
    voters: [{ type: Schema.Types.ObjectId, ref: 'User' }],
    // Number of votes (equal to voters.length), stored so lists can sort without counting arrays.
    votes: { type: Number, default: 0 },
    // True when the asker marked this answer as the accepted one (pays XP to its author).
    accepted: { type: Boolean, default: false },
  },
  // Automatic createdAt and updatedAt, no "__v" field.
  { timestamps: true, versionKey: false },
)

export const Reply = model('Reply', replySchema)
