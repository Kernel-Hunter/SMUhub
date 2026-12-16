/**
 * Course library page. URL: /resources (the "Library" item in the sidebar).
 *
 * What a student can do here:
 * - search the shared files by text;
 * - filter by course, file type and semester, and sort by newest, most helpful or most downloaded;
 * - open a file (/resources/:id) or go to "Share a file" (/resources/new).
 *
 * All filters are stored in the URL query string (?q=&course=&kind=&sem=&sort=). Why: a filtered view can be
 * bookmarked or shared, and after opening a file, the Back button returns to the same filtered list.
 *
 * API calls (functions in client/src/api/client.ts) and the server routes that answer them:
 * - api.courses.list()       GET /api/courses     (server/src/routes/courses.ts) course list with file counts
 * - api.resources.list({})   GET /api/resources   (server/src/routes/resources.ts) every file, for the banner counts
 * - api.resources.list(f)    GET /api/resources?q=&course=&kind=&semester=&sort=   the filtered list
 */
// Routing: Link makes in-app links, useSearchParams reads and writes the URL query string.
import { Link, useSearchParams } from 'react-router-dom'
// TanStack Query: useQuery loads data from the server and keeps it in a cache (a memory store shared by all pages).
import { useQuery } from '@tanstack/react-query'
// Icons.
import { BookOpen, Search, Upload, X } from 'lucide-react'
// Our API client, and the shared UI pieces (file card, page banner, empty/error/loading boxes, segmented control).
import { api } from '@/api/client'
import { ResourceCard } from '@/components/Cards'
import Banner, { bannerBtn } from '@/components/Banner'
import { Empty, ErrorBox, Segmented, Skeleton } from '@/components/ui'
// Helpers: KIND_LABEL (file type to label), cn (joins CSS class names), deptOf (colour of a department).
import { KIND_LABEL, cn, deptOf } from '@/lib/utils'
// TypeScript type of a file type ('notes', 'exam', ...).
import type { ResourceKind } from '@/api/types'

/**
 * The library page: a banner, a filter sidebar on the left and the file list on the right.
 */
export default function Resources() {
  // URL search params = the "?key=value&..." part of the URL. sp reads it, setSp writes a new one.
  // The filters are read from the URL and written back to it, so the URL is the single source of truth.
  const [sp, setSp] = useSearchParams()
  // Read each filter from the URL. A missing key gives '' which means "no filter". sort defaults to 'new'.
  // The "as" casts tell TypeScript which values are allowed (they do not check anything at run time).
  // Note: the URL key for the semester is 'sem', but the API filter is named 'semester'.
  const q = sp.get('q') ?? '', course = sp.get('course') ?? '', kind = (sp.get('kind') ?? '') as ResourceKind | '', semester = (sp.get('sem') ?? '') as 'S1' | 'S2' | '', sort = (sp.get('sort') ?? 'new') as 'new' | 'top' | 'downloads'
  // set(k, v) changes one filter in the URL: copy the current params, then set the key, or delete it when v is empty.
  // { replace: true } replaces the current history entry instead of adding one, so typing in the search box does not
  // create one Back step per letter.
  const set = (k: string, v: string) => setSp((p) => { const n = new URLSearchParams(p); v ? n.set(k, v) : n.delete(k); return n }, { replace: true })
  // Course catalogue, for the course filter and its file counts.
  // The query key ['courses'] is the name of this data in the cache: every page that uses the same key shares it.
  const courses = useQuery({ queryKey: ['courses'], queryFn: api.courses.list })
  // Every file, with no filter (key ['resources', 'all']). Only used for the numbers in the banner.
  const all = useQuery({ queryKey: ['resources', 'all'], queryFn: () => api.resources.list({}) })
  // The filtered list. The filters are part of the key, so each combination is cached on its own, and when a filter
  // changes the key changes, so useQuery fetches the new list by itself.
  const list = useQuery({ queryKey: ['resources', { q, course, kind, semester, sort }], queryFn: () => api.resources.list({ q, course, kind, semester, sort }) })
  // How many filters are on: filter(Boolean) drops the empty strings. Used by the "Clear filters" button.
  // sort is not counted, because it does not hide any file.
  const active = [course, kind, semester, q].filter(Boolean).length
  // Layout: banner, then the filter sidebar and the results.
  return (
    <div>
      {/* Blue banner. stats shows three counts: all files, verified files (r.verified), and courses that have at least
         one file (c.resources > 0). "?? 0" shows 0 while the data is still loading.
         action is the banner button: a link to the upload page /resources/new. */}
      <Banner tone="blue" icon={<BookOpen size={13} />} label="Library" title="Course library" sub="Notes, past exams and slides shared by SMU students. Rate a file after you download it."
        stats={[['Files', all.data?.length ?? 0], ['Verified', all.data?.filter((r) => r.verified).length ?? 0], ['Courses', courses.data?.filter((c) => c.resources > 0).length ?? 0]]}
        action={<Link to="/resources/new" className={bannerBtn}><Upload size={15} />Share a file</Link>} />

      {/* Two columns on large screens (lg): filters (250px wide) and results. On small screens they stack. */}
      <div className="grid gap-6 lg:grid-cols-[250px_minmax(0,1fr)]">
        {/* Filter sidebar. lg:sticky keeps it visible while the list scrolls. */}
        <aside className="card h-fit p-4 lg:sticky lg:top-16">
          {/* Search box with a search icon inside it. Its value comes from ?q=. Each key press calls set('q', ...),
             which changes the URL, then the query key, so the list reloads. aria-label names the box for screen readers
             (ARIA = attributes that describe the page to screen readers). */}
          <label className="relative block"><Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-faint" /><input className="field !pl-9" placeholder="Search files" value={q} onChange={(e) => set('q', e.target.value)} aria-label="Search files" /></label>
          {/* Course filter heading and a scrollable list of course rows. */}
          <p className="mb-2 mt-5 text-xs font-medium text-faint">Courses</p>
          <div className="-mx-1 grid max-h-72 grid-cols-1 gap-1 overflow-auto">
            {/* "All courses" row: clicking it removes ?course=. It is highlighted when no course is selected.
               The number on the right is the total number of files. */}
            <button onClick={() => set('course', '')} className={cn('flex items-center gap-3 rounded-md px-2 py-2 text-left text-sm transition-colors', !course ? 'bg-accent-soft font-medium text-accent' : 'hover:bg-hover')}><span className="size-2 rounded-full bg-ink/30" />All courses<span className="num ml-auto text-xs text-faint">{all.data?.length}</span></button>
            {/* One row per course: department colour dot, course code, name (cut with "..." if too long) and its number of
               files. Clicking selects the course; clicking the selected course again clears the filter.
               The selected row is highlighted. title shows the full name on hover. */}
            {courses.data?.map((c) => (
              <button key={c.code} onClick={() => set('course', course === c.code ? '' : c.code)} className={cn('flex items-center gap-3 rounded-md px-2 py-2 text-left text-sm transition-colors', course === c.code ? 'bg-accent-soft font-medium text-accent' : 'hover:bg-hover')} title={c.name}>
                <span className="size-2 shrink-0 rounded-full" style={{ background: deptOf(c.dept).dot }} aria-hidden /><span className="mono text-xs">{c.code}</span><span className="min-w-0 truncate text-muted">{c.name}</span><span className="num ml-auto text-xs text-faint">{c.resources}</span>
              </button>))}
          </div>
          {/* File type filter: one chip per entry of KIND_LABEL (notes, past exam, summary, slides, tutorial).
             aria-pressed tells screen readers whether the chip is on. Clicking the active chip again turns it off. */}
          <p className="mb-2 mt-5 text-xs font-medium text-faint">Type</p>
          <div className="flex flex-wrap gap-2">
            {Object.entries(KIND_LABEL).map(([k, l]) => <button key={k} aria-pressed={kind === k} onClick={() => set('kind', kind === k ? '' : k)} className={cn('chip h-7 cursor-pointer px-3 text-xs transition-colors', kind === k ? 'bg-accent-soft text-accent ring-1 ring-accent' : 'hover:text-ink')}>{l}</button>)}
          </div>
          {/* Semester filter: Any, S1 or S2. The control uses 'all' for "Any"; choosing it removes ?sem= from the URL. */}
          <p className="mb-2 mt-5 text-xs font-medium text-faint">Semester</p>
          <Segmented value={semester || 'all'} onChange={(v) => set('sem', v === 'all' ? '' : v)} options={[{ value: 'all', label: 'Any' }, { value: 'S1', label: 'S1' }, { value: 'S2', label: 'S2' }]} />
          {/* "Clear filters" button, shown only when at least one filter is on. It says "filter" or "filters" depending on
             the count. setSp({}) empties the whole query string (sort included). */}
          {active > 0 && <button onClick={() => setSp({}, { replace: true })} className="mt-5 flex items-center gap-1 text-xs font-medium text-muted hover:text-ink"><X size={13} />Clear {active} {active === 1 ? 'filter' : 'filters'}</button>}
        </aside>

        {/* Results column. min-w-0 lets it shrink so long titles do not push the layout wider. */}
        <section className="min-w-0">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
            {/* "N file(s)", and when a course is selected, " in CS224" where the code links to that course's forum. */}
            <p className="text-sm text-muted"><span className="font-semibold text-ink">{list.data?.length ?? 0}</span> {list.data?.length === 1 ? 'file' : 'files'}{course && <> in <Link to={`/courses/${course}`} className="font-medium text-ink hover:text-accent hover:underline" title="Open the course forum">{course}</Link></>}</p>
            {/* Sort control. 'new' is the default, so choosing it removes ?sort= from the URL instead of storing it. */}
            <Segmented value={sort} onChange={(v) => set('sort', v === 'new' ? '' : v)} options={[{ value: 'new', label: 'Newest' }, { value: 'top', label: 'Most helpful' }, { value: 'downloads', label: 'Most downloaded' }]} />
          </div>
          {/* Results, in this order of checks:
             1. still loading: grey placeholder rows (Skeleton);
             2. the request failed: the error box;
             3. no file matches: an empty message with a "Share a file" link;
             4. otherwise: one ResourceCard per file (stagger animates them in one after the other). */}
          {list.isLoading ? <Skeleton rows={6} /> : list.error ? <ErrorBox error={list.error} /> : !list.data?.length ? (
            <Empty title="No files match" hint="Try another course or clear the filters. You can also be the first to share something here." action={<Link to="/resources/new" className="btn btn-primary">Share a file</Link>} />
          ) : <div className="rows stagger">{list.data.map((r) => <ResourceCard key={r.id} r={r} />)}</div>}
        </section>
      </div>
    </div>
  )
}
