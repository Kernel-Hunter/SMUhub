// Express router, and RequestHandler: the type of a middleware function (req, res, next).
import { Router, type RequestHandler } from 'express'
// multer reads multipart/form-data bodies, the format browsers use to upload files.
import multer from 'multer'
// pipeline streams data from one place to another (here: from the database to the browser) and reports errors.
import { pipeline } from 'node:stream/promises'
// isValidObjectId checks an id looks like a MongoDB ObjectId; Types gives us the ObjectId type for TypeScript.
import { isValidObjectId, type Types } from 'mongoose'
// zod checks the shape of the request body and query string before we use them.
import { z } from 'zod'
// HttpError: thrown with a status and a code; errorHandler (lib/errors.ts) turns it into the JSON error answer.
import { HttpError } from '../lib/errors.js'
// isCourseCode: true only for a course that exists in the catalogue.
import { isCourseCode } from '../lib/courses.js'
// File helpers (lib/files.ts): allowed types and sizes, the byte-level type check, GridFS storage, SHA-256 hashing.
import { CONTENT_TYPES, FILE_RULES, checkFile, deleteFile, filesBucket, safeFileName, saveFile, sha256 } from '../lib/files.js'
// notify: creates an in-app notification. It never throws.
import { notify } from '../lib/notify.js'
// serialize: runs tasks with the same key one after the other (used for the daily upload limit).
import { serialize } from '../lib/serial.js'
// loadPeople and personOr: load the public profile (never the email) of each uploader.
import { loadPeople, personOr } from '../lib/people.js'
// XP helpers (lib/xp.ts): award() gives XP, compensate() takes it back, pairCapSpent() checks the weekly pair cap.
import { DAY, XP_RULES, award, compensate, pairCapSpent } from '../lib/xp.js'
// Resource: a shared file's details. Download: who downloaded what. Rating: who rated what. RESOURCE_KINDS: allowed kinds.
import { Download, RESOURCE_KINDS, Rating, Resource } from '../models/Resource.js'
// UploadLog: one row per successful upload, never deleted by hand (it expires by itself after 2 days).
import { UploadLog } from '../models/UploadLog.js'

/**
 * Resources library, mounted at /api/resources behind requireAuth (see app.ts).
 * Same rules as docs/BACKEND.md: allowed types checked on the bytes,
 * 10 KB to 25 MB, SHA-256 duplicates refused, 5 uploads per student per 24 h (counted in UploadLog, so deleting a file
 * gives no upload back), one upload in flight per student; rate only what you downloaded, never your own file, once.
 * Each rating pays the uploader through award(); the third rating that paid XP verifies the file (bonus from 'system').
 * Removing a file takes back the XP it earned with a compensating ledger row (compensate()).
 * Called by the React client through api.resources in client/src/api/client.ts (list, get, upload, download, update,
 * rate, remove).
 * Why so many rules: shared files pay XP, and XP decides the leaderboard. Each rule closes a way to cheat: uploading
 * the same file again, uploading junk, rating your own file, rating without downloading, or friends rating each
 * other's files over and over.
 * Files are stored in MongoDB GridFS (the database's built-in file storage), not on the server's disk.
 */

// Collapses every run of spaces, tabs and new lines into one space (for the title).
const oneLine = (s: string) => s.replace(/\s+/g, ' ').trim()
// Removes \r, keeps at most one empty line in a row, and trims (for the multi-line description).
const block = (s: string) => s.replace(/\r/g, '').replace(/\n{3,}/g, '\n\n').trim()
// Escapes the special characters of a regular expression, so a search for "c++" or "." matches those exact characters.
const escapeRegex = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
// True for MongoDB's "duplicate key" error (code 11000): a unique index refused an insert.
const isDuplicateKey = (err: unknown) => (err as { code?: number } | null)?.code === 11000

// The details sent with an upload (the form fields next to the file).
// - title: cleaned to one line, then 6 to 120 characters.
// - description: optional, cleaned like a text block, at most 600 characters.
// - courseCode: required, upper-cased, must be a real course.
// - kind: one of RESOURCE_KINDS (notes, exam, summary, slides, tutorial).
// - semester: S1 or S2.
// - academicYear: like 2025/26 (four digits, a slash, two digits).
const meta = z.object({
  title: z.string().max(500).transform(oneLine).pipe(z.string().min(6).max(120)),
  description: z.string().max(3000).optional().transform((s) => block(s ?? '')).pipe(z.string().max(600)),
  courseCode: z.string().trim().toUpperCase().refine(isCourseCode),
  kind: z.enum(RESOURCE_KINDS),
  semester: z.enum(['S1', 'S2']),
  academicYear: z.string().trim().regex(/^\d{4}\/\d{2}$/),
})
// Same rules for an edit; absent fields stay as they are. Unknown fields (file, counters, verified) are dropped.
const metaPatch = meta.partial()
// The client sends empty strings for "any".
// Turns '' into undefined, so an empty filter means "no filter".
const blank = (v: unknown) => (v === '' ? undefined : v)
// Query string of GET /api/resources. Every field is optional.
// - q: free-text search, 100 characters max.
// - course: a course code.
// - kind: one of RESOURCE_KINDS.
// - semester: S1 or S2.
// - sort: newest (default), most helpful, or most downloaded.
const listQuery = z.object({
  q: z.string().max(100).optional(),
  course: z.preprocess(blank, z.string().max(10).optional()),
  kind: z.preprocess(blank, z.enum(RESOURCE_KINDS).optional()),
  semester: z.preprocess(blank, z.enum(['S1', 'S2']).optional()),
  sort: z.preprocess(blank, z.enum(['new', 'top', 'downloads']).default('new')),
})

// The 404 message, used both for a malformed id and for an id that does not exist.
const NOT_FOUND = 'File not found.'
// Error code and message for each detail field that can fail.
const META_ERRORS: Record<string, [string, string]> = {
  title: ['bad_title', 'Give your file a clear title (at least 6 characters).'],
  description: ['bad_description', 'The description can be 600 characters at most.'],
  courseCode: ['bad_course', 'Pick a valid course.'],
  academicYear: ['bad_year', 'Write the academic year like 2025/26.'],
}
// FILE_ERRORS: status, code and message for each reason checkFile can refuse a file.
// 413 Payload Too Large and 415 Unsupported Media Type are the standard HTTP codes for these cases.
const FILE_ERRORS: Record<string, [number, string, string]> = {
  too_small: [400, 'too_small', 'This file is too small to be a real resource (10 KB min).'],
  too_large: [413, 'too_large', 'The file is larger than 25 MB.'],
  bad_type: [415, 'bad_type', `Only ${FILE_RULES.allowedExt.join(', ').toUpperCase()} files are accepted.`],
  type_mismatch: [415, 'type_mismatch', 'The file content does not match its extension.'],
}
// Builds the 400 error for the first detail field that failed.
const metaError = (err: z.ZodError) => {
  const [code, message] = META_ERRORS[String(err.issues[0]?.path[0])] ?? ['invalid_input', 'Check the file details.']
  return new HttpError(400, code, message)
}
// The 429 error for the daily upload limit (used in two places).
const rateLimited = () => new HttpError(429, 'rate_limited', `You reached the limit of ${FILE_RULES.uploadsPerDay} files per day. Come back tomorrow.`)
// The 409 error for a file that was already shared. Duplicates earn nothing, so nobody can farm XP by re-uploading.
const duplicate = () => new HttpError(409, 'duplicate', 'This exact file was already shared. Duplicates earn no points.')

// Short name for the MongoDB id type.
type Id = Types.ObjectId
// The fields of a resource this file reads, as stored in MongoDB.
export type ResourceDoc = {
  _id: Id; title: string; description?: string | null; courseCode: string; kind: string; semester: string; academicYear: string
  fileName: string; ext: string; size: number; fileId: Id; uploader: Id; downloads: number; helpful: number; verified: boolean; createdAt: Date
}

/** The client's Resource shape, as seen by `me`. Never carries the hash, the file id or an email. */
export async function resourcesJson(docs: ResourceDoc[], me: Id) {
  // The ids of all resources in the list.
  const ids = docs.map((r) => r._id)
  // Three reads at the same time, each one query for the whole list.
  // - Which of these files I downloaded (rating needs a download first).
  // - Which of these files I already rated.
  // - The uploaders' public profiles.
  const [downloaded, rated, people] = await Promise.all([
    Download.find({ user: me, resource: { $in: ids } }).select('resource'),
    Rating.find({ user: me, resource: { $in: ids } }).select('resource'),
    loadPeople(docs.map((r) => r.uploader)),
  ])
  // Sets of ids, for a quick "did I?" lookup per file.
  const dl = new Set(downloaded.map((d) => d.resource.toString())), voted = new Set(rated.map((d) => d.resource.toString()))
  return docs.map((r) => {
    const id = r._id.toString()
    // Only safe fields are listed one by one, so the hash, the GridFS file id or an email can never leak by accident.
    // In the object below, mine: I uploaded it. iVoted: I rated it. iDownloaded: I downloaded it. The client uses them to show or hide buttons.
    return {
      id, title: r.title, description: r.description ?? '', courseCode: r.courseCode, kind: r.kind, semester: r.semester, academicYear: r.academicYear,
      fileName: r.fileName, fileSize: r.size, ext: r.ext, uploader: personOr(people, r.uploader), createdAt: r.createdAt.getTime(),
      downloads: r.downloads, helpful: r.helpful, verified: r.verified, mine: r.uploader.equals(me), iVoted: voted.has(id), iDownloaded: dl.has(id),
    }
  })
}
// The same shape for a single resource.
const oneJson = async (r: ResourceDoc, me: Id) => (await resourcesJson([r], me))[0]

// Loads a resource by id, or throws 404 (a malformed id would make MongoDB throw, so it is checked first).
async function findResource(id: string) {
  if (!isValidObjectId(id)) throw new HttpError(404, 'not_found', NOT_FOUND)
  const r = await Resource.findById(id)
  if (!r) throw new HttpError(404, 'not_found', NOT_FOUND)
  return r
}

// Saved uploads, from the append-only log: a deleted file still counts.
// How many files this student uploaded in the last 24 hours, counted in UploadLog.
const uploadsToday = (me: Id) => UploadLog.countDocuments({ user: me, createdAt: { $gt: new Date(Date.now() - DAY) } })

// Uploads are read into memory (up to 25 MB each), so the number of bodies being read at once is capped before multer
// starts: one per student, UPLOAD_SLOTS.global in all. Counted in this process only, like serialize().
// At most 6 uploads may be read into memory at the same time, across all students. Exported for the tests.
export const UPLOAD_SLOTS = { global: 6 }
// Ids of the students with an upload in progress.
const uploading = new Set<string>()
/** Uploads currently holding a slot (tests and diagnostics). */
export const uploadsInFlight = () => uploading.size

// Middleware that runs BEFORE the file is read, so a refused upload costs no memory.
const uploadSlot: RequestHandler = (req, res, next) => {
  // The signed-in student's id as a string.
  const me = req.user!._id.toString()
  // One upload at a time per student: 429 if they already have one in progress.
  if (uploading.has(me)) throw new HttpError(429, 'upload_in_progress', 'Your previous upload is still in progress. Wait for it to finish.')
  // Server-wide cap reached: 503 Service Unavailable, try again later.
  if (uploading.size >= UPLOAD_SLOTS.global) throw new HttpError(503, 'busy', 'The server is busy. Try again in a minute.')
  // Take a slot.
  uploading.add(me)
  // 'close' fires once the response is sent (success or error) and when the client aborts, so the slot is always freed.
  // The request's own 'close' is not enough: it fires as soon as the body has been read, before the file is saved.
  // Gives the slot back.
  const release = () => { uploading.delete(me) }
  res.once('close', release)
  // Also give it back if the request itself fails.
  req.once('error', release)
  // Continue to the next middleware.
  next()
}

// Multipart, kept in memory (25 MB max), one file in the field `file`. File names are read as UTF-8.
// multer settings. storage: keep the file in memory (req.file.buffer) instead of writing it to disk.
// limits, checked while reading: 25 MB file, one file, at most 10 text fields of 8 KB each, 12 parts in total.
// Anything bigger is cut off early, so a huge or odd body cannot fill the server's memory.
// .single('file'): accept exactly one file, in the form field named "file".
const multipart = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: FILE_RULES.maxBytes, files: 1, fields: 10, fieldSize: 8 * 1024, parts: 12 },
  defParamCharset: 'utf8',
}).single('file')

// Runs multer and turns its errors into our own HttpError answers.
const parseUpload: RequestHandler = (req, res, next) => {
  multipart(req, res, (err: unknown) => {
    // No error: the file is in req.file and the text fields in req.body.
    if (!err) return next()
    if (err instanceof multer.MulterError) {
      // File over 25 MB: 413.
      if (err.code === 'LIMIT_FILE_SIZE') return next(new HttpError(413, 'too_large', FILE_ERRORS.too_large[2]))
      // Any other multer limit (two files, wrong field name, too many fields): 400.
      return next(new HttpError(400, 'bad_upload', 'Send one file, in the "file" field, with the form.'))
    }
    // Anything else (for example the upload was cut off): 400.
    next(new HttpError(400, 'bad_upload', 'The upload did not work. Try again.'))
  })
}

// Refuses before the body is read when the student is already at the daily limit (checked again once it is read).
// Middleware. Checking before reading the body saves reading 25 MB for nothing.
const quota: RequestHandler = async (req, _res, next) => {
  if (await uploadsToday(req.user!._id) >= FILE_RULES.uploadsPerDay) throw rateLimited()
  next()
}

// Builds the /api/resources router. requireAuth runs before it (app.ts), so req.user is always set.
export function resourcesRouter() {
  const router = Router()

  // GET /api/resources?q=&course=&kind=&semester=&sort=new|top|downloads -> { resources: Resource[] }
  // Any signed-in student.
  router.get('/', async (req, res) => {
    // Validate the query string (it is untrusted text from the URL).
    const parsed = listQuery.safeParse(req.query)
    if (!parsed.success) throw new HttpError(400, 'invalid_input', 'Invalid filters.')
    const { q, course, kind, semester, sort } = parsed.data
    // Start with "all files" and add filters.
    const filter: Record<string, unknown> = {}
    if (course) filter.courseCode = course
    if (kind) filter.kind = kind
    if (semester) filter.semester = semester
    const term = q?.trim()
    // Text search in the title, the description and the course code, case-insensitive ('i').
    if (term) {
      const re = new RegExp(escapeRegex(term), 'i')
      filter.$or = [{ title: re }, { description: re }, { courseCode: re }]
    }
    // The chosen sort, then newest first, then by id so the order is stable.
    const order: Record<string, -1> = sort === 'top' ? { helpful: -1 } : sort === 'downloads' ? { downloads: -1 } : {}
    // At most 200 results.
    const docs = await Resource.find(filter).sort({ ...order, createdAt: -1, _id: -1 }).limit(200)
    res.json({ resources: await resourcesJson(docs, req.user!._id) })
  })

  // GET /api/resources/:id -> { resource }
  // Any signed-in student.
  router.get('/:id', async (req, res) => {
    res.json({ resource: await oneJson(await findResource(req.params.id), req.user!._id) })
  })

  // POST /api/resources, multipart: file + title, description, courseCode, kind, semester, academicYear -> 201 { resource }
  // Any signed-in student. The middlewares run in order: uploadSlot (one upload at a time), quota (daily limit),
  // parseUpload (reads the file), then this handler.
  router.post('/', uploadSlot, quota, parseUpload, async (req, res) => {
    const me = req.user!._id
    // Validate the text fields that came with the file. `{ ...req.body }` copies them into a plain object first.
    const parsed = meta.safeParse({ ...req.body })
    if (!parsed.success) throw metaError(parsed.error)
    // The file read by multer.
    const file = req.file
    if (!file) throw new HttpError(400, 'no_file', 'Choose a file.')
    // checkFile looks at the first bytes of the file (its "magic number") to find its real type, and checks the size and
    // that the extension agrees. The type the browser claims is never trusted: renaming virus.exe to notes.pdf fails here.
    const check = checkFile(file.buffer, file.originalname)
    // Refused: answer with the status, code and message from FILE_ERRORS.
    if (!check.ok) { const [status, code, message] = FILE_ERRORS[check.error]; throw new HttpError(status, code, message) }
    // SHA-256 fingerprint of the bytes: two identical files always have the same hash.
    const hash = sha256(file.buffer)
    // A safe name to store and serve the file under: no folders, no hidden or forbidden characters, and always the
    // detected extension. The title is used when the original name is empty after cleaning.
    const fileName = safeFileName(file.originalname, check.ext, parsed.data.title)

    // One at a time per student (serialize, single process), so parallel uploads cannot all pass the daily count before any is saved.
    const doc = await serialize(`upload:${me}`, async () => {
      // Check the daily limit again, now that we are inside the queue.
      if (await uploadsToday(me) >= FILE_RULES.uploadsPerDay) throw rateLimited()
      // The same bytes were already shared by anyone: 409, no XP.
      if (await Resource.exists({ sha256: hash })) throw duplicate()
      // Store the bytes in GridFS and get back the file's id.
      const fileId = await saveFile(file.buffer, fileName, { uploader: me, sha256: hash })
      let saved
      try {
        // Save the details. The uploader always comes from the session, never from the body.
        saved = await Resource.create({ ...parsed.data, fileName, ext: check.ext, size: file.size, sha256: hash, fileId, uploader: me })
      } catch (err) {
        // Saving the details failed: delete the stored bytes, so no orphan file stays in GridFS.
        await deleteFile(fileId)
        if (isDuplicateKey(err)) throw duplicate() // another student uploaded the same bytes at the same moment
        throw err
      }
      // Count this upload for the daily limit. Deleting the file later does not delete this row, so it cannot be used to
      // upload again and again.
      await UploadLog.create({ user: me })
      return saved
    })
    // 201 Created with the new resource.
    res.status(201).json({ resource: await oneJson(doc, me) })
  })

  // GET /api/resources/:id/file -> the bytes, as an attachment. Records the download (once per student),
  // unless the browser says the link was followed from another site: a link posted elsewhere must not inflate the count.
  // Any signed-in student. The browser downloads the file itself; the session cookie is sent with it.
  router.get('/:id/file', async (req, res) => {
    const me = req.user!._id
    // Loads the resource, or 404.
    const r = await findResource(req.params.id)
    // The GridFS bucket where the bytes are stored.
    const bucket = filesBucket()
    // Find the stored file's record (its length); 404 if the bytes are missing.
    const [stored] = await bucket.find({ _id: r.fileId }).limit(1).toArray()
    if (!stored) throw new HttpError(404, 'not_found', NOT_FOUND)
    // Sec-Fetch-Site is a header the browser adds by itself: 'same-origin' (clicked inside SMUhub), 'none' (typed or
    // bookmarked), 'cross-site' or 'same-site' (followed from another site). A web page cannot fake it.
    const site = req.get('sec-fetch-site')
    if (!site || site === 'same-origin' || site === 'none') {
      try {
        // Record "I downloaded this" once. upsert creates the row only if it does not exist yet; upsertedCount is 1 only then.
        const rec = await Download.updateOne({ resource: r._id, user: me }, { $setOnInsert: { createdAt: new Date() } }, { upsert: true })
        // Only a first download by someone other than the uploader raises the counter, so you cannot boost your own numbers.
        if (rec.upsertedCount === 1 && !r.uploader.equals(me)) await Resource.updateOne({ _id: r._id }, { $inc: { downloads: 1 } })
      } catch (err) {
        if (!isDuplicateKey(err)) throw err // a parallel request recorded it first
      }
    }
    // Content-Disposition: attachment, so the browser saves the file instead of opening it inside SMUhub.
    res.attachment(r.fileName)
    // Response headers. The content type comes from the type we detected at upload, not from anything the uploader sent.
    // nosniff: the browser must not guess another type. The CSP sandbox blocks any script inside the file from running
    // on our site. no-store: shared computers do not keep a copy in their cache.
    res.set({
      'Content-Type': CONTENT_TYPES[r.ext as keyof typeof CONTENT_TYPES],
      'Content-Length': String(stored.length),
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'none'; sandbox",
      'Cache-Control': 'private, no-store',
    })
    try {
      // Stream the bytes from GridFS to the browser piece by piece, without loading the whole file in memory.
      await pipeline(bucket.openDownloadStream(r.fileId), res)
    } catch (err) {
      // The error happened before anything was sent: let errorHandler answer normally.
      if (!res.headersSent) throw err
      // Part of the file was already sent, so no error answer is possible: cut the connection.
      res.destroy()
    }
  })

  // POST /api/resources/:id/rate -> { resource }. Helpful only, final, after a download, never on your own file.
  // Any signed-in student who downloaded the file, except its uploader.
  router.post('/:id/rate', async (req, res) => {
    const me = req.user!._id
    // Loads the resource, or 404.
    const r = await findResource(req.params.id)
    // Anti-cheating: no rating your own file.
    if (r.uploader.equals(me)) throw new HttpError(403, 'self_vote', 'You cannot rate your own file.')
    // Anti-cheating: you must download a file before you can say it was helpful.
    if (!(await Download.exists({ resource: r._id, user: me }))) throw new HttpError(403, 'download_first', 'Download the file before you rate it.')
    let rating
    // Save the rating. The unique index on (resource, user) refuses a second rating by the same student.
    try {
      rating = await Rating.create({ resource: r._id, user: me })
    } catch (err) {
      // Second rating: 409. Ratings are final, there is no "unrate".
      if (isDuplicateKey(err)) throw new HttpError(409, 'already_voted', 'Ratings are final. You already rated this file.')
      throw err
    }
    // Add 1 to the helpful counter (atomic) and get the updated resource back.
    const fresh = await Resource.findOneAndUpdate({ _id: r._id }, { $inc: { helpful: 1 } }, { returnDocument: 'after' })
    if (!fresh) throw new HttpError(404, 'not_found', NOT_FOUND) // removed in the meantime: nothing to pay
    // The resource id as a string, used in the refKeys below.
    const id = r._id.toString()
    // A removal may land at any point. award() checks the file still exists inside the uploader's queue, where the
    // removal's compensate() also runs: removed before the check pays nothing, removed after it is taken back.
    const exists = async () => !!(await Resource.exists({ _id: r._id }))
    // Checked before paying: this rater had already used up their weekly pair cap with the uploader.
    const capped = await pairCapSpent(r.uploader, me)
    // Pay the uploader. award() refuses a second payment for the same refKey, applies the daily and pair caps, and returns
    // the points it really paid (0 when nothing was paid, for example because a cap stopped it).
    const paid = await award({ user: r.uploader, actor: me, kind: 'resource_helpful', points: XP_RULES.points.helpful, refKey: `helpful:${me}:${id}`, label: `Helpful: ${r.title}`, onlyIf: exists })
    // The file was deleted while we were paying: 404.
    if (!(await exists())) throw new HttpError(404, 'not_found', NOT_FOUND)
    // Tell the uploader. notify() never throws, so a notification problem cannot break the rating.
    await notify(r.uploader, { kind: 'resource_helpful', title: 'A classmate found your file helpful', body: r.title, link: `/resources/${id}`, actor: me })
    // A rating counts toward verification when it paid XP, or when only the uploader's daily cap stopped the payment.
    // Once a rater's weekly pair cap with the uploader is spent, their rating still shows in `helpful` but cannot verify,
    // so a few friends cannot verify file after file for the bonus, while a popular uploader's capped day still counts.
    // Each paying rating is marked before counting, so the last of parallel ones sees them all. Exactly one request
    // flips `verified` (conditional update), so the bonus is paid once (and its refKey would refuse a second payment anyway).
    if (paid > 0 || !capped) {
      // Mark this rating as one that counts toward verification.
      await Rating.updateOne({ _id: rating._id }, { paid: true })
      // Enough counting ratings (FILE_RULES.verifyThreshold, 3)?
      if (await Rating.countDocuments({ resource: r._id, paid: true }) >= FILE_RULES.verifyThreshold) {
        // Flip `verified` only if it is still false, so exactly one request does it.
        const verified = await Resource.updateOne({ _id: r._id, verified: false }, { verified: true })
        if (verified.modifiedCount === 1) {
          // Pay the verification bonus. actor 'system' because no student gave it.
          await award({ user: r.uploader, actor: 'system', kind: 'resource_verified', points: XP_RULES.points.verified, refKey: `verify:${id}`, label: `Verified: ${r.title}`, onlyIf: exists })
          // Tell the uploader their file is verified.
          await notify(r.uploader, { kind: 'resource_verified', title: 'Your file is now verified', body: r.title, link: `/resources/${id}`, actor: 'system' })
        }
      }
    }
    // Answer with the latest version of the resource (or the one we have if it was deleted just now).
    res.json({ resource: await oneJson((await Resource.findById(r._id)) ?? fresh, me) })
  })

  // PATCH /api/resources/:id { title?, description?, courseCode?, kind?, semester?, academicYear? } -> { resource }. The uploader or an admin.
  // Details only: the file cannot be replaced (a new file is a new upload, so the SHA-256 and XP rules hold), and counters, ratings and `verified` stay.
  // Only the uploader or an admin.
  router.patch('/:id', async (req, res) => {
    const u = req.user!
    // Loads the resource, or 404.
    const r = await findResource(req.params.id)
    // Permission check: someone else's file can only be edited by an admin.
    if (!r.uploader.equals(u._id) && u.role !== 'admin') throw new HttpError(403, 'forbidden', 'You can only edit your own files.')
    // Validate the fields sent; every one is optional.
    const parsed = metaPatch.safeParse({ ...req.body })
    if (!parsed.success) throw metaError(parsed.error)
    // Keep only the fields that were actually sent.
    const patch = Object.fromEntries(Object.entries(parsed.data).filter(([, v]) => v !== undefined))
    // Nothing to change: 400.
    if (Object.keys(patch).length === 0) throw new HttpError(400, 'empty_patch', 'Change at least one detail.')
    // $set changes only those fields. The file, the counters and `verified` are not in the schema, so they can never be changed here.
    const fresh = await Resource.findOneAndUpdate({ _id: r._id }, { $set: patch }, { returnDocument: 'after' })
    if (!fresh) throw new HttpError(404, 'not_found', NOT_FOUND)
    res.json({ resource: await oneJson(fresh, u._id) })
  })

  // DELETE /api/resources/:id -> 204. The uploader or an admin. The XP the file earned is taken back.
  // Only the uploader or an admin.
  router.delete('/:id', async (req, res) => {
    const u = req.user!
    // Loads the resource, or 404.
    const r = await findResource(req.params.id)
    // Permission check: someone else's file can only be deleted by an admin.
    if (!r.uploader.equals(u._id) && u.role !== 'admin') throw new HttpError(403, 'forbidden', 'You can only delete your own files.')
    // Deleted first: a rating arriving now finds nothing to pay.
    // deletedCount is 0 if another request deleted it first.
    const gone = await Resource.deleteOne({ _id: r._id })
    if (gone.deletedCount === 0) throw new HttpError(404, 'not_found', NOT_FOUND)
    const id = r._id.toString()
    // Take back the XP: one negative ledger row equal to everything this file paid (helpful ratings and the verify bonus).
    // Without this, a student could collect XP for a file and then delete it. refKey `remove:<id>` makes it run once.
    await compensate({ user: r.uploader, match: new RegExp(`^(helpful:[0-9a-f]{24}|verify):${id}$`), refKey: `remove:${id}`, label: `Removed: ${r.title}` })
    // Clean up: the download and rating records and the stored bytes, all at the same time.
    await Promise.all([Download.deleteMany({ resource: r._id }), Rating.deleteMany({ resource: r._id }), deleteFile(r.fileId)])
    // 204 No Content.
    res.status(204).end()
  })

  return router
}
