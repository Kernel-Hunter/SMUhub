/**
 * Sign-in state for the whole app: who is signed in, their profile (XP, rank, courses), and the
 * login, logout and "adopt a new session" actions.
 *
 * Where it fits: main.tsx -> providers (AuthProvider, this file) -> App routes -> Shell -> pages -> api client -> server.
 * AuthProvider wraps the app in main.tsx. Any component calls useAuth() to read the state, for example
 * App (which routes to show), Shell (name, XP ring, logout button) and the sign-in pages (login, adopt).
 * The data itself lives in the React Query cache under the keys ['auth'] and ['me'].
 */
// createContext/useContext share one value with every component below the provider, without passing props.
import { createContext, useContext, useEffect, useRef, type ReactNode } from 'react'
// useQuery fetches and caches server data. useQueryClient gives direct access to the cache.
import { useQuery, useQueryClient } from '@tanstack/react-query'
// api.me.get loads the full profile.
import { api } from '@/api/client'
// authApi talks to /api/auth (login, logout, who am I).
import { authApi, type AuthUser } from '@/api/auth'
import type { Me } from '@/api/types'
// Small pop-up messages ("+5 XP", errors).
import { useToast } from '@/components/ui'

/** Everything useAuth() returns. */
type Ctx = {
  /** Student from the real API (server/). null when signed out. */
  user: AuthUser | null
  /** Profile with XP, rank and courses, from GET /api/me. null when signed out. */
  me: Me | null
  /** True until we know whether a session exists, so the Login page never flashes. */
  loading: boolean
  /** Signs in with email and password. Throws on a wrong password so the Login page can show the message. */
  login: (email: string, password: string) => Promise<void>
  /** Takes over a session the server just started (after sign-up verification or a password reset). */
  adopt: (user: AuthUser) => void
  /** Signs out, on the server and in this browser. */
  logout: () => Promise<void>
  /** True when the session is valid but the profile could not be loaded (server down): App shows a retry screen. */
  profileFailed: boolean
  /** Tries loading the profile again (the "Try again" button). */
  retry: () => void
}
// null! is a placeholder: the real value is always given by AuthProvider, which wraps the whole app.
const AuthCtx = createContext<Ctx>(null!)
/** Hook every component uses to read the sign-in state. */
export const useAuth = () => useContext(AuthCtx)

/** Loads the session, keeps the profile fresh, and shares both through AuthCtx. */
export function AuthProvider({ children }: { children: ReactNode }) {
  // The React Query cache, so we can clear or update it when the student changes.
  const qc = useQueryClient()
  const toast = useToast()

  // Source of truth: GET /api/auth/me. Re-checked when the tab regains focus, so an expired cookie signs you out.
  // Cache key ['auth']. staleTime 5 minutes: no need to ask more often, a 401 from any other call also signs out.
  const auth = useQuery({ queryKey: ['auth'], queryFn: authApi.me, staleTime: 5 * 60_000, refetchOnWindowFocus: true })
  // undefined while loading becomes null, so the rest of the code only deals with "user or null".
  const user = auth.data ?? null

  // Profile with XP from the server (GET /api/me), polled so XP earned from peers shows up.
  // Every 20 s and when the tab comes back: each call ranks all students on the server, so not more often.
  // Cache key ['me'], so pages that change the profile (Settings, course follow) can refresh it.
  // enabled: only runs once we know someone is signed in, otherwise it would just get a 401.
  const profile = useQuery({
    queryKey: ['me'],
    queryFn: api.me.get,
    enabled: !!user,
    refetchInterval: 20_000,
    refetchOnWindowFocus: true,
  })
  // Never expose an old profile once the user is gone (signed out, or switched account).
  const me = user ? profile.data ?? null : null
  // XP value seen last time. A ref (not state) because changing it must not cause a re-render.
  const last = useRef<number | null>(null)

  // Celebrate XP the server awarded (earned from peers, never claimed by the client).
  // Runs every time the profile changes. The first value is only remembered, so signing in does not show a toast.
  useEffect(() => {
    // Signed out: forget the old value so the next student starts fresh.
    if (!me) { last.current = null; return }
    if (last.current !== null && me.xp > last.current) {
      // Show how much XP was gained since the last poll.
      toast(`+${me.xp - last.current} XP. A classmate found your post useful.`, 'xp')
      // The ranking changed too: mark the cached leaderboard as old so it reloads.
      qc.invalidateQueries({ queryKey: ['leaderboard'] })
    }
    last.current = me.xp
  }, [me, toast, qc])

  // A new student on this browser (a shared lab PC) must never see what the previous one had loaded.
  // Drops every cached query except ['auth'], then sets it. qc.clear() would also drop ['auth'] and detach its
  // observer, so the app would never re-render with the new user (the login button kept spinning).
  const switchUser = (u: AuthUser | null) => {
    qc.removeQueries({ predicate: (q) => q.queryKey[0] !== 'auth' })
    qc.setQueryData(['auth'], u)
  }
  // The server already set the cookie (after verify or reset): we only need to store the user.
  const adopt = (u: AuthUser) => switchUser(u)

  // Any 401 from the API means the session is gone: forget everything and show the sign-in page.
  // http.ts fires the 'smuhub:signed-out' browser event. We listen once on mount, and the cleanup removes
  // the listener when the provider unmounts, so it is never added twice.
  useEffect(() => {
    const onSignedOut = () => switchUser(null)
    window.addEventListener('smuhub:signed-out', onSignedOut)
    return () => window.removeEventListener('smuhub:signed-out', onSignedOut)
  }, [qc])

  // The value shared with the app:
  // - loading: true while the session check runs, or while a signed-in student's profile is still loading.
  // - profileFailed: signed in, but the profile request failed and we have no older copy to show.
  // - retry: asks for the profile again. "void" marks that we do not wait for the promise here.
  // - login: asks the server, then stores the returned user like adopt.
  // - logout: even if the server does not answer, we still forget the user locally (finally block),
  //   so the student is never stuck signed in on a shared computer.
  const value: Ctx = {
    user,
    me,
    loading: auth.isPending || (!!user && profile.isPending),
    profileFailed: !!user && profile.isError && !profile.data,
    retry: () => { void profile.refetch() },
    login: async (email, password) => { adopt(await authApi.login(email, password)) },
    adopt,
    logout: async () => {
      try {
        await authApi.logout()
      } catch {
        // The server cookie may still be valid, so say clearly that only this device was signed out.
        toast('Signed out on this device only: the server is not responding.', 'err')
      } finally {
        switchUser(null)
      }
    },
  }
  // Every component inside can now call useAuth().
  return <AuthCtx.Provider value={value}>{children}</AuthCtx.Provider>
}
