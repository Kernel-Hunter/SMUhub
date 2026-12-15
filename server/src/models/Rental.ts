/**
 * models/Rental.ts: two models for the student lending marketplace.
 *   RentalItem    (collection "rentalitems"): something a student offers to lend.
 *   RentalRequest (collection "rentalrequests"): another student asking to borrow it for some dates.
 *
 * Where it fits: routes/rentals.ts (behind requireAuth and blockAlumni) reads and writes both, and lib/notify.ts
 * tells the owner about requests and the renter about the answer.
 */
import { Schema, model } from 'mongoose'

/** An item a student lends to classmates. No money moves through SMUhub: price and deposit are only shown. */
const rentalItemSchema = new Schema(
  {
    // Item name, at most 80 characters.
    title: { type: String, required: true, trim: true, maxlength: 80 },
    // One of a fixed list of categories, used for filtering.
    category: { type: String, enum: ['calculator', 'lab', 'books', 'tech', 'other'], required: true },
    // Price per day, between 0 and 200, so nobody posts absurd amounts.
    pricePerDay: { type: Number, required: true, min: 0, max: 200 },
    // Deposit asked, between 0 and 2000.
    deposit: { type: Number, required: true, min: 0, max: 2000 },
    // State of the item, from a fixed list.
    condition: { type: String, enum: ['new', 'good', 'worn'], required: true },
    // Optional details, at most 400 characters.
    description: { type: String, trim: true, maxlength: 400, default: '' },
    // The student who lends it. Indexed for "my items".
    owner: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    // Private: only revealed to a renter once the owner accepts. select: false keeps it out of every
    // query unless asked for with .select('+contact').
    contact: { type: String, required: true, trim: true, maxlength: 80, select: false },
    // False while the item is lent out (set when the owner accepts a request, back to true when it is returned).
    // The accept route flips it with a conditional update, so two requests cannot both be accepted at once.
    available: { type: Boolean, default: true },
  },
  // Automatic createdAt and updatedAt, no "__v" field.
  { timestamps: true, versionKey: false },
)

/** A student's request to borrow an item. `owner` is copied from the item so "requests for my items" is one query. */
const rentalRequestSchema = new Schema(
  {
    // The item asked for. Indexed to list the requests of an item.
    item: { type: Schema.Types.ObjectId, ref: 'RentalItem', required: true, index: true },
    // The item's owner (copied, see above). Indexed for the owner's inbox.
    owner: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    // The student who wants to borrow. Indexed for "my requests".
    renter: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    // First and last day of the loan.
    from: { type: Date, required: true },
    to: { type: Date, required: true },
    // Optional message to the owner.
    note: { type: String, trim: true, maxlength: 200, default: '' },
    // Life cycle: pending -> accepted or declined; accepted -> returned.
    status: { type: String, enum: ['pending', 'accepted', 'declined', 'returned'], default: 'pending' },
  },
  { timestamps: true, versionKey: false },
)
// One open (pending or accepted) request per student and item, even with parallel clicks.
// partialFilterExpression: the unique rule only covers open requests, so old declined or returned ones do not block a new request.
rentalRequestSchema.index({ item: 1, renter: 1 }, { unique: true, partialFilterExpression: { status: { $in: ['pending', 'accepted'] } } })

// The two models used by routes/rentals.ts.
export const RentalItem = model('RentalItem', rentalItemSchema)
export const RentalRequest = model('RentalRequest', rentalRequestSchema)
