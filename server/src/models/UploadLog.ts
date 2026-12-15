/**
 * models/UploadLog.ts: a record of uploads, used only for the "5 uploads per day" limit (collection "uploadlogs").
 *
 * Where it fits: routes/resources.ts writes a row after each saved upload and counts this student's rows of the
 * last 24 hours before accepting a new one. It is separate from Resource on purpose (see below).
 */
import { Schema, model } from 'mongoose'

/**
 * One row per saved upload, written by POST /api/resources and never touched by a delete, so removing a file does not
 * give an upload back. The daily upload limit counts these rows. Rows expire after 2 days (TTL index on createdAt).
 */
const uploadLogSchema = new Schema(
  {
    // The student who uploaded.
    user: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    // When the upload was saved.
    createdAt: { type: Date, default: Date.now },
  },
  { versionKey: false },
)
// Serves the count "this student's uploads since yesterday".
uploadLogSchema.index({ user: 1, createdAt: -1 })
// TTL: MongoDB deletes rows 2 days after createdAt. The limit only looks at 24 hours, so older rows are useless.
uploadLogSchema.index({ createdAt: 1 }, { expireAfterSeconds: 2 * 86_400 })

export const UploadLog = model('UploadLog', uploadLogSchema)
