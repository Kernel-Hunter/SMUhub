/**
 * Rentals page, shown at /rentals. In App.tsx the route is wrapped in StudentsOnly, so an alumni account
 * sees a short explanation instead of this page (alumni cannot rent).
 *
 * What a student can do here:
 * - browse items that classmates lend (calculators, lab gear, books, tech) and filter them by category;
 * - ask to borrow an item for chosen dates, with a short note for the owner;
 * - list their own item (price per day, deposit, condition, private contact);
 * - accept or decline requests for their items, and mark an item as returned.
 *
 * API calls (client/src/api/client.ts, api.rentals) and the server routes that answer them
 * (server/src/routes/rentals.ts, mounted at /api/rentals in server/src/app.ts behind requireAuth and blockAlumni):
 * - api.rentals.list()           GET  /api/rentals                       every listing
 * - api.rentals.incoming()       GET  /api/rentals/incoming              requests waiting for my answer
 * - api.rentals.create(f)        POST /api/rentals                       list a new item
 * - api.rentals.request(...)     POST /api/rentals/:id/requests          ask to borrow an item
 * - api.rentals.respond(...)     POST /api/rentals/requests/:id/respond  the owner accepts or declines
 * - api.rentals.markReturned()   POST /api/rentals/:id/returned          the owner marks the item as back
 *
 * The server checks every rule (owner only, one pending request per item, date limits, listing limit).
 * The owner's contact is only sent to a renter whose request was accepted (in myRequest.contact).
 */
import { useEffect, useState, type FormEvent } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { BookOpen, Calculator, FlaskConical, Handshake, KeyRound, Laptop, Package, Plus, ShieldAlert, X } from 'lucide-react'
import { api } from '@/api/client'
import Banner, { bannerBtn } from '@/components/Banner'
import { Avatar, Empty, ErrorBox, Field, Skeleton, Spinner, useToast } from '@/components/ui'
import { RENTAL_LABEL, cn, errMsg, formatDay } from '@/lib/utils'
import type { RentalCategory, RentalItem } from '@/api/types'

// One day in milliseconds (24 * 60 * 60 * 1000). Used to set the default end date two days ahead.
const day = 86400000
// Turns a timestamp into "YYYY-MM-DD", the format an <input type="date"> expects for value and min.
const iso = (t: number) => new Date(t).toISOString().slice(0, 10)
// Icon and colour classes for each rental category. The Record<RentalCategory, ...> type makes TypeScript
// complain if a category is missing. The order of the keys is also the order of the category buttons.
const CAT: Record<RentalCategory, { icon: typeof Calculator; soft: string }> = {
  calculator: { icon: Calculator, soft: 'bg-subtle text-muted' },
  lab: { icon: FlaskConical, soft: 'bg-subtle text-muted' },
  books: { icon: BookOpen, soft: 'bg-subtle text-muted' },
  tech: { icon: Laptop, soft: 'bg-subtle text-muted' },
  other: { icon: Package, soft: 'bg-subtle text-muted' },
}

/**
 * One item card in the grid. It shows the item, the state of my own request for it, and the right
 * button: "Request to rent" for other students, "Mark as returned" for the owner.
 * Each card has its own small request form, so that form's state lives here and not in the page.
 */
function ItemCard({ it }: { it: RentalItem }) {
  // qc refreshes cached queries, toast shows a short message. c is this item's category style and Icon its icon
  // component (capital I so that JSX treats it as a component, not an HTML tag).
  const qc = useQueryClient(); const toast = useToast(); const c = CAT[it.category]; const Icon = c.icon
  // ask: is the request form open? from / to: the chosen dates, by default today until two days later.
  // note: optional message for the owner.
  const [ask, setAsk] = useState(false); const [from, setFrom] = useState(iso(Date.now())); const [to, setTo] = useState(iso(Date.now() + 2 * day)); const [note, setNote] = useState('')
  // After any change, refetch the item list and my incoming requests, so every card and the sidebar show fresh data.
  const done = () => { qc.invalidateQueries({ queryKey: ['rentals'] }); qc.invalidateQueries({ queryKey: ['incoming'] }) }
  // Sends the borrow request. The dates go to the server as millisecond timestamps. On success: close the form,
  // confirm with a toast and refresh. On error: show the server's message (for example "already have a pending request").
  const req = useMutation({ mutationFn: () => api.rentals.request(it.id, new Date(from).getTime(), new Date(to).getTime(), note), onSuccess: () => { setAsk(false); toast('Request sent to the owner.'); done() }, onError: (e) => toast(errMsg(e), 'err') })
  // Owner only: tells the server the item came back, so it becomes available again.
  const back = useMutation({ mutationFn: () => api.rentals.markReturned(it.id), onSuccess: () => { toast('Marked as returned.'); done() }, onError: (e) => toast(errMsg(e), 'err') })
  // r is my own latest request for this item (only sent when I have one). It decides which status box is shown.
  const r = it.myRequest
  // The card: header with icon and availability, then details, price, owner, request status and the action.
  return (
    <div className="card card-hover flex flex-col overflow-hidden">
      {/* Card header: category icon on the left, "Available" or "Rented out" chip on the right. */}
      <div className="flex items-center justify-between border-b border-line px-5 py-4">
        <span className={cn('grid size-10 place-items-center rounded-md', c.soft)}><Icon size={20} /></span>
        <span className={cn('chip', it.available ? 'bg-success-soft text-success' : 'bg-subtle text-muted')}>{it.available ? 'Available' : 'Rented out'}</span>
      </div>
      {/* Card body: details, price, owner, request status and action button. */}
      <div className="flex flex-1 flex-col p-5">
        {/* Category label and condition, then the title and the description (line-clamp-2 cuts it after two lines). */}
        <p className="text-xs font-medium text-muted">{RENTAL_LABEL[it.category]} · {it.condition}</p>
        <h3 className="mt-1 text-base font-medium leading-snug">{it.title}</h3>
        <p className="mt-1 line-clamp-2 flex-1 text-sm text-muted">{it.description}</p>
        {/* Price per day and the deposit, both in Tunisian dinars. */}
        <div className="mt-4 flex items-end justify-between gap-3">
          <p><span className="num text-2xl font-medium leading-none tracking-tight">{it.pricePerDay}</span><span className="ml-1 text-xs text-muted">TND / day</span></p>
          <span className="chip num">{it.deposit} TND deposit</span>
        </div>
        {/* Owner avatar and name, plus a "You" chip when the item is mine (it.mine is computed by the server). */}
        <p className="mt-4 flex items-center gap-2 border-t border-line pt-3 text-xs text-muted"><Avatar user={it.owner} size={22} /><span className="font-medium text-ink">{it.owner.name}</span>{it.mine && <span className="chip ml-auto">You</span>}</p>
        {/* Status of my request. Accepted: the server now sends the owner's contact, so it is shown here.
           Pending: the dates I asked for. Declined: a short note, so I know I can ask again. */}
        {r?.status === 'accepted' && <p className="mt-3 flex items-center gap-2 rounded-md bg-success-soft p-3 text-sm text-success"><KeyRound size={15} />Accepted. Contact: <strong>{r.contact}</strong></p>}
        {r?.status === 'pending' && <p className="mt-3 rounded-md border border-line bg-subtle p-3 text-sm text-muted">Waiting for the owner · {formatDay(r.from)} to {formatDay(r.to)}</p>}
        {r?.status === 'declined' && <p className="mt-3 rounded-md bg-danger-soft p-3 text-sm text-danger">Your last request was declined.</p>}
        {/* Action area.
           If the item is mine: while it is available, show how many requests are waiting (singular or plural);
           once it is rented out, show "Mark as returned".
           If it is someone else's: only when it is available and I have no open request (none, declined or returned),
           show "Request to rent", which opens the small date form below. */}
        {it.mine ? (it.available ? <p className="mt-3 text-xs text-muted">{it.pendingRequests ? `${it.pendingRequests} pending ${it.pendingRequests === 1 ? 'request' : 'requests'}` : 'No requests yet'}</p> : <button className="btn btn-ghost mt-3" onClick={() => back.mutate()}>Mark as returned</button>)
          : it.available && (!r || r.status === 'declined' || r.status === 'returned') && (ask ? (
            <form className="mt-3 grid gap-2" onSubmit={(e: FormEvent) => { e.preventDefault(); req.mutate() }}>
              {/* Two date pickers. min blocks a start date in the past and an end date before the start date. */}
              <div className="grid grid-cols-2 gap-2"><input className="field" type="date" value={from} min={iso(Date.now())} onChange={(e) => setFrom(e.target.value)} aria-label="From" /><input className="field" type="date" value={to} min={from} onChange={(e) => setTo(e.target.value)} aria-label="To" /></div>
              {/* Optional note for the owner, 200 characters max like on the server. */}
              <input className="field" placeholder="Short note (optional)" aria-label="Note for the owner (optional)" maxLength={200} value={note} onChange={(e) => setNote(e.target.value)} />
              {/* Send (spinner while sending, disabled so it cannot be sent twice) and Cancel, which only closes the form. */}
              <div className="flex gap-2"><button className="btn btn-primary flex-1" disabled={req.isPending}>{req.isPending ? <Spinner /> : 'Send request'}</button><button type="button" className="btn btn-ghost" onClick={() => setAsk(false)}>Cancel</button></div>
            </form>) : <button className="btn btn-primary mt-3" onClick={() => setAsk(true)}>Request to rent</button>)}
      </div>
    </div>
  )
}

/**
 * The Rentals page: banner, "List an item" form, category filter, item grid, and a sidebar with the requests
 * other students sent for my items.
 */
export default function Rentals() {
  // Query client to refresh cached data after a change, and the toast helper for short messages.
  const qc = useQueryClient(); const toast = useToast()
  // cat: the category filter ('all' shows everything). params: the URL query string.
  // open: is the "List an item" form open? It starts open when the URL has ?new=item. err: error shown inside that form.
  const [cat, setCat] = useState<RentalCategory | 'all'>('all'); const [params, setParams] = useSearchParams(); const [open, setOpen] = useState(params.get('new') === 'item'); const [err, setErr] = useState('')
  // ?new=item (New menu) opens the form, also when already on this page; the parameter is then removed.
  useEffect(() => { if (params.get('new') === 'item') { setOpen(true); setParams({}, { replace: true }) } }, [params, setParams])
  // f holds every field of the "List an item" form in one object, with defaults (2 TND a day, 20 TND deposit).
  const [f, setF] = useState({ title: '', category: 'calculator' as RentalCategory, pricePerDay: 2, deposit: 20, condition: 'good' as 'new' | 'good' | 'worn', description: '', contact: '' })
  // All listings. Key ['rentals'] is shared with the cards, so invalidating it refreshes the whole grid.
  const list = useQuery({ queryKey: ['rentals'], queryFn: api.rentals.list })
  // Requests other students sent for my items. Its own key ['incoming'], so it can be refreshed on its own.
  const incoming = useQuery({ queryKey: ['incoming'], queryFn: api.rentals.incoming })
  // The owner accepts (ok: true) or declines (ok: false) a request. Both lists change (the item's availability,
  // the request leaves the sidebar), so both keys are invalidated.
  const respond = useMutation({ mutationFn: (v: { id: string; ok: boolean }) => api.rentals.respond(v.id, v.ok), onSuccess: () => { qc.invalidateQueries({ queryKey: ['rentals'] }); qc.invalidateQueries({ queryKey: ['incoming'] }) }, onError: (e) => toast(errMsg(e), 'err') })
  // Publishes a new listing. On success: refresh the list, close the form, confirm. Errors are shown inside the form
  // (for example the listing limit), not as a toast, so the student can fix the field and try again.
  const create = useMutation({ mutationFn: () => api.rentals.create(f), onSuccess: () => { qc.invalidateQueries({ queryKey: ['rentals'] }); setOpen(false); toast('Item listed.') }, onError: (e) => setErr(errMsg(e)) })
  // all: every listing, or an empty array while loading, so .filter and .length never crash.
  const all = list.data ?? []
  // items: the listings that match the selected category pill.
  const items = all.filter((i) => cat === 'all' || i.category === cat)
  // pill(on) returns the CSS classes of a category button, highlighted when it is the selected one.
  const pill = (on: boolean) => cn('flex h-9 shrink-0 items-center gap-2 rounded-sm border px-4 text-sm font-medium transition-colors', on ? 'border-accent bg-accent-soft text-accent' : 'border-line bg-surface text-muted hover:text-ink')
  // Page layout: banner, optional form, then two columns (items on the left, sidebar on the right).
  return (
    <div>
      {/* Green banner with live counts (all, available, mine) and the button that opens or closes the form. */}
      <Banner tone="green" icon={<Handshake size={13} />} label="Rentals" title="Borrow it from a classmate" sub="Calculators, lab coats, books and chargers. You see the owner's contact once they accept."
        stats={[['Listed', all.length], ['Available', all.filter((i) => i.available).length], ['Yours', all.filter((i) => i.mine).length]]}
        action={<button className={bannerBtn} onClick={() => setOpen(!open)}>{open ? <X size={15} /> : <Plus size={15} />}{open ? 'Close' : 'List an item'}</button>} />

      {/* "List an item" form, only rendered while open is true. */}
      {open && (
        <form className="card rise mb-7 grid gap-4 p-6 sm:grid-cols-2" onSubmit={(e) => { e.preventDefault(); setErr(''); create.mutate() }}>
          {/* Item name, required, 80 characters max. */}
          <div className="sm:col-span-2"><Field label="Item"><input className="field" required maxLength={80} value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} placeholder="Casio fx-991EX" /></Field></div>
          {/* Category picker: one toggle button per category. aria-pressed tells screen readers which one is selected. */}
          <div className="sm:col-span-2"><span className="label">Category</span><div className="flex flex-wrap gap-2">{(Object.keys(CAT) as RentalCategory[]).map((k) => { const I = CAT[k].icon; return <button type="button" key={k} aria-pressed={f.category === k} onClick={() => setF({ ...f, category: k })} className={cn('chip h-9 cursor-pointer gap-2 px-3 text-xs transition-colors', f.category === k ? CAT[k].soft + ' ring-1 ring-current' : 'hover:text-ink')}><I size={14} />{RENTAL_LABEL[k]}</button> })}</div></div>
          {/* Condition of the item. The cast keeps the type to the three allowed values. */}
          <Field label="Condition"><select className="field" value={f.condition} onChange={(e) => setF({ ...f, condition: e.target.value as typeof f.condition })}><option value="new">New</option><option value="good">Good</option><option value="worn">Worn</option></select></Field>
          {/* Price per day and deposit. The + turns the input's text into a number. min and max give a first check in the
             browser (0 to 200 and 0 to 2000 TND); the server checks the same limits again. */}
          <div className="grid grid-cols-2 gap-3"><Field label="TND per day"><input className="field" type="number" min={0} max={200} value={f.pricePerDay} onChange={(e) => setF({ ...f, pricePerDay: +e.target.value })} /></Field><Field label="Deposit"><input className="field" type="number" min={0} max={2000} value={f.deposit} onChange={(e) => setF({ ...f, deposit: +e.target.value })} /></Field></div>
          {/* Optional description, 400 characters max. */}
          <div className="sm:col-span-2"><Field label="Description"><textarea className="field min-h-20" maxLength={400} value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} /></Field></div>
          {/* Private contact, required. The server only shows it to a renter after the owner accepts their request. */}
          <div className="sm:col-span-2"><Field label="Private contact" hint="WhatsApp, Telegram or Instagram. Only shown to a renter once you accept."><input className="field" required maxLength={80} value={f.contact} onChange={(e) => setF({ ...f, contact: e.target.value })} /></Field></div>
          {/* Error from the server, if any. role="alert" makes screen readers read it out. */}
          {err && <p role="alert" className="rounded-md bg-danger-soft px-3 py-2 text-sm text-danger sm:col-span-2">{err}</p>}
          {/* Publish button, disabled while the request runs so the item is not listed twice. */}
          <div className="flex justify-end sm:col-span-2"><button className="btn btn-primary h-10 px-6" disabled={create.isPending}>{create.isPending ? <Spinner /> : 'Publish listing'}</button></div>
        </form>
      )}

      {/* Main area: item grid on the left, sidebar on the right (they stack on small screens). */}
      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_290px]">
        <section className="min-w-0">
          {/* Category filter pills: "All" plus one per category, each with its number of items. */}
          <div className="-mx-1 mb-5 flex gap-2 overflow-x-auto px-1 pb-1">
            <button aria-pressed={cat === 'all'} className={pill(cat === 'all')} onClick={() => setCat('all')}>All<span className="num text-xs opacity-60">{all.length}</span></button>
            {(Object.keys(CAT) as RentalCategory[]).map((k) => { const I = CAT[k].icon; return <button key={k} aria-pressed={cat === k} className={pill(cat === k)} onClick={() => setCat(k)}><span className={cn('grid size-5 place-items-center rounded-full', cat === k ? '' : CAT[k].soft)}><I size={12} /></span>{RENTAL_LABEL[k]}<span className="num text-xs opacity-60">{all.filter((i) => i.category === k).length}</span></button> })}
          </div>
          {/* Item grid, or one of its other states: loading skeleton, error box, or empty message. */}
          {list.isLoading ? <Skeleton rows={3} /> : list.error ? <ErrorBox error={list.error} /> : !items.length ? <Empty title="No items yet" hint="List something you do not need every day." /> : <div className="grid gap-4 stagger sm:grid-cols-2 2xl:grid-cols-3">{items.map((i) => <ItemCard key={i.id} it={i} />)}</div>}
        </section>

        {/* Sidebar: requests for my items, how renting works, and a safety note. */}
        <aside className="grid h-fit gap-4 xl:sticky xl:top-16">
          {/* Requests for my items, with a count badge when there are any. */}
          <div className="card p-5">
            <p className="flex items-center justify-between text-sm font-semibold">Requests for your items{!!incoming.data?.length && <span className="num grid size-6 place-items-center rounded-full bg-accent-fill text-xs text-on-accent">{incoming.data.length}</span>}</p>
            {/* Empty text when nobody has asked yet, otherwise one entry per request. */}
            {!incoming.data?.length ? <p className="mt-2 text-xs text-muted">Nobody has asked yet. Requests show up here.</p> : (
              <ul className="mt-3 grid gap-3">{incoming.data.map((q) => (
                <li key={q.id} className="rounded-lg bg-hover p-3">
                  {/* Renter avatar and name, and the dates they asked for. */}
                  <p className="flex items-center gap-2 text-sm"><Avatar user={q.renter} size={26} /><span className="min-w-0"><strong className="block truncate">{q.renter.name}</strong><span className="text-xs text-muted">{formatDay(q.from)} to {formatDay(q.to)}</span></span></p>
                  {/* The renter's optional note. */}
                  {q.note && <p className="mt-2 text-xs text-muted">"{q.note}"</p>}
                  {/* Accept or Decline. The server checks that I am the owner and that the request is still pending. */}
                  <div className="mt-3 flex gap-2"><button className="btn btn-primary btn-sm flex-1" onClick={() => respond.mutate({ id: q.id, ok: true })}>Accept</button><button className="btn btn-ghost btn-sm flex-1" onClick={() => respond.mutate({ id: q.id, ok: false })}>Decline</button></div>
                </li>))}</ul>
            )}
          </div>
          {/* "How it works": the four steps of a rental, numbered from the array index (i + 1). */}
          <div className="card p-5">
            <p className="mb-3 text-sm font-semibold">How it works</p>
            <ol className="grid gap-3 text-xs text-muted">{['Send a request with your dates.', 'The owner accepts and you get their contact.', 'Meet on campus and check the item together.', 'Bring it back. The owner marks it returned.'].map((s, i) => <li key={s} className="flex gap-3"><span className="num grid size-6 shrink-0 place-items-center rounded-full bg-subtle text-xs font-semibold text-muted">{i + 1}</span><span className="pt-1">{s}</span></li>)}</ol>
          </div>
          {/* Reminder that no money moves through the app. */}
          <p className="flex gap-2 rounded-md border border-line bg-surface p-4 text-xs leading-relaxed text-muted"><ShieldAlert size={15} className="mt-1 shrink-0" />No money moves through SMUhub. Agree on the deposit in person and keep it simple.</p>
        </aside>
      </div>
    </div>
  )
}
