/**
 * Profile page: the public profile of one student.
 *
 * URL: /u/:id, where :id is the user's id. Links from the leaderboard, cards and avatars point here.
 *
 * What the student can do here: see a person's name, major, year, join date, bio, XP, rank, uploads and
 * accepted answers, and browse their uploaded files and public posts. On their own profile they also
 * get an "Edit profile" button that opens /settings.
 * Anonymous posts and answers are never listed or counted here, so a profile cannot reveal who wrote them.
 *
 * API call (client/src/api/client.ts):
 * - api.users.profile(id) -> GET /api/users/:id (server/src/routes/users.ts),
 *   which answers { user, resources, threads, acceptedAnswers }.
 */
// Router tools: Link (page link without reload) and useParams (read :id from the URL).
import { Link, useParams } from 'react-router-dom'
// useQuery: loads data from the server and keeps it in React Query's cache (a shared store of answers).
import { useQuery } from '@tanstack/react-query'
// Icons for the stat cards, section titles, Edit button and privacy note.
import { CheckCircle2, EyeOff, FileUp, MessageSquareQuote, Pencil, Trophy, Zap } from 'lucide-react'
// The API object, and useAuth for the signed-in student.
import { api } from '@/api/client'
import { useAuth } from '@/auth/AuthContext'
// Shared UI pieces: file and thread rows, alumni badge, avatar, animated number, error box, grey loading placeholder.
import { ResourceCard, ThreadCard } from '@/components/Cards'
import { AlumniBadge, Avatar, CountUp, ErrorBox, Skeleton } from '@/components/ui'
// cn() joins class names.
import { cn } from '@/lib/utils'

/** The /u/:id page. */
export default function Profile() {
  // useParams is a hook (a function starting with "use" that plugs into React). It reads the :id part of the URL.
  // = '' gives a default, so id is always a string.
  const { id = '' } = useParams()
  // The signed-in student, to know whether this profile is their own.
  const { me } = useAuth()
  // Load the profile. The query key ['profile', id] is the name of this data in the cache. It includes the id,
  // so each profile is cached on its own, and opening another profile fetches that one.
  // data: the answer, error: what went wrong, isLoading: true until the first answer arrives.
  const { data, error, isLoading } = useQuery({ queryKey: ['profile', id], queryFn: () => api.users.profile(id) })
  // Grey placeholder while loading.
  if (isLoading) return <Skeleton rows={3} />
  // Error box if the request failed (for example an unknown id gives 404).
  if (error || !data) return <ErrorBox error={error} />
  // u is the person shown. self is true when it is the signed-in student, which shows the owner-only Edit button.
  // This is only for display: the Settings page edits the signed-in account, so nobody can edit someone else.
  const { user: u } = data; const self = u.id === 'me' || u.id === me?.id
  // The four stat cards, each [label, value, icon, extra classes]. XP counts up with an animation (CountUp).
  // A rank of 0 means no XP yet, shown as "-". Uploads is the length of the uploads list.
  const stats: [string, React.ReactNode, typeof Zap, string][] = [
    ['XP', <CountUp value={u.xp} />, Zap, ''],
    ['Rank', u.rank ? `#${u.rank}` : '-', Trophy, ''],
    ['Uploads', data.resources.length, FileUp, ''],
    ['Accepted', data.acceptedAnswers, CheckCircle2, ''],
  ]
  // The page. "rise" is a short entry animation.
  return (
    <div className="rise">
      {/* Header card: avatar, name with the alumni badge, details, the Edit button and the bio. */}
      <section className="card mb-6 overflow-hidden">
        <div className="flex flex-wrap items-center gap-5 p-6">
          <Avatar user={u} size={72} />
          <div className="min-w-0 flex-1">
            {/* Name. AlumniBadge shows a small badge only when the user is an alumnus. */}
            <h1 className="text-2xl font-medium">{u.name}<AlumniBadge user={u} /></h1>
            {/* "Major, year N, joined Mon YYYY". The major part is shown only if set (&& gives nothing when empty). */}
            <p className="text-sm text-muted">{u.major && `${u.major}, `}year {u.year}, joined {new Date(u.joinedAt).toLocaleDateString(undefined, { month: 'short', year: 'numeric' })}</p>
          </div>
          {/* Owner-only button: shown only on the student's own profile. Opens /settings. */}
          {self && <Link to="/settings" className="btn btn-secondary"><Pencil size={14} />Edit profile</Link>}
          {/* Bio, on its own full-width line (basis-full), only when the person wrote one. */}
          {u.bio && <div className="basis-full"><p className="max-w-2xl text-sm leading-relaxed">{u.bio}</p></div>}
        </div>
      </section>

      {/* Stat cards: 2 per row on phones, 4 on large screens. "stagger" makes them appear one after another. */}
      <div className="mb-8 grid grid-cols-2 gap-3 stagger lg:grid-cols-4">
        {/* One card per entry in stats: icon, value, then label. key={l} lets React tell the cards apart. */}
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
        {/* Uploads list. */}
        <section className="min-w-0">
          {/* Section title: icon tile, "Uploads", and the number of files. */}
          <h2 className="mb-3 flex items-center gap-3 text-base font-medium"><span className="grid size-7 place-items-center rounded-sm bg-subtle text-muted"><FileUp size={15} /></span>Uploads<span className="num text-xs font-normal text-muted">{data.resources.length}</span></h2>
          {/* One ResourceCard per file, or "No uploads yet." when the list is empty. */}
          <div className="rows">{data.resources.length ? data.resources.map((r) => <ResourceCard key={r.id} r={r} />) : <p className="px-4 py-8 text-center text-sm text-muted">No uploads yet.</p>}</div>
        </section>
        {/* Public posts list. */}
        <section className="min-w-0">
          {/* Section title: icon tile, "Public posts", and the number of posts. */}
          <h2 className="mb-3 flex items-center gap-3 text-base font-medium"><span className="grid size-7 place-items-center rounded-sm bg-subtle text-muted"><MessageSquareQuote size={15} /></span>Public posts<span className="num text-xs font-normal text-muted">{data.threads.length}</span></h2>
          {/* One ThreadCard per question or voice post, or "No public posts yet." when the list is empty. */}
          <div className="rows">{data.threads.length ? data.threads.map((t) => <ThreadCard key={t.id} t={t} />) : <p className="px-4 py-8 text-center text-sm text-muted">No public posts yet.</p>}</div>
        </section>
      </div>
      {/* Privacy note. The server leaves anonymous posts out of the profile response. */}
      <p className="mt-8 flex items-center gap-2 text-xs text-faint"><EyeOff size={13} />Anonymous posts never appear on profiles.</p>
    </div>
  )
}
