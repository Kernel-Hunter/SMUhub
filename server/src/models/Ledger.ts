/**
 * models/Ledger.ts: the XP ledger (collection "ledgers"), the single source of truth for every student's XP.
 *
 * Where it fits: only lib/xp.ts writes here (award() and compensate()). The leaderboard and profiles read sums from
 * it. Like an accounting book, rows are only ever added: the code below makes Mongoose refuse any update or delete,
 * so nobody (not even a bug in a route) can quietly change someone's XP history.
 */
import { Schema, model } from 'mongoose'

/** Kinds of XP rows. Same values as XpKind in client/src/api/types.ts. */
export const XP_KINDS = [
  'resource_verified', 'resource_helpful', 'answer_accepted', 'answer_upvoted',
  'question_upvoted', 'voice_upvoted', 'removal_penalty',
] as const
// The TypeScript type made from the list above: one of those seven strings.
export type XpKind = (typeof XP_KINDS)[number]

/**
 * Append-only XP ledger: a student's XP is the sum of their rows. Rows are only ever inserted,
 * through award() and compensate() in lib/xp.ts. Corrections are new negative rows, never edits.
 */
const ledgerSchema = new Schema(
  {
    user: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true }, // who earns
    actor: { type: Schema.Types.ObjectId, ref: 'User', default: null }, // who caused it; null = the system
    // What the points are for (one of XP_KINDS).
    kind: { type: String, enum: XP_KINDS, required: true },
    // Points of this row: positive for a reward, negative for a removal penalty.
    points: { type: Number, required: true },
    // Unique index: MongoDB itself refuses a second row with the same refKey, even if two requests race.
    refKey: { type: String, required: true, unique: true }, // one event pays once
    // Text shown in the student's XP history (e.g. "Helpful: Linear Algebra notes").
    label: { type: String, required: true, maxlength: 200 },
    // When the points were earned. Indexed for "this week" leaderboards.
    createdAt: { type: Date, default: Date.now, index: true },
  },
  // No "__v" field (rows are never updated, so no version is needed).
  { versionKey: false },
)
// Serves the daily-cap sum and xpOf(): "this student's rows, newest first".
ledgerSchema.index({ user: 1, createdAt: -1 })
// Serves the pair cap: "rows from this actor to this student in the last 7 days".
ledgerSchema.index({ actor: 1, user: 1, createdAt: -1 })

// Block every update and delete the app could issue. Only inserts go through.
// A Mongoose "pre" hook runs before the operation; throwing in it cancels the operation.
const appendOnly = () => { throw new Error('The XP ledger is append-only: add a compensating row instead.') }
// updateOne and deleteOne exist both on a document (doc.deleteOne()) and on the model (Ledger.deleteOne()): block both.
for (const op of ['updateOne', 'deleteOne'] as const) ledgerSchema.pre(op, { document: true, query: true }, appendOnly)
// Every other query that could change or remove rows.
for (const op of ['updateMany', 'findOneAndUpdate', 'replaceOne', 'findOneAndReplace', 'deleteMany', 'findOneAndDelete'] as const) ledgerSchema.pre(op, appendOnly)
// Bulk operations could also contain updates or deletes.
ledgerSchema.pre('bulkWrite', appendOnly)
// save() on a new document is an insert (allowed); save() on a loaded document would be an update (refused).
ledgerSchema.pre('save', function () { if (!this.isNew) appendOnly() })

// The model lib/xp.ts uses.
export const Ledger = model('Ledger', ledgerSchema)
