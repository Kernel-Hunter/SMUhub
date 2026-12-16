/**
 * Events page: the campus calendar and news.
 *
 * URL: /events. The address /events?new=announcement or /events?new=event opens the publish form on that choice.
 * The New menu and the Home page use these links.
 *
 * What the student can do here:
 * - read the announcements;
 * - see upcoming events grouped by date ("Next 7 days", "Later", "Already started");
 * - filter the list by type, or by a day picked on the month calendar;
 * - join or leave an event;
 * - post an announcement, or add an event.
 *
 * API calls (the functions live in client/src/api/client.ts):
 * - api.events.list()          -> GET /api/events (server/src/routes/events.ts): every event
 * - api.events.create()        -> POST /api/events (server/src/routes/events.ts): add an event
 * - api.events.toggleGoing(id) -> POST /api/events/:id/going (server/src/routes/events.ts): join or leave
 * - AnnouncementFeed and AnnouncementForm (components/Announcements) call
 *   GET, POST and DELETE /api/announcements (server/src/routes/announcements.ts)
 */
// React: useState keeps values between renders, useEffect runs code after a render. FormEvent is the submit event type.
import { useEffect, useState, type FormEvent } from 'react'
// Reads and changes the "?..." part of the URL.
import { useSearchParams } from 'react-router-dom'
// React Query: useQuery loads server data into the cache (a shared memory of server answers),
// useMutation sends a change to the server, useQueryClient gives access to the cache.
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
// Icons.
import { CalendarDays, Check, MapPin, Newspaper, Plus, Users, X } from 'lucide-react'
// Our API helper.
import { api } from '@/api/client'
// Shared components: the banner and its two button styles, the announcement feed and form, the month calendar,
// and small UI pieces (empty state, error box, form field, switch, placeholder, spinner, toast messages).
import Banner, { bannerBtn, bannerGhost } from '@/components/Banner'
import { AnnouncementFeed, AnnouncementForm } from '@/components/Announcements'
import Calendar from '@/components/Calendar'
import { Empty, ErrorBox, Field, Segmented, Skeleton, Spinner, useToast } from '@/components/ui'
// Helpers: cn joins CSS class names, errMsg turns an error into readable text, the others format dates.
import { cn, daysUntil, errMsg, formatDay, formatTime } from '@/lib/utils'
// The event data type.
import type { CampusEvent } from '@/api/types'

/** The type of an event: 'event', 'deadline' or 'club'. Taken from the CampusEvent type, so the two always match. */
type Kind = CampusEvent['kind']
/**
 * Label and colour classes for each type of event, kept in one place so the list, the form and the calendar legend
 * agree. tone: border of the date box. soft: colour of the chip. dot: colour of the legend dot.
 * Deadlines are red so they stand out.
 */
const KIND: Record<Kind, { label: string; tone: string; soft: string; dot: string }> = {
  event: { label: 'Event', tone: 'border-line', soft: 'bg-accent-soft text-accent', dot: 'bg-accent' },
  deadline: { label: 'Deadline', tone: 'border-danger/40', soft: 'bg-danger-soft text-danger', dot: 'bg-danger' },
  club: { label: 'Club', tone: 'border-line', soft: 'bg-subtle text-muted', dot: 'bg-faint' },
}
/** The empty "add an event" form. `when` is the text of the date-time input. It becomes a timestamp on submit. */
const blank = { title: '', kind: 'event' as Kind, when: '', location: '', description: '' }
/** What the publish panel will create. */
type Publish = 'announcement' | 'event'

/** The /events page: banner, publish panel, announcements, the grouped list of events, and the month calendar. */
export default function Events() {
  // qc gives access to the React Query cache. toast shows a short pop-up message.
  const qc = useQueryClient(); const toast = useToast()
  // Load all events. queryKey ['events'] is the name of this data in the cache. Home and the course pages use the
  // same key, so they share one copy, and one refresh updates all of them.
  const list = useQuery({ queryKey: ['events'], queryFn: api.events.list })
  // State (values that make React draw the page again when they change):
  // open: is the publish panel shown. err: error message of the form. f: the fields of the event form.
  const [open, setOpen] = useState(false); const [err, setErr] = useState(''); const [f, setF] = useState(blank)
  // kind: the type filter above the list ('all' shows everything). day: a day of this month picked on the calendar
  // (undefined when no day is picked).
  const [kind, setKind] = useState<Kind | 'all'>('all'); const [day, setDay] = useState<number>()
  // params / setParams: the URL search params. mode: what the publish panel shows (announcement or event).
  // One entry point for publishing both (US-19): ?new=announcement or ?new=event opens the form on that choice.
  const [params, setParams] = useSearchParams(); const [mode, setMode] = useState<Publish>('announcement')
  // Opens the publish panel on the given choice, and clears any old error.
  const publish = (m: Publish) => { setMode(m); setErr(''); setOpen(true) }
  // Effect: runs after the first render and each time the URL search params change.
  // If ?new= asks for a form, open it. Then remove ?new= from the URL (replace: true replaces the history entry),
  // so a page refresh or the Back button does not open the form again.
  useEffect(() => {
    const want = params.get('new')
    if (want === 'announcement' || want === 'event') { publish(want); setParams({}, { replace: true }) }
  }, [params, setParams])
  // Mutation (a request that changes data on the server): join or leave an event.
  // The server flips "going" for this student. On success we invalidate ['events'] (mark it as old so it reloads),
  // so the button and the "going" count update. On error, a red toast shows the message.
  const go = useMutation({ mutationFn: (id: string) => api.events.toggleGoing(id), onSuccess: () => qc.invalidateQueries({ queryKey: ['events'] }), onError: (e) => toast(errMsg(e), 'err') })
  // Mutation: create an event. The date-time text becomes a timestamp in milliseconds, because the API stores numbers.
  // The server checks every field.
  // On success: reload ['events'], close the panel, empty the form, show a toast.
  // On error: the server's message is shown inside the form (err).
  const create = useMutation({
    mutationFn: () => api.events.create({ title: f.title, kind: f.kind, startsAt: new Date(f.when).getTime(), location: f.location, description: f.description }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['events'] }); setOpen(false); setF(blank); toast('Event added.') }, onError: (e) => setErr(errMsg(e)),
  })
  // Form submit: preventDefault stops the browser from reloading the page. Then clear the old error and send.
  const submit = (e: FormEvent) => { e.preventDefault(); setErr(''); create.mutate() }

  // All events, or an empty list while loading.
  const all = list.data ?? []
  // now: the current date. thisMonth(t) is true when the timestamp t falls in the current month of the current year.
  const now = new Date(), thisMonth = (t: number) => { const d = new Date(t); return d.getMonth() === now.getMonth() && d.getFullYear() === now.getFullYear() }
  // days maps a day number of this month to the type of event on that day. The calendar uses it to draw coloured dots.
  // A deadline is never replaced by another event on the same day, so that day keeps its red deadline dot.
  const days = new Map<number, string>(); all.filter((e) => thisMonth(e.startsAt)).forEach((e) => { const d = new Date(e.startsAt).getDate(); if (days.get(d) !== 'deadline') days.set(d, e.kind) })
  // The events to show. Each one must match the type filter, and, when a day is picked, fall on that day of this month.
  const shown = all.filter((e) => (kind === 'all' || e.kind === kind) && (!day || (thisMonth(e.startsAt) && new Date(e.startsAt).getDate() === day)))
  // nowMs: now in milliseconds. week: one week from now (86400000 ms is one day).
  const nowMs = Date.now(), week = nowMs + 7 * 86400000
  // Split the shown events into three groups, each a [title, events] pair:
  // "Next 7 days" (from now to one week ahead), "Later" (after that), "Already started" (before now).
  // The final .filter drops the groups that have no events.
  const groups: [string, CampusEvent[]][] = ([['Next 7 days', shown.filter((e) => e.startsAt >= nowMs && e.startsAt <= week)], ['Later', shown.filter((e) => e.startsAt > week)], ['Already started', shown.filter((e) => e.startsAt < nowMs)]] as [string, CampusEvent[]][]).filter(([, l]) => l.length)

  return (
    <div>
      {/* Banner with a title, a short text and three counts: events this month, deadlines, and events I joined.
          Its buttons: when the panel is closed, "Post an announcement" and "Add an event" open it on that choice.
          When the panel is open, one "Close" button closes it. */}
      <Banner tone="rose" icon={<CalendarDays size={13} />} label="Calendar & news" title="What's coming up" sub="Announcements, exams, project deadlines and club meetups in one place. Join an event to keep it on your home page."
        stats={[['This month', all.filter((e) => thisMonth(e.startsAt)).length], ['Deadlines', all.filter((e) => e.kind === 'deadline').length], ["You're going", all.filter((e) => e.iGo).length]]}
        action={open ? <button className={bannerGhost} onClick={() => setOpen(false)}><X size={15} />Close</button> : <>
          <button className={bannerBtn} onClick={() => publish('announcement')}><Newspaper size={15} />Post an announcement</button>
          <button className={bannerGhost} onClick={() => publish('event')}><Plus size={15} />Add an event</button></>} />

      {/* Publish panel, only drawn while open is true. */}
      {open && (
        <div className="card rise mb-7 p-6">
        {/* The question, and the Announcement / Event switch. Switching also clears the old error. */}
        <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
          <p className="text-base font-medium">What do you want to publish?</p>
          <Segmented value={mode} onChange={(m) => { setMode(m); setErr('') }} options={[{ value: 'announcement', label: 'Announcement' }, { value: 'event', label: 'Event' }]} />
        </div>
        {/* One line that explains the chosen option, so the student knows the difference. */}
        <p className="-mt-3 mb-5 text-xs text-muted">{mode === 'announcement' ? 'A short notice: a room change, a closure, club news. It shows above the calendar and on Home.' : 'Something with a date and time: an exam, a deadline, a meetup. It goes on the calendar and people can join.'}</p>
        {/* Announcement: the shared AnnouncementForm component. Its onDone prop (a value passed to a component)
            closes the panel when it is done. Event: the form below. */}
        {mode === 'announcement' ? <AnnouncementForm onDone={() => setOpen(false)} /> : (
        <form onSubmit={submit} className="grid gap-4 sm:grid-cols-2">
          {/* Title, full width, required, 100 characters max. Each key press updates f.title. */}
          <div className="sm:col-span-2"><Field label="Title"><input className="field" required maxLength={100} value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} /></Field></div>
          {/* Type picker: one toggle button per entry of KIND. A click sets f.kind.
              aria-pressed tells screen readers which one is chosen. The chosen one gets its type colour and a ring. */}
          <div><span className="label">Type</span><div className="flex gap-2">{(Object.keys(KIND) as Kind[]).map((k) => <button type="button" key={k} aria-pressed={f.kind === k} onClick={() => setF({ ...f, kind: k })} className={cn('chip h-9 flex-1 cursor-pointer justify-center text-xs transition-colors', f.kind === k ? KIND[k].soft + ' ring-1 ring-current' : 'hover:text-ink')}>{KIND[k].label}</button>)}</div></div>
          {/* Date and time, with the browser's own date-time picker. Required. */}
          <Field label="When"><input className="field" type="datetime-local" required value={f.when} onChange={(e) => setF({ ...f, when: e.target.value })} /></Field>
          {/* Place (80 characters max), optional. */}
          <div className="sm:col-span-2"><Field label="Where"><input className="field" maxLength={80} value={f.location} onChange={(e) => setF({ ...f, location: e.target.value })} placeholder="Room, building or link" /></Field></div>
          {/* Details (500 characters max), optional. */}
          <div className="sm:col-span-2"><Field label="Details"><textarea className="field min-h-20" maxLength={500} value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} /></Field></div>
          {/* Error message, only when there is one. role="alert" makes screen readers read it out at once. */}
          {err && <p role="alert" className="rounded-md bg-danger-soft px-3 py-2 text-sm text-danger sm:col-span-2">{err}</p>}
          {/* Submit button. While the request runs it shows a spinner and is disabled, so the event is not created twice. */}
          <div className="flex justify-end sm:col-span-2"><button className="btn btn-primary h-10 px-6" disabled={create.isPending}>{create.isPending ? <Spinner /> : 'Publish event'}</button></div>
        </form>)}
        </div>
      )}

      {/* Two columns on large screens: the main column on the left, a 360px calendar sidebar on the right. */}
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_360px]">
        <section className="min-w-0">
          {/* Announcements list. Its "post" button opens the publish panel on Announcement. */}
          <AnnouncementFeed onPost={() => publish('announcement')} />
          <h2 className="mb-3 text-base font-medium">Upcoming</h2>
          {/* Filters. */}
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            {/* Type switch: All, Events, Deadlines or Clubs. It sets kind. */}
            <Segmented value={kind} onChange={setKind} options={[{ value: 'all', label: 'All' }, { value: 'event', label: 'Events' }, { value: 'deadline', label: 'Deadlines' }, { value: 'club', label: 'Clubs' }]} />
            {/* Only when a day is picked: a chip with the month and day (for example "May 12"). A click clears the day. */}
            {day && <button onClick={() => setDay(undefined)} className="chip cursor-pointer gap-1 hover:text-ink"><X size={12} />{now.toLocaleDateString(undefined, { month: 'long' })} {day}</button>}
          </div>
          {/* Four cases: loading placeholder, error box, empty state, or one block per date group.
              The empty text depends on whether a day is picked. */}
          {list.isLoading ? <Skeleton rows={4} /> : list.error ? <ErrorBox error={list.error} /> : !groups.length ? <Empty title="Nothing scheduled" hint={day ? 'Nothing on that day. Pick another one.' : 'Add the first event.'} /> : groups.map(([g, items]) => (
            <div key={g} className="mb-6">
              {/* Group title: "Next 7 days", "Later" or "Already started". */}
              <p className="mb-3 px-1 text-xs font-medium text-faint">{g}</p>
              {/* The event cards of this group. For each event, k is the colour set of its type and d its start date. */}
              <ol className="grid gap-3 stagger">
                {items.map((e) => { const k = KIND[e.kind]; const d = new Date(e.startsAt); return (
                  <li key={e.id} className="card card-hover flex gap-4 p-4">
                    {/* Date box: short month, day number and short weekday. Its border colour depends on the type. */}
                    <div className={cn(k.tone, 'grid w-16 shrink-0 content-center rounded-md border bg-surface py-3 text-center')}>
                      <p className="text-xs font-medium text-faint">{d.toLocaleDateString(undefined, { month: 'short' })}</p>
                      <p className="num text-lg font-medium text-heading">{d.getDate()}</p>
                      <p className="text-xs text-muted">{d.toLocaleDateString(undefined, { weekday: 'short' })}</p>
                    </div>
                    {/* Event details. */}
                    <div className="min-w-0 flex-1">
                      {/* First line: the type chip, the course code (only if the event belongs to a course),
                          and how far away it is ("Today", "In 3 days"...). */}
                      <div className="flex flex-wrap items-center gap-2"><span className={cn('chip', k.soft)}>{k.label}</span>{e.courseCode && <span className="chip num">{e.courseCode}</span>}<span className="text-xs font-semibold text-muted">{daysUntil(e.startsAt)}</span></div>
                      {/* Title. */}
                      <h3 className="mt-2 text-base font-medium leading-snug">{e.title}</h3>
                      {/* Description, only if there is one. line-clamp-2 cuts it after two lines. */}
                      {e.description && <p className="mt-1 line-clamp-2 text-sm text-muted">{e.description}</p>}
                      {/* Last line: day and time, the place (only if there is one), and how many students are going. */}
                      <p className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted"><span>{formatDay(e.startsAt)} · {formatTime(e.startsAt)}</span>{e.location && <span className="flex items-center gap-1"><MapPin size={12} />{e.location}</span>}<span className="flex items-center gap-1"><Users size={12} />{e.going} going</span></p>
                    </div>
                    {/* Join / Going button. e.iGo comes from the server and says whether this student joined.
                        Green "Going" with a check mark when joined, "Join" otherwise. A click joins or leaves (go.mutate). */}
                    <button className={cn('btn btn-sm self-start', e.iGo ? 'bg-success-soft text-success' : 'btn-secondary')} onClick={() => go.mutate(e.id)}>{e.iGo ? <><Check size={14} />Going</> : 'Join'}</button>
                  </li>) })}
              </ol>
            </div>
          ))}
        </section>

        {/* Sidebar. On large screens lg:sticky keeps it in view while the list scrolls. */}
        <aside className="grid h-fit gap-4 lg:sticky lg:top-16">
          {/* Month calendar card. */}
          <div className="card p-5">
            {/* Title with the current month and year, and a "Tap a day" hint. */}
            <div className="mb-4 flex items-center justify-between"><p className="text-base font-medium">{now.toLocaleDateString(undefined, { month: 'long', year: 'numeric' })}</p><span className="text-xs text-muted">Tap a day</span></div>
            {/* The calendar gets the coloured dots (days) and the picked day. Clicking a day filters the list to it.
                Clicking the same day again clears the filter. */}
            <Calendar days={days} size="lg" selected={day} onSelect={(d) => setDay(day === d ? undefined : d)} />
            {/* Legend: what each dot colour means, built from KIND. */}
            <div className="mt-4 flex flex-wrap gap-x-4 gap-y-1 border-t border-line pt-4 text-xs text-muted">{(Object.keys(KIND) as Kind[]).map((k) => <span key={k} className="flex items-center gap-2"><span className={cn('size-2 rounded-full', KIND[k].dot)} />{KIND[k].label}</span>)}</div>
          </div>
          {/* Posting rules card. */}
          <div className="card p-5 text-xs leading-relaxed text-muted"><p className="mb-1 text-sm font-semibold text-ink">Anyone can post here</p>Announcements and events alike: keep them to things that matter for SMU students. Wrong dates or spam get removed.</div>
        </aside>
      </div>
    </div>
  )
}
