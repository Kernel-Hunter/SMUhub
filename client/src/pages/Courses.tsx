/**
 * Courses page: the catalogue of every course.
 *
 * URL: /courses
 *
 * What the student can do: search courses by code, name or department, see "Your courses" first,
 * browse the other courses grouped by department, open a course forum, and add or remove a course
 * from their own list (up to MAX_COURSES).
 *
 * API calls (client/src/api/client.ts):
 * - api.courses.list()  -> GET /api/courses (server/src/routes/courses.ts), every course with its counts
 * - FollowButton (components/CourseFollow) -> PATCH /api/me (server/src/routes/me.ts), saves the student's course list
 * The signed-in student (me.courses) comes from useAuth, loaded from GET /api/me.
 */
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { GraduationCap, Search } from 'lucide-react'
import { api } from '@/api/client'
import type { Course } from '@/api/types'
import { useAuth } from '@/auth/AuthContext'
import Banner from '@/components/Banner'
import { FollowButton, MAX_COURSES } from '@/components/CourseFollow'
import { Empty, ErrorBox, Skeleton } from '@/components/ui'
import { deptOf, deptTag } from '@/lib/utils'

/** Number with the right word: plural(1, 'post', 'posts') gives "1 post", plural(3, ...) gives "3 posts". */
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`

/** One course: code, name and counts. The whole card opens the course forum; the small button adds it to my courses. */
export function CourseCard({ c }: { c: Course }) {
  // The department colour, used for the line on top of the card and the code tag.
  const dot = deptOf(c.dept).dot
  return (
    <div className="card card-hover group relative overflow-hidden p-4" style={{ boxShadow: `inset 0 3px 0 ${dot}, var(--shadow-card)` }}>
      {/* Top row: course code tag, department name, and the add/remove button. */}
      {/* The button has z-10 so it sits above the card-wide link below and gets its own clicks. */}
      <span className="flex items-center gap-2">
        <span className="mono rounded-[5px] px-1.5 py-0.5 text-xs font-semibold" style={deptTag(dot)}>{c.code}</span>
        <span className="min-w-0 truncate text-xs text-faint">{c.dept}</span>
        <FollowButton code={c.code} compact className="relative z-10 ml-auto shrink-0" />
      </span>
      {/* Course name. The after: pseudo-element stretches the link over the whole card, so a click anywhere opens the forum. */}
      <Link to={`/courses/${c.code}`} className="mt-2 block truncate text-sm font-medium text-ink after:absolute after:inset-0 after:content-['']">{c.name}</Link>
      {/* Counts: posts, open (unanswered) posts and files. */}
      <span className="mt-1 block text-xs text-muted">{plural(c.questions, 'post', 'posts')}, {c.open} open, {plural(c.resources, 'file', 'files')}</span>
    </div>
  )
}

/** The /courses page: search box, the student's own courses, then every other course grouped by department. */
export default function Courses() {
  // The signed-in student. me.courses is the list of course codes they follow.
  const { me } = useAuth()
  // Cache key ['courses'] is shared with Home and Compose. FollowButton invalidates it so the counts stay fresh.
  const courses = useQuery({ queryKey: ['courses'], queryFn: api.courses.list })
  // Text typed in the search box.
  const [q, setQ] = useState('')
  // This page is only reachable when signed in, but me can be null for a moment; render nothing then.
  if (!me) return null
  // All courses, or an empty list while loading.
  const all = courses.data ?? []
  // The search text, trimmed and in lower case so the search ignores capitals.
  const term = q.trim().toLowerCase()
  // A course matches when the search box is empty, or its code, name or department contains the text.
  const match = (c: Course) => !term || `${c.code} ${c.name} ${c.dept}`.toLowerCase().includes(term)
  // Split the matching courses into the student's own ones and the rest.
  const mine = all.filter((c) => me.courses.includes(c.code) && match(c))
  const rest = all.filter((c) => !me.courses.includes(c.code) && match(c))
  // The departments that still have courses to show, without duplicates (a Set keeps each name once).
  const depts = [...new Set(rest.map((c) => c.dept))]
  return (
    <div>
      {/* Banner with three counts. The total number of posts is summed over every course with reduce. */}
      <Banner tone="plum" icon={<GraduationCap size={13} />} label="Courses" title="A forum for every course"
        sub="Open a course to see its discussion, files and dates. Add the ones you take so they show first, here and on your home page."
        stats={[['Courses', all.length], ['Yours', me.courses.length], ['Posts', all.reduce((s, c) => s + c.questions, 0)]]} />

      {/* Search box. Filtering happens in the browser on the already loaded list, so no extra API call. */}
      <label className="relative mb-8 block max-w-sm"><Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-faint" /><input className="field !pl-9" placeholder="Find a course by code or name" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Find a course" /></label>

      {/* Loading placeholder, then an error box, then the course lists. */}
      {courses.isLoading ? <Skeleton rows={4} /> : courses.error ? <ErrorBox error={courses.error} /> : (
        <div className="grid grid-cols-1 gap-8">
          {/* "Your courses" section, with the count and a note once the limit is reached. */}
          <section className="hue-plum">
            <h2 className="mb-3 flex items-center gap-2 text-base font-medium"><span className="tile size-7"><GraduationCap size={16} /></span>Your courses<span className="num rounded-sm border border-line bg-surface px-2 text-xs font-medium text-muted">{me.courses.length}</span>
              {me.courses.length >= MAX_COURSES && <span className="text-xs font-normal text-muted">You can keep up to {MAX_COURSES}.</span>}</h2>
            {/* The student's courses as cards, or an empty state. The empty text depends on whether a search is active. */}
            {mine.length ? <div className="stagger grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">{mine.map((c) => <CourseCard key={c.code} c={c} />)}</div>
              : <Empty title={term ? 'None of your courses match' : 'No courses yet'} hint={term ? 'Try another code or name.' : 'Use the plus button on a course to add it here. Your courses also show on your home page.'} />}
          </section>
          {/* One section per department, with a coloured dot and that department's other courses. */}
          {depts.map((d) => (
            <section key={d}>
              <h2 className="mb-3 flex items-center gap-2 text-sm font-semibold text-muted"><span className="size-2 rounded-full" style={{ background: deptOf(d).dot }} aria-hidden />{d}</h2>
              <div className="stagger grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">{rest.filter((c) => c.dept === d).map((c) => <CourseCard key={c.code} c={c} />)}</div>
            </section>
          ))}
          {/* Shown only when a search matches no course at all. */}
          {term && !mine.length && !rest.length && <p className="text-sm text-muted">No course matches "{q.trim()}".</p>}
        </div>
      )}
    </div>
  )
}
