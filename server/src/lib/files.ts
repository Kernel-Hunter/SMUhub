/**
 * lib/files.ts: everything about uploaded course files (PDFs, Office documents, images).
 *
 * Where it fits: routes/resources.ts receives an upload (multer keeps it in memory), calls checkFile() to make sure
 * it is a real, allowed file, saveFile() to store it in MongoDB GridFS, and filesBucket() to stream it back on download.
 * The Resource model keeps the file's metadata and the id returned by saveFile().
 *
 * Why it matters for security: a file named "notes.pdf" could really be a program or an HTML page. We look at the
 * first bytes of the file (the "magic number" every format starts with) to find its real type, and we refuse it
 * when that does not match the extension. We also clean the file name before showing or serving it.
 */
// createHash: SHA-256 fingerprint of a file, used to detect the same file uploaded twice.
import { createHash } from 'node:crypto'
// finished: waits until a stream has written everything (used when saving to GridFS).
import { finished } from 'node:stream/promises'
// mongoose gives access to the open connection and the GridFS driver; Types.ObjectId is the id type.
import mongoose, { Types } from 'mongoose'

/**
 * Checks and storage for uploaded course files (docs/BACKEND.md, Leaderboard integrity rules).
 * The type is decided from the bytes (magic numbers), never from the browser's MIME type; the name's extension must agree.
 */

// Upload rules. client/src/api/rules.ts keeps a copy of the same numbers so the page can show them.
export const FILE_RULES = {
  // The only extensions we accept: documents and images students actually share for courses.
  allowedExt: ['pdf', 'docx', 'pptx', 'xlsx', 'png', 'jpg'] as const,
  // Under 10 kB is almost always an empty or broken file, and an easy way to farm XP with junk uploads.
  minBytes: 10 * 1024,
  // 25 MB maximum, so one upload cannot fill the database.
  maxBytes: 25 * 1024 * 1024,
  // Anti-spam: at most 5 uploads per student per day.
  uploadsPerDay: 5,
  // Number of different students (who downloaded the file) whose "helpful" rating counts before the file becomes verified
  // and the uploader gets the verified XP bonus (see routes/resources.ts).
  verifyThreshold: 3,
} as const

// The allowed file types as a TypeScript type: 'pdf' | 'docx' | 'pptx' | 'xlsx' | 'png' | 'jpg'.
export type FileType = (typeof FILE_RULES.allowedExt)[number]

/** Served with the file. Comes from the detected type, never from what the browser sent. */
export const CONTENT_TYPES: Record<FileType, string> = {
  pdf: 'application/pdf',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  png: 'image/png',
  jpg: 'image/jpeg',
}

// Office files are ZIP archives; each kind keeps its content in its own folder.
const OOXML_DIR: Record<string, string> = { docx: 'word/', pptx: 'ppt/', xlsx: 'xl/' }
// The 8 bytes every PNG image starts with.
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
// True when the buffer starts with the given signature bytes (and is long enough to contain them).
const starts = (buf: Buffer, sig: Buffer | number[]) => buf.length >= sig.length && Buffer.from(sig).equals(buf.subarray(0, sig.length))

/** Extension of a file name, lower case, `jpeg` folded into `jpg`. Empty when there is none. */
export function extOf(name: string) {
  // Keep only the last part of a path (browsers may send "C:\Users\...\file.pdf"), on both "/" and "\".
  const base = name.split(/[\\/]/).pop() ?? ''
  // Position of the last dot. i > 0 means a name like ".pdf" (a hidden file with no real name) has no extension.
  const i = base.lastIndexOf('.')
  const ext = i > 0 ? base.slice(i + 1).toLowerCase() : ''
  return ext === 'jpeg' ? 'jpg' : ext
}

/**
 * Names of the entries in a ZIP archive, read from its central directory (no decompression).
 * null when the buffer is not a well-formed ZIP, or uses ZIP64 (never needed for a file under 25 MB).
 */
export function zipEntries(buf: Buffer): string[] | null {
  // Every ZIP starts with "PK\x03\x04" and the smallest possible ZIP is 22 bytes.
  if (!starts(buf, [0x50, 0x4b, 0x03, 0x04]) || buf.length < 22) return null
  // End of central directory record: 22 bytes plus a comment of up to 65535 bytes, at the very end.
  // Search backwards from the end for the end-of-central-directory signature (0x06054b50).
  let eocd = -1
  for (let p = buf.length - 22; p >= Math.max(0, buf.length - 22 - 0xffff); p--) {
    if (buf.readUInt32LE(p) === 0x06054b50) { eocd = p; break }
  }
  // Not found: not a valid ZIP.
  if (eocd < 0) return null
  // Read from the record: number of entries, size of the central directory, and where it starts.
  const count = buf.readUInt16LE(eocd + 10), size = buf.readUInt32LE(eocd + 12), offset = buf.readUInt32LE(eocd + 16)
  // Reject ZIP64 markers, a directory that points past the end record, or an absurd number of entries (cheap defence against crafted files).
  if (count === 0xffff || offset === 0xffffffff || offset + size > eocd || count > 20000) return null
  // Walk the central directory: one 46-byte header plus the name (and extra data) per entry.
  const names: string[] = []
  let p = offset
  for (let i = 0; i < count; i++) {
    // Every entry header must stay inside the buffer and start with the signature 0x02014b50.
    if (p + 46 > eocd || buf.readUInt32LE(p) !== 0x02014b50) return null
    // Lengths of this entry's name, extra field and comment.
    const n = buf.readUInt16LE(p + 28), extra = buf.readUInt16LE(p + 30), comment = buf.readUInt16LE(p + 32)
    if (p + 46 + n > eocd) return null
    // The entry name, for example "word/document.xml".
    names.push(buf.subarray(p + 46, p + 46 + n).toString('utf8'))
    // Jump to the next entry header.
    p += 46 + n + extra + comment
  }
  return names
}

/** The type the bytes really are, or null when it is none of the allowed ones. `ext` only decides between the Office kinds. */
export function sniff(buf: Buffer, ext: string): FileType | null {
  // Each check looks at the first bytes only. PDF files start with the text "%PDF-".
  if (starts(buf, Buffer.from('%PDF-'))) return 'pdf'
  if (starts(buf, PNG)) return 'png'
  // JPEG images start with the bytes FF D8 FF.
  if (starts(buf, [0xff, 0xd8, 0xff])) return 'jpg'
  // DOCX, PPTX and XLSX are all ZIP files, so the extension tells us which folder the archive must contain.
  const dir = OOXML_DIR[ext]
  if (!dir) return null
  const names = zipEntries(buf)
  // A real Office file has "[Content_Types].xml" and its own folder (word/, ppt/ or xl/). Otherwise refuse it.
  if (!names || !names.includes('[Content_Types].xml') || !names.some((n) => n.startsWith(dir))) return null
  // Macros are not allowed in .docx/.pptx/.xlsx (they belong in .docm, ...): refuse a file that carries some anyway.
  if (names.some((n) => /(^|\/)vbaProject\.bin$/i.test(n))) return null
  return ext as FileType
}

// Result of checkFile: either ok with the real type, or the reason it was refused.
export type FileCheck = { ok: true; ext: FileType } | { ok: false; error: 'too_small' | 'too_large' | 'bad_type' | 'type_mismatch' }

/** Size bounds, allowed extension, and bytes that match the extension. */
export function checkFile(buf: Buffer, name: string): FileCheck {
  // Cheapest checks first: size, then extension, then the bytes.
  if (buf.length > FILE_RULES.maxBytes) return { ok: false, error: 'too_large' }
  if (buf.length < FILE_RULES.minBytes) return { ok: false, error: 'too_small' }
  const ext = extOf(name)
  if (!(FILE_RULES.allowedExt as readonly string[]).includes(ext)) return { ok: false, error: 'bad_type' }
  // The bytes must really be the type the extension claims (a renamed .exe fails here).
  if (sniff(buf, ext) !== ext) return { ok: false, error: 'type_mismatch' }
  return { ok: true, ext: ext as FileType }
}

/** SHA-256 fingerprint of the bytes, in hex. Same file means same hash, so duplicates can be found. */
export const sha256 = (buf: Buffer) => createHash('sha256').update(buf).digest('hex')

/**
 * The name the file is stored and served under: no folders, no control or bidi characters (they can disguise
 * the extension), no characters Windows refuses, capped length, and always the detected extension.
 */
export function safeFileName(name: string, ext: FileType, fallback: string) {
  // NFC normalisation makes accented letters use one standard encoding, then the replaces below:
  // 1) remove control characters and invisible direction marks (they can make "gpj.exe" look like "exe.jpg"),
  // 2) replace characters Windows forbids in file names with "_", squeeze spaces, and trim dots and spaces at both ends.
  const clean = (s: string) => s.normalize('NFC')
    .replace(/[\u0000-\u001f\u007f-\u009f​-‏‪-‮⁦-⁩﻿]/g, '')
    .replace(/["*/:<>?\\|]/g, '_').replace(/\s+/g, ' ').trim().replace(/^[.\s]+|[.\s]+$/g, '')
  // The original name without folders and without its extension.
  const base = (name.split(/[\\/]/).pop() ?? '').replace(/\.[^.]*$/, '')
  // At most 100 characters (counted as real characters, not bytes). If nothing is left, use the fallback (the title), then "resource".
  const stem = [...clean(base)].slice(0, 100).join('') || [...clean(fallback).replace(/\s+/g, '_')].slice(0, 60).join('') || 'resource'
  // Always end with the detected extension, never the one the student typed.
  return `${stem}.${ext}`
}

/** GridFS bucket holding the files. Built on demand: the connection does not exist yet when the app is created. */
export function filesBucket() {
  // The native MongoDB database object behind the Mongoose connection.
  const db = mongoose.connection.db
  if (!db) throw new Error('MongoDB is not connected')
  // GridFS splits big files into 255 kB chunks stored in the "resources.files" and "resources.chunks" collections.
  return new mongoose.mongo.GridFSBucket(db, { bucketName: 'resources' })
}

/** Stores the bytes in GridFS and returns the new file's id. */
export async function saveFile(buf: Buffer, fileName: string, metadata: Record<string, unknown>) {
  // Open a write stream into GridFS; metadata (uploader, course...) is stored next to the file.
  const stream = filesBucket().openUploadStream(fileName, { metadata })
  // Write the whole buffer and close the stream.
  stream.end(buf)
  // Wait until GridFS has stored every chunk.
  await finished(stream)
  // The id GridFS gave the new file; the Resource document keeps it to find the file later.
  return stream.id as Types.ObjectId
}

/** Deletes a stored file. A file that is already gone is not an error. */
export async function deleteFile(id: Types.ObjectId) {
  try {
    await filesBucket().delete(id)
  } catch (err) {
    // Already deleted (for example by an earlier attempt): ignore. Any other error is real and is thrown again.
    if (!/file not found|FileNotFound/i.test(String((err as Error)?.message))) throw err
  }
}
