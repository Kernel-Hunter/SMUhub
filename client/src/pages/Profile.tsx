/**
 * Profile page: the public profile of one student.
 *
 * URL: /u/:id, where :id is the user's id (links from the leaderboard, cards and avatars point here).
 *
 * What the student can do: see a person's name, major, year, join date, bio, XP, rank, uploads and
 * accepted answers, and browse their uploaded files and public posts. On their own profile they also
 * get an "Edit profile" button that opens /settings.
 * Anonymous posts and answers are never listed or counted here, so a profile cannot reveal who wrote them.
 *
 * API calls (client/src/api/client.ts):
 * - api.users.profile(id) -> GET /api/users/:id (server/src/routes/users.ts),
 *   which answers { user, resources, threads, acceptedAnswers }
 */
import { Link, useParams } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { CheckCircle2, EyeOff, FileUp, MessageSquareQuote, Pencil, Trophy, Zap } from 'lucide-react'
import { api } from '@/api/client'
import { useAuth } from '@/auth/AuthContext'
import { ResourceCard, ThreadCard } from '@/components/Cards'
import { AlumniBadge, Avatar, CountUp, ErrorBox, Skeleton } from '@/components/ui'
import { cn } from '@/lib/utils'

/** The /u/:id page. */
export default function Profile() {
  // The id from the URL. Defaults to '' so the type is always a string.
  const { id = '' } = useParams()
  // The signed-in student, to know whether this profile is their own.
  const { me } = useAuth()
  // The profile data. The key includes the id, so each profile is cached on its own and opening
  // another profile fetches that one.
  const { data, error, isLoading } = useQuery({ queryKey: ['profile', id], queryFn: () => api.users.profile(id) })
  // Grey placeholder while loading; error box if the request failed (for example an unknown id gives 404).
  if (isLoading) return <Skeleton rows={3} />
  if (error || !data) return <ErrorBox error={error} />
  // u is the person shown. self is true when it is the signed-in student, which shows the owner-only Edit button.
  // This is only for display: the Settings page edits the signed-in account, so nobody can edit someone else.
  const { user: u } = data; const self = u.id === 'me' || u.id === me?.id
  // The four stat cards: [label, value, icon, extra classes]. XP counts up with an animation.
  // A rank of 0 means no XP yet, shown as "-".
  const stats: [string, React.ReactNode, typeof Zap, string][] = [
    ['XP', <CountUp value={u.xp} />, Zap, ''],
    ['Rank', u.rank ? `#${u.rank}` : '-', Trophy, ''],
    ['Uploads', data.resources.length, FileUp, ''],
    ['Accepted', data.acceptedAnswers, CheckCircle2, ''],
  ]
  return (
    <div className="rise">
      {/* Header card: avatar, name with the alumni badge, details, the Edit button and the bio. */}
      <section className="card mb-6 overflow-hidden">
        <div className="flex flex-wrap items-center gap-5 p-6">
          <Avatar user={u} size={72} />
          <div className="min-w-0 flex-1">
            <h1 className="text-2xl font-medium">{u.name}<AlumniBadge user={u} /></h1>
            {/* Major (only if set), year, and the month and year they joined. */}
            <p className="text-sm text-muted">{u.major && `${u.major}, `}year {u.year}, joined {new Date(u.joinedAt).toLocaleDateString(undefined, { month: 'short', year: 'numeric' })}</p>
          </div>
          {/* Owner-only button: shown only on the student's own profile. */}
          {self && <Link to="/settings" className="btn btn-secondary"><Pencil size={14} />Edit profile</Link>}
          {/* Bio, on its own full-width line, only when the person wrote one. */}
          {u.bio && <div className="basis-full"><p className="max-w-2xl text-sm leading-relaxed">{u.bio}</p></div>}
        </div>
      </section>

      {/* Stat cards: 2 per row on phones, 4 on large screens. */}
      <div className="mb-8 grid grid-cols-2 gap-3 stagger lg:grid-cols-4">
        {stats.map(([l, v, Icon, tone]) => (
          <div key={l} className={cn(tone, 'card p-4')}>
            <Icon size={16} className="text-faint" aria-hidden />
            <p className="num mt-3 text-2xl font-medium text-heading">{v}</p>
            <p className="mt-1 text-xs text-muted">{l}</p>
          </div>
        ))}
      </div>

      {/* Two lists side by side on wide screens: uploads and public posts. */}
      <div className="grid gap-8 xl:grid-cols-2">
        {/* Uploads: one ResourceCard per file, or a short empty message. */}
        <section className="min-w-0">
          <h2 className="mb-3 flex items-center gap-3 text-base font-medium"><span className="grid size-7 place-items-center rounded-sm bg-subtle text-muted"><FileUp size={15} /></span>Uploads<span className="num text-xs font-normal text-muted">{data.resources.length}</span></h2>
          <div className="rows">{data.resources.length ? data.resources.map((r) => <ResourceCard key={r.id} r={r} />) : <p className="px-4 py-8 text-center text-sm text-muted">No uploads yet.</p>}</div>
        </section>
        {/* Public posts: one ThreadCard per question or voice post, or a short empty message. */}
        <section className="min-w-0">
          <h2 className="mb-3 flex items-center gap-3 text-base font-medium"><span className="grid size-7 place-items-center rounded-sm bg-subtle text-muted"><MessageSquareQuote size={15} /></span>Public posts<span className="num text-xs font-normal text-muted">{data.threads.length}</span></h2>
          <div className="rows">{data.threads.length ? data.threads.map((t) => <ThreadCard key={t.id} t={t} />) : <p className="px-4 py-8 text-center text-sm text-muted">No public posts yet.</p>}</div>
        </section>
      </div>
      {/* Privacy note. The server leaves anonymous posts out of the profile response. */}
      <p className="mt-8 flex items-center gap-2 text-xs text-faint"><EyeOff size={13} />Anonymous posts never appear on profiles.</p>
    </div>
  )
}
