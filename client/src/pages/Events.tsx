/**
 * Events page: the campus calendar and news.
 *
 * URL: /events. /events?new=announcement or /events?new=event opens the publish form on that choice
 * (used by the New menu and by Home).
 *
 * What the student can do: read announcements, see upcoming events grouped by date, filter by type
 * or by a day on the month calendar, join or leave an event, post an announcement, and add an event.
 *
 * API calls (client/src/api/client.ts):
 * - api.events.list()           -> GET /api/events            (server/src/routes/events.ts)
 * - api.events.create()         -> POST /api/events           (server/src/routes/events.ts)
 * - api.events.toggleGoing(id)  -> POST /api/events/:id/going (server/src/routes/events.ts)
 * - AnnouncementFeed and AnnouncementForm (components/Announcements) call
 *   GET, POST and DELETE /api/announcements                   (server/src/routes/announcements.ts)
 */
import { useEffect, useState, type FormEvent } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { CalendarDays, Check, MapPin, Newspaper, Plus, Users, X } from 'lucide-react'
import { api } from '@/api/client'
import Banner, { bannerBtn, bannerGhost } from '@/components/Banner'
import { AnnouncementFeed, AnnouncementForm } from '@/components/Announcements'
import Calendar from '@/components/Calendar'
import { Empty, ErrorBox, Field, Segmented, Skeleton, Spinner, useToast } from '@/components/ui'
import { cn, daysUntil, errMsg, formatDay, formatTime } from '@/lib/utils'
import type { CampusEvent } from '@/api/types'

/** The type of an event: 'event', 'deadline' or 'club', taken from the CampusEvent type so they always match. */
type Kind = CampusEvent['kind']
/**
 * Label and colour classes for each type of event, in one place so the list, the form and the calendar legend agree.
 * tone is the date box border, soft is the chip colour, dot is the legend dot. Deadlines are red so they stand out.
 */
const KIND: Record<Kind, { label: string; tone: string; soft: string; dot: string }> = {
  event: { label: 'Event', tone: 'border-line', soft: 'bg-accent-soft text-accent', dot: 'bg-accent' },
  deadline: { label: 'Deadline', tone: 'border-danger/40', soft: 'bg-danger-soft text-danger', dot: 'bg-danger' },
  club: { label: 'Club', tone: 'border-line', soft: 'bg-subtle text-muted', dot: 'bg-faint' },
}
/** Empty "add an event" form. `when` is the text of the date-time input, turned into a timestamp on submit. */
const blank = { title: '', kind: 'event' as Kind, when: '', location: '', description: '' }
/** What the publish panel is set to create. */
type Publish = 'announcement' | 'event'

/** The /events page: banner, publish panel, announcements, the grouped event list and the month calendar. */
export default function Events() {
  // qc is the React Query cache, toast shows short messages.
  const qc = useQueryClient(); const toast = useToast()
  // All events. Key ['events'] is shared with Home and the course pages, so one refresh updates all of them.
  const list = useQuery({ queryKey: ['events'], queryFn: api.events.list })
  // open: is the publish panel shown. err: form error message. f: the event form fields.
  const [open, setOpen] = useState(false); const [err, setErr] = useState(''); const [f, setF] = useState(blank)
  // kind: the type filter above the list ('all' shows everything). day: a day of this month picked on the calendar.
  const [kind, setKind] = useState<Kind | 'all'>('all'); const [day, setDay] = useState<number>()
  // One publish entry point for both (US-19): ?new=announcement or ?new=event opens the form on that choice (New menu, Home).
  const [params, setParams] = useSearchParams(); const [mode, setMode] = useState<Publish>('announcement')
  // Opens the publish panel on the given choice and clears any old error.
  const publish = (m: Publish) => { setMode(m); setErr(''); setOpen(true) }
  // Runs when the URL search params change. If ?new= asks for a form, open it,
  // then remove ?new= from the URL (replace: true) so a refresh or Back does not open it again.
  useEffect(() => {
    const want = params.get('new')
    if (want === 'announcement' || want === 'event') { publish(want); setParams({}, { replace: true }) }
  }, [params, setParams])
  // Join / leave an event. The server flips "going" for this student; then we invalidate ['events']
  // so the button state and the "going" count reload. Errors show as a red toast.
  const go = useMutation({ mutationFn: (id: string) => api.events.toggleGoing(id), onSuccess: () => qc.invalidateQueries({ queryKey: ['events'] }), onError: (e) => toast(errMsg(e), 'err') })
  // Create an event. The date-time text is turned into a timestamp (milliseconds) because the API stores numbers.
  // The server checks every field. On success: refresh ['events'], close the panel, empty the form, show a toast.
  // On error the server's message is shown inside the form.
  const create = useMutation({
    mutationFn: () => api.events.create({ title: f.title, kind: f.kind, startsAt: new Date(f.when).getTime(), location: f.location, description: f.description }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['events'] }); setOpen(false); setF(blank); toast('Event added.') }, onError: (e) => setErr(errMsg(e)),
  })
  // preventDefault stops the page reload on submit; then we clear the old error and send.
  const submit = (e: FormEvent) => { e.preventDefault(); setErr(''); create.mutate() }

  // All events, or an empty list while loading.
  const all = list.data ?? []
  // thisMonth(t) is true when the timestamp falls in the current month of the current year.
  const now = new Date(), thisMonth = (t: number) => { const d = new Date(t); return d.getMonth() === now.getMonth() && d.getFullYear() === now.getFullYear() }
  // days maps a day of this month to the kind of event on it, for the dots on the calendar.
  // A deadline is never overwritten by another event on the same day, so the day keeps the red deadline dot.
  const days = new Map<number, string>(); all.filter((e) => thisMonth(e.startsAt)).forEach((e) => { const d = new Date(e.startsAt).getDate(); if (days.get(d) !== 'deadline') days.set(d, e.kind) })
  // The events to show: they must match the type filter, and when a day is picked, fall on that day of this month.
  const shown = all.filter((e) => (kind === 'all' || e.kind === kind) && (!day || (thisMonth(e.startsAt) && new Date(e.startsAt).getDate() === day)))
  // Now and one week from now, in milliseconds (86400000 ms = one day).
  const nowMs = Date.now(), week = nowMs + 7 * 86400000
  // Split the shown events into three groups by date, then drop the groups that are empty.
  const groups: [string, CampusEvent[]][] = ([['Next 7 days', shown.filter((e) => e.startsAt >= nowMs && e.startsAt <= week)], ['Later', shown.filter((e) => e.startsAt > week)], ['Already started', shown.filter((e) => e.startsAt < nowMs)]] as [string, CampusEvent[]][]).filter(([, l]) => l.length)

  return (
    <div>
      {/* Banner with three counts. Its buttons open the publish panel, or a Close button when the panel is open. */}
      <Banner tone="rose" icon={<CalendarDays size={13} />} label="Calendar & news" title="What's coming up" sub="Announcements, exams, project deadlines and club meetups in one place. Join an event to keep it on your home page."
        stats={[['This month', all.filter((e) => thisMonth(e.startsAt)).length], ['Deadlines', all.filter((e) => e.kind === 'deadline').length], ["You're going", all.filter((e) => e.iGo).length]]}
        action={open ? <button className={bannerGhost} onClick={() => setOpen(false)}><X size={15} />Close</button> : <>
          <button className={bannerBtn} onClick={() => publish('announcement')}><Newspaper size={15} />Post an announcement</button>
          <button className={bannerGhost} onClick={() => publish('event')}><Plus size={15} />Add an event</button></>} />

      {/* Publish panel, only while open. */}
      {open && (
        <div className="card rise mb-7 p-6">
        {/* Question and the Announcement / Event switch. Switching also clears the old error. */}
        <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
          <p className="text-base font-medium">What do you want to publish?</p>
          <Segmented value={mode} onChange={(m) => { setMode(m); setErr('') }} options={[{ value: 'announcement', label: 'Announcement' }, { value: 'event', label: 'Event' }]} />
        </div>
        {/* One line that explains the difference between the two choices. */}
        <p className="-mt-3 mb-5 text-xs text-muted">{mode === 'announcement' ? 'A short notice: a room change, a closure, club news. It shows above the calendar and on Home.' : 'Something with a date and time: an exam, a deadline, a meetup. It goes on the calendar and people can join.'}</p>
        {/* Announcement: the shared AnnouncementForm component, which closes the panel when done. Event: the form below. */}
        {mode === 'announcement' ? <AnnouncementForm onDone={() => setOpen(false)} /> : (
        <form onSubmit={submit} className="grid gap-4 sm:grid-cols-2">
          {/* Title, full width. */}
          <div className="sm:col-span-2"><Field label="Title"><input className="field" required maxLength={100} value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} /></Field></div>
          {/* Type picker: one toggle button per entry in KIND. aria-pressed marks the chosen one. */}
          <div><span className="label">Type</span><div className="flex gap-2">{(Object.keys(KIND) as Kind[]).map((k) => <button type="button" key={k} aria-pressed={f.kind === k} onClick={() => setF({ ...f, kind: k })} className={cn('chip h-9 flex-1 cursor-pointer justify-center text-xs transition-colors', f.kind === k ? KIND[k].soft + ' ring-1 ring-current' : 'hover:text-ink')}>{KIND[k].label}</button>)}</div></div>
          {/* Date and time, with the browser's own date-time picker. Required. */}
          <Field label="When"><input className="field" type="datetime-local" required value={f.when} onChange={(e) => setF({ ...f, when: e.target.value })} /></Field>
          {/* Place and description, both optional. */}
          <div className="sm:col-span-2"><Field label="Where"><input className="field" maxLength={80} value={f.location} onChange={(e) => setF({ ...f, location: e.target.value })} placeholder="Room, building or link" /></Field></div>
          <div className="sm:col-span-2"><Field label="Details"><textarea className="field min-h-20" maxLength={500} value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} /></Field></div>
          {/* Error message. role="alert" makes screen readers announce it. */}
          {err && <p role="alert" className="rounded-md bg-danger-soft px-3 py-2 text-sm text-danger sm:col-span-2">{err}</p>}
          {/* Submit button, disabled while the request runs so the event is not created twice. */}
          <div className="flex justify-end sm:col-span-2"><button className="btn btn-primary h-10 px-6" disabled={create.isPending}>{create.isPending ? <Spinner /> : 'Publish event'}</button></div>
        </form>)}
        </div>
      )}

      {/* Main column on the left, calendar sidebar on the right. */}
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_360px]">
        <section className="min-w-0">
          {/* Announcements list. Its "post" button opens the publish panel on Announcement. */}
          <AnnouncementFeed onPost={() => publish('announcement')} />
          <h2 className="mb-3 text-base font-medium">Upcoming</h2>
          {/* Filters: the type switcher, and a chip to clear the picked day when one is picked. */}
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <Segmented value={kind} onChange={setKind} options={[{ value: 'all', label: 'All' }, { value: 'event', label: 'Events' }, { value: 'deadline', label: 'Deadlines' }, { value: 'club', label: 'Clubs' }]} />
            {day && <button onClick={() => setDay(undefined)} className="chip cursor-pointer gap-1 hover:text-ink"><X size={12} />{now.toLocaleDateString(undefined, { month: 'long' })} {day}</button>}
          </div>
          {/* Loading placeholder, error box, empty state, or one block per date group. */}
          {list.isLoading ? <Skeleton rows={4} /> : list.error ? <ErrorBox error={list.error} /> : !groups.length ? <Empty title="Nothing scheduled" hint={day ? 'Nothing on that day. Pick another one.' : 'Add the first event.'} /> : groups.map(([g, items]) => (
            <div key={g} className="mb-6">
              {/* Group title: "Next 7 days", "Later" or "Already started". */}
              <p className="mb-3 px-1 text-xs font-medium text-faint">{g}</p>
              {/* Event cards. k is the colour set for the event type, d is the start date. */}
              <ol className="grid gap-3 stagger">
                {items.map((e) => { const k = KIND[e.kind]; const d = new Date(e.startsAt); return (
                  <li key={e.id} className="card card-hover flex gap-4 p-4">
                    {/* Date box: month, day number and weekday. */}
                    <div className={cn(k.tone, 'grid w-16 shrink-0 content-center rounded-md border bg-surface py-3 text-center')}>
                      <p className="text-xs font-medium text-faint">{d.toLocaleDateString(undefined, { month: 'short' })}</p>
                      <p className="num text-lg font-medium text-heading">{d.getDate()}</p>
                      <p className="text-xs text-muted">{d.toLocaleDateString(undefined, { weekday: 'short' })}</p>
                    </div>
                    {/* Details: type chip, course code if any, how far away it is, title, description, time, place, going count. */}
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2"><span className={cn('chip', k.soft)}>{k.label}</span>{e.courseCode && <span className="chip num">{e.courseCode}</span>}<span className="text-xs font-semibold text-muted">{daysUntil(e.startsAt)}</span></div>
                      <h3 className="mt-2 text-base font-medium leading-snug">{e.title}</h3>
                      {e.description && <p className="mt-1 line-clamp-2 text-sm text-muted">{e.description}</p>}
                      <p className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted"><span>{formatDay(e.startsAt)} · {formatTime(e.startsAt)}</span>{e.location && <span className="flex items-center gap-1"><MapPin size={12} />{e.location}</span>}<span className="flex items-center gap-1"><Users size={12} />{e.going} going</span></p>
                    </div>
                    {/* Join / Going button. e.iGo comes from the server and says whether this student joined. */}
                    <button className={cn('btn btn-sm self-start', e.iGo ? 'bg-success-soft text-success' : 'btn-secondary')} onClick={() => go.mutate(e.id)}>{e.iGo ? <><Check size={14} />Going</> : 'Join'}</button>
                  </li>) })}
              </ol>
            </div>
          ))}
        </section>

        {/* Sidebar. lg:sticky keeps it in view while the list scrolls. */}
        <aside className="grid h-fit gap-4 lg:sticky lg:top-16">
          {/* Month calendar. Clicking a day filters the list to that day; clicking it again clears the filter. */}
          <div className="card p-5">
            <div className="mb-4 flex items-center justify-between"><p className="text-base font-medium">{now.toLocaleDateString(undefined, { month: 'long', year: 'numeric' })}</p><span className="text-xs text-muted">Tap a day</span></div>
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
