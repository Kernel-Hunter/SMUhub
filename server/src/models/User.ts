/**
 * models/User.ts: student accounts (collection "users").
 *
 * Where it fits: routes/auth.ts creates users and checks passwords, requireAuth loads the signed-in user on every
 * request, and most routes read names for display. This file also defines the only shapes in which a user may
 * leave the server (toPublicUser for the account owner, toClientUser for other students), so private data such as
 * the password hash or the email is never sent by mistake.
 */
// Schema and model as usual; the two types let TypeScript work out the document type from the schema.
import { Schema, model, type HydratedDocumentFromSchema, type InferSchemaType } from 'mongoose'
// Used to validate the list of followed courses.
import { isCourseCode } from '../lib/courses.js'

const userSchema = new Schema(
  {
    // Login and identity. unique index: two accounts can never share an email (enforced by MongoDB, even under races).
    // lowercase + trim so "Ali@SMU.tn " and "ali@smu.tn" are the same. 254 is the longest valid email address.
    email: { type: String, required: true, unique: true, lowercase: true, trim: true, maxlength: 254 },
    // select: false keeps the hash out of every query unless asked for with .select('+passwordHash').
    // The bcrypt hash of the password (lib/password.ts), never the password itself.
    passwordHash: { type: String, required: true, select: false },
    // Names shown to other students, at most 50 characters each.
    firstName: { type: String, required: true, trim: true, maxlength: 50 },
    lastName: { type: String, required: true, trim: true, maxlength: 50 },
    // Field of study, optional.
    major: { type: String, trim: true, maxlength: 60, default: '' },
    // Year of study, from 1 to 6.
    year: { type: Number, min: 1, max: 6, default: 1 },
    // Short profile text.
    bio: { type: String, trim: true, maxlength: 240, default: '' },
    // Courses the student follows (for course announcements). Custom validator: at most 12, and every code must exist.
    courses: {
      type: [{ type: String, trim: true, uppercase: true }],
      default: [],
      validate: { validator: (v: string[]) => v.length <= 12 && v.every(isCourseCode), message: 'Unknown course code or more than 12 courses' },
    },
    // Permissions: student (default), alumni (graduates: blocked from some features, see blockAlumni, but can pin announcements)
    // or admin (can pin announcements and delete other people's content).
    role: { type: String, enum: ['student', 'alumni', 'admin'], default: 'student' },
    // No default on purpose: accounts created before sign-up existed have no field and count as verified.
    // Only POST /api/auth/register writes false; only `emailVerified === false` blocks a login.
    emailVerified: { type: Boolean },
    // Copied into the session token (claim "tv"). Raising it ends every session issued before (password reset).
    tokenVersion: { type: Number, min: 0, default: 0 },
  },
  // Only createdAt (account creation date), no updatedAt, no "__v" field.
  { timestamps: { createdAt: true, updatedAt: false }, versionKey: false },
)

// TypeScript type of the plain fields, inferred from the schema (no need to write it twice).
export type UserFields = InferSchemaType<typeof userSchema>
// TypeScript type of a full Mongoose document (fields plus methods like save()). req.user has this type.
export type UserDoc = HydratedDocumentFromSchema<typeof userSchema>

/** The only shape the API ever returns for a user. Never includes passwordHash. */
// Sent only to the account owner (login, /api/auth/me), which is why it may include the email.
export type PublicUserDto = {
  id: string
  email: string
  firstName: string
  lastName: string
  major: string
  year: number
  createdAt: string
}

/** Builds PublicUserDto field by field (an allow-list), so a new private field is never sent by accident. */
export function toPublicUser(u: UserDoc): PublicUserDto {
  return {
    id: u._id.toString(),
    email: u.email,
    firstName: u.firstName,
    lastName: u.lastName,
    // Fallbacks for old documents that miss a field.
    major: u.major ?? '',
    year: u.year ?? 1,
    createdAt: (u.createdAt ?? new Date()).toISOString(),
  }
}

/**
 * The public shape other students see (client/src/api/types.ts PublicUser). Never includes the email, nor any part of it:
 * with only three allowed domains, the part before the @ is the address.
 */
export type ClientUser = { id: string; name: string; major: string; year: number; alumni?: boolean }

/** Builds ClientUser from a user. Accepts any object with these fields, so lean query results work too. */
export function toClientUser(u: { _id: { toString(): string }; firstName: string; lastName: string; major?: string | null; year?: number | null; role?: string | null }): ClientUser {
  // alumni lets the client show the alumni badge.
  return { id: u._id.toString(), name: `${u.firstName} ${u.lastName}`, major: u.major ?? '', year: u.year ?? 1, alumni: u.role === 'alumni' }
}

// Safety net in case a document is ever passed to res.json() directly.
// toJSON runs whenever a document is turned into JSON; the transform deletes the hash from the output.
userSchema.set('toJSON', {
  transform: (_doc, ret: Record<string, unknown>) => {
    delete ret.passwordHash
    return ret
  },
})

// The model used everywhere to query the "users" collection.
export const User = model('User', userSchema)
