/**
 * Course page: the forum of one course.
 *
 * URL: /courses/:code, for example /courses/CS224. Optional search params keep the view in the address:
 * ?tab=files or ?tab=events picks a tab, ?sort=top sorts by votes, ?open=1 shows only unanswered posts.
 *
 * What the student can do: read and filter the course's questions, open its shared files and its calendar,
 * start a new post in this course, share a file for it, and add or remove the course from "my courses".
 *
 * API calls (client/src/api/client.ts):
 * - api.courses.get(code)      -> GET /api/courses/:code                 (server/src/routes/courses.ts), name and counts
 * - api.threads.list(...)      -> GET /api/questions?course=&sort=&unsolved= (server/src/routes/questions.ts)
 * - api.resources.list(...)    -> GET /api/resources?course=             (server/src/routes/resources.ts)
 * - api.events.list()          -> GET /api/events                        (server/src/routes/events.ts)
 * - FollowButton (components/CourseFollow) -> PATCH /api/me              (server/src/routes/me.ts), saves "my courses"
 */
import { Link, useParams, useSearchParams } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { ArrowLeft, CalendarDays, GraduationCap, MapPin, Plus, Upload, Users } from 'lucide-react'
import { api } from '@/api/client'
import { COURSES } from '@/api/courses'
import type { CampusEvent } from '@/api/types'
import Banner, { bannerBtn } from '@/components/Banner'
import { ResourceCard, ThreadCard } from '@/components/Cards'
import { FollowButton } from '@/components/CourseFollow'
import { Empty, ErrorBox, Segmented, Skeleton } from '@/components/ui'
import { cn, daysUntil, formatDay, formatTime } from '@/lib/utils'

/** The three tabs of a course page. */
type Tab = 'discussion' | 'files' | 'events'
/** All tab names, used to check that ?tab= in the address is a real tab. */
const TABS: Tab[] = ['discussion', 'files', 'events']
/** "Courses" back link shown at the top of the page. Built once and reused in both return branches. */
const back = <Link to="/courses" className="mb-5 inline-flex items-center gap-2 text-sm font-medium text-muted hover:text-ink"><ArrowLeft size={14} />Courses</Link>

/** One calendar entry for this course, in the style of the home page list. */
function EventRow({ e }: { e: CampusEvent }) {
  // The whole row is a link to the full calendar page.
  return (
    <Link to="/events" className="flex items-center gap-4 bg-surface px-4 py-3 transition-colors hover:bg-bg">
      {/* Date tile: day number and short month. Red for deadlines, accent for events, grey for club meetups. */}
      <span className={cn('grid size-10 shrink-0 place-content-center rounded-sm text-center', e.kind === 'deadline' ? 'bg-danger-soft text-danger' : e.kind === 'event' ? 'bg-accent-soft text-accent' : 'bg-subtle text-muted')}>
        <span className="num text-sm font-semibold leading-none">{new Date(e.startsAt).getDate()}</span>
        <span className="text-xs">{new Date(e.startsAt).toLocaleDateString(undefined, { month: 'short' })}</span>
      </span>
      {/* Title, then day and time, place and how many students are going. */}
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-medium">{e.title}</span>
        <span className="mt-1 flex flex-wrap items-center gap-x-2 text-xs text-muted">{formatDay(e.startsAt)}, {formatTime(e.startsAt)}<span className="text-faint">·</span><span className="flex items-center gap-1"><MapPin size={12} />{e.location}</span><span className="text-faint">·</span><span className="flex items-center gap-1"><Users size={12} />{e.going} going</span></span>
      </span>
      {/* "Today", "Tomorrow", "In 3 days"... Hidden on phones to save space. */}
      <span className="hidden text-xs font-semibold text-muted sm:block">{daysUntil(e.startsAt)}</span>
    </Link>
  )
}

/** A course's forum: its questions (the discussion), files and calendar, at /courses/:code. */
export default function Course() {
  // The course code from the URL, in capitals so /courses/cs224 works too.
  const code = (useParams().code ?? '').toUpperCase()
  // known is false for a code that is not in the course list. Then we show a message and fetch nothing.
  const known = COURSES.some((c) => c[0] === code)
  // The tab, sort and filter live in the URL search params, so a refresh or a shared link keeps the same view.
  const [sp, setSp] = useSearchParams()
  // Read ?tab=. Anything that is not a real tab falls back to the discussion.
  const tab = (TABS.includes(sp.get('tab') as Tab) ? sp.get('tab') : 'discussion') as Tab
  // ?sort=top sorts by votes (default newest). ?open=1 keeps only posts without an accepted answer.
  const sort = sp.get('sort') === 'top' ? 'top' : 'new', unsolved = sp.get('open') === '1'
  // set(k, v) changes one search param and keeps the others. An empty value removes the param.
  // replace: true swaps the history entry, so clicking tabs does not fill the Back button history.
  const set = (k: string, v: string) => setSp((p) => { const n = new URLSearchParams(p); v ? n.set(k, v) : n.delete(k); return n }, { replace: true })

  // Course details and counts. Key ['courses', code] starts with 'courses', so invalidating ['courses']
  // (after a new post or a follow) also refreshes this page. enabled: known skips the call for an unknown code.
  const course = useQuery({ queryKey: ['courses', code], queryFn: () => api.courses.get(code), enabled: known })
  // The course's questions. The key has the same shape as on the Q&A page (q, course, category, sort, unsolved),
  // so both pages share the cache, and invalidating ['threads'] after posting refreshes this list too.
  const threads = useQuery({ queryKey: ['threads', 'question', { q: '', course: code, category: '', sort, unsolved }], queryFn: () => api.threads.list('question', { course: code, sort, unsolved }), enabled: known })
  // The course's files. Only fetched once the Files tab is open, so the first page load stays light.
  const files = useQuery({ queryKey: ['resources', 'forum', code], queryFn: () => api.resources.list({ course: code }), enabled: known && tab === 'files' })
  // All campus events, the same ['events'] cache as the Events page and Home. We filter for this course below.
  const events = useQuery({ queryKey: ['events'], queryFn: api.events.list, enabled: known })

  // Unknown course code: show a clear message with a link to the course list instead of an error.
  if (!known) return (
    <div>{back}
      <Empty title={`There is no course with the code ${code || 'you typed'}`} hint="Check the code in the address, or pick the course from the list." action={<Link to="/courses" className="btn btn-primary">See all courses</Link>} />
    </div>
  )
  // While the course details load, show grey placeholder rows. If loading failed, show the error box.
  if (course.isLoading) return <Skeleton rows={4} />
  if (course.error || !course.data) return <ErrorBox error={course.error} />
  // c is the loaded course (name, department and counts).
  const c = course.data
  // Only the events linked to this course.
  const dated = (events.data ?? []).filter((e) => e.courseCode === code)
  // "New post" button for the banner. It opens the compose page with this course already picked.
  const newPost = <Link to={`/qa/new?course=${code}`} className={bannerBtn}><Plus size={15} />New post</Link>

  return (
    <div>
      {back}
      {/* Banner: course code, department, name, the four counts, and the New post and follow buttons. */}
      <Banner tone="plum" icon={<GraduationCap size={13} />} label={`${c.code} · ${c.dept}`} title={c.name}
        sub={`The ${c.code} forum. Ask about lectures, labs and exams, answer classmates, and find the files and dates for this course.`}
        stats={[['Posts', c.questions], ['Unanswered', c.open], ['Files', c.resources], ['Students', c.students]]}
        action={<>{newPost}<FollowButton code={c.code} /></>} />

      {/* Main column on the left, sidebar on the right (one column on small screens). */}
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_300px]">
        <section className="min-w-0">
          {/* Toolbar: the tab switcher, plus buttons that depend on the open tab. */}
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            {/* Tab switcher. Choosing "discussion" removes ?tab= because it is the default. */}
            <Segmented value={tab} onChange={(v) => set('tab', v === 'discussion' ? '' : v)} options={[{ value: 'discussion', label: `Discussion ${c.questions}` }, { value: 'files', label: `Files ${c.resources}` }, { value: 'events', label: `Calendar ${c.events}` }]} />
            {/* Discussion tab: an "Unanswered only" toggle (?open=1) and a Newest / Top voted sort (?sort=top). */}
            {tab === 'discussion' && (
              <div className="flex flex-wrap items-center gap-2">
                <button onClick={() => set('open', unsolved ? '' : '1')} aria-pressed={unsolved} className={cn('chip h-8 cursor-pointer px-3 text-xs transition-colors', unsolved ? 'bg-accent-soft text-accent ring-1 ring-accent' : 'hover:text-ink')}>Unanswered only</button>
                <Segmented value={sort} onChange={(v) => set('sort', v === 'new' ? '' : v)} options={[{ value: 'new', label: 'Newest' }, { value: 'top', label: 'Top voted' }]} />
              </div>
            )}
            {/* Files tab: link to the upload page with this course already picked. */}
            {tab === 'files' && <Link to={`/resources/new?course=${code}`} className="btn btn-secondary btn-sm"><Upload size={14} />Share a file</Link>}
            {/* Calendar tab: link to the full calendar page. */}
            {tab === 'events' && <Link to="/events" className="btn btn-secondary btn-sm"><CalendarDays size={14} />Open calendar</Link>}
          </div>

          {/* Discussion tab: loading placeholder, then an error, an empty state, or the list of posts. */}
          {/* The empty state changes when "Unanswered only" is on: then it means every post has an answer. */}
          {tab === 'discussion' && (threads.isLoading ? <Skeleton rows={4} /> : threads.error ? <ErrorBox error={threads.error} />
            : !threads.data?.length ? <Empty title={unsolved ? 'Every post has an answer' : 'No posts yet'} hint={unsolved ? 'Nothing is waiting for an answer in this course.' : `Start the ${code} discussion. Ask about a lecture, a lab or an exam.`} action={unsolved ? undefined : <Link to={`/qa/new?course=${code}`} className="btn btn-primary"><Plus size={15} />New post</Link>} />
            : <div className="rows stagger">{threads.data.map((t) => <ThreadCard key={t.id} t={t} />)}</div>)}

          {/* Files tab: same pattern, with one ResourceCard per file. */}
          {tab === 'files' && (files.isLoading ? <Skeleton rows={4} /> : files.error ? <ErrorBox error={files.error} />
            : !files.data?.length ? <Empty title="No files yet" hint={`Share notes, past exams or slides for ${code} and classmates can find them here.`} action={<Link to={`/resources/new?course=${code}`} className="btn btn-primary"><Upload size={15} />Share a file</Link>} />
            : <div className="rows stagger">{files.data.map((r) => <ResourceCard key={r.id} r={r} />)}</div>)}

          {/* Calendar tab: same pattern, with one EventRow per event of this course. */}
          {tab === 'events' && (events.isLoading ? <Skeleton rows={3} /> : events.error ? <ErrorBox error={events.error} />
            : !dated.length ? <Empty title="Nothing on the calendar" hint={`No exams, deadlines or meetups are listed for ${code} yet.`} action={<Link to="/events" className="btn btn-primary"><CalendarDays size={15} />Open calendar</Link>} />
            : <div className="rows stagger">{dated.map((e) => <EventRow key={e.id} e={e} />)}</div>)}
        </section>

        {/* Sidebar. lg:sticky keeps it in view while the main list scrolls. */}
        <aside className="grid h-fit gap-4 lg:sticky lg:top-16">
          {/* "Coming up" card: the next three events of this course. "See all" switches to the Calendar tab. */}
          <div className="card hue-rose p-5">
            <div className="mb-3 flex items-center justify-between"><h2 className="flex items-center gap-2 text-sm font-semibold"><span className="tile size-7"><CalendarDays size={15} /></span>Coming up</h2>{dated.length > 0 && <button onClick={() => set('tab', 'events')} className="text-xs font-medium text-accent hover:underline">See all</button>}</div>
            {/* Up to three events, or a short line when there are none. */}
            {dated.length ? (
              <ol className="grid grid-cols-1 gap-1">{dated.slice(0, 3).map((e) => (
                <li key={e.id} className="flex items-center gap-3 rounded-sm px-2 py-2">
                  <span className={cn('grid size-9 shrink-0 place-content-center rounded-sm text-center', e.kind === 'deadline' ? 'bg-danger-soft text-danger' : 'bg-accent-soft text-accent')}><span className="num text-sm font-semibold">{new Date(e.startsAt).getDate()}</span></span>
                  <span className="min-w-0"><span className="block truncate text-sm font-medium">{e.title}</span><span className="text-xs text-muted">{daysUntil(e.startsAt)}</span></span>
                </li>))}</ol>
            ) : <p className="text-xs text-muted">Nothing on the calendar for {code}.</p>}
          </div>
          {/* Help card: explains how the forum and its XP work. */}
          <div className="card p-5 text-xs leading-relaxed text-muted">
            <p className="mb-2 text-sm font-semibold text-ink">How this forum works</p>
            Every post here belongs to {code}. Upvote what helps, answer what you can, and the person who asked marks the answer that worked. Answers earn XP when classmates upvote them or when they are accepted.
          </div>
        </aside>
      </div>
    </div>
  )
}
