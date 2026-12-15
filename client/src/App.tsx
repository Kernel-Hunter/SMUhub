/**
 * Root component: decides which screen the visitor sees and maps every URL to a page.
 *
 * Where it fits: main.tsx -> providers -> App (this file) -> Shell -> pages -> api client -> server.
 * - Signed out: only the sign-in pages (login, signup, verify, forgot) exist. Any other URL goes to /login.
 * - Signed in: every page is wrapped in Shell (sidebar, header, search) and loaded on demand.
 * Used only by main.tsx.
 */
// lazy + Suspense split each page into its own JS file, downloaded the first time it is visited.
import { lazy, Suspense, type ReactNode } from 'react'
// react-router pieces: Routes/Route map URLs to components, Navigate redirects, useLocation reads the current URL.
import { Link, Navigate, Route, Routes, useLocation } from 'react-router-dom'
// Who is signed in, and whether we are still checking.
import { useAuth } from '@/auth/AuthContext'
// The frame around every signed-in page (sidebar, top bar, command palette).
import Shell from '@/components/Shell'
// Sign-in pages are imported normally (not lazy): they are the first thing a new visitor needs.
import Login from '@/pages/Login'
import Signup from '@/pages/Signup'
import Verify from '@/pages/Verify'
import Forgot from '@/pages/Forgot'
// Shared UI: Empty shows a message box, Skeleton shows grey loading placeholders.
import { Empty, Skeleton } from '@/components/ui'
// Tells whether a role (alumni) may open a given page.
import { blockedFor } from '@/lib/utils'

// Signed-in pages, each loaded only when first opened. This keeps the first download small and the login page fast.
const Home = lazy(() => import('@/pages/Home'))
const Resources = lazy(() => import('@/pages/Resources'))
const ResourceDetail = lazy(() => import('@/pages/ResourceDetail'))
const Upload = lazy(() => import('@/pages/Upload'))
const Threads = lazy(() => import('@/pages/Threads'))
const ThreadDetail = lazy(() => import('@/pages/ThreadDetail'))
const Compose = lazy(() => import('@/pages/Compose'))
const Events = lazy(() => import('@/pages/Events'))
const Rentals = lazy(() => import('@/pages/Rentals'))
const Leaderboard = lazy(() => import('@/pages/Leaderboard'))
const Profile = lazy(() => import('@/pages/Profile'))
const Settings = lazy(() => import('@/pages/Settings'))
const Courses = lazy(() => import('@/pages/Courses'))
const Course = lazy(() => import('@/pages/Course'))

// Shape of the router "state" we attach when redirecting to /login: the page the student wanted.
type FromState = { from?: string } | null

/** Signed out on a protected page: go to /login and remember where the student wanted to go. */
function ToLogin() {
  // Current path and query string, e.g. "/resources?course=CS101".
  const { pathname, search } = useLocation()
  // replace: the protected URL is replaced in history, so Back does not bounce the student into a loop.
  return <Navigate to="/login" replace state={{ from: pathname + search }} />
}

/** Signed in on /login: go back to the page that asked for a login, or home. */
function FromLogin() {
  // The page saved by ToLogin, if any.
  const from = (useLocation().state as FromState)?.from
  // Only accept a local path. "//evil.com" would be read as another website (open redirect), so it is refused.
  const safe = from && from.startsWith('/') && !from.startsWith('//') && from !== '/login' ? from : '/'
  return <Navigate to={safe} replace />
}

/** Chooses between the loading screen, the error screen, the signed-out routes and the signed-in routes. */
export default function App() {
  // me: the profile (null when signed out). loading: still asking the server. profileFailed + retry: error screen.
  const { me, loading, profileFailed, retry } = useAuth()
  // Wait for GET /api/auth/me before choosing a screen, so the Login page never flashes for signed-in students.
  if (loading) return <div className="mx-auto max-w-3xl p-10"><Skeleton rows={3} /></div>
  // Signed in, but GET /api/me failed (server restarting): offer a retry instead of showing the sign-in page.
  if (profileFailed) return <div className="mx-auto max-w-md p-10"><Empty title="Could not load your profile" hint="The server did not answer. Check your connection and try again." action={<button type="button" className="btn btn-primary" onClick={retry}>Try again</button>} /></div>
  // Signed out: only the four public pages exist.
  if (!me) {
    return (
      <Routes>
        {/* Public pages for signing in, creating an account, entering the email code and resetting a password. */}
        <Route path="/login" element={<Login />} />
        <Route path="/signup" element={<Signup />} />
        <Route path="/verify" element={<Verify />} />
        <Route path="/forgot" element={<Forgot />} />
        {/* Any other URL needs an account: send the visitor to /login and remember the URL. */}
        <Route path="*" element={<ToLogin />} />
      </Routes>
    )
  }
  // Signed in: the full app inside the Shell frame.
  return (
    <Shell>
      {/* While a lazy page file downloads, show grey placeholder rows instead of a blank area. */}
      <Suspense fallback={<Skeleton rows={4} />}>
        <Routes>
          {/* Already signed in but on /login (for example after logging in): send them on. */}
          <Route path="/login" element={<FromLogin />} />
          {/* Dashboard. */}
          <Route path="/" element={<Home />} />
          {/* Shared study files: list, upload form, one file. "/new" is listed before ":id" for readability; the router ranks static paths first anyway. */}
          <Route path="/resources" element={<Resources />} />
          <Route path="/resources/new" element={<Upload />} />
          <Route path="/resources/:id" element={<ResourceDetail />} />
          {/* Q&A: the same three pages as Campus Voice, told apart by the "kind" prop. */}
          <Route path="/qa" element={<Threads kind="question" />} />
          <Route path="/qa/new" element={<Compose kind="question" />} />
          <Route path="/qa/:id" element={<ThreadDetail kind="question" />} />
          {/* Campus Voice: feedback to the school. Alumni can read it but not post, so /voice/new is guarded. */}
          <Route path="/voice" element={<Threads kind="voice" />} />
          <Route path="/voice/new" element={<StudentsOnly path="/voice/new"><Compose kind="voice" /></StudentsOnly>} />
          <Route path="/voice/:id" element={<ThreadDetail kind="voice" />} />
          {/* Course catalogue and one course page, found by its code (e.g. CS101). */}
          <Route path="/courses" element={<Courses />} />
          <Route path="/courses/:code" element={<Course />} />
          {/* Calendar of events, deadlines and club meetings. */}
          <Route path="/events" element={<Events />} />
          {/* Lending and borrowing gear: current students only. */}
          <Route path="/rentals" element={<StudentsOnly path="/rentals"><Rentals /></StudentsOnly>} />
          {/* XP ranking, public profiles and account settings. */}
          <Route path="/leaderboard" element={<Leaderboard />} />
          <Route path="/u/:id" element={<Profile />} />
          <Route path="/settings" element={<Settings />} />
          {/* Unknown URL: go home instead of showing a blank page. */}
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </Suspense>
    </Shell>
  )
}

/** Pages alumni cannot use (lib/utils ALUMNI_BLOCKED). A direct visit explains why instead of showing the server's 403. */
function StudentsOnly({ path, children }: { path: string; children: ReactNode }) {
  const { me } = useAuth()
  // Not blocked for this role: show the real page.
  if (!blockedFor(me?.role, path)) return children
  // Blocked: pick the message for Campus Voice or for Rentals.
  const voice = path.startsWith('/voice')
  // A friendly explanation and a button to a page they can use. The server also refuses these requests.
  return <Empty title={voice ? 'Campus Voice is read-only for alumni' : 'Rentals are for current students'}
    hint={voice ? 'You can read every post. Only current students can post, reply or vote.' : 'Lending and borrowing is limited to students on campus this year.'}
    action={<Link to={voice ? '/voice' : '/'} className="btn btn-secondary">{voice ? 'Read Campus Voice' : 'Back to home'}</Link>} />
}
