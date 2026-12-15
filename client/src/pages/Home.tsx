/**
 * Home page: the dashboard a student sees right after signing in.
 *
 * URL: /
 *
 * What the student can do: see today's date, their level, XP, rank and uploads, jump to the main actions
 * (share a file, ask, speak up, borrow), open their courses, see a 7-day activity chart, the latest files,
 * questions waiting for an answer, top Campus Voice posts, announcements, this month's calendar and the weekly leaders.
 * Alumni do not see the "Speak up" and "Borrow something" shortcuts (blockedFor in lib/utils.ts).
 *
 * API calls (client/src/api/client.ts), all read-only:
 * - api.resources.list({ sort: 'new' })        -> GET /api/resources            (server/src/routes/resources.ts)
 * - api.threads.list('question')               -> GET /api/questions            (server/src/routes/questions.ts)
 * - api.threads.list('voice', { sort: 'top' }) -> GET /api/voice?sort=top       (server/src/routes/voice.ts)
 * - api.events.list()                          -> GET /api/events               (server/src/routes/events.ts)
 * - api.announcements.list()                   -> GET /api/announcements        (server/src/routes/announcements.ts)
 * - api.courses.list()                         -> GET /api/courses              (server/src/routes/courses.ts)
 * - api.leaderboard.get('week')                -> GET /api/leaderboard?period=week (server/src/routes/leaderboard.ts)
 * The student's XP, rank, uploads, role and courses come from useAuth (GET /api/me, server/src/routes/me.ts).
 */
import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { ArrowUpRight, FileText, Handshake, HelpCircle, Megaphone, Newspaper, Pin, Trophy, Upload, type LucideIcon } from 'lucide-react'
import { api } from '@/api/client'
import { useAuth } from '@/auth/AuthContext'
import { ResourceCard, ThreadCard } from '@/components/Cards'
import { Avatar, CountUp, Skeleton } from '@/components/ui'
import Calendar from '@/components/Calendar'
import Flow from '@/components/Flow'
import { blockedFor, cn, deptOf, deptTag, formatTime, levelOf, timeAgo } from '@/lib/utils'

/** One day in milliseconds (24 * 60 * 60 * 1000), used for the "last 7 days" calculations. */
const DAY = 86400000

/** Section title with an optional neutral icon, count and "View all" link. */
function Head({ title, to, count, icon: Icon, hue = 'blue' }: { title: string; to: string; count?: number; icon?: LucideIcon; hue?: string }) {
  // hue-<name> sets the colour of the icon tile for this section.
  return (
    <div className={cn(`hue-${hue}`, 'mb-3 flex items-center justify-between')}>
      {/* Title with its icon tile and count badge, each shown only when given. */}
      <h2 className="flex items-center gap-2 text-base font-medium">
        {Icon && <span className="tile size-7"><Icon size={16} /></span>}
        {title}
        {count !== undefined && <span className="num rounded-sm border border-line bg-surface px-2 text-xs font-medium text-muted">{count}</span>}
      </h2>
      {/* Link to the full page for this section. */}
      <Link to={to} className="text-xs font-medium text-accent hover:underline">View all</Link>
    </div>
  )
}

/** The home dashboard. */
export default function Home() {
  // The signed-in student (XP, rank, uploads, role, courses).
  const { me } = useAuth()
  // Seven independent queries. React Query runs them in parallel and each section shows as soon as its data arrives.
  // Several keys are shared with other pages, so data already loaded there is reused here:
  // ['threads', 'question', 'all'] with the Q&A page, ['events'] with Events, ['announcements', ''] with the
  // announcement feed, ['courses'] with Courses. Invalidating ['threads'], ['events'] etc. after a change refreshes Home too.
  const res = useQuery({ queryKey: ['resources', 'home'], queryFn: () => api.resources.list({ sort: 'new' }) })
  const qa = useQuery({ queryKey: ['threads', 'question', 'all'], queryFn: () => api.threads.list('question') })
  const voice = useQuery({ queryKey: ['threads', 'voice', 'top'], queryFn: () => api.threads.list('voice', { sort: 'top' }) })
  const events = useQuery({ queryKey: ['events'], queryFn: api.events.list })
  const news = useQuery({ queryKey: ['announcements', ''], queryFn: () => api.announcements.list() })
  const courses = useQuery({ queryKey: ['courses'], queryFn: api.courses.list })
  const board = useQuery({ queryKey: ['leaderboard', 'week'], queryFn: () => api.leaderboard.get('week') })
  // me can be null for a moment while the session loads; render nothing then.
  // This early return comes after every hook, because React needs the hooks called in the same order on every render.
  if (!me) return null
  // Number of files uploaded in the student's own courses during the last 7 days, for the hero sentence.
  const fresh = (res.data ?? []).filter((r) => me.courses.includes(r.courseCode) && Date.now() - r.createdAt < 7 * DAY).length
  // Questions that have no accepted answer yet.
  const open = (qa.data ?? []).filter((t) => !t.solved)

  // Campus activity: uploads and posts per day, last 7 days.
  // start is today at midnight, so each day below covers a full calendar day.
  const start = new Date(); start.setHours(0, 0, 0, 0)
  // Build 7 entries, oldest first (i = 0 is six days ago, i = 6 is today).
  // For each day: its short weekday name, the uploads that day (up) and the questions plus voice posts that day (posts).
  const week = Array.from({ length: 7 }, (_, i) => {
    const d0 = start.getTime() - (6 - i) * DAY
    const inDay = (t: number) => t >= d0 && t < d0 + DAY
    return { label: new Date(d0).toLocaleDateString(undefined, { weekday: 'short' }), up: (res.data ?? []).filter((r) => inDay(r.createdAt)).length, posts: [...(qa.data ?? []), ...(voice.data ?? [])].filter((t) => inDay(t.createdAt)).length }
  })
  // The busiest day, used to scale the bars (the tallest bar is 100%). At least 1 so we never divide by zero.
  const peak = Math.max(1, ...week.map((w) => w.up + w.posts))
  // Total uploads and posts over the 7 days, shown above the chart.
  const total = week.reduce((s, w) => s + w.up + w.posts, 0)

  // Four course cards: the student's own courses first, then the courses with the most files.
  // slice() copies the array first, because sort() would change the cached query data in place.
  // Number(true) is 1 and Number(false) is 0, so this sorts followed courses before the others.
  const mine = (courses.data ?? []).slice().sort((a, b) => Number(me.courses.includes(b.code)) - Number(me.courses.includes(a.code)) || b.resources - a.resources).slice(0, 4)
  // Day of this month -> kind of event, for the dots on the small calendar. When a day has several events, the last one wins.
  const evDays = new Map<number, string>()
  const now = new Date()
  events.data?.forEach((e) => { const d = new Date(e.startsAt); if (d.getMonth() === now.getMonth() && d.getFullYear() === now.getFullYear()) evDays.set(d.getDate(), e.kind) })

  return (
    <div className="grid grid-cols-1 gap-8">
      {/* Hero: a dark header with an animated background, the date, a summary sentence, two actions and the level panel. */}
      <header className="night relative overflow-hidden rounded-2xl px-6 py-8 sm:px-10 sm:py-10">
        <Flow className="text-[#3fb0d0] opacity-60" />
        <div className="relative grid items-center gap-8 lg:grid-cols-[minmax(0,1fr)_auto]">
          <div className="min-w-0 max-w-xl">
            {/* Weekday, then the day and month in large type. */}
            <p className="text-sm font-medium text-[#8fd3e8]">{new Date().toLocaleDateString(undefined, { weekday: 'long' })}</p>
            <h1 className="mt-2 text-[40px] leading-[44px] sm:text-[52px] sm:leading-[56px]">{new Date().toLocaleDateString(undefined, { day: 'numeric', month: 'long' })}</h1>
            {/* Summary sentence built from fresh and open, with singular or plural wording. */}
            <p className="mt-4 text-[15px] leading-6 text-white/75">{fresh > 0 ? `${fresh} new ${fresh === 1 ? 'file' : 'files'} landed in your courses this week.` : 'Nothing new in your courses this week.'} {open.length} {open.length === 1 ? 'question is' : 'questions are'} still waiting for an answer.</p>
            {/* Two main actions. /qa?open=1 opens the Q&A list filtered to unanswered questions. */}
            <div className="mt-6 flex flex-wrap gap-2">
              <Link to="/resources/new" className="btn h-9 bg-[#3fb0d0] text-[#06222c] hover:bg-[#5cc0dc]"><Upload size={16} aria-hidden />Share a file</Link>
              <Link to="/qa?open=1" className="btn h-9 border-white/20 bg-white/10 text-white hover:bg-white/15"><HelpCircle size={16} aria-hidden />Answer a question</Link>
            </div>
          </div>
          {/* Level ring with XP, rank and uploads (component at the bottom of this file). */}
          <LevelPanel xp={me.xp} rank={me.rank} uploads={me.uploads} />
        </div>
      </header>

      {/* Shortcut tiles. Alumni get 2 columns because two of the four tiles are hidden for them. */}
      <section className={cn('stagger grid grid-cols-2 gap-3', me.role === 'alumni' ? 'lg:grid-cols-2' : 'lg:grid-cols-4')}>
        {/* Each tile is [link, title, subtitle, icon, colour]. filter() drops the ones blockedFor says alumni cannot use */}
        {/* (/voice/new and /rentals), so we never show a button that would only lead to a refusal. */}
        {([
          ['/resources/new', 'Share a file', 'Notes, past exams, slides', Upload, 'blue'],
          ['/qa/new', 'Ask a question', `${open.length} waiting for answers`, HelpCircle, 'violet'],
          ['/voice/new', 'Speak up', 'Name or no name, your call', Megaphone, 'orange'],
          ['/rentals', 'Borrow something', 'Calculators, lab gear, books', Handshake, 'green'],
        ] as [string, string, string, LucideIcon, string][]).filter(([to]) => !blockedFor(me.role, to)).map(([to, t, sub, Icon, hue]) => (
          <Link key={to} to={to} className={cn(`hue-${hue}`, 'card card-hover group flex items-start gap-3 p-4')}>
            {/* Icon tile, title and subtitle, and an arrow that darkens on hover. */}
            <span className="tile size-9" aria-hidden><Icon size={16} /></span>
            <span className="min-w-0 flex-1">
              <span className="block text-sm font-medium text-ink">{t}</span>
              <span className="mt-1 block text-xs text-muted">{sub}</span>
            </span>
            <ArrowUpRight size={16} className="hidden shrink-0 text-faint transition-colors group-hover:text-ink sm:block" aria-hidden />
          </Link>
        ))}
      </section>

      {/* "Your courses": up to four course cards (see mine above). Nothing is drawn while the courses load. */}
      <section>
        <Head title="Your courses" to="/courses" />
        <div className="stagger grid grid-cols-2 gap-3 lg:grid-cols-4">
          {(courses.isLoading ? [] : mine).map((c) => (
            <Link key={c.code} to={`/courses/${c.code}`} className="card card-hover group overflow-hidden p-4" style={{ boxShadow: `inset 0 3px 0 ${deptOf(c.dept).dot}, var(--shadow-card)` }}>
              {/* Course code tag in the department colour, and an arrow. */}
              <span className="flex items-center gap-2">
                <span className="mono rounded-[5px] px-1.5 py-0.5 text-xs font-semibold" style={deptTag(deptOf(c.dept).dot)}>{c.code}</span>
                <ArrowUpRight size={14} className="ml-auto text-faint transition-colors group-hover:text-ink" aria-hidden />
              </span>
              {/* Course name and its file and question counts. */}
              <span className="mt-2 block truncate text-sm font-medium text-ink">{c.name}</span>
              <span className="mt-1 block text-xs text-muted">{c.resources} {c.resources === 1 ? 'file' : 'files'} · {c.questions} {c.questions === 1 ? 'question' : 'questions'}</span>
            </Link>))}
        </div>
      </section>

      {/* Two columns on large screens: activity and lists on the left, a sidebar on the right. */}
      <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className="grid min-w-0 grid-cols-1 content-start gap-8">
          {/* Activity chart for the last 7 days. */}
          <section className="card p-5">
            {/* Chart title with the animated total, and the colour legend. */}
            <div className="flex flex-wrap items-end justify-between gap-3">
              <div><p className="text-sm text-muted">Campus activity, last 7 days</p><p className="mt-1 text-2xl font-medium text-heading"><CountUp value={total} /> <span className="text-sm font-normal text-muted">uploads and posts</span></p></div>
              <div className="flex gap-4 text-xs text-muted"><span className="flex items-center gap-2"><span className="size-2 rounded-full bg-accent-fill" />Uploads</span><span className="flex items-center gap-2"><span className="size-2 rounded-full bg-line-strong" />Posts</span></div>
            </div>
            {/* Seven columns, one per day. */}
            <div className="mt-6 grid h-36 grid-cols-7 items-end gap-3">
              {week.map((w, i) => (
                <div key={i} className="group flex h-full flex-col items-center justify-end gap-2">
                  <div className="relative flex w-full max-w-10 flex-1 flex-col justify-end overflow-hidden rounded-sm bg-subtle">
                    {/* The bar: its height is that day's total as a percentage of the busiest day. */}
                    {/* animationDelay makes the bars grow one after another (50 ms apart). */}
                    {/* Inside, flexGrow splits the bar between posts (grey) and uploads (accent) in proportion. */}
                    <span className="bar flex w-full flex-col justify-end" style={{ height: `${((w.up + w.posts) / peak) * 100}%`, animationDelay: `${i * 50}ms` }} aria-hidden>
                      <span className="block w-full bg-line-strong" style={{ flexGrow: w.posts }} />
                      <span className="block w-full bg-accent-fill" style={{ flexGrow: w.up }} />
                    </span>
                    {/* The day's number, only visible when hovering the column. */}
                    <span className="num pointer-events-none absolute inset-x-0 top-1 text-center text-xs font-semibold text-ink opacity-0 transition-opacity group-hover:opacity-100">{w.up + w.posts}</span>
                  </div>
                  {/* Day label. The last column (i === 6) is today, so it says "Today" in bold. */}
                  <span className={cn('text-xs', i === 6 ? 'font-semibold text-ink' : 'text-faint')}>{i === 6 ? 'Today' : w.label}</span>
                </div>
              ))}
            </div>
          </section>
          {/* Three short lists: the 5 newest files, 3 unanswered questions, and the 3 top Campus Voice posts. */}
          <section><Head title="Latest in the library" to="/resources" count={res.data?.length} icon={FileText} />{res.isLoading ? <Skeleton rows={4} /> : <div className="rows">{res.data?.slice(0, 5).map((r) => <ResourceCard key={r.id} r={r} />)}</div>}</section>
          <section><Head title="Waiting for an answer" to="/qa?open=1" count={open.length} icon={HelpCircle} hue="violet" />{qa.isLoading ? <Skeleton rows={2} /> : <div className="rows">{open.slice(0, 3).map((t) => <ThreadCard key={t.id} t={t} />)}</div>}</section>
          <section><Head title="Most discussed on Campus Voice" to="/voice?sort=top" icon={Megaphone} hue="orange" />{voice.isLoading ? <Skeleton rows={2} /> : <div className="rows">{voice.data?.slice(0, 3).map((t) => <ThreadCard key={t.id} t={t} />)}</div>}</section>
        </div>
        <aside className="grid min-w-0 grid-cols-1 content-start gap-8">
          {/* Announcements: the 3 newest, with a pin icon on pinned ones. The empty state links to the publish form. */}
          <section><Head title="Announcements" to="/events" count={news.data?.length} icon={Newspaper} hue="rose" />
            <div className="card p-2">{news.isLoading ? <Skeleton rows={2} className="h-12" /> : !news.data?.length
              ? <p className="px-3 py-3 text-sm text-muted">No announcements right now. <Link to="/events?new=announcement" className="font-medium text-accent hover:underline">Post one</Link></p>
              : <ol>{news.data.slice(0, 3).map((a) => (
                <li key={a.id}><Link to="/events" className="block rounded-sm px-3 py-2 transition-colors hover:bg-hover">
                  <span className="flex items-center gap-1.5 text-sm font-medium">{a.pinned && <Pin size={12} className="hue-rose shrink-0 text-hue" aria-label="Pinned" />}<span className="truncate">{a.title}</span></span>
                  <span className="mt-0.5 flex min-w-0 gap-x-3 text-xs text-muted">{a.courseCode && <span className="mono shrink-0">{a.courseCode}</span>}<span className="min-w-0 truncate">{a.author.name}</span><span className="shrink-0 text-faint">{timeAgo(a.createdAt)}</span></span>
                </Link></li>))}</ol>}
            </div>
          </section>
          {/* Small month calendar with event dots, then the next 3 events that have not started yet. */}
          <section className="card p-5">
            <div className="mb-3 flex items-center justify-between"><h2 className="text-sm font-semibold">{now.toLocaleDateString(undefined, { month: 'long', year: 'numeric' })}</h2><Link to="/events" className="text-xs font-medium text-accent hover:underline">Open calendar</Link></div>
            <Calendar days={evDays} />
            <ol className="mt-4 grid grid-cols-1 gap-1 border-t border-line pt-3">{events.data?.filter((e) => e.startsAt >= Date.now()).slice(0, 3).map((e) => (
              <li key={e.id} className="flex items-center gap-3 rounded-sm px-2 py-2 transition-colors hover:bg-hover">
                {/* Day number tile: red for deadlines, accent for events, grey for clubs. */}
                <span className={cn('grid size-9 shrink-0 place-content-center rounded-sm text-center', e.kind === 'deadline' ? 'bg-danger-soft text-danger' : e.kind === 'event' ? 'bg-accent-soft text-accent' : 'bg-subtle text-muted')}><span className="num text-sm font-semibold">{new Date(e.startsAt).getDate()}</span></span>
                <span className="min-w-0"><span className="block truncate text-sm font-medium">{e.title}</span><span className="text-xs text-muted">{new Date(e.startsAt).toLocaleDateString(undefined, { weekday: 'short' })}, {formatTime(e.startsAt)}</span></span>
              </li>))}</ol>
          </section>
          {/* Top 6 of this week's leaderboard. The student's own row is highlighted (r.isMe from the server). */}
          <section><Head title="Leaders this week" to="/leaderboard" icon={Trophy} hue="gold" />
            <div className="card p-2">
              <ol>{board.data?.slice(0, 6).map((r) => (
                <li key={r.user.id}><Link to={`/u/${r.user.id}`} className={cn('flex items-center gap-3 rounded-sm px-3 py-2 transition-colors hover:bg-hover', r.isMe && 'bg-accent-soft')}>
                  {/* Rank number, with a filled circle for the top 3, then avatar, name and XP. */}
                  <span className={cn('num grid size-6 place-items-center rounded-full text-xs font-semibold', r.rank <= 3 ? 'bg-subtle text-ink' : 'text-faint')}>{r.rank}</span>
                  <Avatar user={r.user} size={28} /><span className="min-w-0 flex-1 truncate text-sm font-medium">{r.user.name}</span><span className="num text-xs font-medium text-muted">{r.xp}</span></Link></li>))}</ol>
            </div>
          </section>
        </aside>
      </div>
    </div>
  )
}

/** The XP moment on the home hero: a progress ring for the current level, with rank and uploads beside it. */
function LevelPanel({ xp, rank, uploads }: { xp: number; rank: number; uploads: number }) {
  // levelOf (lib/utils.ts) turns XP into a level, the XP needed for the next level (hi) and the progress from 0 to 1.
  const { level, hi, progress } = levelOf(xp)
  // Ring radius r and its circumference c (2 * pi * r). The SVG stroke is drawn with a dash as long as c.
  const r = 52, c = 2 * Math.PI * r
  return (
    <div className="flex items-center gap-6 rounded-2xl border border-white/10 bg-white/[.04] p-4 pr-6">
      {/* The ring, with the level number in its centre. */}
      <div className="relative size-32 shrink-0">
        {/* -rotate-90 makes the ring start at the top instead of the right. aria-hidden: it is decoration, the numbers are text. */}
        <svg viewBox="0 0 120 120" className="size-full -rotate-90" aria-hidden>
          {/* Faint full circle: the track. */}
          <circle cx="60" cy="60" r={r} fill="none" stroke="rgb(255 255 255 / .12)" strokeWidth="8" />
          {/* Progress arc. strokeDashoffset hides the part of the circle not reached yet: 0 shows all, c shows none. */}
          {/* Math.max(0.03, ...) always shows a small piece, so a brand new level still looks started. */}
          <circle cx="60" cy="60" r={r} fill="none" stroke="#3fb0d0" strokeWidth="8" strokeLinecap="round" strokeDasharray={c} strokeDashoffset={c * (1 - Math.max(0.03, progress))} className="transition-[stroke-dashoffset] duration-500 ease-out" />
        </svg>
        <div className="absolute inset-0 grid place-content-center text-center">
          <span className="text-xs text-white/60">Level</span>
          <span className="display num text-[40px] leading-10 text-white">{level}</span>
        </div>
      </div>
      {/* Three facts as a description list: XP out of the next level's XP, campus rank, and uploads. */}
      <dl className="grid gap-3">
        <div><dt className="text-xs text-white/60">XP</dt><dd className="num text-lg font-medium text-white"><CountUp value={xp} /><span className="text-sm font-normal text-white/50"> / {hi}</span></dd></div>
        {/* Rank 0 means the student has no XP yet, so we write "Not yet" instead of "#0". */}
        <div><dt className="text-xs text-white/60">Campus rank</dt><dd className="num text-lg font-medium text-white">{rank ? `#${rank}` : 'Not yet'}</dd></div>
        <div><dt className="text-xs text-white/60">Your uploads</dt><dd className="num text-lg font-medium text-white">{uploads}</dd></div>
      </dl>
    </div>
  )
}
