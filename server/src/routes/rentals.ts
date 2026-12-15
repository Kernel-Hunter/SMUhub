// Express router: a mini app that holds the /api/rentals routes.
import { Router } from 'express'
// isValidObjectId checks an id looks like a MongoDB ObjectId; Types gives us the ObjectId type for TypeScript.
import { isValidObjectId, type Types } from 'mongoose'
// zod checks the shape of the request body before we use it.
import { z } from 'zod'
// HttpError: thrown with a status and a code; errorHandler (lib/errors.ts) turns it into the JSON error answer.
import { HttpError } from '../lib/errors.js'
// notify: one in-app notification. notifyMany: the same notification for several students. Neither ever throws.
import { notify, notifyMany } from '../lib/notify.js'
// loadPeople and personOr: load the public profile (never the email) of owners and renters.
import { loadPeople, personOr, type PublicPerson } from '../lib/people.js'
// serialize: runs tasks with the same key one after the other (used for the listing limit).
import { serialize } from '../lib/serial.js'
// RentalItem: the things students lend. RentalRequest: a request to borrow one item for some dates.
import { RentalItem, RentalRequest } from '../models/Rental.js'

/**
 * Rentals API, mounted at /api/rentals behind requireAuth (see app.ts).
 * Same rules as docs/BACKEND.md: 10 listings per student,
 * no requesting your own item, one open request per item, only the owner responds or marks a return.
 * The owner's contact is private: it is only ever sent in `myRequest.contact`, to the renter whose request was accepted.
 * No money moves through SMUhub.
 * Called by the React client through api.rentals in client/src/api/client.ts (list, create, request, incoming,
 * respond, markReturned). app.ts also puts blockAlumni in front of this router: alumni get 403 on every route.
 */

// One day in milliseconds.
const DAY = 86_400_000
// listingsPerStudent: items one student may list. maxRentalDays: longest rental. requestsPerHour: requests one
// student may send per hour. Exported for the tests.
export const LIMITS = { listingsPerStudent: 10, maxRentalDays: 30, requestsPerHour: 10 }

// Body of POST /api/rentals (a new listing).
// - title: trimmed, 4 to 80 characters.
// - category: only one of these values.
// - pricePerDay: in TND, 0 (free) to 200.
// - deposit: in TND, 0 to 2000.
// - condition: only one of these values.
// - description: optional, 400 characters max, '' when not sent.
// - contact: how to reach the owner (phone, Instagram...), 3 to 80 characters. Private: see the header above.
const newItem = z.object({
  title: z.string().trim().min(4).max(80),
  category: z.enum(['calculator', 'lab', 'books', 'tech', 'other']),
  pricePerDay: z.number().min(0).max(200),
  deposit: z.number().min(0).max(2000),
  condition: z.enum(['new', 'good', 'worn']),
  description: z.string().trim().max(400).default(''),
  contact: z.string().trim().min(3).max(80),
})
// Body of POST /api/rentals/:id/requests: start and end dates as timestamps in ms, and an optional note.
const newRequest = z.object({ from: z.number(), to: z.number(), note: z.string().trim().max(200).default('') })
// Body of POST /api/rentals/requests/:id/respond: accept true or false.
const answer = z.object({ accept: z.boolean() })

// 404 messages, used both for a malformed id and for an id that does not exist.
const ITEM_NOT_FOUND = 'Item not found.'
const REQUEST_NOT_FOUND = 'Request not found.'
// Error code and message for each field of a listing that can fail, picked from the first zod error.
const ITEM_ERRORS: Record<string, [string, string]> = {
  title: ['bad_title', 'Give your item a clear name (at least 4 characters).'],
  pricePerDay: ['bad_price', 'Check the price (0 to 200 TND per day) and the deposit (0 to 2000 TND).'],
  deposit: ['bad_price', 'Check the price (0 to 200 TND per day) and the deposit (0 to 2000 TND).'],
  contact: ['bad_contact', 'Add a contact (at least 3 characters). Only the student you accept will see it.'],
}

// Short name for the MongoDB id type.
type Id = Types.ObjectId
// The fields of a listed item this file reads (contact is not here: it is hidden by default in the model).
type ItemDoc = { _id: Id; title: string; category: string; pricePerDay: number; deposit: number; condition: string; description?: string | null; owner: Id; available: boolean; createdAt: Date }
// The fields of a rental request this file reads.
type RequestDoc = { _id: Id; item: Id; renter: Id; from: Date; to: Date; note?: string | null; status: string }

/** The client's RentalRequest shape. `contact` is only filled for an accepted request shown to its renter. */
function requestJson(q: RequestDoc, people: Map<string, PublicPerson>, contact?: string) {
  // Dates are sent as numbers (milliseconds). The contact is added only when the status is 'accepted'.
  return {
    id: q._id.toString(), itemId: q.item.toString(), renter: personOr(people, q.renter), from: q.from.getTime(), to: q.to.getTime(),
    note: q.note ?? '', status: q.status, contact: q.status === 'accepted' ? contact : undefined,
  }
}

/** The client's RentalItem shape, as seen by `me`: their latest request on each item, pending counts on their own items. */
async function itemsJson(items: ItemDoc[], me: Id) {
  // The ids of every item in the list.
  const ids = items.map((i) => i._id)
  // Two reads at the same time.
  // - My own requests on these items, newest first.
  // - On my own items: how many requests are still pending, counted per item.
  const [mine, pending] = await Promise.all([
    RentalRequest.find({ renter: me, item: { $in: ids } }).sort({ createdAt: -1, _id: -1 }),
    RentalRequest.aggregate<{ _id: Id; n: number }>([{ $match: { owner: me, status: 'pending', item: { $in: ids } } }, { $group: { _id: '$item', n: { $sum: 1 } } }]),
  ])
  // Keep only my newest request per item (the list is newest first, so the first one seen wins).
  const latest = new Map<string, RequestDoc>()
  for (const q of mine) if (!latest.has(q.item.toString())) latest.set(q.item.toString(), q)
  // Contacts are loaded only for items where my own latest request was accepted.
  // The items where my newest request was accepted.
  const accepted = [...latest.values()].filter((q) => q.status === 'accepted').map((q) => q.item)
  // Only for those items, load the hidden `contact` field (select('+contact')). Nobody else ever gets it.
  const contacts = new Map(accepted.length ? (await RentalItem.find({ _id: { $in: accepted } }).select('+contact')).map((i) => [i._id.toString(), i.contact]) : [])
  // Pending counts as a Map from item id to number.
  const counts = new Map(pending.map((p) => [p._id.toString(), p.n]))
  // Load the owners and me in one query.
  const people = await loadPeople([...items.map((i) => i.owner), me])
  return items.map((i) => {
    // `mineItem`: true when I am the owner of this item.
    const id = i._id.toString(), q = latest.get(id), mineItem = i.owner.equals(me)
    // In the object below, pendingRequests is only shown to the owner; everyone else gets 0.
    return {
      id, title: i.title, category: i.category, pricePerDay: i.pricePerDay, deposit: i.deposit, condition: i.condition, description: i.description ?? '',
      owner: personOr(people, i.owner), mine: mineItem, available: i.available, createdAt: i.createdAt.getTime(),
      myRequest: q ? requestJson(q, people, contacts.get(id)) : undefined, pendingRequests: mineItem ? (counts.get(id) ?? 0) : 0,
    }
  })
}

// Loads an item by id, or throws 404 (a malformed id would make MongoDB throw, so it is checked first).
async function findItem(id: string) {
  if (!isValidObjectId(id)) throw new HttpError(404, 'not_found', ITEM_NOT_FOUND)
  const item = await RentalItem.findById(id)
  if (!item) throw new HttpError(404, 'not_found', ITEM_NOT_FOUND)
  return item
}

// Builds the /api/rentals router. requireAuth and blockAlumni run before it (app.ts), so req.user is a current student.
export function rentalsRouter() {
  const router = Router()

  // Every listing, available first, newest first: GET /api/rentals
  // -> { items: RentalItem[] }. Any signed-in current student.
  router.get('/', async (req, res) => {
    // Available items first, then newest first. _id breaks ties so the order is stable. 200 at most.
    const items = await RentalItem.find().sort({ available: -1, createdAt: -1, _id: -1 }).limit(200)
    res.json({ items: await itemsJson(items, req.user!._id) })
  })

  // List an item: POST /api/rentals { title, category, pricePerDay, deposit, condition, description, contact }
  // -> 201 { item }. Any signed-in current student.
  router.post('/', async (req, res) => {
    const me = req.user!._id
    // Validate the body. On failure, answer with the code and message of the first field that failed.
    const parsed = newItem.safeParse(req.body)
    if (!parsed.success) {
      const [code, message] = ITEM_ERRORS[String(parsed.error.issues[0]?.path[0])] ?? ['invalid_input', 'Check the details of your listing.']
      throw new HttpError(400, code, message)
    }
    // Count and insert one at a time per student, so parallel requests cannot all pass the count (lib/serial.ts).
    const item = await serialize(`post:${me}`, async () => {
      // How many items this student has listed in total.
      const count = await RentalItem.countDocuments({ owner: me })
      // 429 once the limit is reached, so one student cannot flood the page.
      if (count >= LIMITS.listingsPerStudent) throw new HttpError(429, 'rate_limited', `You can list at most ${LIMITS.listingsPerStudent} items.`)
      // Save it. The owner always comes from the session, never from the body. A new item is available by default.
      return RentalItem.create({ ...parsed.data, owner: me })
    })
    // 201 Created with the item, in the same shape as the list.
    res.status(201).json({ item: (await itemsJson([item], me))[0] })
  })

  // Requests waiting for my answer: GET /api/rentals/incoming. Never carries a contact.
  // -> { requests: RentalRequest[] }. Signed-in current student: only requests on items they own.
  router.get('/incoming', async (req, res) => {
    // `owner` is stored on each request, so this one query finds every pending request for my items, oldest first.
    const requests = await RentalRequest.find({ owner: req.user!._id, status: 'pending' }).sort({ createdAt: 1 }).limit(100)
    // Load the renters' public profiles. requestJson is called without a contact, so none is ever sent here.
    const people = await loadPeople(requests.map((q) => q.renter))
    res.json({ requests: requests.map((q) => requestJson(q, people)) })
  })

  // Ask to borrow: POST /api/rentals/:id/requests { from, to, note }. Dates are ms timestamps.
  // -> 201 { request }. Any signed-in current student except the owner of the item.
  router.post('/:id/requests', async (req, res) => {
    const me = req.user!._id
    // Validate the body before touching the database.
    const parsed = newRequest.safeParse(req.body)
    if (!parsed.success) throw new HttpError(400, 'invalid_input', 'Pick valid dates.')
    // Loads the item, or 404.
    const item = await findItem(req.params.id)
    // You cannot borrow your own item.
    if (item.owner.equals(me)) throw new HttpError(403, 'self_request', 'This is your own item.')
    // 409 Conflict when someone else is already borrowing it.
    if (!item.available) throw new HttpError(409, 'unavailable', 'This item is already rented.')
    const { from, to, note } = parsed.data
    // `from` may be today's midnight (date picker), hence one day of slack. Same-day rentals (to === from) are allowed.
    const now = Date.now()
    // Date rules: the end is not before the start, the start is not in the past (one day of slack), not more than one
    // year ahead, and the rental lasts at most LIMITS.maxRentalDays days.
    if (to < from || from < now - DAY || from > now + 365 * DAY || to - from > LIMITS.maxRentalDays * DAY) {
      throw new HttpError(400, 'bad_dates', `Pick valid dates (${LIMITS.maxRentalDays} days max).`)
    }
    // Only one open (pending or accepted) request per student and item.
    if (await RentalRequest.exists({ item: item._id, renter: me, status: { $in: ['pending', 'accepted'] } })) {
      throw new HttpError(409, 'duplicate', 'You already have a pending request for this item.')
    }
    // models/Rental.ts has a unique index on (item, renter) that only applies to pending and accepted requests.
    // If two identical requests arrive at the same moment, both pass the check above, but MongoDB refuses the second insert.
    try {
      // At most LIMITS.requestsPerHour requests per student per hour, across all items: asking again after a decline
      // stays possible, but nobody can flood owners with notifications. Count and insert run one at a time per
      // student (lib/serial.ts), so a burst of parallel requests cannot all pass the count.
      const q = await serialize(`rent:${me}`, async () => {
        if ((await RentalRequest.countDocuments({ renter: me, createdAt: { $gt: new Date(now - 3_600_000) } })) >= LIMITS.requestsPerHour) {
          throw new HttpError(429, 'rate_limited', 'Too many requests in the last hour. Try again later.')
        }
        // Save the request. `owner` is copied from the item so the owner's inbox query is simple.
        return RentalRequest.create({ item: item._id, owner: item.owner, renter: me, from: new Date(from), to: new Date(to), note })
      })
      // My public profile, for the notification text and the answer.
      const people = await loadPeople([me])
      // Tell the owner someone wants to borrow the item.
      await notify(item.owner, { kind: 'rental_request', title: `${people.get(me.toString())?.name ?? 'A classmate'} asked to borrow your item`, body: item.title, link: '/rentals', actor: me })
      // 201 Created with the request (no contact yet: it is still pending).
      res.status(201).json({ request: requestJson(q, people) })
    } catch (err) {
      // The partial unique index catches parallel duplicates that slipped past the check above.
      if ((err as { code?: number }).code === 11000) throw new HttpError(409, 'duplicate', 'You already have a pending request for this item.')
      throw err
    }
  })

  // Accept or decline: POST /api/rentals/requests/:id/respond { accept }. Owner only, pending requests only.
  // -> { request }. Only the owner of the item, and only while the request is pending.
  router.post('/requests/:id/respond', async (req, res) => {
    const me = req.user!._id
    // Validate the body: { accept: true } or { accept: false }.
    const parsed = answer.safeParse(req.body)
    if (!parsed.success) throw new HttpError(400, 'invalid_input', 'Invalid response.')
    const id = req.params.id
    // A malformed id cannot exist, so 404 straight away.
    if (!isValidObjectId(id)) throw new HttpError(404, 'not_found', REQUEST_NOT_FOUND)
    // Load the request and then its item.
    const q = await RentalRequest.findById(id)
    if (!q) throw new HttpError(404, 'not_found', REQUEST_NOT_FOUND)
    const item = await RentalItem.findById(q.item)
    if (!item) throw new HttpError(404, 'not_found', ITEM_NOT_FOUND)
    // Permission check: only the owner of the item may accept or decline. The owner comes from the database, not the body.
    if (!item.owner.equals(me)) throw new HttpError(403, 'forbidden', 'Only the owner can answer this request.')
    // The 409 error for a request that was already answered.
    const handled = () => new HttpError(409, 'bad_state', 'This request was already handled.')
    // Quick check first; the conditional updates below make it safe even when two answers arrive at the same time.
    if (q.status !== 'pending') throw handled()
    // Conditional updates throughout: a request is answered once, and an item is lent to one renter at a time.
    // On accept the item is claimed first, so a request is never "accepted" (contact visible) for an item already lent.
    if (parsed.data.accept) {
      // Accept, step 1: mark the item as lent, but only if it is still available. If another request was accepted a moment
      // ago, this matches nothing and we stop with 409.
      const taken = await RentalItem.updateOne({ _id: item._id, owner: me, available: true }, { available: false })
      if (taken.modifiedCount === 0) throw new HttpError(409, 'unavailable', 'This item is already rented. Mark it as returned before you accept another request.')
      // Accept, step 2: mark this request as accepted, but only if it is still pending.
      const claimed = await RentalRequest.updateOne({ _id: q._id, status: 'pending' }, { status: 'accepted' })
      if (claimed.modifiedCount === 0) {
        // Someone answered this request in the meantime: give the item back (undo step 1) and stop with 409.
        await RentalItem.updateOne({ _id: item._id }, { available: true })
        throw handled()
      }
      // The other students who were waiting for this item.
      const others = await RentalRequest.find({ item: item._id, status: 'pending', _id: { $ne: q._id } }, { renter: 1 })
      // Decline all their pending requests in one query: the item is no longer available.
      await RentalRequest.updateMany({ item: item._id, status: 'pending', _id: { $ne: q._id } }, { status: 'declined' })
      // The contact is never in a notification: the renter reads it on the Rentals page.
      // Tell the renter.
      await notify(q.renter, { kind: 'rental_accepted', title: 'Your rental request was accepted', body: `${item.title}. Open Rentals to see how to reach the owner.`, link: '/rentals', actor: me })
      // Tell everyone else their request was declined.
      await notifyMany(others.map((o) => o.renter), { kind: 'rental_declined', title: 'Your rental request was declined', body: item.title, link: '/rentals', actor: me })
    } else {
      // Decline: only if the request is still pending (atomic), otherwise 409.
      const claimed = await RentalRequest.updateOne({ _id: q._id, status: 'pending' }, { status: 'declined' })
      if (claimed.modifiedCount === 0) throw handled()
      // Tell the renter.
      await notify(q.renter, { kind: 'rental_declined', title: 'Your rental request was declined', body: item.title, link: '/rentals', actor: me })
    }
    // Read the request again to answer with its new status. The owner's view never includes the contact.
    const fresh = (await RentalRequest.findById(q._id))!
    res.json({ request: requestJson(fresh, await loadPeople([fresh.renter])) })
  })

  // The item came back: POST /api/rentals/:id/returned. Owner only.
  // -> { item }. Only the owner of the item.
  router.post('/:id/returned', async (req, res) => {
    const me = req.user!._id
    // Loads the item, or 404.
    const item = await findItem(req.params.id)
    // Permission check: only the owner can say the item came back.
    if (!item.owner.equals(me)) throw new HttpError(403, 'forbidden', 'Only the owner can mark the item as returned.')
    // Close the accepted request: its status becomes 'returned', so the renter no longer sees the contact.
    await RentalRequest.updateMany({ item: item._id, status: 'accepted' }, { status: 'returned' })
    // The item can be requested again.
    await RentalItem.updateOne({ _id: item._id, owner: me }, { available: true })
    // Answer with the fresh item, in the same shape as the list.
    res.json({ item: (await itemsJson([(await RentalItem.findById(item._id))!], me))[0] })
  })

  return router
}
