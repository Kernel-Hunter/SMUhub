/**
 * models/Resource.ts: three models for the shared course-file library.
 *   Resource (collection "resources"): the description of one uploaded file. The bytes themselves are in GridFS.
 *   Download (collection "downloads"): which students downloaded which file (needed before rating it).
 *   Rating   (collection "ratings"): "this file was helpful" votes, which pay XP and can verify a file.
 *
 * Where it fits: routes/resources.ts uses all three, lib/files.ts checks and stores the bytes, and lib/xp.ts pays
 * the uploader. Unique indexes here are what stop duplicates, even when two requests arrive at the same moment.
 */
import { Schema, model } from 'mongoose'
// The allowed file extensions, reused as the enum of the ext field.
import { FILE_RULES } from '../lib/files.js'

// The kinds of course material a file can be.
export const RESOURCE_KINDS = ['notes', 'exam', 'summary', 'slides', 'tutorial'] as const

/**
 * A course file shared in the library. The bytes live in GridFS (bucket `resources`, see lib/files.ts) under `fileId`.
 * `sha256` is unique: the same file can only be shared once, by anyone.
 */
const resourceSchema = new Schema(
  {
    // Title shown in the library, at most 120 characters.
    title: { type: String, required: true, trim: true, maxlength: 120 },
    // Optional description, at most 600 characters.
    description: { type: String, trim: true, maxlength: 600, default: '' },
    // The course it belongs to. Indexed because the library is filtered by course.
    courseCode: { type: String, required: true, index: true },
    // Type of material (one of RESOURCE_KINDS).
    kind: { type: String, enum: RESOURCE_KINDS, required: true },
    // Semester 1 or 2.
    semester: { type: String, enum: ['S1', 'S2'], required: true },
    // Academic year such as "2025-2026" (9 characters).
    academicYear: { type: String, required: true, maxlength: 9 },
    fileName: { type: String, required: true, maxlength: 120 }, // safe name, served in Content-Disposition
    ext: { type: String, enum: FILE_RULES.allowedExt, required: true }, // detected from the bytes
    // File size in bytes.
    size: { type: Number, required: true },
    // Fingerprint of the bytes. The unique index refuses a second upload of the same file (no XP for copies).
    sha256: { type: String, required: true, unique: true },
    // Id of the file in GridFS, used to stream it on download and delete it on removal.
    fileId: { type: Schema.Types.ObjectId, required: true },
    // Who uploaded it (receives the XP).
    uploader: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    downloads: { type: Number, default: 0 }, // distinct students other than the uploader
    helpful: { type: Number, default: 0 }, // distinct "helpful" ratings
    // True once enough paying ratings were reached (FILE_RULES.verifyThreshold).
    verified: { type: Boolean, default: false },
    // Upload date.
    createdAt: { type: Date, default: Date.now },
  },
  // No "__v" field.
  { versionKey: false },
)
// "Files of this uploader, newest first" (profile pages).
resourceSchema.index({ uploader: 1, createdAt: -1 })
// "Newest files first" (the library's default order).
resourceSchema.index({ createdAt: -1 })

/** A student downloaded a resource (at least once). Rating requires one. */
const downloadSchema = new Schema(
  {
    // Which file.
    resource: { type: Schema.Types.ObjectId, ref: 'Resource', required: true },
    // Which student. Indexed for "files I downloaded".
    user: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    // First download date.
    createdAt: { type: Date, default: Date.now },
  },
  { versionKey: false },
)
// Unique pair: one row per student and file, so downloading many times counts once.
downloadSchema.index({ resource: 1, user: 1 }, { unique: true })

/**
 * A student rated a resource helpful. Final: one per student and resource, never changed.
 * `paid` is true when the rating paid the uploader XP; only those count toward verification (a rater whose weekly
 * pair cap with the uploader is spent still counts in `helpful`, but cannot help verify the file).
 */
const ratingSchema = new Schema(
  {
    // Which file.
    resource: { type: Schema.Types.ObjectId, ref: 'Resource', required: true },
    // Who rated it.
    user: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    // See the comment above: whether this rating counts toward verification.
    paid: { type: Boolean, default: false },
    createdAt: { type: Date, default: Date.now },
  },
  { versionKey: false },
)
// Unique pair: a student can rate a file only once, even with parallel clicks.
ratingSchema.index({ resource: 1, user: 1 }, { unique: true })

// The three models used by routes/resources.ts.
export const Resource = model('Resource', resourceSchema)
export const Download = model('Download', downloadSchema)
export const Rating = model('Rating', ratingSchema)
