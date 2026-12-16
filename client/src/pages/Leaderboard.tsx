/**
 * Leaderboard page: who earned the most XP.
 *
 * URL: /leaderboard
 *
 * What the student can do here:
 * - switch between "This week" and "All time";
 * - see the top 3 on a podium and the others as a list, and find their own rank and XP;
 * - open anyone's profile;
 * - read how points are earned and how cheating is blocked.
 *
 * API calls (client/src/api/client.ts):
 * - api.leaderboard.get(period) -> GET /api/leaderboard?period=week|all (server/src/routes/leaderboard.ts):
 *   the top 50 by XP, built from the XP ledger on the server.
 * - api.me.get()                -> GET /api/me (server/src/routes/me.ts): the student's own XP,
 *   used when they are not in the top 50.
 * Point values and limits come from RULES (client/src/api/rules.ts). The server enforces them; this page only explains them.
 */
// React: useState keeps a value between renders.
import { useState } from 'react'
// Link: a link that changes page without a full reload.
import { Link } from 'react-router-dom'
// useQuery: loads data from the server and keeps it in React Query's cache (a shared store of answers).
import { useQuery } from '@tanstack/react-query'
// Icons: crown for first place, shield for the anti-cheating card, trophy for the banner.
import { Crown, ShieldCheck, Trophy } from 'lucide-react'
// The API object, and the point values and limits shared with the server.
import { api } from '@/api/client'
import { RULES } from '@/api/rules'
// Shared UI: the page banner, alumni badge, avatar, animated number, empty state, error box, grey loading placeholder.
import Banner from '@/components/Banner'
import { AlumniBadge, Avatar, CountUp, Empty, ErrorBox, Skeleton } from '@/components/ui'
// cn() joins class names.
import { cn } from '@/lib/utils'

/**
 * Podium styles for places 1, 2 and 3 (index 0 is first place): ring colour around the avatar,
 * colours of the podium block, its height (first place is the tallest) and its label.
 */
const MEDAL = [
  { ring: 'var(--accent)', bar: 'border-accent/40 bg-accent-soft text-accent', h: 'h-28', label: '1st' },
  { ring: 'var(--border-strong)', bar: 'border-line bg-subtle text-ink', h: 'h-20', label: '2nd' },
  { ring: 'var(--border-strong)', bar: 'border-line bg-subtle text-ink', h: 'h-14', label: '3rd' },
]

/** The /leaderboard page. */
export default function Leaderboard() {
  // State (a value React remembers and that redraws the page when it changes): which ranking is shown,
  // this week's XP or all-time XP. Starts on 'week'.
  const [period, setPeriod] = useState<'week' | 'all'>('week')
  // The ranking rows. The query key ['leaderboard', period] is the name of this data in the cache. It includes the
  // period, so each period is cached on its own, and switching back within 15 seconds (staleTime in main.tsx)
  // reuses the saved answer. ['leaderboard', 'week'] is also used by Home.
  const { data, isLoading, error } = useQuery({ queryKey: ['leaderboard', period], queryFn: () => api.leaderboard.get(period) })
  // The signed-in student's own profile (same ['me'] key as AuthContext, so it is usually already cached).
  // Used for "Your week" / "Your total" when they are not in the list.
  const me = useQuery({ queryKey: ['me'], queryFn: api.me.get })
  // Short name for the point values, to keep the next line readable.
  const P = RULES.points
  // The "How points work" list. Each entry is [points, explanation, colour classes]:
  // a verified file, an accepted answer, a "helpful" rating, an upvote on an answer, an upvote on a question or post.
  // Built from RULES so the numbers shown always match the values the server uses.
  const rules: [string, string, string][] = [[`+${P.verified}`, `Your file is verified by ${RULES.verifyThreshold} different students`, 'bg-subtle text-ink'], [`+${P.accepted}`, 'Your answer is accepted by the asker', 'bg-subtle text-ink'], [`+${P.helpful}`, 'Someone who downloaded your file rates it helpful', 'bg-subtle text-ink'], [`+${P.answerUp}`, 'An answer of yours gets an upvote', 'bg-subtle text-ink'], [`+${P.questionUp}`, 'A question or post of yours gets an upvote', 'bg-subtle text-ink']]
  // The student's own row, if they are in the list. The server marks it with isMe.
  const mine = data?.find((r) => r.isMe)
  // Podium order on screen: 2nd, 1st, 3rd, so the winner stands in the middle. A missing place is undefined.
  const podium = data ? [data[1], data[0], data[2]] : []
  return (
    <div>
      {/* Banner (page header) with a trophy icon, title and subtitle, plus:
          - stats: "Your rank" (#N, or "-" when not in the list) and "Your week" or "Your total".
            The XP comes from the student's row; if they are not in the top 50 it falls back to me.data
            (weeklyXp for the week, xp for all time), and to 0 while loading.
          - action: the This week / All time switch. role="tablist" and role="tab" with aria-selected
            tell screen readers it is a set of tabs and which one is active. A click sets period, which loads the other ranking. */}
      <Banner tone="gold" icon={<Trophy size={13} />} label="Leaderboard" title="Top contributors" sub="Points come from classmates rating your files and upvoting your answers. You cannot earn them alone."
        stats={[['Your rank', mine ? `#${mine.rank}` : '-'], [period === 'week' ? 'Your week' : 'Your total', <CountUp value={mine?.xp ?? (period === 'week' ? me.data?.weeklyXp : me.data?.xp) ?? 0} />]]}
        action={<div role="tablist" className="inline-flex rounded-sm border border-line bg-subtle p-1">{(['week', 'all'] as const).map((p) => <button key={p} onClick={() => setPeriod(p)} role="tab" aria-selected={period === p} className={cn('h-7 rounded-sm px-3 text-sm font-medium transition-colors', period === p ? 'bg-surface text-ink ring-1 ring-line' : 'text-muted hover:text-ink')}>{p === 'week' ? 'This week' : 'All time'}</button>)}</div>} />

      {/* Ranking on the left, explanation sidebar (320px) on the right, on large screens. */}
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className="min-w-0">
          {/* Four possible states, checked in order:
              1. still loading: a grey placeholder;
              2. the request failed: an error box;
              3. no rows: an empty message ("No points yet this week" or "No points yet");
              4. otherwise: the podium and the list. <> ... </> groups them without adding an HTML element. */}
          {isLoading ? <Skeleton rows={6} /> : error ? <ErrorBox error={error} /> : !data?.length ? (
            <Empty title={period === 'week' ? 'No points yet this week' : 'No points yet'} hint="Share a file or answer a question: points appear when classmates find it useful." />
          ) : (
            <>
              {/* Podium: three columns, items aligned to the bottom so the blocks look like steps. */}
              <div className="card mb-5 grid grid-cols-3 items-end gap-3 px-4 pt-6 sm:px-8">
                {/* For each podium place: an empty span keeps the column when there are fewer than 3 students.
                    m picks the style by rank. Two students with the same XP share a rank, so the rank can repeat;
                    MEDAL[2] is the fallback when the index is outside the array.
                    Each place is a link to that student's profile (/u/<id>). */}
                {podium.map((r, i) => { if (!r) return <span key={i} />; const m = MEDAL[r.rank - 1] ?? MEDAL[2]; return (
                  <Link to={`/u/${r.user.id}`} key={r.user.id} className="group flex flex-col items-center text-center">
                    {/* A crown above first place only. */}
                    {r.rank === 1 && <Crown size={20} className="mb-1 text-accent" aria-hidden />}
                    {/* Avatar inside a coloured ring (outer span = ring colour, inner span = a thin gap in the card colour).
                        First place gets a bigger avatar (64 instead of 50). */}
                    <span className="rounded-full p-0.5" style={{ background: m.ring }}><span className="block rounded-full bg-surface p-0.5"><Avatar user={r.user} size={r.rank === 1 ? 64 : 50} /></span></span>
                    {/* Name (cut with "..." if too long) with the alumni badge when the user is an alumnus,
                        then their major. */}
                    <span className="mt-2 flex w-full min-w-0 items-center justify-center text-sm font-semibold"><span className="truncate">{r.user.name}</span><AlumniBadge user={r.user} /></span>
                    <span className="text-xs text-muted">{r.user.major}</span>
                    {/* The podium block with the XP and the place label ("1st · XP").
                        Its colours and height come from MEDAL. */}
                    <div className={cn(m.bar, m.h, 'mt-3 grid w-full place-items-center rounded-t-md border border-b-0')}>
                      <span><span className="num display block text-[28px] leading-8 text-heading">{r.xp}</span><span className="text-xs font-medium text-muted">{m.label} · XP</span></span>
                    </div>
                  </Link>) })}
              </div>
              {/* Everyone from 4th place on, as a numbered list. Only drawn when there are more than 3 rows. */}
              {(data?.length ?? 0) > 3 && <ol className="rows stagger">
                {/* slice(3) skips the three podium places. The student's own row gets a light accent background. */}
                {data?.slice(3).map((r) => (
                  <li key={r.user.id} className={cn('flex items-center gap-3 px-4 py-3', r.isMe && 'bg-accent-soft')}>
                    {/* Rank number in a small circle, and the avatar. */}
                    <span className="num grid size-7 place-items-center rounded-full bg-hover text-xs font-semibold text-muted">{r.rank}</span><Avatar user={r.user} size={34} />
                    {/* Link to the profile: name (with " (you)" on the student's own row) and alumni badge,
                        then the major and the number of uploads (singular when 1). */}
                    <Link to={`/u/${r.user.id}`} className="min-w-0 flex-1"><span className="flex min-w-0 items-center text-sm font-medium"><span className="truncate">{r.user.name}{r.isMe && ' (you)'}</span><AlumniBadge user={r.user} /></span><span className="text-xs text-muted">{r.user.major} · {r.uploads} {r.uploads === 1 ? 'upload' : 'uploads'}</span></Link>
                    {/* Small bar: this student's XP as a percentage of the leader's XP (data[0] is first place). */}
                    {/* At least 6% so a small score is still visible; "|| 1" avoids dividing by zero. Hidden on phones. */}
                    <span className="hidden w-28 sm:block"><span className="block h-1.5 overflow-hidden rounded-full bg-hover"><span className="bar-x block h-full rounded-full bg-accent-fill" style={{ width: `${Math.max(6, (r.xp / (data[0]?.xp || 1)) * 100)}%` }} /></span></span>
                    {/* XP number, right-aligned. */}
                    <span className="num w-12 text-right text-sm font-semibold">{r.xp}</span>
                  </li>
                ))}
              </ol>}
            </>
          )}
        </div>
        {/* Sidebar. lg:sticky keeps it in view while the list scrolls. */}
        <aside className="grid h-fit gap-4 lg:sticky lg:top-16">
          {/* "How points work": one row per entry in rules, with the points in a small tag and the explanation. */}
          <div className="card p-5">
            <p className="text-base font-medium">How points work</p>
            <ul className="mt-4 grid gap-3">{rules.map(([p, t, tone]) => <li key={t} className="flex items-center gap-3 text-sm"><span className={cn('num grid h-7 w-11 shrink-0 place-items-center rounded-md text-xs font-semibold', tone)}>{p}</span><span className="text-muted">{t}</span></li>)}</ul>
          </div>
          {/* "Hard to game": the anti-cheating rules the server applies, one bullet each.
              The daily cap (dailyXpCap) and the per-classmate weekly cap (pairWeeklyCap) are read from RULES. */}
          <div className="card p-5 text-xs leading-relaxed text-muted">
            <p className="mb-2 flex items-center gap-2 text-sm font-semibold text-ink"><ShieldCheck size={16} className="text-muted" />Hard to game</p>
            <ul className="grid gap-2">{['Points are given by the server, never by your browser.', 'You cannot vote on your own posts or files.', `At most ${RULES.dailyXpCap} points a day.`, `One classmate can give you points ${RULES.pairWeeklyCap} times a week at most.`, 'Re-uploading the same file is rejected.', 'Deleted content loses its points.'].map((x) => <li key={x} className="flex gap-2"><span className="mt-2 size-1.5 shrink-0 rounded-full bg-faint" />{x}</li>)}</ul>
          </div>
        </aside>
      </div>
    </div>
  )
}
