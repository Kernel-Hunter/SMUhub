/**
 * Course library page, shown at /resources (the "Library" item in the sidebar).
 *
 * What a student can do here:
 * - search the shared files by text;
 * - filter by course, file type and semester, and sort by newest, most helpful or most downloaded;
 * - open a file (/resources/:id) or go to "Share a file" (/resources/new).
 *
 * Every filter lives in the URL query string (?q=&course=&kind=&sem=&sort=), so a filtered view can be
 * bookmarked or shared, and after opening a file, Back returns to the same filtered list.
 *
 * API calls (client/src/api/client.ts) and the server routes that answer them:
 * - api.courses.list()       GET /api/courses     (server/src/routes/courses.ts) course list with file counts
 * - api.resources.list({})   GET /api/resources   (server/src/routes/resources.ts) every file, for the banner counts
 * - api.resources.list(f)    GET /api/resources?q=&course=&kind=&semester=&sort=   the filtered list
 */
import { Link, useSearchParams } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { BookOpen, Search, Upload, X } from 'lucide-react'
import { api } from '@/api/client'
import { ResourceCard } from '@/components/Cards'
import Banner, { bannerBtn } from '@/components/Banner'
import { Empty, ErrorBox, Segmented, Skeleton } from '@/components/ui'
import { KIND_LABEL, cn, deptOf } from '@/lib/utils'
import type { ResourceKind } from '@/api/types'

/**
 * The library page: banner, filter sidebar on the left, file list on the right.
 */
export default function Resources() {
  // sp is the current URL query string and setSp replaces it. The filters are read from and written to the URL.
  const [sp, setSp] = useSearchParams()
  // Read each filter from the URL. Empty means "no filter"; sort defaults to 'new'.
  // The as casts tell TypeScript which values are allowed.
  const q = sp.get('q') ?? '', course = sp.get('course') ?? '', kind = (sp.get('kind') ?? '') as ResourceKind | '', semester = (sp.get('sem') ?? '') as 'S1' | 'S2' | '', sort = (sp.get('sort') ?? 'new') as 'new' | 'top' | 'downloads'
  // set(k, v) changes one filter in the URL: copy the current params, set the key (or delete it when v is empty).
  // replace: true means typing in the search box does not add one history entry per letter.
  const set = (k: string, v: string) => setSp((p) => { const n = new URLSearchParams(p); v ? n.set(k, v) : n.delete(k); return n }, { replace: true })
  // Course catalogue (key ['courses']), for the course filter and its file counts.
  const courses = useQuery({ queryKey: ['courses'], queryFn: api.courses.list })
  // Every file, without filters (key ['resources', 'all']), only for the banner counts.
  const all = useQuery({ queryKey: ['resources', 'all'], queryFn: () => api.resources.list({}) })
  // The filtered list. The filters are part of the key, so each combination is cached on its own and the
  // query refetches by itself when a filter changes.
  const list = useQuery({ queryKey: ['resources', { q, course, kind, semester, sort }], queryFn: () => api.resources.list({ q, course, kind, semester, sort }) })
  // How many filters are on (filter(Boolean) drops the empty ones). Drives the "Clear filters" button.
  const active = [course, kind, semester, q].filter(Boolean).length
  // Layout: banner, then the filter sidebar and the results.
  return (
    <div>
      {/* Blue banner with counts: all files, verified files, and courses with at least one file.
         Its button goes to the upload page. */}
      <Banner tone="blue" icon={<BookOpen size={13} />} label="Library" title="Course library" sub="Notes, past exams and slides shared by SMU students. Rate a file after you download it."
        stats={[['Files', all.data?.length ?? 0], ['Verified', all.data?.filter((r) => r.verified).length ?? 0], ['Courses', courses.data?.filter((c) => c.resources > 0).length ?? 0]]}
        action={<Link to="/resources/new" className={bannerBtn}><Upload size={15} />Share a file</Link>} />

      {/* Two columns on large screens: filters (250px) and results. */}
      <div className="grid gap-6 lg:grid-cols-[250px_minmax(0,1fr)]">
        <aside className="card h-fit p-4 lg:sticky lg:top-16">
          {/* Search box. Each key press updates ?q= in the URL, which changes the query key and reloads the list. */}
          <label className="relative block"><Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-faint" /><input className="field !pl-9" placeholder="Search files" value={q} onChange={(e) => set('q', e.target.value)} aria-label="Search files" /></label>
          {/* Course filter. "All courses" clears it; clicking the selected course again also clears it. */}
          <p className="mb-2 mt-5 text-xs font-medium text-faint">Courses</p>
          <div className="-mx-1 grid max-h-72 grid-cols-1 gap-1 overflow-auto">
            {/* "All courses" row with the total number of files. */}
            <button onClick={() => set('course', '')} className={cn('flex items-center gap-3 rounded-md px-2 py-2 text-left text-sm transition-colors', !course ? 'bg-accent-soft font-medium text-accent' : 'hover:bg-hover')}><span className="size-2 rounded-full bg-ink/30" />All courses<span className="num ml-auto text-xs text-faint">{all.data?.length}</span></button>
            {/* One row per course: department colour dot, code, name and its number of files. */}
            {courses.data?.map((c) => (
              <button key={c.code} onClick={() => set('course', course === c.code ? '' : c.code)} className={cn('flex items-center gap-3 rounded-md px-2 py-2 text-left text-sm transition-colors', course === c.code ? 'bg-accent-soft font-medium text-accent' : 'hover:bg-hover')} title={c.name}>
                <span className="size-2 shrink-0 rounded-full" style={{ background: deptOf(c.dept).dot }} aria-hidden /><span className="mono text-xs">{c.code}</span><span className="min-w-0 truncate text-muted">{c.name}</span><span className="num ml-auto text-xs text-faint">{c.resources}</span>
              </button>))}
          </div>
          {/* Type filter chips. Clicking the active chip again turns it off. */}
          <p className="mb-2 mt-5 text-xs font-medium text-faint">Type</p>
          <div className="flex flex-wrap gap-2">
            {Object.entries(KIND_LABEL).map(([k, l]) => <button key={k} aria-pressed={kind === k} onClick={() => set('kind', kind === k ? '' : k)} className={cn('chip h-7 cursor-pointer px-3 text-xs transition-colors', kind === k ? 'bg-accent-soft text-accent ring-1 ring-accent' : 'hover:text-ink')}>{l}</button>)}
          </div>
          {/* Semester filter. 'all' in the control means no ?sem= in the URL. */}
          <p className="mb-2 mt-5 text-xs font-medium text-faint">Semester</p>
          <Segmented value={semester || 'all'} onChange={(v) => set('sem', v === 'all' ? '' : v)} options={[{ value: 'all', label: 'Any' }, { value: 'S1', label: 'S1' }, { value: 'S2', label: 'S2' }]} />
          {/* "Clear filters", only when at least one filter is on. setSp({}) empties the whole query string. */}
          {active > 0 && <button onClick={() => setSp({}, { replace: true })} className="mt-5 flex items-center gap-1 text-xs font-medium text-muted hover:text-ink"><X size={13} />Clear {active} {active === 1 ? 'filter' : 'filters'}</button>}
        </aside>

        <section className="min-w-0">
          {/* Number of results, and the course name as a link to its forum when the list is filtered by course. */}
          <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm text-muted"><span className="font-semibold text-ink">{list.data?.length ?? 0}</span> {list.data?.length === 1 ? 'file' : 'files'}{course && <> in <Link to={`/courses/${course}`} className="font-medium text-ink hover:text-accent hover:underline" title="Open the course forum">{course}</Link></>}</p>
            {/* Sort control. 'new' is the default, so it is removed from the URL instead of being stored. */}
            <Segmented value={sort} onChange={(v) => set('sort', v === 'new' ? '' : v)} options={[{ value: 'new', label: 'Newest' }, { value: 'top', label: 'Most helpful' }, { value: 'downloads', label: 'Most downloaded' }]} />
          </div>
          {/* Results: loading skeleton, error box, empty state with a link to share a file, or the list of file cards. */}
          {list.isLoading ? <Skeleton rows={6} /> : list.error ? <ErrorBox error={list.error} /> : !list.data?.length ? (
            <Empty title="No files match" hint="Try another course or clear the filters. You can also be the first to share something here." action={<Link to="/resources/new" className="btn btn-primary">Share a file</Link>} />
          ) : <div className="rows stagger">{list.data.map((r) => <ResourceCard key={r.id} r={r} />)}</div>}
        </section>
      </div>
    </div>
  )
}
