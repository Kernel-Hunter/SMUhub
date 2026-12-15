/**
 * Announcements: the form to post a short notice, and the feed that lists them.
 *
 * Where it fits: main.tsx -> providers -> App routes -> Shell -> pages (Events page, "Calendar & news")
 * -> these components -> api client (api.announcements) -> server/src/routes/announcements.ts.
 * The Events page shows AnnouncementFeed above the calendar and opens AnnouncementForm in a panel.
 */
import { useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
// useQuery reads data, useMutation changes it, useQueryClient lets us refresh cached lists after a change.
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Newspaper, Pin, Trash2 } from 'lucide-react'
import { api } from '@/api/client'
// The course list fills the course pickers without a network request.
import { COURSES } from '@/api/courses'
import { useAuth } from '@/auth/AuthContext'
import { Avatar, Empty, ErrorBox, Field, Skeleton, Spinner, useToast } from './ui'
import { cn, errMsg, formatDay, timeAgo } from '@/lib/utils'
import type { Announcement } from '@/api/types'

/** Announcements (US-18, US-19): short dated notices shown above the calendar. Server rules in server/src/routes/announcements.ts. */

/** Empty form values, used at the start and to reset the form after publishing. */
const blank = { title: '', body: '', courseCode: '', until: '', pinned: false }
/** How many announcements the feed shows before "Show all". */
const SHOWN = 3

/** The "Post an announcement" form. `until` is a date: the notice stays up until the end of that day. */
export function AnnouncementForm({ onDone }: { onDone: () => void }) {
  const { me } = useAuth(); const qc = useQueryClient(); const toast = useToast()
  // f: all form fields in one object. err: the message shown when publishing fails.
  const [f, setF] = useState(blank); const [err, setErr] = useState('')
  // The publish request. Empty optional fields are sent as undefined so the server treats them as "not set".
  // "until" becomes a timestamp at 23:59:59 of that day, local time, so the notice lasts the whole day.
  // On success: mark every ['announcements'] list as old (all course filters), so the feed reloads with the new one,
  // then clear the form, confirm with a toast and close the panel. On error: show the server's message.
  const create = useMutation({
    mutationFn: () => api.announcements.create({ title: f.title, body: f.body, courseCode: f.courseCode || undefined, expiresAt: f.until ? new Date(`${f.until}T23:59:59`).getTime() : undefined, pinned: f.pinned || undefined }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['announcements'] }); setF(blank); toast('Announcement published.'); onDone() }, onError: (e) => setErr(errMsg(e)),
  })
  // preventDefault stops the browser from reloading the page, which is what a plain HTML form does on submit.
  const submit = (e: FormEvent) => { e.preventDefault(); setErr(''); create.mutate() }
  // Today's date in local time. toISOString() is in UTC, so we shift by the time zone offset first;
  // otherwise the earliest allowed date could be yesterday or tomorrow around midnight.
  const today = new Date(); today.setMinutes(today.getMinutes() - today.getTimezoneOffset())
  return (
    <form onSubmit={submit} className="grid gap-4 sm:grid-cols-2">
      {/* Title and message. required, minLength and maxLength let the browser check the lengths before sending (same limits as the server). */}
      <div className="sm:col-span-2"><Field label="Title"><input className="field" required minLength={5} maxLength={120} value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} placeholder="Library closed on Friday" /></Field></div>
      <div className="sm:col-span-2"><Field label="Message"><textarea className="field min-h-24" required minLength={10} maxLength={2000} value={f.body} onChange={(e) => setF({ ...f, body: e.target.value })} placeholder="What should students know?" /></Field></div>
      {/* Optional course. The empty value means the notice is for everyone. */}
      <Field label="Course" hint="Optional. Leave empty if it concerns everyone."><select className="field" value={f.courseCode} onChange={(e) => setF({ ...f, courseCode: e.target.value })}><option value="">All students</option>{COURSES.map(([code, name]) => <option key={code} value={code}>{code} · {name}</option>)}</select></Field>
      {/* Optional end date. min blocks past dates in the date picker. */}
      <Field label="Show until" hint="Optional. It disappears after this day."><input className="field" type="date" min={today.toISOString().slice(0, 10)} value={f.until} onChange={(e) => setF({ ...f, until: e.target.value })} /></Field>
      {/* Pin option, only for admins and alumni (the server allows only them to pin, and checks again). */}
      {(me?.role === 'admin' || me?.role === 'alumni') && <label className="flex items-center gap-2 text-sm sm:col-span-2"><input type="checkbox" checked={f.pinned} onChange={(e) => setF({ ...f, pinned: e.target.checked })} />Pin to the top of the feed</label>}
      {/* Error message. role="alert" makes screen readers read it at once. */}
      {err && <p role="alert" className="rounded-md bg-danger-soft px-3 py-2 text-sm text-danger sm:col-span-2">{err}</p>}
      {/* Footer: the daily limit, and the submit button. It is disabled and shows a spinner while sending, so it cannot be clicked twice. */}
      <div className="flex items-center justify-between gap-3 sm:col-span-2"><p className="text-xs text-faint">Up to 3 announcements a day. They earn no XP.</p><button className="btn btn-primary h-10 px-6" disabled={create.isPending}>{create.isPending ? <Spinner /> : 'Publish announcement'}</button></div>
    </form>
  )
}

/** One announcement in the full feed, with a delete button for its author and for admins. */
// onDelete is only passed when the student may delete it, so the button only appears then.
function Item({ a, onDelete }: { a: Announcement; onDelete?: () => void }) {
  return (
    // Pinned notices get the rose section colour on their border so they stand out.
    <li className={cn('card flex gap-4 p-4', a.pinned && 'hue-rose !border-[var(--hue-line)]')}>
      <div className="min-w-0 flex-1">
        {/* Meta line: pinned chip, course, age, and end date. */}
        <div className="flex flex-wrap items-center gap-2">
          {a.pinned && <span className="chip bg-hue-soft text-hue"><Pin size={11} />Pinned</span>}
          {a.courseCode && <span className="chip num">{a.courseCode}</span>}
          <span className="text-xs text-muted">{timeAgo(a.createdAt)}</span>
          {a.expiresAt && <span className="text-xs text-faint">· until {formatDay(a.expiresAt)}</span>}
        </div>
        {/* Title and text. whitespace-pre-line keeps the line breaks the author typed. */}
        <h3 className="mt-2 text-base font-medium leading-snug">{a.title}</h3>
        <p className="mt-1 whitespace-pre-line text-sm text-muted">{a.body}</p>
        {/* Author, linking to their profile. */}
        <Link to={`/u/${a.author.id}`} className="mt-3 inline-flex items-center gap-2 text-xs text-muted hover:text-ink"><Avatar user={a.author} size={20} />{a.author.name}</Link>
      </div>
      {/* Delete button. It only has an icon, so aria-label gives it a name for screen readers. */}
      {onDelete && <button type="button" aria-label="Delete announcement" title="Delete" onClick={onDelete} className="grid size-8 shrink-0 place-items-center self-start rounded-sm text-faint hover:bg-hover hover:text-danger"><Trash2 size={15} /></button>}
    </li>
  )
}

/** The feed: pinned first, then newest. Shows a few, the rest on demand. Filter by course. */
export function AnnouncementFeed({ onPost }: { onPost: () => void }) {
  const { me } = useAuth(); const qc = useQueryClient(); const toast = useToast()
  // course: the filter ('' = all). all: whether "Show all" was clicked.
  const [course, setCourse] = useState(''); const [all, setAll] = useState(false)
  // Query key ['announcements', course]: each filter gets its own cache entry, so switching back is instant.
  // The server already sorts pinned first, then newest.
  const list = useQuery({ queryKey: ['announcements', course], queryFn: () => api.announcements.list(course || undefined) })
  // Delete request. On success, refresh every announcements list (all filters) and confirm; on error, show a red toast.
  const del = useMutation({ mutationFn: (id: string) => api.announcements.remove(id), onSuccess: () => { qc.invalidateQueries({ queryKey: ['announcements'] }); toast('Announcement deleted.') }, onError: (e) => toast(errMsg(e), 'err') })
  // Empty list while loading, so the code below never has to check for undefined.
  const items = list.data ?? []
  // Only the first SHOWN items unless the student asked for all.
  const shown = all ? items : items.slice(0, SHOWN)
  return (
    // id="news" makes this section a link target: the URL /events#news scrolls straight to it.
    <section id="news" className="mb-8">
      {/* Heading with the count, and the course filter. */}
      <div className="hue-rose mb-3 flex flex-wrap items-center justify-between gap-3">
        <h2 className="flex items-center gap-2 text-base font-medium"><span className="tile size-7"><Newspaper size={16} /></span>Announcements{list.data && <span className="num rounded-sm border border-line bg-surface px-2 text-xs font-medium text-muted">{items.length}</span>}</h2>
        {/* The select has no visible label, so aria-label names it. Changing the course also folds the list back. */}
        <select aria-label="Filter announcements by course" className="field !h-8 !w-auto text-xs" value={course} onChange={(e) => { setCourse(e.target.value); setAll(false) }}><option value="">All courses</option>{COURSES.map(([code]) => <option key={code} value={code}>{code}</option>)}</select>
      </div>
      {/* Four states: loading, error, empty (with a button to post), or the list. */}
      {list.isLoading ? <Skeleton rows={2} /> : list.error ? <ErrorBox error={list.error} /> : !items.length
        ? <Empty title="No announcements" hint={course ? `Nothing for ${course} right now.` : 'Room changes, closures, club news: share it here.'} action={<button className="btn btn-secondary h-9" onClick={onPost}>Post an announcement</button>} />
        : <>
          {/* The list. The author and admins get a delete button; confirm() asks first because deleting cannot be undone. */}
          <ol className="grid gap-3 stagger">{shown.map((a) => <Item key={a.id} a={a} onDelete={a.mine || me?.role === 'admin' ? () => confirm('Delete this announcement?') && del.mutate(a.id) : undefined} />)}</ol>
          {/* "Show all" / "Show less" toggle, only when there are more than SHOWN. */}
          {items.length > SHOWN && <button className="mt-3 text-xs font-medium text-accent hover:underline" onClick={() => setAll(!all)}>{all ? 'Show less' : `Show all ${items.length}`}</button>}
        </>}
    </section>
  )
}
