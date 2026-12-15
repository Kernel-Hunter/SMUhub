/**
 * List page for questions and Campus Voice posts. Shown at /qa (kind="question") and /voice (kind="voice");
 * App.tsx uses this one component for both and passes the kind.
 *
 * What a student can do here:
 * - search; filter by course (questions) or by topic (Campus Voice); show unanswered questions only;
 *   sort by newest or top voted;
 * - open a thread (/qa/:id or /voice/:id);
 * - start a new one with the banner button (hidden for alumni on Campus Voice).
 *
 * The filters live in the URL (?q=&course=&cat=&open=1&sort=top), so a view can be shared, and after opening a thread, Back returns to the same filtered list.
 *
 * API calls (client/src/api/client.ts) and the server routes that answer them:
 * - api.courses.list()          GET /api/courses   (server/src/routes/courses.ts) courses with their question counts
 * - api.threads.list(kind)      GET /api/questions or GET /api/voice   every thread, for the banner and the counts
 * - api.threads.list(kind, f)   GET /api/questions?q=&course=&sort=&unsolved=   or   GET /api/voice?q=&category=&sort=
 *   (server/src/routes/questions.ts and server/src/routes/voice.ts)
 */
import { Link, useSearchParams } from 'react-router-dom'
import { useAuth } from '@/auth/AuthContext'
import { useQuery } from '@tanstack/react-query'
import { HelpCircle, Megaphone, Plus, Search, X } from 'lucide-react'
import { api } from '@/api/client'
import { ThreadCard } from '@/components/Cards'
import Banner, { bannerBtn } from '@/components/Banner'
import { Empty, ErrorBox, Segmented, Skeleton } from '@/components/ui'
import { VOICE_LABEL, VOICE_TONE, blockedFor, cn, deptOf } from '@/lib/utils'
import type { ThreadKind } from '@/api/types'

/** One filter row in the sidebar (course or topic) with its count. */
const Item = ({ on, onClick, dot, label, count }: { on: boolean; onClick: () => void; dot: React.ReactNode; label: React.ReactNode; count: number }) => (
  <button type="button" aria-pressed={on} onClick={onClick} className={cn('flex items-center gap-3 rounded-md px-2 py-2 text-left text-sm transition-colors', on ? 'bg-accent-soft font-medium text-accent' : 'hover:bg-hover')}>{dot}{label}<span className="num ml-auto text-xs text-faint">{count}</span></button>
)

/**
 * The list page. kind decides the texts, the filters and the API used.
 */
export default function Threads({ kind }: { kind: ThreadKind }) {
  // URL query string and its setter: all the filters are stored there.
  const [sp, setSp] = useSearchParams()
  // Read the filters from the URL. sort defaults to 'new'; open=1 means "unanswered only".
  const q = sp.get('q') ?? '', course = sp.get('course') ?? '', category = sp.get('cat') ?? '', sort = (sp.get('sort') ?? 'new') as 'new' | 'top', unsolved = sp.get('open') === '1'
  // set(k, v) changes one URL parameter (removed when empty). replace: true avoids one history entry per typed letter.
  const set = (k: string, v: string) => setSp((p) => { const n = new URLSearchParams(p); v ? n.set(k, v) : n.delete(k); return n }, { replace: true })
  // qa is true on the questions page, false on Campus Voice.
  const qa = kind === 'question'
  // Alumni permission check: may this role open the "new" page? For alumni /voice/new is blocked (ALUMNI_BLOCKED
  // in lib/utils.ts), so the "New post" button is hidden. Asking questions stays open to everyone.
  const canPost = !blockedFor(useAuth().me?.role, qa ? '/qa/new' : '/voice/new')
  // Course catalogue (key ['courses']) for the course filter.
  const courses = useQuery({ queryKey: ['courses'], queryFn: api.courses.list })
  // Every thread of this kind (key ['threads', kind, 'all']), for the banner numbers and the sidebar counts.
  const all = useQuery({ queryKey: ['threads', kind, 'all'], queryFn: () => api.threads.list(kind) })
  // The filtered list. The filters are in the key, so each combination is cached and a change refetches by itself.
  // All keys start with 'threads', so invalidating ['threads'] after a vote or a reply refreshes them all.
  const list = useQuery({ queryKey: ['threads', kind, { q, course, category, sort, unsolved }], queryFn: () => api.threads.list(kind, { q, course, category, sort, unsolved }) })
  // a: every thread, or [] while loading.
  const a = all.data ?? []
  // Number of active filters, for the "Clear filters" button.
  const active = [q, course, category, unsolved ? '1' : ''].filter(Boolean).length
  // Banner numbers. Questions: total, solved, open. Campus Voice: posts, total votes and total replies
  // (reduce adds the numbers up, starting from 0).
  const stats: [string, number][] = qa
    ? [['Questions', a.length], ['Solved', a.filter((t) => t.solved).length], ['Open', a.filter((t) => !t.solved).length]]
    : [['Posts', a.length], ['Votes', a.reduce((s, t) => s + t.votes, 0)], ['Replies', a.reduce((s, t) => s + t.replyCount, 0)]]
  // Layout: banner, then the filter sidebar and the list.
  return (
    <div>
      {/* Banner: colour, icon and texts depend on the kind. The "new" button only shows when canPost is true. */}
      <Banner tone={qa ? 'violet' : 'orange'} icon={qa ? <HelpCircle size={13} /> : <Megaphone size={13} />} label={qa ? 'Questions' : 'Campus Voice'}
        title={qa ? 'Ask, answer, get unstuck' : 'Say it out loud'}
        sub={qa ? 'Ask by course. When an answer works for you, mark it as accepted.' : 'Feedback on courses, facilities and administration. You can post without your name.'}
        stats={stats} action={canPost && <Link to={qa ? '/qa/new' : '/voice/new'} className={bannerBtn}><Plus size={15} />{qa ? 'Ask a question' : 'New post'}</Link>} />

      {/* Two columns on large screens. */}
      <div className="grid gap-6 lg:grid-cols-[250px_minmax(0,1fr)]">
        <aside className="card h-fit p-4 lg:sticky lg:top-16">
          {/* Search box, written to ?q= in the URL. */}
          <label className="relative block"><Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-faint" /><input className="field !pl-9" placeholder={qa ? 'Search questions' : 'Search posts'} value={q} onChange={(e) => set('q', e.target.value)} aria-label="Search" /></label>
          {/* "Unanswered only" switch, questions only. role="switch" and aria-checked tell screen readers whether it is on. */}
          {qa && (
            <button type="button" role="switch" aria-checked={unsolved} onClick={() => set('open', unsolved ? '' : '1')} className="mt-4 flex w-full items-center justify-between rounded-md bg-hover px-3 py-3 text-sm font-medium">
              Unanswered only<span aria-hidden className={cn('relative h-5 w-9 shrink-0 rounded-full transition-colors', unsolved ? 'bg-accent-fill' : 'bg-line-strong')}><span className={cn('absolute left-0.5 top-0.5 size-4 rounded-full bg-white ring-1 ring-black/10 transition-transform duration-150 ease-out', unsolved && 'translate-x-4')} /></span>
            </button>
          )}
          {/* Course list (questions) or topic list (Campus Voice). */}
          <p className="mb-2 mt-5 text-xs font-medium text-faint">{qa ? 'Courses' : 'Topics'}</p>
          <div className="-mx-1 grid max-h-80 grid-cols-1 gap-1 overflow-auto">
            {/* Questions: "All courses", then only the courses that have questions, with their counts.
               Campus Voice: "All topics", then one row per category. Clicking the selected row again clears the filter. */}
            {qa ? (<>
              <Item on={!course} onClick={() => set('course', '')} dot={<span className="size-2 rounded-full bg-ink/30" />} label="All courses" count={a.length} />
              {/* One row per course that has at least one question. */}
              {courses.data?.filter((c) => c.questions > 0).map((c) => <Item key={c.code} on={course === c.code} onClick={() => set('course', course === c.code ? '' : c.code)} dot={<span className="size-2 shrink-0 rounded-full" style={{ background: deptOf(c.dept).dot }} aria-hidden />} label={<><span className="mono text-xs">{c.code}</span><span className="min-w-0 truncate text-muted">{c.name}</span></>} count={c.questions} />)}
            </>) : (<>
              <Item on={!category} onClick={() => set('cat', '')} dot={<span className="size-2 rounded-full bg-ink/30" />} label="All topics" count={a.length} />
              {/* One row per topic. The dot colour is taken from the topic's text colour class, turned into a bg- class. */}
              {Object.entries(VOICE_LABEL).map(([k, l]) => <Item key={k} on={category === k} onClick={() => set('cat', category === k ? '' : k)} dot={<span className={cn('size-2 rounded-full', VOICE_TONE[k as keyof typeof VOICE_TONE].split(' ')[1].replace('text-', 'bg-'))} />} label={l} count={a.filter((t) => t.category === k).length} />)}
            </>)}
          </div>
          {/* Clear every filter, only when at least one is on. */}
          {active > 0 && <button onClick={() => setSp({}, { replace: true })} className="mt-5 flex items-center gap-1 text-xs font-medium text-muted hover:text-ink"><X size={13} />Clear filters</button>}
        </aside>
        {/* Results column. */}
        <section className="min-w-0">
          {/* Number of results (singular or plural), the course link when filtered by course, and the sort control. */}
          <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm text-muted"><span className="font-semibold text-ink">{list.data?.length ?? 0}</span> {qa ? (list.data?.length === 1 ? 'question' : 'questions') : (list.data?.length === 1 ? 'post' : 'posts')}{qa && course && <> in <Link to={`/courses/${course}`} className="font-medium text-ink hover:text-accent hover:underline" title="Open the course forum">{course}</Link></>}</p>
            <Segmented value={sort} onChange={(v) => set('sort', v === 'new' ? '' : v)} options={[{ value: 'new', label: 'Newest' }, { value: 'top', label: 'Top voted' }]} />
          </div>
          {/* The list, or a loading skeleton, an error box, or an empty message. */}
          {list.isLoading ? <Skeleton rows={5} /> : list.error ? <ErrorBox error={list.error} /> : !list.data?.length ? <Empty title="Nothing here yet" hint={qa ? 'No questions match. Ask the first one.' : 'No posts match these filters.'} /> : <div className="rows stagger">{list.data.map((t) => <ThreadCard key={t.id} t={t} />)}</div>}
        </section>
      </div>
    </div>
  )
}
