/**
 * Announcements: the form to post a short notice, and the feed that lists them.
 * Announcements (user stories US-18 and US-19) are short dated notices shown above the calendar.
 *
 * Where it fits: main.tsx -> providers -> App routes -> Shell -> pages (Events page, "Calendar & news")
 * -> these components -> api client (api.announcements) -> server/src/routes/announcements.ts.
 * The Events page shows AnnouncementFeed above the calendar and opens AnnouncementForm in a panel.
 * The server checks every rule again (lengths, daily limit, who may pin or delete).
 *
 * Words used below (TanStack Query, the library that loads and saves server data):
 * - cache: the copy of server data kept in the browser, so it can be shown again without a new request.
 * - query: a request that reads data; its query key (e.g. ['announcements', 'CS224']) names its cache entry.
 * - mutation: a request that changes data on the server (publish, delete).
 * - invalidate: mark cached data as old, so it is loaded again from the server.
 * - state (useState): a value React remembers between renders; changing it redraws the component.
 */
// useState for form values and filters. FormEvent is the type of the form's submit event.
import { useState, type FormEvent } from 'react'
// Link: an in-app link that changes the page without reloading the website.
import { Link } from 'react-router-dom'
// useQuery reads data, useMutation changes it, useQueryClient lets us refresh cached lists after a change.
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
// Icons: newspaper (section heading), pin (pinned chip), trash (delete button).
import { Newspaper, Pin, Trash2 } from 'lucide-react'
// The API client that sends requests to the server.
import { api } from '@/api/client'
// The fixed course list, stored in the app. It fills the course pickers without a network request.
import { COURSES } from '@/api/courses'
// useAuth gives the signed-in student (me), used to check the role (admin, alumni).
import { useAuth } from '@/auth/AuthContext'
// Shared UI pieces from ui.tsx.
import { Avatar, Empty, ErrorBox, Field, Skeleton, Spinner, useToast } from './ui'
// Helpers: cn() joins class names, errMsg() makes an error readable, formatDay() and timeAgo() format dates.
import { cn, errMsg, formatDay, timeAgo } from '@/lib/utils'
// The shape of one announcement as the API returns it.
import type { Announcement } from '@/api/types'

/** Empty form values, used at the start and to reset the form after publishing. */
const blank = { title: '', body: '', courseCode: '', until: '', pinned: false }
/** How many announcements the feed shows before the student clicks "Show all". */
const SHOWN = 3

/**
 * The "Post an announcement" form. `until` is a date: the notice stays up until the end of that day.
 * onDone: called after a successful publish (the Events page uses it to close the panel).
 */
export function AnnouncementForm({ onDone }: { onDone: () => void }) {
  // me: the signed-in student. qc: the query client (the cache). toast: shows a pop-up message.
  const { me } = useAuth(); const qc = useQueryClient(); const toast = useToast()
  // f: all form fields in one object. err: the message shown when publishing fails ('' = no error).
  const [f, setF] = useState(blank); const [err, setErr] = useState('')
  // The publish request (a mutation).
  const create = useMutation({
    // Sends the form. Empty optional fields become undefined, so the server treats them as "not set".
    // "until" becomes a timestamp at 23:59:59 of that day in local time, so the notice lasts the whole day.
    // pinned is sent only when ticked.
    mutationFn: () => api.announcements.create({ title: f.title, body: f.body, courseCode: f.courseCode || undefined, expiresAt: f.until ? new Date(`${f.until}T23:59:59`).getTime() : undefined, pinned: f.pinned || undefined }),
    // On success: mark every ['announcements'] list as old (for all course filters), so the feed reloads with the
    // new one. Then clear the form, confirm with a toast and call onDone (closes the panel).
    // On error: show the server's message above the button.
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['announcements'] }); setF(blank); toast('Announcement published.'); onDone() }, onError: (e) => setErr(errMsg(e)),
  })
  // Runs when the form is submitted. preventDefault stops the browser from reloading the page (what a plain HTML
  // form does on submit). Then clear the old error and send the request.
  const submit = (e: FormEvent) => { e.preventDefault(); setErr(''); create.mutate() }
  // Today's date in local time, for the earliest allowed end date. toISOString() (used below) gives UTC time,
  // so we shift by the time zone offset first; otherwise around midnight the date could be yesterday or tomorrow.
  const today = new Date(); today.setMinutes(today.getMinutes() - today.getTimezoneOffset())
  return (
    // Two columns from the "sm" screen size up, one column on phones. onSubmit runs "submit" above.
    <form onSubmit={submit} className="grid gap-4 sm:grid-cols-2">
      {/* Title and message, each across both columns (sm:col-span-2). Each input shows the value from f and, on every
          key press (onChange), copies f with that one field changed. required, minLength and maxLength let the
          browser check the lengths before sending (same limits as the server). placeholder shows an example. */}
      <div className="sm:col-span-2"><Field label="Title"><input className="field" required minLength={5} maxLength={120} value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} placeholder="Library closed on Friday" /></Field></div>
      <div className="sm:col-span-2"><Field label="Message"><textarea className="field min-h-24" required minLength={10} maxLength={2000} value={f.body} onChange={(e) => setF({ ...f, body: e.target.value })} placeholder="What should students know?" /></Field></div>
      {/* Optional course, as a dropdown. The first option has an empty value and means the notice is for everyone.
          Then one option per course, showing "CODE · Name". The hint is read with the field by screen readers. */}
      <Field label="Course" hint="Optional. Leave empty if it concerns everyone."><select className="field" value={f.courseCode} onChange={(e) => setF({ ...f, courseCode: e.target.value })}><option value="">All students</option>{COURSES.map(([code, name]) => <option key={code} value={code}>{code} · {name}</option>)}</select></Field>
      {/* Optional end date, with the browser's date picker. min (today as "YYYY-MM-DD", the first 10 characters of
          the ISO string) blocks past dates. */}
      <Field label="Show until" hint="Optional. It disappears after this day."><input className="field" type="date" min={today.toISOString().slice(0, 10)} value={f.until} onChange={(e) => setF({ ...f, until: e.target.value })} /></Field>
      {/* Pin checkbox, shown only to admins and alumni. The server allows only them to pin, and checks it again. */}
      {(me?.role === 'admin' || me?.role === 'alumni') && <label className="flex items-center gap-2 text-sm sm:col-span-2"><input type="checkbox" checked={f.pinned} onChange={(e) => setF({ ...f, pinned: e.target.checked })} />Pin to the top of the feed</label>}
      {/* Error message, only when there is one. role="alert" makes screen readers read it at once. */}
      {err && <p role="alert" className="rounded-md bg-danger-soft px-3 py-2 text-sm text-danger sm:col-span-2">{err}</p>}
      {/* Footer: the daily limit on the left, the submit button on the right. The button has no type, so it is a
          submit button by default. It is disabled and shows a spinner while sending, so it cannot be clicked twice. */}
      <div className="flex items-center justify-between gap-3 sm:col-span-2"><p className="text-xs text-faint">Up to 3 announcements a day. They earn no XP.</p><button className="btn btn-primary h-10 px-6" disabled={create.isPending}>{create.isPending ? <Spinner /> : 'Publish announcement'}</button></div>
    </form>
  )
}

/** One announcement in the full feed, with a delete button for its author and for admins. */
// onDelete is only passed when the student may delete it, so the button only appears then.
function Item({ a, onDelete }: { a: Announcement; onDelete?: () => void }) {
  return (
    // A card in the list. Pinned notices get the rose section colour (hue-rose) on their border so they stand out.
    // !border-[var(--hue-line)] sets the border colour to the soft rose line ("!" means important, so it always applies).
    <li className={cn('card flex gap-4 p-4', a.pinned && 'hue-rose !border-[var(--hue-line)]')}>
      {/* Main text column. min-w-0 lets it shrink so long words do not push the delete button out. */}
      <div className="min-w-0 flex-1">
        {/* Meta line, which can wrap. */}
        <div className="flex flex-wrap items-center gap-2">
          {/* "Pinned" chip with a pin icon, only for pinned notices. */}
          {a.pinned && <span className="chip bg-hue-soft text-hue"><Pin size={11} />Pinned</span>}
          {/* Course code chip, only if the notice is for one course. */}
          {a.courseCode && <span className="chip num">{a.courseCode}</span>}
          {/* How long ago it was posted. */}
          <span className="text-xs text-muted">{timeAgo(a.createdAt)}</span>
          {/* The end date, only if one was set. */}
          {a.expiresAt && <span className="text-xs text-faint">· until {formatDay(a.expiresAt)}</span>}
        </div>
        {/* Title and text. whitespace-pre-line keeps the line breaks the author typed. */}
        <h3 className="mt-2 text-base font-medium leading-snug">{a.title}</h3>
        <p className="mt-1 whitespace-pre-line text-sm text-muted">{a.body}</p>
        {/* Author: small avatar and name, linking to their profile page /u/<id>. */}
        <Link to={`/u/${a.author.id}`} className="mt-3 inline-flex items-center gap-2 text-xs text-muted hover:text-ink"><Avatar user={a.author} size={20} />{a.author.name}</Link>
      </div>
      {/* Delete button, only when onDelete was given. Clicking it calls onDelete. It only has an icon, so aria-label
          gives it a name for screen readers; title shows "Delete" as a tooltip. Turns red on hover. */}
      {onDelete && <button type="button" aria-label="Delete announcement" title="Delete" onClick={onDelete} className="grid size-8 shrink-0 place-items-center self-start rounded-sm text-faint hover:bg-hover hover:text-danger"><Trash2 size={15} /></button>}
    </li>
  )
}

/**
 * The feed: pinned first, then newest. Shows a few, the rest on demand. Can be filtered by course.
 * onPost: opens the form (used by the button in the empty state).
 */
export function AnnouncementFeed({ onPost }: { onPost: () => void }) {
  // me: the signed-in student. qc: the query client (the cache). toast: shows a pop-up message.
  const { me } = useAuth(); const qc = useQueryClient(); const toast = useToast()
  // course: the chosen filter ('' = all courses). all: whether "Show all" was clicked.
  const [course, setCourse] = useState(''); const [all, setAll] = useState(false)
  // Loads the list. Query key ['announcements', course]: each filter gets its own cache entry, so switching back is
  // instant. An empty filter is sent as undefined (no filter). The server already sorts pinned first, then newest.
  const list = useQuery({ queryKey: ['announcements', course], queryFn: () => api.announcements.list(course || undefined) })
  // Delete request, called with the announcement's id. On success: refresh every announcements list (all filters)
  // and confirm with a toast. On error: show a red toast.
  const del = useMutation({ mutationFn: (id: string) => api.announcements.remove(id), onSuccess: () => { qc.invalidateQueries({ queryKey: ['announcements'] }); toast('Announcement deleted.') }, onError: (e) => toast(errMsg(e), 'err') })
  // An empty list while loading, so the code below never has to check for undefined.
  const items = list.data ?? []
  // Only the first SHOWN items, unless the student asked for all.
  const shown = all ? items : items.slice(0, SHOWN)
  return (
    // id="news" makes this section a link target: the URL /events#news scrolls straight to it.
    <section id="news" className="mb-8">
      {/* Top row in the rose section colour: heading on the left, course filter on the right. */}
      <div className="hue-rose mb-3 flex flex-wrap items-center justify-between gap-3">
        {/* Heading: a coloured tile with the newspaper icon, the word "Announcements", and once the data has loaded,
            a small box with the number of announcements. */}
        <h2 className="flex items-center gap-2 text-base font-medium"><span className="tile size-7"><Newspaper size={16} /></span>Announcements{list.data && <span className="num rounded-sm border border-line bg-surface px-2 text-xs font-medium text-muted">{items.length}</span>}</h2>
        {/* Course filter dropdown: "All courses" (empty value) and one option per course code.
            It has no visible label, so aria-label names it for screen readers.
            Changing it sets the filter (which loads that list) and folds the list back to SHOWN items. */}
        <select aria-label="Filter announcements by course" className="field !h-8 !w-auto text-xs" value={course} onChange={(e) => { setCourse(e.target.value); setAll(false) }}><option value="">All courses</option>{COURSES.map(([code]) => <option key={code} value={code}>{code}</option>)}</select>
      </div>
      {/* Four states, checked in order: loading (grey placeholder bars), error (red box), empty, or the list. */}
      {list.isLoading ? <Skeleton rows={2} /> : list.error ? <ErrorBox error={list.error} /> : !items.length
        // Empty: a message (about the chosen course, or general) and a button that opens the form.
        ? <Empty title="No announcements" hint={course ? `Nothing for ${course} right now.` : 'Room changes, closures, club news: share it here.'} action={<button className="btn btn-secondary h-9" onClick={onPost}>Post an announcement</button>} />
        : <>
          {/* The list, an ordered list (ol) because the order matters, with each item entering one after the other (stagger).
              Each item gets a delete function only if the student wrote it (a.mine) or is an admin.
              That function first asks with confirm(), because deleting cannot be undone, and only sends the
              delete request if the student clicks OK. Otherwise onDelete is undefined and no button shows. */}
          <ol className="grid gap-3 stagger">{shown.map((a) => <Item key={a.id} a={a} onDelete={a.mine || me?.role === 'admin' ? () => confirm('Delete this announcement?') && del.mutate(a.id) : undefined} />)}</ol>
          {/* "Show all N" / "Show less" link-style button, only when there are more than SHOWN. Clicking it flips "all". */}
          {items.length > SHOWN && <button className="mt-3 text-xs font-medium text-accent hover:underline" onClick={() => setAll(!all)}>{all ? 'Show less' : `Show all ${items.length}`}</button>}
        </>}
    </section>
  )
}
