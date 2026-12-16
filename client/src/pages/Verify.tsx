/**
 * Email code page.
 *
 * URL: /verify. Shown after sign-up, or after a sign-in that was refused because the email is not confirmed yet.
 * Only reachable when signed out.
 *
 * What a student can do here: type the 6-digit code mailed to them, ask for a new code (once a minute), or go back
 * to fix their email. A correct code confirms the account and signs them in.
 *
 * API calls (client/src/api/auth.ts) and the server routes that answer them
 * (server/src/routes/auth.ts, mounted at /api/auth):
 * - authApi.verify(email, code, password) -> POST /api/auth/verify: checks the code and starts the session.
 * - authApi.resend(email)                 -> POST /api/auth/resend: mails a new code.
 *   The server sends at most one code a minute.
 */
// React: useEffect (run code after drawing), useRef (keep a value without redrawing), useState (remember a value).
import { useEffect, useRef, useState, type FormEvent } from 'react'
// Router tools: Link (page link), Navigate (redirect while drawing), useLocation (read the router state).
import { Link, Navigate, useLocation } from 'react-router-dom'
// useAuth gives adopt(), which stores the signed-in user for the whole app.
import { useAuth } from '@/auth/AuthContext'
// The auth API calls, and the password kept in memory by the sign-up and login pages.
import { authApi, readPendingPassword } from '@/api/auth'
// Shared sign-in layout, the 6-box code input, the link style, and the 60-second resend countdown.
import { AuthLayout, CodeInput, authLink, useCooldown } from '@/components/AuthLayout'
// A loading spinner, and a helper that turns any error into text.
import { Spinner } from '@/components/ui'
import { errMsg } from '@/lib/utils'

/**
 * What the previous page passes in router state (data sent with the page change, not shown in the URL):
 * the email, and whether to mail a fresh code on arrival (true when coming from a refused login).
 */
type VerifyState = { email?: string; resend?: boolean } | null

/**
 * Route component: reads the email from router state. Without an email there is nothing to verify,
 * so it sends the student to /signup.
 */
export default function Verify() {
  // Router state passed by navigate() on the sign-up or sign-in page.
  const state = useLocation().state as VerifyState
  // The email the code was sent to, or '' when the page was opened directly.
  const email = state?.email ?? ''
  // No email: go to sign-up. replace swaps this page out of the history, so the back button does not come back here.
  if (!email) return <Navigate to="/signup" replace />
  // Otherwise show the form. Props are the inputs given to a component (here email and resendOnArrival).
  // !! turns the optional resend flag into true or false.
  return <VerifyForm email={email} resendOnArrival={!!state?.resend} />
}

/**
 * The code form. It is a separate component because React hooks (the use... functions) must run in the same order
 * on every render, so they cannot come after the early return in Verify above.
 */
function VerifyForm({ email, resendOnArrival }: { email: string; resendOnArrival: boolean }) {
  // adopt(user) stores the signed-in user in AuthContext, which switches the app to the signed-in pages.
  const { adopt } = useAuth()
  // State (a value React remembers and that redraws the page when it changes): the code typed so far.
  const [code, setCode] = useState('')
  // The password. Coming straight from sign-up or login, it is in memory. After a page refresh it is gone.
  // useState(readPendingPassword) passes the function itself, so React calls it only once, on the first render.
  // askPassword is also decided once: if no password was in memory, the password field is shown.
  const [password, setPassword] = useState(readPendingPassword); const [askPassword] = useState(() => !password)
  // busy: a check is running. err: red error message. note: neutral info message (for example "new code sent").
  const [busy, setBusy] = useState(false); const [err, setErr] = useState(''); const [note, setNote] = useState('')
  // useCooldown (AuthLayout.tsx) gives the seconds left before "Resend code" works again,
  // and a function that restarts the 60-second countdown.
  const [cooldown, restartCooldown] = useCooldown()
  // Remembers that the arrival resend already ran. A ref keeps a value between renders without causing a redraw.
  // It stops a second resend when React runs effects twice in development (StrictMode).
  const asked = useRef(false)

  // An effect is code React runs after drawing the page. This one asks for a new code when we come from the login
  // page, because the last code may have expired. The server ignores it if a code went out less than a minute ago.
  useEffect(() => {
    // Only once, and only when we came from a refused sign-in.
    if (!resendOnArrival || asked.current) return
    // Mark it as done before sending, so a second run of the effect skips it.
    asked.current = true
    // Ask for a new code; show an error if that fails.
    authApi.resend(email).catch((x) => setErr(errMsg(x)))
  // Dependencies: the effect runs again only if one of these values changes.
  }, [email, resendOnArrival])

  /**
   * Sends the code. Called by the form submit, and automatically when the 6th digit is typed.
   */
  async function verify(value: string) {
    // Ignore it while a check is running, or when the code is not exactly 6 characters long.
    if (busy || value.length !== 6) return
    // After a page refresh the password is gone from memory, so the student must type it.
    if (!password) { setErr('Enter the password you chose when you signed up.'); return }
    // Lock the form and clear old messages.
    setBusy(true); setErr(''); setNote('')
    // Send email, code and password. On success authApi.verify also wipes the password from memory, and adopt()
    // switches the app to the signed-in routes, which land on Home.
    // On failure: show the message, empty the code boxes for a new try, and unlock the form.
    try { adopt(await authApi.verify(email, value, password)) } catch (x) { setErr(errMsg(x)); setCode(''); setBusy(false) }
  }
  /**
   * Called on every change of the code boxes.
   */
  function onCode(v: string) {
    // Save the code and clear the old error.
    setCode(v); setErr('')
    // Submit by itself once all 6 digits are in. void means we do not wait for the promise here.
    if (v.length === 6) void verify(v)
  }
  /**
   * "Resend code" button.
   */
  async function resend() {
    // Still in the countdown: do nothing (the button is disabled anyway).
    if (cooldown > 0) return
    // Restart the 60-second countdown at once, and clear the messages.
    restartCooldown(); setErr(''); setNote('')
    // Ask the server for a new code and confirm it with a note, or show the error.
    try { await authApi.resend(email); setNote('We sent you a new code. It replaces the previous one.') } catch (x) { setErr(errMsg(x)) }
  }

  // What the page shows: the form inside the shared sign-in layout.
  return (
    <AuthLayout>
      {/* Submitting the form (Enter key) also checks the code: preventDefault stops the page reload, then verify runs.
          noValidate turns off the browser's own error popups. */}
      <form onSubmit={(e: FormEvent) => { e.preventDefault(); void verify(code) }} noValidate>
        {/* Title, and the address the code went to. */}
        <h1 className="text-2xl font-medium">Check your inbox</h1>
        <p className="mt-2 text-sm text-muted">We sent a 6-digit code to <span className="font-medium text-ink">{email}</span>. It's valid for 15 minutes.</p>
        {/* fieldset disabled={busy} locks every input inside it while the code is checked. */}
        <fieldset disabled={busy} className="mt-8 grid min-w-0 grid-cols-1 gap-4">
          {/* Code input (CodeInput keeps digits only, 6 at most). onCode runs on every change.
              invalid turns it red when there is an error. autoFocus puts the cursor here when the page opens. */}
          <label htmlFor="verify-code" className="label !mb-0">Code</label>
          <CodeInput id="verify-code" value={code} onChange={onCode} invalid={!!err} autoFocus />
          {/* Password field, only when it was not in memory (for example after a page refresh). */}
          {askPassword && (
            <div>
              <label htmlFor="verify-password" className="label">Password</label>
              {/* autoComplete="current-password" lets password managers fill it. Typing clears the old error. */}
              <input id="verify-password" className="field" type="password" autoComplete="current-password" value={password} onChange={(e) => { setPassword(e.target.value); setErr('') }} />
              <p className="mt-1.5 text-xs text-muted">The one you chose when you signed up.</p>
            </div>
          )}
          {/* Error (role="alert", read out at once) and info (role="status", read out politely) messages.
              Each is shown only when it is not empty. */}
          {err && <p role="alert" className="rounded-md bg-danger-soft px-3 py-2 text-sm text-danger">{err}</p>}
          {note && <p role="status" className="text-sm text-muted">{note}</p>}
          {/* Confirm button, enabled once 6 digits are typed. aria-busy tells screen readers it is working.
              Shows a spinner while busy. */}
          <button className="btn btn-accent mt-1 !h-10 text-sm" disabled={busy || code.length !== 6} aria-busy={busy}>{busy ? <Spinner /> : 'Confirm'}</button>
        </fieldset>
        {/* Bottom row: the resend button and the "Wrong email?" link. */}
        <div className="mt-6 flex flex-wrap items-center justify-between gap-3 text-sm text-muted">
          {/* type="button" so it does not submit the form. During the countdown it is disabled, greyed out (text-faint)
              and shows the seconds left. */}
          <button type="button" onClick={resend} disabled={cooldown > 0} className={cooldown > 0 ? 'text-faint' : authLink}>
            {cooldown > 0 ? `Resend code in ${cooldown}s` : 'Resend code'}
          </button>
          {/* Goes back to /signup with the email in router state, so the form is prefilled. */}
          <Link to="/signup" state={{ email }} className={authLink}>Wrong email?</Link>
        </div>
        {/* Help text and a link to sign in. */}
        <p className="mt-6 text-xs leading-relaxed text-muted">Can't find it? Check your spam folder. Already confirmed? <Link to="/login" className={authLink}>Sign in</Link></p>
      </form>
    </AuthLayout>
  )
}
