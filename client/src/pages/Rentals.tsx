/**
 * Rentals page, shown at /rentals.
 * In App.tsx this route is wrapped in StudentsOnly, so an alumni account sees a short explanation instead of this
 * page (alumni cannot rent).
 *
 * What a student can do here:
 * - browse items that classmates lend (calculators, lab gear, books, tech) and filter them by category;
 * - ask to borrow an item for chosen dates, with a short note for the owner;
 * - list their own item (price per day, deposit, condition, private contact);
 * - accept or decline requests for their items, and mark an item as returned.
 *
 * API calls (the functions live in client/src/api/client.ts, under api.rentals) and the server routes that answer
 * them (server/src/routes/rentals.ts, mounted at /api/rentals in server/src/app.ts behind requireAuth and blockAlumni):
 * - api.rentals.list()         GET  /api/rentals                       every listing
 * - api.rentals.incoming()     GET  /api/rentals/incoming              requests waiting for my answer
 * - api.rentals.create(f)      POST /api/rentals                       list a new item
 * - api.rentals.request(...)   POST /api/rentals/:id/requests          ask to borrow an item
 * - api.rentals.respond(...)   POST /api/rentals/requests/:id/respond  the owner accepts or declines
 * - api.rentals.markReturned() POST /api/rentals/:id/returned          the owner marks the item as back
 *
 * The server checks every rule (owner only, one pending request per item, date limits, listing limit).
 * The owner's contact is only sent to a renter whose request was accepted (in myRequest.contact).
 */
// React: useState keeps values between renders, useEffect runs code after a render. FormEvent is the submit event type.
import { useEffect, useState, type FormEvent } from 'react'
// Reads and changes the "?..." part of the URL.
import { useSearchParams } from 'react-router-dom'
// React Query: useQuery loads server data into the cache (a shared memory of server answers),
// useMutation sends a change to the server, useQueryClient gives access to the cache.
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
// Icons.
import { BookOpen, Calculator, FlaskConical, Handshake, KeyRound, Laptop, Package, Plus, ShieldAlert, X } from 'lucide-react'
// Our API helper.
import { api } from '@/api/client'
// Shared components: the banner and its button style, and small UI pieces (avatar, empty state, error box,
// form field, placeholder, spinner, toast messages).
import Banner, { bannerBtn } from '@/components/Banner'
import { Avatar, Empty, ErrorBox, Field, Skeleton, Spinner, useToast } from '@/components/ui'
// Helpers: RENTAL_LABEL gives the display name of each category, cn joins CSS class names,
// errMsg turns an error into readable text, formatDay formats a date.
import { RENTAL_LABEL, cn, errMsg, formatDay } from '@/lib/utils'
// Data types.
import type { RentalCategory, RentalItem } from '@/api/types'

// One day in milliseconds (24 * 60 * 60 * 1000). Used to set the default end date two days ahead.
const day = 86400000
// Turns a timestamp into "YYYY-MM-DD", the format an <input type="date"> expects for value and min.
const iso = (t: number) => new Date(t).toISOString().slice(0, 10)
// Icon and colour classes for each rental category. The type Record<RentalCategory, ...> makes TypeScript
// report an error if a category is missing. The order of the keys is also the order of the category buttons.
const CAT: Record<RentalCategory, { icon: typeof Calculator; soft: string }> = {
  calculator: { icon: Calculator, soft: 'bg-subtle text-muted' },
  lab: { icon: FlaskConical, soft: 'bg-subtle text-muted' },
  books: { icon: BookOpen, soft: 'bg-subtle text-muted' },
  tech: { icon: Laptop, soft: 'bg-subtle text-muted' },
  other: { icon: Package, soft: 'bg-subtle text-muted' },
}

/**
 * One item card in the grid. It shows the item, the state of my own request for it, and the right button:
 * "Request to rent" for other students, "Mark as returned" for the owner.
 * Each card has its own small request form, so the state (values that make React redraw) of that form lives here,
 * not in the page.
 */
function ItemCard({ it }: { it: RentalItem }) {
  // qc gives access to the React Query cache. toast shows a short pop-up message.
  // c is the style of this item's category. Icon is its icon component (capital I, so JSX treats it as a component
  // and not as an HTML tag).
  const qc = useQueryClient(); const toast = useToast(); const c = CAT[it.category]; const Icon = c.icon
  // ask: is the request form open? from / to: the chosen dates, by default today until two days later.
  // note: optional message for the owner.
  const [ask, setAsk] = useState(false); const [from, setFrom] = useState(iso(Date.now())); const [to, setTo] = useState(iso(Date.now() + 2 * day)); const [note, setNote] = useState('')
  // Called after any change. It invalidates (marks as old, so they reload) the item list and my incoming requests,
  // so every card and the sidebar show fresh data.
  const done = () => { qc.invalidateQueries({ queryKey: ['rentals'] }); qc.invalidateQueries({ queryKey: ['incoming'] }) }
  // Mutation (a request that changes data on the server): send the borrow request.
  // The dates go to the server as millisecond timestamps.
  // On success: close the form, confirm with a toast, and refresh.
  // On error: a red toast with the server's message (for example "already have a pending request").
  const req = useMutation({ mutationFn: () => api.rentals.request(it.id, new Date(from).getTime(), new Date(to).getTime(), note), onSuccess: () => { setAsk(false); toast('Request sent to the owner.'); done() }, onError: (e) => toast(errMsg(e), 'err') })
  // Mutation, owner only: tell the server the item came back, so it becomes available again.
  // On success: a toast and a refresh. On error: a red toast.
  const back = useMutation({ mutationFn: () => api.rentals.markReturned(it.id), onSuccess: () => { toast('Marked as returned.'); done() }, onError: (e) => toast(errMsg(e), 'err') })
  // r is my own latest request for this item (the server only sends it when I have one). It decides which status box
  // is shown.
  const r = it.myRequest
  // The card: a header with the icon and availability, then the details, price, owner, request status and action.
  return (
    <div className="card card-hover flex flex-col overflow-hidden">
      {/* Card header: category icon on the left, "Available" (green) or "Rented out" (grey) chip on the right. */}
      <div className="flex items-center justify-between border-b border-line px-5 py-4">
        <span className={cn('grid size-10 place-items-center rounded-md', c.soft)}><Icon size={20} /></span>
        <span className={cn('chip', it.available ? 'bg-success-soft text-success' : 'bg-subtle text-muted')}>{it.available ? 'Available' : 'Rented out'}</span>
      </div>
      {/* Card body. */}
      <div className="flex flex-1 flex-col p-5">
        {/* Category name and condition, then the title, then the description (line-clamp-2 cuts it after two lines). */}
        <p className="text-xs font-medium text-muted">{RENTAL_LABEL[it.category]} · {it.condition}</p>
        <h3 className="mt-1 text-base font-medium leading-snug">{it.title}</h3>
        <p className="mt-1 line-clamp-2 flex-1 text-sm text-muted">{it.description}</p>
        {/* Price per day (big number) and the deposit (in a chip), both in Tunisian dinars (TND). */}
        <div className="mt-4 flex items-end justify-between gap-3">
          <p><span className="num text-2xl font-medium leading-none tracking-tight">{it.pricePerDay}</span><span className="ml-1 text-xs text-muted">TND / day</span></p>
          <span className="chip num">{it.deposit} TND deposit</span>
        </div>
        {/* Owner: avatar and name, plus a "You" chip when the item is mine (the server computes it.mine). */}
        <p className="mt-4 flex items-center gap-2 border-t border-line pt-3 text-xs text-muted"><Avatar user={it.owner} size={22} /><span className="font-medium text-ink">{it.owner.name}</span>{it.mine && <span className="chip ml-auto">You</span>}</p>
        {/* Status of my request. At most one of these three lines is shown.
            Accepted: the server now sends the owner's contact, so it is shown here (green).
            Pending: the dates I asked for, while I wait for the owner.
            Declined: a short red note, so I know I can ask again. */}
        {r?.status === 'accepted' && <p className="mt-3 flex items-center gap-2 rounded-md bg-success-soft p-3 text-sm text-success"><KeyRound size={15} />Accepted. Contact: <strong>{r.contact}</strong></p>}
        {r?.status === 'pending' && <p className="mt-3 rounded-md border border-line bg-subtle p-3 text-sm text-muted">Waiting for the owner · {formatDay(r.from)} to {formatDay(r.to)}</p>}
        {r?.status === 'declined' && <p className="mt-3 rounded-md bg-danger-soft p-3 text-sm text-danger">Your last request was declined.</p>}
        {/* Action area.
            If the item is mine:
            - while it is available, show how many requests are waiting ("1 pending request", "2 pending requests",
              or "No requests yet");
            - once it is rented out, show a "Mark as returned" button.
            If it is someone else's: only when it is available and I have no open request (no request yet, or the last
            one was declined or returned), show "Request to rent". A click opens the small date form below
            (ask becomes true). */}
        {it.mine ? (it.available ? <p className="mt-3 text-xs text-muted">{it.pendingRequests ? `${it.pendingRequests} pending ${it.pendingRequests === 1 ? 'request' : 'requests'}` : 'No requests yet'}</p> : <button className="btn btn-ghost mt-3" onClick={() => back.mutate()}>Mark as returned</button>)
          : it.available && (!r || r.status === 'declined' || r.status === 'returned') && (ask ? (
            // The request form. On submit: preventDefault stops the page reload, then the request is sent.
            <form className="mt-3 grid gap-2" onSubmit={(e: FormEvent) => { e.preventDefault(); req.mutate() }}>
              {/* Two date pickers, From and To. min blocks a start date in the past, and an end date before the start.
                  aria-label names each input for screen readers, because they have no visible label. */}
              <div className="grid grid-cols-2 gap-2"><input className="field" type="date" value={from} min={iso(Date.now())} onChange={(e) => setFrom(e.target.value)} aria-label="From" /><input className="field" type="date" value={to} min={from} onChange={(e) => setTo(e.target.value)} aria-label="To" /></div>
              {/* Optional note for the owner, 200 characters max, the same limit as on the server. */}
              <input className="field" placeholder="Short note (optional)" aria-label="Note for the owner (optional)" maxLength={200} value={note} onChange={(e) => setNote(e.target.value)} />
              {/* "Send request" submits the form. It shows a spinner and is disabled while sending, so it cannot be sent
                  twice. "Cancel" (type="button", so it does not submit) only closes the form. */}
              <div className="flex gap-2"><button className="btn btn-primary flex-1" disabled={req.isPending}>{req.isPending ? <Spinner /> : 'Send request'}</button><button type="button" className="btn btn-ghost" onClick={() => setAsk(false)}>Cancel</button></div>
            </form>) : <button className="btn btn-primary mt-3" onClick={() => setAsk(true)}>Request to rent</button>)}
      </div>
    </div>
  )
}

/**
 * The Rentals page: banner, "List an item" form, category filter, item grid, and a sidebar with the requests
 * that other students sent for my items.
 */
export default function Rentals() {
  // qc gives access to the cache (to refresh data after a change). toast shows a short pop-up message.
  const qc = useQueryClient(); const toast = useToast()
  // cat: the category filter ('all' shows everything). params / setParams: the URL search params.
  // open: is the "List an item" form open? It starts open when the URL has ?new=item. err: error shown inside the form.
  const [cat, setCat] = useState<RentalCategory | 'all'>('all'); const [params, setParams] = useSearchParams(); const [open, setOpen] = useState(params.get('new') === 'item'); const [err, setErr] = useState('')
  // Effect: runs after the first render and each time the search params change. ?new=item (used by the New menu)
  // opens the form, also when the student is already on this page. Then ?new= is removed from the URL
  // (replace: true replaces the history entry), so a refresh or Back does not open it again.
  useEffect(() => { if (params.get('new') === 'item') { setOpen(true); setParams({}, { replace: true }) } }, [params, setParams])
  // f holds every field of the "List an item" form in one object, with defaults (2 TND a day, 20 TND deposit,
  // condition "good"). The `as` casts tell TypeScript which values these fields may take.
  const [f, setF] = useState({ title: '', category: 'calculator' as RentalCategory, pricePerDay: 2, deposit: 20, condition: 'good' as 'new' | 'good' | 'worn', description: '', contact: '' })
  // Load all listings. queryKey ['rentals'] is the name of this data in the cache. The cards invalidate the same key,
  // so the whole grid reloads after a change.
  const list = useQuery({ queryKey: ['rentals'], queryFn: api.rentals.list })
  // Load the requests other students sent for my items. It has its own key ['incoming'], so it can be refreshed alone.
  const incoming = useQuery({ queryKey: ['incoming'], queryFn: api.rentals.incoming })
  // Mutation: the owner accepts (ok: true) or declines (ok: false) a request.
  // Both lists change (the item may become rented out, and the request leaves the sidebar), so on success both keys
  // are invalidated. On error, a red toast.
  const respond = useMutation({ mutationFn: (v: { id: string; ok: boolean }) => api.rentals.respond(v.id, v.ok), onSuccess: () => { qc.invalidateQueries({ queryKey: ['rentals'] }); qc.invalidateQueries({ queryKey: ['incoming'] }) }, onError: (e) => toast(errMsg(e), 'err') })
  // Mutation: publish a new listing with the form fields f.
  // On success: refresh the list, close the form, confirm with a toast.
  // On error (for example the listing limit): the message is shown inside the form, not as a toast,
  // so the student can fix the field and try again.
  const create = useMutation({ mutationFn: () => api.rentals.create(f), onSuccess: () => { qc.invalidateQueries({ queryKey: ['rentals'] }); setOpen(false); toast('Item listed.') }, onError: (e) => setErr(errMsg(e)) })
  // all: every listing, or an empty array while loading, so .filter and .length never crash.
  const all = list.data ?? []
  // items: the listings that match the selected category.
  const items = all.filter((i) => cat === 'all' || i.category === cat)
  // pill(on) returns the CSS classes of a category filter button. The selected one (on) gets the accent colours.
  const pill = (on: boolean) => cn('flex h-9 shrink-0 items-center gap-2 rounded-sm border px-4 text-sm font-medium transition-colors', on ? 'border-accent bg-accent-soft text-accent' : 'border-line bg-surface text-muted hover:text-ink')
  // Page layout: banner, the optional form, then two columns (items on the left, sidebar on the right).
  return (
    <div>
      {/* Green banner with live counts (all listings, available ones, mine) and one button that opens or closes the form.
          The button shows a plus and "List an item" when the form is closed, an X and "Close" when it is open. */}
      <Banner tone="green" icon={<Handshake size={13} />} label="Rentals" title="Borrow it from a classmate" sub="Calculators, lab coats, books and chargers. You see the owner's contact once they accept."
        stats={[['Listed', all.length], ['Available', all.filter((i) => i.available).length], ['Yours', all.filter((i) => i.mine).length]]}
        action={<button className={bannerBtn} onClick={() => setOpen(!open)}>{open ? <X size={15} /> : <Plus size={15} />}{open ? 'Close' : 'List an item'}</button>} />

      {/* "List an item" form, only drawn while open is true.
          On submit: preventDefault stops the page reload, the old error is cleared, and the listing is sent. */}
      {open && (
        <form className="card rise mb-7 grid gap-4 p-6 sm:grid-cols-2" onSubmit={(e) => { e.preventDefault(); setErr(''); create.mutate() }}>
          {/* Item name, required, 80 characters max. Each field updates its own key in f with a copy ({ ...f, key }). */}
          <div className="sm:col-span-2"><Field label="Item"><input className="field" required maxLength={80} value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} placeholder="Casio fx-991EX" /></Field></div>
          {/* Category picker: one toggle button per category, with its icon (I) and name. A click sets f.category.
              aria-pressed tells screen readers which one is selected. The selected one gets a ring. */}
          <div className="sm:col-span-2"><span className="label">Category</span><div className="flex flex-wrap gap-2">{(Object.keys(CAT) as RentalCategory[]).map((k) => { const I = CAT[k].icon; return <button type="button" key={k} aria-pressed={f.category === k} onClick={() => setF({ ...f, category: k })} className={cn('chip h-9 cursor-pointer gap-2 px-3 text-xs transition-colors', f.category === k ? CAT[k].soft + ' ring-1 ring-current' : 'hover:text-ink')}><I size={14} />{RENTAL_LABEL[k]}</button> })}</div></div>
          {/* Condition of the item: New, Good or Worn. The cast keeps the type to these three values. */}
          <Field label="Condition"><select className="field" value={f.condition} onChange={(e) => setF({ ...f, condition: e.target.value as typeof f.condition })}><option value="new">New</option><option value="good">Good</option><option value="worn">Worn</option></select></Field>
          {/* Price per day and deposit. The + turns the input's text into a number. min and max are a first check in the
              browser (0 to 200 and 0 to 2000 TND). The server checks the same limits again. */}
          <div className="grid grid-cols-2 gap-3"><Field label="TND per day"><input className="field" type="number" min={0} max={200} value={f.pricePerDay} onChange={(e) => setF({ ...f, pricePerDay: +e.target.value })} /></Field><Field label="Deposit"><input className="field" type="number" min={0} max={2000} value={f.deposit} onChange={(e) => setF({ ...f, deposit: +e.target.value })} /></Field></div>
          {/* Description, optional, 400 characters max. */}
          <div className="sm:col-span-2"><Field label="Description"><textarea className="field min-h-20" maxLength={400} value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} /></Field></div>
          {/* Private contact, required, 80 characters max. The server only shows it to a renter after the owner accepts. */}
          <div className="sm:col-span-2"><Field label="Private contact" hint="WhatsApp, Telegram or Instagram. Only shown to a renter once you accept."><input className="field" required maxLength={80} value={f.contact} onChange={(e) => setF({ ...f, contact: e.target.value })} /></Field></div>
          {/* Error from the server, only when there is one. role="alert" makes screen readers read it out at once. */}
          {err && <p role="alert" className="rounded-md bg-danger-soft px-3 py-2 text-sm text-danger sm:col-span-2">{err}</p>}
          {/* Publish button. It shows a spinner and is disabled while the request runs, so the item is not listed twice. */}
          <div className="flex justify-end sm:col-span-2"><button className="btn btn-primary h-10 px-6" disabled={create.isPending}>{create.isPending ? <Spinner /> : 'Publish listing'}</button></div>
        </form>
      )}

      {/* Main area: item grid on the left, a 290px sidebar on the right. They stack on screens smaller than xl. */}
      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_290px]">
        <section className="min-w-0">
          {/* Category filter buttons in one row that scrolls sideways on small screens. */}
          <div className="-mx-1 mb-5 flex gap-2 overflow-x-auto px-1 pb-1">
            {/* "All" button, with the total number of items. aria-pressed marks it as selected for screen readers. */}
            <button aria-pressed={cat === 'all'} className={pill(cat === 'all')} onClick={() => setCat('all')}>All<span className="num text-xs opacity-60">{all.length}</span></button>
            {/* One button per category: its icon (I), its name, and how many items it has. A click sets the filter. */}
            {(Object.keys(CAT) as RentalCategory[]).map((k) => { const I = CAT[k].icon; return <button key={k} aria-pressed={cat === k} className={pill(cat === k)} onClick={() => setCat(k)}><span className={cn('grid size-5 place-items-center rounded-full', cat === k ? '' : CAT[k].soft)}><I size={12} /></span>{RENTAL_LABEL[k]}<span className="num text-xs opacity-60">{all.filter((i) => i.category === k).length}</span></button> })}
          </div>
          {/* Four cases: loading placeholder, error box, empty message, or the grid of item cards
              (1 column, 2 from sm, 3 from 2xl). */}
          {list.isLoading ? <Skeleton rows={3} /> : list.error ? <ErrorBox error={list.error} /> : !items.length ? <Empty title="No items yet" hint="List something you do not need every day." /> : <div className="grid gap-4 stagger sm:grid-cols-2 2xl:grid-cols-3">{items.map((i) => <ItemCard key={i.id} it={i} />)}</div>}
        </section>

        {/* Sidebar: requests for my items, how renting works, and a safety note.
            On extra large screens xl:sticky keeps it in view while the grid scrolls. */}
        <aside className="grid h-fit gap-4 xl:sticky xl:top-16">
          {/* "Requests for your items" card. */}
          <div className="card p-5">
            {/* Title, with a round count badge only when there are requests (!! turns the number into true or false). */}
            <p className="flex items-center justify-between text-sm font-semibold">Requests for your items{!!incoming.data?.length && <span className="num grid size-6 place-items-center rounded-full bg-accent-fill text-xs text-on-accent">{incoming.data.length}</span>}</p>
            {/* A short text when nobody has asked yet, otherwise one entry per request. */}
            {!incoming.data?.length ? <p className="mt-2 text-xs text-muted">Nobody has asked yet. Requests show up here.</p> : (
              <ul className="mt-3 grid gap-3">{incoming.data.map((q) => (
                <li key={q.id} className="rounded-lg bg-hover p-3">
                  {/* Renter avatar and name, and the dates they asked for. */}
                  <p className="flex items-center gap-2 text-sm"><Avatar user={q.renter} size={26} /><span className="min-w-0"><strong className="block truncate">{q.renter.name}</strong><span className="text-xs text-muted">{formatDay(q.from)} to {formatDay(q.to)}</span></span></p>
                  {/* The renter's note, only if they wrote one. */}
                  {q.note && <p className="mt-2 text-xs text-muted">"{q.note}"</p>}
                  {/* Accept and Decline buttons. Each calls the respond mutation with ok true or false.
                      The server checks that I am the owner and that the request is still pending. */}
                  <div className="mt-3 flex gap-2"><button className="btn btn-primary btn-sm flex-1" onClick={() => respond.mutate({ id: q.id, ok: true })}>Accept</button><button className="btn btn-ghost btn-sm flex-1" onClick={() => respond.mutate({ id: q.id, ok: false })}>Decline</button></div>
                </li>))}</ul>
            )}
          </div>
          {/* "How it works" card: the four steps of a rental, written in an array.
              Each step is numbered from its array index (i + 1, because the index starts at 0). */}
          <div className="card p-5">
            <p className="mb-3 text-sm font-semibold">How it works</p>
            <ol className="grid gap-3 text-xs text-muted">{['Send a request with your dates.', 'The owner accepts and you get their contact.', 'Meet on campus and check the item together.', 'Bring it back. The owner marks it returned.'].map((s, i) => <li key={s} className="flex gap-3"><span className="num grid size-6 shrink-0 place-items-center rounded-full bg-subtle text-xs font-semibold text-muted">{i + 1}</span><span className="pt-1">{s}</span></li>)}</ol>
          </div>
          {/* Safety reminder: no money moves through the app, the deposit is agreed in person. */}
          <p className="flex gap-2 rounded-md border border-line bg-surface p-4 text-xs leading-relaxed text-muted"><ShieldAlert size={15} className="mt-1 shrink-0" />No money moves through SMUhub. Agree on the deposit in person and keep it simple.</p>
        </aside>
      </div>
    </div>
  )
}
