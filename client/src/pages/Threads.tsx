/**
 * List page for questions and Campus Voice posts. URLs: /qa (kind="question") and /voice (kind="voice").
 * App.tsx uses this one component for both and passes the kind as a prop (an input given by the parent component).
 *
 * What a student can do here:
 * - search; filter by course (questions) or by topic (Campus Voice); show unanswered questions only;
 *   sort by newest or top voted;
 * - open a thread (/qa/:id or /voice/:id);
 * - start a new one with the banner button (hidden for alumni on Campus Voice).
 *
 * The filters are stored in the URL query string (?q=&course=&cat=&open=1&sort=top). Why: a view can be shared, and
 * after opening a thread, the Back button returns to the same filtered list.
 *
 * API calls (functions in client/src/api/client.ts) and the server routes that answer them:
 * - api.courses.list()          GET /api/courses   (server/src/routes/courses.ts) courses with their question counts
 * - api.threads.list(kind)      GET /api/questions or GET /api/voice   every thread, for the banner and the counts
 * - api.threads.list(kind, f)   GET /api/questions?q=&course=&sort=&unsolved=   or   GET /api/voice?q=&category=&sort=
 *   (server/src/routes/questions.ts and server/src/routes/voice.ts)
 */
// Routing: Link for in-app links, useSearchParams to read and write the URL query string.
import { Link, useSearchParams } from 'react-router-dom'
// useAuth gives the logged-in user (me), used here to read their role.
import { useAuth } from '@/auth/AuthContext'
// TanStack Query: useQuery loads data from the server and keeps it in a cache (a memory store shared by all pages).
import { useQuery } from '@tanstack/react-query'
// Icons.
import { HelpCircle, Megaphone, Plus, Search, X } from 'lucide-react'
// API client and shared UI pieces (thread card, page banner, empty/error/loading boxes, segmented control).
import { api } from '@/api/client'
import { ThreadCard } from '@/components/Cards'
import Banner, { bannerBtn } from '@/components/Banner'
import { Empty, ErrorBox, Segmented, Skeleton } from '@/components/ui'
// Helpers: topic labels and colours, the alumni permission check, class joiner, department colour.
import { VOICE_LABEL, VOICE_TONE, blockedFor, cn, deptOf } from '@/lib/utils'
// TypeScript type of the kind: 'question' or 'voice'.
import type { ThreadKind } from '@/api/types'

/**
 * One filter row in the sidebar (a course or a topic) with its count on the right.
 * Props: on (is this row selected), onClick, dot (the small coloured dot), label, count.
 * aria-pressed tells screen readers whether the row is selected (ARIA = attributes that describe the page to screen
 * readers). The selected row gets the accent colours.
 */
const Item = ({ on, onClick, dot, label, count }: { on: boolean; onClick: () => void; dot: React.ReactNode; label: React.ReactNode; count: number }) => (
  <button type="button" aria-pressed={on} onClick={onClick} className={cn('flex items-center gap-3 rounded-md px-2 py-2 text-left text-sm transition-colors', on ? 'bg-accent-soft font-medium text-accent' : 'hover:bg-hover')}>{dot}{label}<span className="num ml-auto text-xs text-faint">{count}</span></button>
)

/**
 * The list page. kind decides the texts, the filters and the API used.
 */
export default function Threads({ kind }: { kind: ThreadKind }) {
  // URL search params = the "?key=value&..." part of the URL. sp reads it, setSp writes a new one.
  // All the filters are stored there.
  const [sp, setSp] = useSearchParams()
  // Read the filters from the URL ('' when missing means no filter). sort defaults to 'new'.
  // ?cat= is the Campus Voice topic. ?open=1 means "unanswered only", so unsolved is true or false.
  const q = sp.get('q') ?? '', course = sp.get('course') ?? '', category = sp.get('cat') ?? '', sort = (sp.get('sort') ?? 'new') as 'new' | 'top', unsolved = sp.get('open') === '1'
  // set(k, v) changes one URL parameter: copy the current params, set the key, or delete it when v is empty.
  // { replace: true } replaces the current history entry, so typing a search does not add one Back step per letter.
  const set = (k: string, v: string) => setSp((p) => { const n = new URLSearchParams(p); v ? n.set(k, v) : n.delete(k); return n }, { replace: true })
  // qa is true on the questions page, false on Campus Voice.
  const qa = kind === 'question'
  // Alumni permission check. blockedFor(role, link) is true when this role may not open that link.
  // For alumni /voice/new is blocked (ALUMNI_BLOCKED in lib/utils.ts), so canPost is false and the "New post" button
  // is hidden. /qa/new is not blocked, so asking questions stays open to everyone.
  const canPost = !blockedFor(useAuth().me?.role, qa ? '/qa/new' : '/voice/new')
  // Course catalogue for the course filter. The query key ['courses'] names this data in the cache and is shared
  // with other pages.
  const courses = useQuery({ queryKey: ['courses'], queryFn: api.courses.list })
  // Every thread of this kind (key ['threads', kind, 'all']), with no filter. Used for the banner numbers and the
  // sidebar counts.
  const all = useQuery({ queryKey: ['threads', kind, 'all'], queryFn: () => api.threads.list(kind) })
  // The filtered list. The filters are part of the key, so each combination is cached on its own, and a filter change
  // gives a new key, which makes useQuery fetch by itself.
  // All these keys start with 'threads', so invalidating ['threads'] (marking it out of date) after a vote or a reply
  // elsewhere refreshes them all.
  const list = useQuery({ queryKey: ['threads', kind, { q, course, category, sort, unsolved }], queryFn: () => api.threads.list(kind, { q, course, category, sort, unsolved }) })
  // a: every thread, or an empty list while loading, so the code below never has to check for undefined.
  const a = all.data ?? []
  // Number of active filters (filter(Boolean) drops the empty ones). Used to show the "Clear filters" button.
  const active = [q, course, category, unsolved ? '1' : ''].filter(Boolean).length
  // Banner numbers, as [label, number] pairs.
  // Questions: total, solved, open. Campus Voice: posts, total votes and total replies
  // (reduce adds the numbers up, starting from 0).
  const stats: [string, number][] = qa
    ? [['Questions', a.length], ['Solved', a.filter((t) => t.solved).length], ['Open', a.filter((t) => !t.solved).length]]
    : [['Posts', a.length], ['Votes', a.reduce((s, t) => s + t.votes, 0)], ['Replies', a.reduce((s, t) => s + t.replyCount, 0)]]
  // Layout: banner, then the filter sidebar and the list.
  return (
    <div>
      {/* Banner. Colour (violet or orange), icon, label, title and subtitle depend on the kind. stats shows the numbers
         above. action is the "Ask a question" or "New post" link to /qa/new or /voice/new; when canPost is false,
         "canPost && ..." gives false, so no button is drawn. */}
      <Banner tone={qa ? 'violet' : 'orange'} icon={qa ? <HelpCircle size={13} /> : <Megaphone size={13} />} label={qa ? 'Questions' : 'Campus Voice'}
        title={qa ? 'Ask, answer, get unstuck' : 'Say it out loud'}
        sub={qa ? 'Ask by course. When an answer works for you, mark it as accepted.' : 'Feedback on courses, facilities and administration. You can post without your name.'}
        stats={stats} action={canPost && <Link to={qa ? '/qa/new' : '/voice/new'} className={bannerBtn}><Plus size={15} />{qa ? 'Ask a question' : 'New post'}</Link>} />

      {/* Two columns on large screens: filters (250px) and results. */}
      <div className="grid gap-6 lg:grid-cols-[250px_minmax(0,1fr)]">
        {/* Filter sidebar. lg:sticky keeps it visible while the list scrolls. */}
        <aside className="card h-fit p-4 lg:sticky lg:top-16">
          {/* Search box with an icon. Its value comes from ?q=; each key press writes the new text to ?q=, which changes
             the query key and reloads the list. The placeholder depends on the kind. */}
          <label className="relative block"><Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-faint" /><input className="field !pl-9" placeholder={qa ? 'Search questions' : 'Search posts'} value={q} onChange={(e) => set('q', e.target.value)} aria-label="Search" /></label>
          {/* "Unanswered only" switch, on the questions page only. Clicking toggles ?open=1 on or off.
             role="switch" and aria-checked tell screen readers it is an on/off switch and whether it is on.
             The drawn track and knob are aria-hidden (only for the eye); the knob slides right when on. */}
          {qa && (
            <button type="button" role="switch" aria-checked={unsolved} onClick={() => set('open', unsolved ? '' : '1')} className="mt-4 flex w-full items-center justify-between rounded-md bg-hover px-3 py-3 text-sm font-medium">
              Unanswered only<span aria-hidden className={cn('relative h-5 w-9 shrink-0 rounded-full transition-colors', unsolved ? 'bg-accent-fill' : 'bg-line-strong')}><span className={cn('absolute left-0.5 top-0.5 size-4 rounded-full bg-white ring-1 ring-black/10 transition-transform duration-150 ease-out', unsolved && 'translate-x-4')} /></span>
            </button>
          )}
          {/* Heading of the list below: "Courses" (questions) or "Topics" (Campus Voice). */}
          <p className="mb-2 mt-5 text-xs font-medium text-faint">{qa ? 'Courses' : 'Topics'}</p>
          {/* Scrollable list of filter rows. */}
          <div className="-mx-1 grid max-h-80 grid-cols-1 gap-1 overflow-auto">
            {/* Questions: "All courses" (clears ?course=, count = all questions), then one row per course.
               Campus Voice: "All topics" (clears ?cat=, count = all posts), then one row per topic.
               Clicking the selected row again clears the filter. */}
            {qa ? (<>
              <Item on={!course} onClick={() => set('course', '')} dot={<span className="size-2 rounded-full bg-ink/30" />} label="All courses" count={a.length} />
              {/* One row per course that has at least one question: department colour dot, code, name and its number of
                 questions. */}
              {courses.data?.filter((c) => c.questions > 0).map((c) => <Item key={c.code} on={course === c.code} onClick={() => set('course', course === c.code ? '' : c.code)} dot={<span className="size-2 shrink-0 rounded-full" style={{ background: deptOf(c.dept).dot }} aria-hidden />} label={<><span className="mono text-xs">{c.code}</span><span className="min-w-0 truncate text-muted">{c.name}</span></>} count={c.questions} />)}
            </>) : (<>
              <Item on={!category} onClick={() => set('cat', '')} dot={<span className="size-2 rounded-full bg-ink/30" />} label="All topics" count={a.length} />
              {/* One row per topic in VOICE_LABEL. The count is how many posts have that topic.
                 The dot colour is taken from the topic's colour classes in VOICE_TONE: split(' ')[1] takes the second
                 class (the text-... one), and replace turns it into the matching bg-... class. */}
              {Object.entries(VOICE_LABEL).map(([k, l]) => <Item key={k} on={category === k} onClick={() => set('cat', category === k ? '' : k)} dot={<span className={cn('size-2 rounded-full', VOICE_TONE[k as keyof typeof VOICE_TONE].split(' ')[1].replace('text-', 'bg-'))} />} label={l} count={a.filter((t) => t.category === k).length} />)}
            </>)}
          </div>
          {/* "Clear filters", only when at least one filter is on. setSp({}) empties the whole query string. */}
          {active > 0 && <button onClick={() => setSp({}, { replace: true })} className="mt-5 flex items-center gap-1 text-xs font-medium text-muted hover:text-ink"><X size={13} />Clear filters</button>}
        </aside>
        {/* Results column. min-w-0 lets it shrink so long titles do not widen the layout. */}
        <section className="min-w-0">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
            {/* "N question(s)" or "N post(s)" (singular when there is one). On questions filtered by course, it adds
               " in CS224", where the code links to that course's forum. */}
            <p className="text-sm text-muted"><span className="font-semibold text-ink">{list.data?.length ?? 0}</span> {qa ? (list.data?.length === 1 ? 'question' : 'questions') : (list.data?.length === 1 ? 'post' : 'posts')}{qa && course && <> in <Link to={`/courses/${course}`} className="font-medium text-ink hover:text-accent hover:underline" title="Open the course forum">{course}</Link></>}</p>
            {/* Sort control. 'new' is the default, so choosing it removes ?sort= instead of storing it. */}
            <Segmented value={sort} onChange={(v) => set('sort', v === 'new' ? '' : v)} options={[{ value: 'new', label: 'Newest' }, { value: 'top', label: 'Top voted' }]} />
          </div>
          {/* Results, in this order of checks: loading placeholder rows, then the error box if the request failed, then an
             empty message (its hint depends on the kind) when nothing matches, otherwise one ThreadCard per thread
             (stagger animates them in one after the other). */}
          {list.isLoading ? <Skeleton rows={5} /> : list.error ? <ErrorBox error={list.error} /> : !list.data?.length ? <Empty title="Nothing here yet" hint={qa ? 'No questions match. Ask the first one.' : 'No posts match these filters.'} /> : <div className="rows stagger">{list.data.map((t) => <ThreadCard key={t.id} t={t} />)}</div>}
        </section>
      </div>
    </div>
  )
}
