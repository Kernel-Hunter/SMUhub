/**
 * Sign-in state for the whole app: who is signed in, their profile (XP, rank, courses), and the actions
 * login, logout and adopt ("take over a session the server just started").
 *
 * Where it fits: main.tsx -> providers (AuthProvider, this file) -> App routes -> Shell -> pages -> api client -> server.
 * main.tsx wraps the whole app in AuthProvider. Any component can then call useAuth() to read the state, for example
 * App (to choose which routes to show), Shell (name, XP card, sign-out button) and the sign-in pages (login, adopt).
 * The data itself is kept in the React Query cache (a shared in-memory store of server answers) under the
 * query keys ['auth'] and ['me']. A query key is the name a piece of cached data is stored under.
 */
// React tools. A context shares one value with every component below its provider, without passing props by hand.
// useEffect runs code after render (an "effect"). useRef keeps a value between renders without causing a re-render.
import { createContext, useContext, useEffect, useRef, type ReactNode } from 'react'
// React Query. useQuery fetches server data and keeps it in the cache. useQueryClient gives direct access to that cache.
import { useQuery, useQueryClient } from '@tanstack/react-query'
// api.me.get loads the full profile (GET /api/me).
import { api } from '@/api/client'
// authApi talks to /api/auth (login, logout, "who am I"). AuthUser is the type of the signed-in student it returns.
import { authApi, type AuthUser } from '@/api/auth'
// Type of the full profile (XP, rank, courses...).
import type { Me } from '@/api/types'
// useToast shows small pop-up messages ("+5 XP", errors).
import { useToast } from '@/components/ui'

/** Everything useAuth() returns. */
type Ctx = {
  /** The signed-in student, as returned by the real API (server/). null when signed out. */
  user: AuthUser | null
  /** Full profile with XP, rank and courses, from GET /api/me. null when signed out. */
  me: Me | null
  /** True until we know whether a session exists, so the Login page never flashes for a signed-in student. */
  loading: boolean
  /** Signs in with email and password. Throws an error on a wrong password, so the Login page can show the message. */
  login: (email: string, password: string) => Promise<void>
  /** Takes over a session the server just started (after sign-up verification or a password reset). */
  adopt: (user: AuthUser) => void
  /** Signs out, on the server and in this browser. */
  logout: () => Promise<void>
  /** True when the session is valid but the profile could not be loaded (server down). App then shows a retry screen. */
  profileFailed: boolean
  /** Asks for the profile again (used by the "Try again" button). */
  retry: () => void
}
// The context object. "null!" is only a placeholder default: AuthProvider wraps the whole app and always
// gives the real value, so no component ever reads this null.
const AuthCtx = createContext<Ctx>(null!)
/** The hook every component uses to read the sign-in state. */
export const useAuth = () => useContext(AuthCtx)

/** Provider component: loads the session, keeps the profile fresh, and shares both through AuthCtx. */
export function AuthProvider({ children }: { children: ReactNode }) {
  // The React Query cache, so we can clear or update it when the signed-in student changes.
  const qc = useQueryClient()
  // Function that shows a toast (a small pop-up message).
  const toast = useToast()

  // Source of truth for "is someone signed in": GET /api/auth/me, cached under the key ['auth'].
  // The session lives in a cookie (a small value the browser sends with every request). If the cookie has
  // expired, this check returns no user, so the student is signed out.
  // staleTime 5 minutes: the answer counts as fresh for 5 minutes, so it is not asked again sooner. That is enough,
  // because a 401 ("not signed in") from any other API call also signs the student out (see the effect below).
  // refetchOnWindowFocus: check again when the student comes back to the browser tab.
  const auth = useQuery({ queryKey: ['auth'], queryFn: authApi.me, staleTime: 5 * 60_000, refetchOnWindowFocus: true })
  // auth.data is undefined while loading. "?? null" turns that into null, so the rest of the code only
  // deals with "a user or null".
  const user = auth.data ?? null

  // The full profile with XP (GET /api/me), cached under the key ['me'].
  // Pages that change the profile (Settings, following a course) can refresh this key.
  const profile = useQuery({
    queryKey: ['me'],
    queryFn: api.me.get,
    // Only run once we know someone is signed in. Otherwise the server would just answer 401.
    enabled: !!user,
    // Poll (ask again) every 20 s, so XP earned from other students shows up. Not more often, because each
    // call makes the server rank all students.
    refetchInterval: 20_000,
    // Also ask again when the student comes back to the tab.
    refetchOnWindowFocus: true,
  })
  // Only show a profile while a user is signed in. This way an old profile is never shown after signing out
  // or switching account.
  const me = user ? profile.data ?? null : null
  // The XP value seen last time. A ref (not state) because updating it must not cause a re-render.
  const last = useRef<number | null>(null)

  // Celebrate XP that the server awarded (earned from other students; the client never claims XP itself).
  // This effect runs every time the profile changes. The first value is only remembered, so simply signing in
  // does not show a toast.
  useEffect(() => {
    // Signed out: forget the old value so the next student starts fresh.
    if (!me) { last.current = null; return }
    // We had an earlier value and the XP went up since then.
    if (last.current !== null && me.xp > last.current) {
      // Show how much XP was gained since the last poll, with the 'xp' toast style.
      toast(`+${me.xp - last.current} XP. A classmate found your post useful.`, 'xp')
      // The ranking changed too. "Invalidate" marks the cached leaderboard as out of date, so it reloads.
      qc.invalidateQueries({ queryKey: ['leaderboard'] })
    }
    // Remember the current XP for the next comparison.
    last.current = me.xp
  }, [me, toast, qc])

  // Changes the signed-in student (to a new user, or to null when signing out).
  // A new student on this browser (for example a shared lab PC) must never see data the previous one loaded.
  // So we remove every cached query except ['auth'], then write the new user into ['auth'].
  // Why not qc.clear()? It would also remove the ['auth'] query and disconnect the useQuery above from it
  // (its "observer"). The app would then never re-render with the new user: the login button kept spinning forever.
  const switchUser = (u: AuthUser | null) => {
    // Remove all cached data whose key does not start with 'auth'.
    qc.removeQueries({ predicate: (q) => q.queryKey[0] !== 'auth' })
    // Store the new user (or null) as the ['auth'] data. Every component using useAuth() re-renders.
    qc.setQueryData(['auth'], u)
  }
  // After email verification or a password reset, the server has already set the session cookie.
  // We only need to store the user here.
  const adopt = (u: AuthUser) => switchUser(u)

  // Any 401 from the API means the session is gone: forget everything and show the sign-in page.
  // http.ts sends the browser event 'smuhub:signed-out' on a 401 (except for /api/auth/ calls).
  // We start listening once when the provider mounts (appears). The cleanup function removes the listener
  // when it unmounts, so the listener is never added twice.
  useEffect(() => {
    const onSignedOut = () => switchUser(null)
    window.addEventListener('smuhub:signed-out', onSignedOut)
    return () => window.removeEventListener('smuhub:signed-out', onSignedOut)
  }, [qc])

  // The value shared with the whole app through the context.
  const value: Ctx = {
    user,
    me,
    // Loading while the session check runs, or while a signed-in student's profile is still loading.
    loading: auth.isPending || (!!user && profile.isPending),
    // Signed in, the profile request failed, and we have no older copy of the profile to show.
    profileFailed: !!user && profile.isError && !profile.data,
    // Ask for the profile again. "void" says on purpose that we do not wait for the returned promise.
    retry: () => { void profile.refetch() },
    // Ask the server to sign in (it sets the cookie), then store the returned user, like adopt.
    login: async (email, password) => { adopt(await authApi.login(email, password)) },
    adopt,
    logout: async () => {
      try {
        // Ask the server to end the session.
        await authApi.logout()
      } catch {
        // The server did not answer, so its session cookie may still be valid. Say clearly that only this
        // device was signed out.
        toast('Signed out on this device only: the server is not responding.', 'err')
      } finally {
        // "finally" runs in both cases: we always forget the user locally, so the student is never stuck
        // signed in on a shared computer.
        switchUser(null)
      }
    },
  }
  // Give the value to every component inside. They can now call useAuth().
  return <AuthCtx.Provider value={value}>{children}</AuthCtx.Provider>
}
