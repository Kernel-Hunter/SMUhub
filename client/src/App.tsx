/**
 * Root component of the app. It decides which screen the visitor sees, and it links every URL to a page.
 *
 * Where it fits: main.tsx -> providers -> App (this file) -> Shell -> pages -> api client -> server.
 * - Signed out: only the four sign-in pages exist (login, signup, verify, forgot). Any other URL sends you to /login.
 * - Signed in: every page sits inside Shell (sidebar, top bar, search) and is downloaded only when first opened.
 * Only main.tsx uses this file.
 */
// React tools. lazy() loads a component from its own JS file the first time it is needed.
// Suspense shows a placeholder while that file downloads. ReactNode is the type of "anything React can show".
import { lazy, Suspense, type ReactNode } from 'react'
// React Router pieces. Routes + Route: a list of "URL -> component" rules. Navigate: sends the browser to another URL.
// Link: a link that changes page without reloading. useLocation: reads the current URL.
import { Link, Navigate, Route, Routes, useLocation } from 'react-router-dom'
// useAuth is a hook (a function that reads shared React data). It tells us who is signed in and if we are still checking.
import { useAuth } from '@/auth/AuthContext'
// The frame around every signed-in page (sidebar, top bar, search palette).
import Shell from '@/components/Shell'
// Sign-in pages use a normal import, not lazy(): a new visitor needs them first, so they come in the main file.
import Login from '@/pages/Login'
import Signup from '@/pages/Signup'
import Verify from '@/pages/Verify'
import Forgot from '@/pages/Forgot'
// Shared UI pieces. Empty: a box with a title, a hint and a button. Skeleton: grey bars shown while loading.
import { Empty, Skeleton } from '@/components/ui'
// blockedFor(role, path) says if a role (alumni) is not allowed on a page.
import { blockedFor } from '@/lib/utils'

// Signed-in pages. Each one is a separate JS file, downloaded the first time the student opens it.
// This keeps the first download small, so the login page appears fast.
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

// The router lets us attach hidden data ("state") to a redirect. Here it holds the page the student wanted.
// It can be null when the student opened /login directly.
type FromState = { from?: string } | null

/** Used when a signed-out visitor opens a protected page: go to /login and remember where they wanted to go. */
function ToLogin() {
  // The current path and query string, for example "/resources?course=CS101".
  const { pathname, search } = useLocation()
  // Redirect to /login and pass the wanted URL in the router state.
  // replace: the protected URL is replaced in the browser history, so the Back button does not bounce
  // the student back to it and into the redirect again (a loop).
  return <Navigate to="/login" replace state={{ from: pathname + search }} />
}

/** Used when a signed-in student is on /login: send them to the page that asked for a login, or to home. */
function FromLogin() {
  // Read the page that ToLogin saved, if there is one. "?." gives undefined when the state is null.
  const from = (useLocation().state as FromState)?.from
  // Only accept a path inside this site. It must start with "/" but not with "//", because the browser reads
  // "//evil.com" as another website (an "open redirect" attack). "/login" is refused too, to avoid a loop.
  // Anything else falls back to "/" (home).
  const safe = from && from.startsWith('/') && !from.startsWith('//') && from !== '/login' ? from : '/'
  // Go there, replacing /login in the history.
  return <Navigate to={safe} replace />
}

/** Picks one of four screens: loading, error, signed-out pages, or the signed-in app. */
export default function App() {
  // me: the student's profile, or null when signed out. loading: we are still asking the server.
  // profileFailed: signed in but the profile did not load. retry: function that asks for the profile again.
  const { me, loading, profileFailed, retry } = useAuth()
  // 1. Still checking the session (GET /api/auth/me): show 3 grey loading rows in a centred column.
  // We wait before choosing a screen, so a signed-in student never sees the Login page flash for a moment.
  if (loading) return <div className="mx-auto max-w-3xl p-10"><Skeleton rows={3} /></div>
  // 2. Signed in, but GET /api/me failed (for example the server is restarting). Show a message box with a
  // "Try again" button that calls retry, instead of wrongly showing the sign-in page.
  if (profileFailed) return <div className="mx-auto max-w-md p-10"><Empty title="Could not load your profile" hint="The server did not answer. Check your connection and try again." action={<button type="button" className="btn btn-primary" onClick={retry}>Try again</button>} /></div>
  // 3. Signed out: only the four public pages exist.
  if (!me) {
    return (
      <Routes>
        {/* Public pages: sign in, create an account, enter the email code, reset a password. */}
        <Route path="/login" element={<Login />} />
        <Route path="/signup" element={<Signup />} />
        <Route path="/verify" element={<Verify />} />
        <Route path="/forgot" element={<Forgot />} />
        {/* "*" matches any other URL. It needs an account, so send the visitor to /login and remember the URL. */}
        <Route path="*" element={<ToLogin />} />
      </Routes>
    )
  }
  // 4. Signed in: the full app inside the Shell frame. The matching page is passed to Shell as its children.
  return (
    <Shell>
      {/* While a lazy page file downloads, show 4 grey placeholder rows instead of an empty area. */}
      <Suspense fallback={<Skeleton rows={4} />}>
        <Routes>
          {/* Already signed in but on /login (for example just after logging in): send them on with FromLogin. */}
          <Route path="/login" element={<FromLogin />} />
          {/* Home page (dashboard). */}
          <Route path="/" element={<Home />} />
          {/* Shared study files: the list, the upload form, and one file. ":id" is a URL parameter (any value).
              "/new" is written before ":id" for readability; the router already prefers fixed paths over parameters. */}
          <Route path="/resources" element={<Resources />} />
          <Route path="/resources/new" element={<Upload />} />
          <Route path="/resources/:id" element={<ResourceDetail />} />
          {/* Q&A. It uses the same three page components as Campus Voice. The "kind" prop (a value passed into a
              component) tells them which one to show. */}
          <Route path="/qa" element={<Threads kind="question" />} />
          <Route path="/qa/new" element={<Compose kind="question" />} />
          <Route path="/qa/:id" element={<ThreadDetail kind="question" />} />
          {/* Campus Voice: feedback to the school. Alumni can read it but not post, so only /voice/new is wrapped
              in StudentsOnly (defined at the bottom of this file). */}
          <Route path="/voice" element={<Threads kind="voice" />} />
          <Route path="/voice/new" element={<StudentsOnly path="/voice/new"><Compose kind="voice" /></StudentsOnly>} />
          <Route path="/voice/:id" element={<ThreadDetail kind="voice" />} />
          {/* Course list, and one course page found by its code in the URL (for example /courses/CS101). */}
          <Route path="/courses" element={<Courses />} />
          <Route path="/courses/:code" element={<Course />} />
          {/* Calendar of events, deadlines and club meetings. */}
          <Route path="/events" element={<Events />} />
          {/* Lending and borrowing gear: current students only, so it is wrapped in StudentsOnly. */}
          <Route path="/rentals" element={<StudentsOnly path="/rentals"><Rentals /></StudentsOnly>} />
          {/* XP ranking, a student's public profile (by user id), and account settings. */}
          <Route path="/leaderboard" element={<Leaderboard />} />
          <Route path="/u/:id" element={<Profile />} />
          <Route path="/settings" element={<Settings />} />
          {/* Unknown URL: go home (replacing the bad URL in history) instead of showing a blank page. */}
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </Suspense>
    </Shell>
  )
}

/**
 * Guard for pages alumni cannot use (the list is ALUMNI_BLOCKED in lib/utils.ts).
 * If an alumnus opens one directly, they get a clear explanation instead of the server's 403 ("forbidden") error.
 * children is the real page to show when the student is allowed.
 */
function StudentsOnly({ path, children }: { path: string; children: ReactNode }) {
  // The signed-in profile. "me?.role" is undefined if there is no profile, which blockedFor treats as allowed.
  const { me } = useAuth()
  // Not blocked for this role: show the real page.
  if (!blockedFor(me?.role, path)) return children
  // Blocked: true for the Campus Voice page, false for Rentals. It picks the right texts below.
  const voice = path.startsWith('/voice')
  // A message box with a title, a hint and a button to a page they can use (Campus Voice to read it, or home).
  // This is only for a nicer screen: the server also refuses these requests for alumni.
  return <Empty title={voice ? 'Campus Voice is read-only for alumni' : 'Rentals are for current students'}
    hint={voice ? 'You can read every post. Only current students can post, reply or vote.' : 'Lending and borrowing is limited to students on campus this year.'}
    action={<Link to={voice ? '/voice' : '/'} className="btn btn-secondary">{voice ? 'Read Campus Voice' : 'Back to home'}</Link>} />
}
