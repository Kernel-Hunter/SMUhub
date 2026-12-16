/**
 * Home page: the dashboard a student sees right after signing in.
 *
 * URL: /
 *
 * What the student can do here:
 * - see today's date, their level, XP, campus rank and number of uploads;
 * - jump to the main actions (share a file, ask a question, speak up, borrow something);
 * - open their courses, and see a 7-day campus activity chart;
 * - see the latest files, questions waiting for an answer, top Campus Voice posts, announcements,
 *   this month's calendar with the next events, and this week's leaders.
 * Alumni do not see the "Speak up" and "Borrow something" shortcuts (blockedFor in lib/utils.ts).
 *
 * API calls (client/src/api/client.ts), all read-only:
 * - api.resources.list({ sort: 'new' })        -> GET /api/resources            (server/src/routes/resources.ts)
 *   ('new' is the server default, so no ?sort is added to the URL)
 * - api.threads.list('question')               -> GET /api/questions            (server/src/routes/questions.ts)
 * - api.threads.list('voice', { sort: 'top' }) -> GET /api/voice?sort=top       (server/src/routes/voice.ts)
 * - api.events.list()                          -> GET /api/events               (server/src/routes/events.ts)
 * - api.announcements.list()                   -> GET /api/announcements        (server/src/routes/announcements.ts)
 * - api.courses.list()                         -> GET /api/courses              (server/src/routes/courses.ts)
 * - api.leaderboard.get('week')                -> GET /api/leaderboard?period=week (server/src/routes/leaderboard.ts)
 * The student's XP, rank, uploads, role and courses come from useAuth (GET /api/me, server/src/routes/me.ts).
 */
// Link: a link that changes page without a full reload.
import { Link } from 'react-router-dom'
// useQuery: loads data from the server and keeps it in React Query's cache (a shared store of answers).
import { useQuery } from '@tanstack/react-query'
// Icons. LucideIcon is the type of an icon component.
import { ArrowUpRight, FileText, Handshake, HelpCircle, Megaphone, Newspaper, Pin, Trophy, Upload, type LucideIcon } from 'lucide-react'
// The API object with one function per server call.
import { api } from '@/api/client'
// useAuth gives the signed-in student (me).
import { useAuth } from '@/auth/AuthContext'
// Shared UI pieces: file and thread rows, avatar, animated number, grey loading placeholder,
// the small month calendar, and the wavy background of the hero.
import { ResourceCard, ThreadCard } from '@/components/Cards'
import { Avatar, CountUp, Skeleton } from '@/components/ui'
import Calendar from '@/components/Calendar'
import Flow from '@/components/Flow'
// Helpers: alumni access rule, class name joiner, department colours, time formats, and XP to level.
import { blockedFor, cn, deptOf, deptTag, formatTime, levelOf, timeAgo } from '@/lib/utils'

/** One day in milliseconds (24 * 60 * 60 * 1000), used for the "last 7 days" calculations. */
const DAY = 86400000

/**
 * Section title with an optional icon, count and a "View all" link.
 * Props (the inputs of a component): title, to (the link target), count, icon, and hue (the colour of the icon tile).
 */
function Head({ title, to, count, icon: Icon, hue = 'blue' }: { title: string; to: string; count?: number; icon?: LucideIcon; hue?: string }) {
  // hue-<name> sets the colour of the icon tile for this section. cn() joins class names.
  return (
    <div className={cn(`hue-${hue}`, 'mb-3 flex items-center justify-between')}>
      {/* Title with its icon tile and count badge. Each is shown only when it was given. */}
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
  // useAuth is a hook (a function starting with "use" that plugs into React). It gives the signed-in student:
  // XP, rank, uploads, role and followed courses.
  const { me } = useAuth()
  // Seven independent queries. useQuery loads data once and caches it under its query key (the name in queryKey).
  // React Query runs them in parallel, and each section shows as soon as its own data arrives.
  // Data younger than 15 seconds is reused without a new request (staleTime in main.tsx).
  // Several keys are shared with other pages, so data already loaded there is reused here:
  // ['threads', 'question', 'all'] with the Q&A page, ['events'] with Events, ['announcements', ''] with the
  // announcement feed, ['courses'] with Courses, ['leaderboard', 'week'] with Leaderboard.
  // When another page invalidates (marks as out of date) ['threads'], ['events'] etc. after a change, Home
  // refreshes too.
  const res = useQuery({ queryKey: ['resources', 'home'], queryFn: () => api.resources.list({ sort: 'new' }) })
  const qa = useQuery({ queryKey: ['threads', 'question', 'all'], queryFn: () => api.threads.list('question') })
  const voice = useQuery({ queryKey: ['threads', 'voice', 'top'], queryFn: () => api.threads.list('voice', { sort: 'top' }) })
  const events = useQuery({ queryKey: ['events'], queryFn: api.events.list })
  const news = useQuery({ queryKey: ['announcements', ''], queryFn: () => api.announcements.list() })
  const courses = useQuery({ queryKey: ['courses'], queryFn: api.courses.list })
  const board = useQuery({ queryKey: ['leaderboard', 'week'], queryFn: () => api.leaderboard.get('week') })
  // me can be null for a moment while the session loads; draw nothing then.
  // This early return comes after every hook, because React needs the hooks called in the same order on every render.
  if (!me) return null
  // Number of files uploaded in the student's own courses during the last 7 days, for the hero sentence.
  // ?? [] uses an empty list while the files are still loading.
  const fresh = (res.data ?? []).filter((r) => me.courses.includes(r.courseCode) && Date.now() - r.createdAt < 7 * DAY).length
  // Questions that have no accepted answer yet.
  const open = (qa.data ?? []).filter((t) => !t.solved)

  // Campus activity chart: uploads and posts per day over the last 7 days.
  // start is today at midnight, so each day below covers a full calendar day.
  const start = new Date(); start.setHours(0, 0, 0, 0)
  // Build 7 entries, oldest first (i = 0 is six days ago, i = 6 is today).
  const week = Array.from({ length: 7 }, (_, i) => {
    // d0: midnight at the start of that day.
    const d0 = start.getTime() - (6 - i) * DAY
    // inDay(t) is true when the time t falls inside that day.
    const inDay = (t: number) => t >= d0 && t < d0 + DAY
    // For each day: label (short weekday name, for example "Mon"), up (files uploaded that day),
    // posts (questions plus voice posts created that day; the two lists are joined with ... first).
    return { label: new Date(d0).toLocaleDateString(undefined, { weekday: 'short' }), up: (res.data ?? []).filter((r) => inDay(r.createdAt)).length, posts: [...(qa.data ?? []), ...(voice.data ?? [])].filter((t) => inDay(t.createdAt)).length }
  })
  // The busiest day, used to scale the bars (the tallest bar is 100%). At least 1 so we never divide by zero.
  const peak = Math.max(1, ...week.map((w) => w.up + w.posts))
  // Total uploads and posts over the 7 days, shown above the chart. reduce() adds the days up, starting from 0.
  const total = week.reduce((s, w) => s + w.up + w.posts, 0)

  // Four course cards: the student's own courses first, then the courses with the most files.
  // slice() copies the array first, because sort() would change the cached query data in place.
  // Number(true) is 1 and Number(false) is 0, so the first part sorts followed courses before the others.
  // When both are followed or both are not, || falls back to "more files first". slice(0, 4) keeps four.
  const mine = (courses.data ?? []).slice().sort((a, b) => Number(me.courses.includes(b.code)) - Number(me.courses.includes(a.code)) || b.resources - a.resources).slice(0, 4)
  // Map from day of this month to the kind of event, for the dots on the small calendar.
  const evDays = new Map<number, string>()
  const now = new Date()
  // For each event in the current month and year, store its kind under its day number.
  // When a day has several events, the last one wins. ?. skips this while the events are still loading.
  events.data?.forEach((e) => { const d = new Date(e.startsAt); if (d.getMonth() === now.getMonth() && d.getFullYear() === now.getFullYear()) evDays.set(d.getDate(), e.kind) })

  // The page: hero, shortcut tiles, courses, then two columns.
  return (
    <div className="grid grid-cols-1 gap-8">
      {/* Hero: a dark header with an animated wavy background (Flow), the date, a summary sentence,
          two actions, and the level panel. */}
      <header className="night relative overflow-hidden rounded-2xl px-6 py-8 sm:px-10 sm:py-10">
        <Flow className="text-[#3fb0d0] opacity-60" />
        {/* relative puts this content above the background.
            On large screens: text on the left, level panel on the right. */}
        <div className="relative grid items-center gap-8 lg:grid-cols-[minmax(0,1fr)_auto]">
          <div className="min-w-0 max-w-xl">
            {/* Weekday (for example "Monday"), then the day and month in large type (for example "16 December"),
                both in the browser's language (undefined = the user's locale). */}
            <p className="text-sm font-medium text-[#8fd3e8]">{new Date().toLocaleDateString(undefined, { weekday: 'long' })}</p>
            <h1 className="mt-2 text-[40px] leading-[44px] sm:text-[52px] sm:leading-[56px]">{new Date().toLocaleDateString(undefined, { day: 'numeric', month: 'long' })}</h1>
            {/* Summary sentence in two parts:
                1. if fresh > 0, "N new file(s) landed in your courses this week.",
                   else "Nothing new in your courses this week.";
                2. "N question is / questions are still waiting for an answer." (singular when N is 1). */}
            <p className="mt-4 text-[15px] leading-6 text-white/75">{fresh > 0 ? `${fresh} new ${fresh === 1 ? 'file' : 'files'} landed in your courses this week.` : 'Nothing new in your courses this week.'} {open.length} {open.length === 1 ? 'question is' : 'questions are'} still waiting for an answer.</p>
            {/* Two main actions: "Share a file" opens the upload form; "Answer a question" opens /qa?open=1,
                the Q&A list filtered to unanswered questions. aria-hidden hides the icons from screen readers. */}
            <div className="mt-6 flex flex-wrap gap-2">
              <Link to="/resources/new" className="btn h-9 bg-[#3fb0d0] text-[#06222c] hover:bg-[#5cc0dc]"><Upload size={16} aria-hidden />Share a file</Link>
              <Link to="/qa?open=1" className="btn h-9 border-white/20 bg-white/10 text-white hover:bg-white/15"><HelpCircle size={16} aria-hidden />Answer a question</Link>
            </div>
          </div>
          {/* Level ring with XP, rank and uploads (LevelPanel, at the bottom of this file). */}
          <LevelPanel xp={me.xp} rank={me.rank} uploads={me.uploads} />
        </div>
      </header>

      {/* Shortcut tiles: 2 per row on phones, 4 on large screens. Alumni get 2 because two of the four tiles are hidden
          for them. "stagger" makes the tiles appear one after another. */}
      <section className={cn('stagger grid grid-cols-2 gap-3', me.role === 'alumni' ? 'lg:grid-cols-2' : 'lg:grid-cols-4')}>
        {/* Each tile is [link, title, subtitle, icon, colour]. "as [...]" tells TypeScript the type of each item.
            filter() drops the tiles blockedFor says alumni cannot use (/voice/new and /rentals),
            so we never show a button that would only lead to a refusal.
            map() turns each remaining tile into a Link card. key={to} lets React tell the tiles apart. */}
        {([
          ['/resources/new', 'Share a file', 'Notes, past exams, slides', Upload, 'blue'],
          ['/qa/new', 'Ask a question', `${open.length} waiting for answers`, HelpCircle, 'violet'],
          ['/voice/new', 'Speak up', 'Name or no name, your call', Megaphone, 'orange'],
          ['/rentals', 'Borrow something', 'Calculators, lab gear, books', Handshake, 'green'],
        ] as [string, string, string, LucideIcon, string][]).filter(([to]) => !blockedFor(me.role, to)).map(([to, t, sub, Icon, hue]) => (
          <Link key={to} to={to} className={cn(`hue-${hue}`, 'card card-hover group flex items-start gap-3 p-4')}>
            {/* Icon tile, title and subtitle, and an arrow that darkens when the card is hovered (hidden on phones). */}
            <span className="tile size-9" aria-hidden><Icon size={16} /></span>
            <span className="min-w-0 flex-1">
              <span className="block text-sm font-medium text-ink">{t}</span>
              <span className="mt-1 block text-xs text-muted">{sub}</span>
            </span>
            <ArrowUpRight size={16} className="hidden shrink-0 text-faint transition-colors group-hover:text-ink sm:block" aria-hidden />
          </Link>
        ))}
      </section>

      {/* "Your courses": up to four course cards (see mine above). */}
      <section>
        <Head title="Your courses" to="/courses" />
        <div className="stagger grid grid-cols-2 gap-3 lg:grid-cols-4">
          {/* Nothing is drawn while the courses load (an empty list). Each card links to /courses/<code>.
              The inset box shadow draws a 3px line at the top of the card in the department colour (deptOf). */}
          {(courses.isLoading ? [] : mine).map((c) => (
            <Link key={c.code} to={`/courses/${c.code}`} className="card card-hover group overflow-hidden p-4" style={{ boxShadow: `inset 0 3px 0 ${deptOf(c.dept).dot}, var(--shadow-card)` }}>
              {/* Course code tag in the department colour (deptTag), and an arrow pushed to the right (ml-auto). */}
              <span className="flex items-center gap-2">
                <span className="mono rounded-[5px] px-1.5 py-0.5 text-xs font-semibold" style={deptTag(deptOf(c.dept).dot)}>{c.code}</span>
                <ArrowUpRight size={14} className="ml-auto text-faint transition-colors group-hover:text-ink" aria-hidden />
              </span>
              {/* Course name (cut with "..." if too long), and its file and question counts, singular when 1. */}
              <span className="mt-2 block truncate text-sm font-medium text-ink">{c.name}</span>
              <span className="mt-1 block text-xs text-muted">{c.resources} {c.resources === 1 ? 'file' : 'files'} · {c.questions} {c.questions === 1 ? 'question' : 'questions'}</span>
            </Link>))}
        </div>
      </section>

      {/* Two columns on large screens: activity and lists on the left, a 320px sidebar on the right. */}
      <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className="grid min-w-0 grid-cols-1 content-start gap-8">
          {/* Activity chart for the last 7 days. */}
          <section className="card p-5">
            {/* Top row: the chart title with the total (CountUp animates the number), and the colour legend
                (accent dot = uploads, grey dot = posts). */}
            <div className="flex flex-wrap items-end justify-between gap-3">
              <div><p className="text-sm text-muted">Campus activity, last 7 days</p><p className="mt-1 text-2xl font-medium text-heading"><CountUp value={total} /> <span className="text-sm font-normal text-muted">uploads and posts</span></p></div>
              <div className="flex gap-4 text-xs text-muted"><span className="flex items-center gap-2"><span className="size-2 rounded-full bg-accent-fill" />Uploads</span><span className="flex items-center gap-2"><span className="size-2 rounded-full bg-line-strong" />Posts</span></div>
            </div>
            {/* Seven columns, one per day (week above). The index i is the key because the days never move. */}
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
                    {/* The day's number, only visible when hovering the column (opacity goes from 0 to 100). */}
                    <span className="num pointer-events-none absolute inset-x-0 top-1 text-center text-xs font-semibold text-ink opacity-0 transition-opacity group-hover:opacity-100">{w.up + w.posts}</span>
                  </div>
                  {/* Day label. The last column (i === 6) is today, so it says "Today" in bold. */}
                  <span className={cn('text-xs', i === 6 ? 'font-semibold text-ink' : 'text-faint')}>{i === 6 ? 'Today' : w.label}</span>
                </div>
              ))}
            </div>
          </section>
          {/* Three short lists. Each one is a section with its Head, then a grey placeholder (Skeleton) while loading,
              or the rows once the data is there:
              1. the 5 newest files (ResourceCard), with the total file count;
              2. the first 3 unanswered questions (ThreadCard); "View all" goes to /qa?open=1;
              3. the 3 top Campus Voice posts; "View all" goes to /voice?sort=top. */}
          <section><Head title="Latest in the library" to="/resources" count={res.data?.length} icon={FileText} />{res.isLoading ? <Skeleton rows={4} /> : <div className="rows">{res.data?.slice(0, 5).map((r) => <ResourceCard key={r.id} r={r} />)}</div>}</section>
          <section><Head title="Waiting for an answer" to="/qa?open=1" count={open.length} icon={HelpCircle} hue="violet" />{qa.isLoading ? <Skeleton rows={2} /> : <div className="rows">{open.slice(0, 3).map((t) => <ThreadCard key={t.id} t={t} />)}</div>}</section>
          <section><Head title="Most discussed on Campus Voice" to="/voice?sort=top" icon={Megaphone} hue="orange" />{voice.isLoading ? <Skeleton rows={2} /> : <div className="rows">{voice.data?.slice(0, 3).map((t) => <ThreadCard key={t.id} t={t} />)}</div>}</section>
        </div>
        <aside className="grid min-w-0 grid-cols-1 content-start gap-8">
          {/* Announcements section. "View all" goes to /events. */}
          <section><Head title="Announcements" to="/events" count={news.data?.length} icon={Newspaper} hue="rose" />
            {/* Three possible contents:
                - while loading: a grey placeholder;
                - no announcements: a short message with a "Post one" link to /events?new=announcement
                  (the publish form);
                - otherwise: the 3 newest, each a link to /events. Each row shows a pin icon when pinned, the title,
                  then the course code (if any), the author's name and how long ago it was posted. */}
            <div className="card p-2">{news.isLoading ? <Skeleton rows={2} className="h-12" /> : !news.data?.length
              ? <p className="px-3 py-3 text-sm text-muted">No announcements right now. <Link to="/events?new=announcement" className="font-medium text-accent hover:underline">Post one</Link></p>
              : <ol>{news.data.slice(0, 3).map((a) => (
                <li key={a.id}><Link to="/events" className="block rounded-sm px-3 py-2 transition-colors hover:bg-hover">
                  <span className="flex items-center gap-1.5 text-sm font-medium">{a.pinned && <Pin size={12} className="hue-rose shrink-0 text-hue" aria-label="Pinned" />}<span className="truncate">{a.title}</span></span>
                  <span className="mt-0.5 flex min-w-0 gap-x-3 text-xs text-muted">{a.courseCode && <span className="mono shrink-0">{a.courseCode}</span>}<span className="min-w-0 truncate">{a.author.name}</span><span className="shrink-0 text-faint">{timeAgo(a.createdAt)}</span></span>
                </Link></li>))}</ol>}
            </div>
          </section>
          {/* Small calendar card. */}
          <section className="card p-5">
            {/* Header: the month and year (for example "December 2026") and an "Open calendar" link to /events. */}
            <div className="mb-3 flex items-center justify-between"><h2 className="text-sm font-semibold">{now.toLocaleDateString(undefined, { month: 'long', year: 'numeric' })}</h2><Link to="/events" className="text-xs font-medium text-accent hover:underline">Open calendar</Link></div>
            {/* The month grid with a dot on each day that has an event (evDays above). */}
            <Calendar days={evDays} />
            {/* The next 3 events that have not started yet (startsAt is now or later), each with its day number,
                title, short weekday and start time. */}
            <ol className="mt-4 grid grid-cols-1 gap-1 border-t border-line pt-3">{events.data?.filter((e) => e.startsAt >= Date.now()).slice(0, 3).map((e) => (
              <li key={e.id} className="flex items-center gap-3 rounded-sm px-2 py-2 transition-colors hover:bg-hover">
                {/* Day number tile: red for deadlines, accent for events, grey for everything else (clubs). */}
                <span className={cn('grid size-9 shrink-0 place-content-center rounded-sm text-center', e.kind === 'deadline' ? 'bg-danger-soft text-danger' : e.kind === 'event' ? 'bg-accent-soft text-accent' : 'bg-subtle text-muted')}><span className="num text-sm font-semibold">{new Date(e.startsAt).getDate()}</span></span>
                {/* Title, then "Mon, 14:00" style weekday and time. */}
                <span className="min-w-0"><span className="block truncate text-sm font-medium">{e.title}</span><span className="text-xs text-muted">{new Date(e.startsAt).toLocaleDateString(undefined, { weekday: 'short' })}, {formatTime(e.startsAt)}</span></span>
              </li>))}</ol>
          </section>
          {/* Top 6 of this week's leaderboard. Each row links to that student's profile (/u/<id>).
              The student's own row is highlighted (r.isMe comes from the server). */}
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
  // levelOf (lib/utils.ts) turns XP into a level, the XP where the next level starts (hi),
  // and the progress inside the current level, from 0 to 1.
  const { level, hi, progress } = levelOf(xp)
  // Ring radius r and its circumference c (2 * pi * r). The SVG circle line is drawn as one dash as long as c.
  const r = 52, c = 2 * Math.PI * r
  return (
    <div className="flex items-center gap-6 rounded-2xl border border-white/10 bg-white/[.04] p-4 pr-6">
      {/* The ring, with the level number in its centre. */}
      <div className="relative size-32 shrink-0">
        {/* -rotate-90 makes the ring start at the top instead of the right.
            aria-hidden hides it from screen readers: it is decoration, the numbers are text. */}
        <svg viewBox="0 0 120 120" className="size-full -rotate-90" aria-hidden>
          {/* Faint full circle: the track. */}
          <circle cx="60" cy="60" r={r} fill="none" stroke="rgb(255 255 255 / .12)" strokeWidth="8" />
          {/* Progress arc. strokeDashoffset hides the part of the circle not reached yet: 0 shows all, c shows none. */}
          {/* Math.max(0.03, ...) always shows a small piece, so a brand new level still looks started. */}
          {/* The transition class animates the arc over 500 ms when the XP changes. */}
          <circle cx="60" cy="60" r={r} fill="none" stroke="#3fb0d0" strokeWidth="8" strokeLinecap="round" strokeDasharray={c} strokeDashoffset={c * (1 - Math.max(0.03, progress))} className="transition-[stroke-dashoffset] duration-500 ease-out" />
        </svg>
        {/* The "Level" word and number, centred on top of the ring. */}
        <div className="absolute inset-0 grid place-content-center text-center">
          <span className="text-xs text-white/60">Level</span>
          <span className="display num text-[40px] leading-10 text-white">{level}</span>
        </div>
      </div>
      {/* Three facts as a description list (dt = name, dd = value): XP out of the next level's XP, campus rank, uploads. */}
      <dl className="grid gap-3">
        <div><dt className="text-xs text-white/60">XP</dt><dd className="num text-lg font-medium text-white"><CountUp value={xp} /><span className="text-sm font-normal text-white/50"> / {hi}</span></dd></div>
        {/* Rank 0 means the student has no XP yet, so we write "Not yet" instead of "#0". */}
        <div><dt className="text-xs text-white/60">Campus rank</dt><dd className="num text-lg font-medium text-white">{rank ? `#${rank}` : 'Not yet'}</dd></div>
        <div><dt className="text-xs text-white/60">Your uploads</dt><dd className="num text-lg font-medium text-white">{uploads}</dd></div>
      </dl>
    </div>
  )
}
