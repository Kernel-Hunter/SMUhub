/**
 * Courses page: the list of every course at the school.
 *
 * URL: /courses
 *
 * What the student can do here:
 * - search courses by code, name or department;
 * - see "Your courses" first, then the other courses grouped by department;
 * - open the forum of a course;
 * - add a course to their own list or remove it (up to MAX_COURSES courses).
 *
 * API calls (the functions live in client/src/api/client.ts):
 * - api.courses.list() -> GET /api/courses (server/src/routes/courses.ts). Returns every course with its counts.
 * - FollowButton (components/CourseFollow) -> PATCH /api/me (server/src/routes/me.ts). Saves the student's course list.
 * The signed-in student (me, with me.courses) comes from useAuth, which loads it from GET /api/me.
 */
// React: useState keeps a value (the search text) between renders.
import { useState } from 'react'
// Link changes the page inside the app without a full browser reload.
import { Link } from 'react-router-dom'
// useQuery loads data from the server and keeps it in the React Query cache (a shared memory of server answers).
import { useQuery } from '@tanstack/react-query'
// Icons.
import { GraduationCap, Search } from 'lucide-react'
// Our API helper and the Course data type.
import { api } from '@/api/client'
import type { Course } from '@/api/types'
// The signed-in student.
import { useAuth } from '@/auth/AuthContext'
// Shared components: the page banner, the add/remove button with its limit, and small UI pieces.
import Banner from '@/components/Banner'
import { FollowButton, MAX_COURSES } from '@/components/CourseFollow'
import { Empty, ErrorBox, Skeleton } from '@/components/ui'
// deptOf gives the colours of a department, deptTag builds the style of the small code tag.
import { deptOf, deptTag } from '@/lib/utils'

/**
 * A number followed by the right word.
 * plural(1, 'post', 'posts') gives "1 post". plural(3, 'post', 'posts') gives "3 posts".
 */
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`

/**
 * One course card: code, name and counts.
 * A click anywhere on the card opens the course forum. The small button adds or removes the course from "my courses".
 */
export function CourseCard({ c }: { c: Course }) {
  // The department colour. It is used for the coloured line on top of the card and for the code tag.
  const dot = deptOf(c.dept).dot
  return (
    // The card. The inset box-shadow draws a 3px line in the department colour at the top, plus the normal card shadow.
    <div className="card card-hover group relative overflow-hidden p-4" style={{ boxShadow: `inset 0 3px 0 ${dot}, var(--shadow-card)` }}>
      {/* Top row: the course code tag, the department name, and the add/remove button. */}
      {/* The button has z-10, so it sits above the card-wide link below and receives its own clicks. */}
      <span className="flex items-center gap-2">
        {/* Course code in a small coloured tag. */}
        <span className="mono rounded-[5px] px-1.5 py-0.5 text-xs font-semibold" style={deptTag(dot)}>{c.code}</span>
        {/* Department name. truncate cuts it with "..." if it is too long. */}
        <span className="min-w-0 truncate text-xs text-faint">{c.dept}</span>
        {/* Add/remove button in its small (compact) form, pushed to the right with ml-auto. */}
        <FollowButton code={c.code} compact className="relative z-10 ml-auto shrink-0" />
      </span>
      {/* Course name, as a link to /courses/<code>.
          The after: classes add an invisible layer (a pseudo-element) that covers the whole card,
          so a click anywhere on the card opens the forum. */}
      <Link to={`/courses/${c.code}`} className="mt-2 block truncate text-sm font-medium text-ink after:absolute after:inset-0 after:content-['']">{c.name}</Link>
      {/* Counts: number of posts, number of open posts (no accepted answer yet), number of files. */}
      <span className="mt-1 block text-xs text-muted">{plural(c.questions, 'post', 'posts')}, {c.open} open, {plural(c.resources, 'file', 'files')}</span>
    </div>
  )
}

/** The /courses page: a search box, the student's own courses, then every other course grouped by department. */
export default function Courses() {
  // The signed-in student. me.courses is the list of course codes they follow.
  const { me } = useAuth()
  // Load all courses. queryKey ['courses'] is the name of this data in the cache. Home and Compose use the same key,
  // so they share one copy. FollowButton invalidates (marks as old and reloads) this key, so the counts stay fresh.
  const courses = useQuery({ queryKey: ['courses'], queryFn: api.courses.list })
  // State: the text typed in the search box. setQ changes it and makes React draw the page again.
  const [q, setQ] = useState('')
  // This page is only reachable when signed in, but me can be null for a short moment. Draw nothing then.
  // This check comes after the hooks, because React needs the hooks to run in the same order every time.
  if (!me) return null
  // All courses, or an empty list while they are still loading.
  const all = courses.data ?? []
  // The search text without spaces at the ends and in lower case, so the search ignores capital letters.
  const term = q.trim().toLowerCase()
  // A course matches when the search box is empty, or when its code, name or department contains the text.
  const match = (c: Course) => !term || `${c.code} ${c.name} ${c.dept}`.toLowerCase().includes(term)
  // The matching courses that the student follows.
  const mine = all.filter((c) => me.courses.includes(c.code) && match(c))
  // The matching courses that the student does not follow.
  const rest = all.filter((c) => !me.courses.includes(c.code) && match(c))
  // The department names of those other courses, each name only once (a Set drops duplicates).
  const depts = [...new Set(rest.map((c) => c.dept))]
  return (
    <div>
      {/* Page banner with a title, a short text and three counts: all courses, my courses, and all posts.
          The posts total is the sum of c.questions over every course (reduce adds them up, starting from 0). */}
      <Banner tone="plum" icon={<GraduationCap size={13} />} label="Courses" title="A forum for every course"
        sub="Open a course to see its discussion, files and dates. Add the ones you take so they show first, here and on your home page."
        stats={[['Courses', all.length], ['Yours', me.courses.length], ['Posts', all.reduce((s, c) => s + c.questions, 0)]]} />

      {/* Search box with a magnifier icon inside it. Each key press updates q.
          The filtering happens in the browser on the list already loaded, so it needs no extra API call.
          aria-label gives the input a name for screen readers, because it has no visible label. */}
      <label className="relative mb-8 block max-w-sm"><Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-faint" /><input className="field !pl-9" placeholder="Find a course by code or name" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Find a course" /></label>

      {/* Three cases: grey placeholder rows while loading, an error box if the request failed, otherwise the lists. */}
      {courses.isLoading ? <Skeleton rows={4} /> : courses.error ? <ErrorBox error={courses.error} /> : (
        <div className="grid grid-cols-1 gap-8">
          {/* "Your courses" section. */}
          <section className="hue-plum">
            {/* Title with an icon and the number of courses the student follows.
                When they reached the limit (MAX_COURSES), a short note says so. */}
            <h2 className="mb-3 flex items-center gap-2 text-base font-medium"><span className="tile size-7"><GraduationCap size={16} /></span>Your courses<span className="num rounded-sm border border-line bg-surface px-2 text-xs font-medium text-muted">{me.courses.length}</span>
              {me.courses.length >= MAX_COURSES && <span className="text-xs font-normal text-muted">You can keep up to {MAX_COURSES}.</span>}</h2>
            {/* If some of the student's courses match: a grid of cards (1, 2 or 3 columns depending on screen width).
                Otherwise an empty state. Its text depends on whether a search is active. */}
            {mine.length ? <div className="stagger grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">{mine.map((c) => <CourseCard key={c.code} c={c} />)}</div>
              : <Empty title={term ? 'None of your courses match' : 'No courses yet'} hint={term ? 'Try another code or name.' : 'Use the plus button on a course to add it here. Your courses also show on your home page.'} />}
          </section>
          {/* One section per department. key={d} helps React tell the sections apart. */}
          {depts.map((d) => (
            <section key={d}>
              {/* Department title with a small dot in its colour. aria-hidden hides the dot from screen readers. */}
              <h2 className="mb-3 flex items-center gap-2 text-sm font-semibold text-muted"><span className="size-2 rounded-full" style={{ background: deptOf(d).dot }} aria-hidden />{d}</h2>
              {/* The other courses of this department, as a grid of cards. */}
              <div className="stagger grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">{rest.filter((c) => c.dept === d).map((c) => <CourseCard key={c.code} c={c} />)}</div>
            </section>
          ))}
          {/* Shown only when there is a search and it matches no course at all. */}
          {term && !mine.length && !rest.length && <p className="text-sm text-muted">No course matches "{q.trim()}".</p>}
        </div>
      )}
    </div>
  )
}
