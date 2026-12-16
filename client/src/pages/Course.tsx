/**
 * Course page: the forum of one course.
 *
 * URL: /courses/:code, for example /courses/CS224.
 * Optional search params (the part after "?" in the address) keep the current view in the URL:
 * - ?tab=files or ?tab=events opens that tab (no ?tab= means the Discussion tab);
 * - ?sort=top sorts posts by votes (no ?sort= means newest first);
 * - ?open=1 shows only posts that have no accepted answer yet.
 *
 * What the student can do here: read and filter the course's questions, open its shared files and its calendar,
 * start a new post in this course, share a file for it, and add or remove the course from "my courses".
 *
 * API calls (the functions live in client/src/api/client.ts):
 * - api.courses.get(code)   -> GET /api/courses/:code (server/src/routes/courses.ts): name, department and counts
 * - api.threads.list(...)   -> GET /api/questions?course=&sort=&unsolved= (server/src/routes/questions.ts): the posts
 * - api.resources.list(...) -> GET /api/resources?course= (server/src/routes/resources.ts): the shared files
 * - api.events.list()       -> GET /api/events (server/src/routes/events.ts): every campus event
 * - FollowButton (components/CourseFollow) -> PATCH /api/me (server/src/routes/me.ts): saves "my courses"
 */
// Router tools: Link for in-app links, useParams reads :code from the URL, useSearchParams reads and writes "?..." params.
import { Link, useParams, useSearchParams } from 'react-router-dom'
// useQuery loads data from the server and keeps it in the React Query cache (a shared memory of server answers).
import { useQuery } from '@tanstack/react-query'
// Icons.
import { ArrowLeft, CalendarDays, GraduationCap, MapPin, Plus, Upload, Users } from 'lucide-react'
// Our API helper, the fixed list of course codes, and the event data type.
import { api } from '@/api/client'
import { COURSES } from '@/api/courses'
import type { CampusEvent } from '@/api/types'
// Shared components: the banner (and its button style), post and file cards, the follow button, small UI pieces.
import Banner, { bannerBtn } from '@/components/Banner'
import { ResourceCard, ThreadCard } from '@/components/Cards'
import { FollowButton } from '@/components/CourseFollow'
import { Empty, ErrorBox, Segmented, Skeleton } from '@/components/ui'
// Helpers: cn joins CSS class names, the others format dates and times.
import { cn, daysUntil, formatDay, formatTime } from '@/lib/utils'

/** The three tabs of a course page. */
type Tab = 'discussion' | 'files' | 'events'
/** All tab names. Used to check that ?tab= in the address is a real tab. */
const TABS: Tab[] = ['discussion', 'files', 'events']
/** The "Courses" back link at the top of the page. Built once here and used in both return statements below. */
const back = <Link to="/courses" className="mb-5 inline-flex items-center gap-2 text-sm font-medium text-muted hover:text-ink"><ArrowLeft size={14} />Courses</Link>

/** One calendar entry of this course, drawn like the list on the home page. */
function EventRow({ e }: { e: CampusEvent }) {
  // The whole row is a link to the full calendar page (/events).
  return (
    <Link to="/events" className="flex items-center gap-4 bg-surface px-4 py-3 transition-colors hover:bg-bg">
      {/* Date box with the day number and the short month name.
          Colour by type: red for a deadline, accent colour for an event, grey for a club meetup. */}
      <span className={cn('grid size-10 shrink-0 place-content-center rounded-sm text-center', e.kind === 'deadline' ? 'bg-danger-soft text-danger' : e.kind === 'event' ? 'bg-accent-soft text-accent' : 'bg-subtle text-muted')}>
        <span className="num text-sm font-semibold leading-none">{new Date(e.startsAt).getDate()}</span>
        <span className="text-xs">{new Date(e.startsAt).toLocaleDateString(undefined, { month: 'short' })}</span>
      </span>
      {/* Middle part: the title, then one line with the day and time, the place, and how many students are going. */}
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-medium">{e.title}</span>
        <span className="mt-1 flex flex-wrap items-center gap-x-2 text-xs text-muted">{formatDay(e.startsAt)}, {formatTime(e.startsAt)}<span className="text-faint">·</span><span className="flex items-center gap-1"><MapPin size={12} />{e.location}</span><span className="text-faint">·</span><span className="flex items-center gap-1"><Users size={12} />{e.going} going</span></span>
      </span>
      {/* How far away it is ("Today", "Tomorrow", "In 3 days"...). Hidden on phones (shown from sm: up) to save space. */}
      <span className="hidden text-xs font-semibold text-muted sm:block">{daysUntil(e.startsAt)}</span>
    </Link>
  )
}

/** The forum of one course at /courses/:code: its questions (the discussion), its files and its calendar. */
export default function Course() {
  // The course code from the URL, in capital letters, so /courses/cs224 works too.
  const code = (useParams().code ?? '').toUpperCase()
  // known is true only if this code is in the fixed course list. If not, we show a message and load nothing.
  const known = COURSES.some((c) => c[0] === code)
  // sp: the current search params. setSp: changes them. The tab, sort and filter live there,
  // so a page refresh or a shared link keeps the same view.
  const [sp, setSp] = useSearchParams()
  // Read ?tab=. Any value that is not a real tab falls back to 'discussion'.
  const tab = (TABS.includes(sp.get('tab') as Tab) ? sp.get('tab') : 'discussion') as Tab
  // sort is 'top' when ?sort=top, otherwise 'new'. unsolved is true when ?open=1 (only posts without an accepted answer).
  const sort = sp.get('sort') === 'top' ? 'top' : 'new', unsolved = sp.get('open') === '1'
  // set(k, v) changes one search param and keeps the others. It copies the params, sets k to v (or deletes k when v
  // is empty), and saves them. replace: true replaces the current history entry instead of adding one,
  // so clicking tabs does not fill up the browser's Back button.
  const set = (k: string, v: string) => setSp((p) => { const n = new URLSearchParams(p); v ? n.set(k, v) : n.delete(k); return n }, { replace: true })

  // The course details and counts. The key ['courses', code] starts with 'courses', so when another part of the app
  // invalidates ['courses'] (marks it as old, after a new post or a follow), this data reloads too.
  // enabled: known means the request is skipped for an unknown code.
  const course = useQuery({ queryKey: ['courses', code], queryFn: () => api.courses.get(code), enabled: known })
  // The course's posts, with the chosen sort and filter. The key has the same shape as on the Q&A page
  // (q, course, category, sort, unsolved), so both pages share the cache, and invalidating ['threads']
  // after a new post refreshes this list too. The key changes when sort or unsolved change, which loads the new list.
  const threads = useQuery({ queryKey: ['threads', 'question', { q: '', course: code, category: '', sort, unsolved }], queryFn: () => api.threads.list('question', { course: code, sort, unsolved }), enabled: known })
  // The course's files. Only loaded once the Files tab is open, so the first page load stays light.
  const files = useQuery({ queryKey: ['resources', 'forum', code], queryFn: () => api.resources.list({ course: code }), enabled: known && tab === 'files' })
  // All campus events. Same ['events'] key as the Events page and Home, so they share one copy.
  // We keep only this course's events further down.
  const events = useQuery({ queryKey: ['events'], queryFn: api.events.list, enabled: known })

  // Unknown course code: show the back link and a clear message with a button to the course list, not an error.
  if (!known) return (
    <div>{back}
      <Empty title={`There is no course with the code ${code || 'you typed'}`} hint="Check the code in the address, or pick the course from the list." action={<Link to="/courses" className="btn btn-primary">See all courses</Link>} />
    </div>
  )
  // While the course details load, show grey placeholder rows.
  if (course.isLoading) return <Skeleton rows={4} />
  // If loading failed (or gave nothing), show the error box.
  if (course.error || !course.data) return <ErrorBox error={course.error} />
  // c is the loaded course (code, name, department and counts).
  const c = course.data
  // Only the events linked to this course. Empty list while events are still loading.
  const dated = (events.data ?? []).filter((e) => e.courseCode === code)
  // The "New post" button for the banner. It opens the compose page with this course already chosen (?course=).
  const newPost = <Link to={`/qa/new?course=${code}`} className={bannerBtn}><Plus size={15} />New post</Link>

  return (
    <div>
      {back}
      {/* Banner: course code and department as the small label, the course name as the title, a short text,
          the four counts, and two buttons: New post and the add/remove (follow) button. <>...</> groups them. */}
      <Banner tone="plum" icon={<GraduationCap size={13} />} label={`${c.code} · ${c.dept}`} title={c.name}
        sub={`The ${c.code} forum. Ask about lectures, labs and exams, answer classmates, and find the files and dates for this course.`}
        stats={[['Posts', c.questions], ['Unanswered', c.open], ['Files', c.resources], ['Students', c.students]]}
        action={<>{newPost}<FollowButton code={c.code} /></>} />

      {/* Two columns on large screens: the main column on the left and a 300px sidebar on the right.
          On small screens they stack in one column. */}
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_300px]">
        <section className="min-w-0">
          {/* Toolbar: the tab switcher, plus buttons that depend on the open tab. */}
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            {/* Tab switcher. Each label shows its count. Choosing "discussion" removes ?tab=, because it is the default. */}
            <Segmented value={tab} onChange={(v) => set('tab', v === 'discussion' ? '' : v)} options={[{ value: 'discussion', label: `Discussion ${c.questions}` }, { value: 'files', label: `Files ${c.resources}` }, { value: 'events', label: `Calendar ${c.events}` }]} />
            {/* Discussion tab only: the "Unanswered only" toggle and the Newest / Top voted sort. */}
            {tab === 'discussion' && (
              <div className="flex flex-wrap items-center gap-2">
                {/* Toggle button: a click adds ?open=1 or removes it. aria-pressed tells screen readers if it is on.
                    When on, it is highlighted with the accent colour. */}
                <button onClick={() => set('open', unsolved ? '' : '1')} aria-pressed={unsolved} className={cn('chip h-8 cursor-pointer px-3 text-xs transition-colors', unsolved ? 'bg-accent-soft text-accent ring-1 ring-accent' : 'hover:text-ink')}>Unanswered only</button>
                {/* Sort switch. "Top voted" sets ?sort=top. "Newest" removes ?sort= because it is the default. */}
                <Segmented value={sort} onChange={(v) => set('sort', v === 'new' ? '' : v)} options={[{ value: 'new', label: 'Newest' }, { value: 'top', label: 'Top voted' }]} />
              </div>
            )}
            {/* Files tab only: a link to the upload page with this course already chosen. */}
            {tab === 'files' && <Link to={`/resources/new?course=${code}`} className="btn btn-secondary btn-sm"><Upload size={14} />Share a file</Link>}
            {/* Calendar tab only: a link to the full calendar page. */}
            {tab === 'events' && <Link to="/events" className="btn btn-secondary btn-sm"><CalendarDays size={14} />Open calendar</Link>}
          </div>

          {/* Discussion tab. Four cases, in order: loading placeholder, error box, empty state, or the list of posts.
              The empty state changes when "Unanswered only" is on: then it means every post already has an answer,
              and it shows no "New post" button. Otherwise it invites the student to start the discussion. */}
          {tab === 'discussion' && (threads.isLoading ? <Skeleton rows={4} /> : threads.error ? <ErrorBox error={threads.error} />
            : !threads.data?.length ? <Empty title={unsolved ? 'Every post has an answer' : 'No posts yet'} hint={unsolved ? 'Nothing is waiting for an answer in this course.' : `Start the ${code} discussion. Ask about a lecture, a lab or an exam.`} action={unsolved ? undefined : <Link to={`/qa/new?course=${code}`} className="btn btn-primary"><Plus size={15} />New post</Link>} />
            : <div className="rows stagger">{threads.data.map((t) => <ThreadCard key={t.id} t={t} />)}</div>)}

          {/* Files tab. Same four cases. The empty state has a button to share the first file.
              Otherwise one ResourceCard per file. */}
          {tab === 'files' && (files.isLoading ? <Skeleton rows={4} /> : files.error ? <ErrorBox error={files.error} />
            : !files.data?.length ? <Empty title="No files yet" hint={`Share notes, past exams or slides for ${code} and classmates can find them here.`} action={<Link to={`/resources/new?course=${code}`} className="btn btn-primary"><Upload size={15} />Share a file</Link>} />
            : <div className="rows stagger">{files.data.map((r) => <ResourceCard key={r.id} r={r} />)}</div>)}

          {/* Calendar tab. Same four cases. The empty state links to the full calendar.
              Otherwise one EventRow per event of this course. */}
          {tab === 'events' && (events.isLoading ? <Skeleton rows={3} /> : events.error ? <ErrorBox error={events.error} />
            : !dated.length ? <Empty title="Nothing on the calendar" hint={`No exams, deadlines or meetups are listed for ${code} yet.`} action={<Link to="/events" className="btn btn-primary"><CalendarDays size={15} />Open calendar</Link>} />
            : <div className="rows stagger">{dated.map((e) => <EventRow key={e.id} e={e} />)}</div>)}
        </section>

        {/* Sidebar. On large screens lg:sticky keeps it in view while the main list scrolls. */}
        <aside className="grid h-fit gap-4 lg:sticky lg:top-16">
          {/* "Coming up" card. */}
          <div className="card hue-rose p-5">
            {/* Card title. When the course has events, a "See all" button switches to the Calendar tab (?tab=events). */}
            <div className="mb-3 flex items-center justify-between"><h2 className="flex items-center gap-2 text-sm font-semibold"><span className="tile size-7"><CalendarDays size={15} /></span>Coming up</h2>{dated.length > 0 && <button onClick={() => set('tab', 'events')} className="text-xs font-medium text-accent hover:underline">See all</button>}</div>
            {/* The first three events of this course (slice(0, 3)), or a short line when there are none. */}
            {dated.length ? (
              <ol className="grid grid-cols-1 gap-1">{dated.slice(0, 3).map((e) => (
                <li key={e.id} className="flex items-center gap-3 rounded-sm px-2 py-2">
                  {/* Small date box with the day number: red for a deadline, accent colour otherwise. */}
                  <span className={cn('grid size-9 shrink-0 place-content-center rounded-sm text-center', e.kind === 'deadline' ? 'bg-danger-soft text-danger' : 'bg-accent-soft text-accent')}><span className="num text-sm font-semibold">{new Date(e.startsAt).getDate()}</span></span>
                  {/* Event title and how far away it is. */}
                  <span className="min-w-0"><span className="block truncate text-sm font-medium">{e.title}</span><span className="text-xs text-muted">{daysUntil(e.startsAt)}</span></span>
                </li>))}</ol>
            ) : <p className="text-xs text-muted">Nothing on the calendar for {code}.</p>}
          </div>
          {/* Help card: explains how the forum works and how answers earn XP (experience points). */}
          <div className="card p-5 text-xs leading-relaxed text-muted">
            <p className="mb-2 text-sm font-semibold text-ink">How this forum works</p>
            Every post here belongs to {code}. Upvote what helps, answer what you can, and the person who asked marks the answer that worked. Answers earn XP when classmates upvote them or when they are accepted.
          </div>
        </aside>
      </div>
    </div>
  )
}
