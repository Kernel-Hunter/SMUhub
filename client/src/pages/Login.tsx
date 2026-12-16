/**
 * Sign-in page.
 *
 * URL: /login. Shown only to signed-out visitors. App.tsx also sends every unknown address here.
 *
 * What the student can do here:
 * - sign in with their SMU email and password;
 * - show or hide the password with the eye button;
 * - open "Forgot your password?" (/forgot) or "Create an account" (/signup).
 * If the account exists but the email was never confirmed, the student is sent to /verify to type a fresh code.
 *
 * API call (client/src/api/auth.ts), made through login() in auth/AuthContext.tsx:
 * - authApi.login(email, password) -> POST /api/auth/login (server/src/routes/auth.ts)
 *   On success the server sets the session cookie and sends back the user.
 *   The server also limits failed sign-ins per IP address and per account (loginPerIp, loginPerAccount).
 */
// React: useState keeps a value between renders. FormEvent is the type of the form submit event.
import { useState, type FormEvent } from 'react'
// Router tools: Link is a link that changes page without a full reload, useNavigate changes page from code.
import { Link, useNavigate } from 'react-router-dom'
// Eye icons for the show/hide password button.
import { Eye, EyeOff } from 'lucide-react'
// useAuth gives the login() action shared by the whole app.
import { useAuth } from '@/auth/AuthContext'
// Allowed email domains, the email check, and the in-memory password store used by /verify.
import { ALLOWED_DOMAINS, checkSmuEmail, rememberPendingPassword } from '@/api/auth'
// ApiError carries the error code the server sent (for example 'email_not_verified').
import { ApiError } from '@/api/client'
// Shared layout and link style of the sign-in pages, a loading spinner, and a helper that turns any error into text.
import { AuthLayout, authLink } from '@/components/AuthLayout'
import { Spinner } from '@/components/ui'
import { errMsg } from '@/lib/utils'

/** The sign-in form. */
export default function Login() {
  // useAuth is a hook (a function starting with "use" that plugs into React). It gives login(), which calls the API
  // and, on success, stores the user so the app switches to the signed-in pages.
  const { login } = useAuth()
  // navigate('/path') changes page from code.
  const navigate = useNavigate()
  // State (a value React remembers and that redraws the page when it changes) for the two fields:
  // email, and p (the password).
  const [email, setEmail] = useState(''); const [p, setP] = useState('')
  // busy: a request is running. err: the error message to show ('' means no error).
  const [busy, setBusy] = useState(false); const [err, setErr] = useState('')
  // Whether the password is shown as plain text (the eye button).
  const [showPw, setShowPw] = useState(false)
  // Runs when the form is submitted (button click or Enter key).
  async function submit(e: FormEvent) {
    // Stop the browser from reloading the page, which is what a form does by default.
    e.preventDefault()
    // Ignore extra clicks while a request is already running.
    if (busy) return
    // Quick checks in the browser: a valid SMU email, then a non-empty password.
    // They only give a faster message; the server checks again.
    const invalid = checkSmuEmail(email)
    if (invalid) { setErr(invalid); return }
    if (!p) { setErr('Enter your password.'); return }
    // Lock the form, clear the old error, and hide the password again so it is not left visible on screen.
    setBusy(true); setErr(''); setShowPw(false)
    // Try to sign in. On success the app redraws with the signed-in pages and this page goes away (unmounts).
    try { await login(email, p) } catch (x) {
      // Case 1: right password, but the email is not confirmed yet. Send the student to /verify for a fresh code.
      // rememberPendingPassword keeps the password in memory only (not in storage or the URL),
      // so /verify can sign in after the code without asking for it again.
      // The email goes in router state (data passed with the page change, not shown in the URL),
      // trimmed and in lower case like the server stores it. resend: true tells /verify to mail a new code on arrival.
      if (x instanceof ApiError && x.code === 'email_not_verified') { rememberPendingPassword(p); navigate('/verify', { state: { email: email.trim().toLowerCase(), resend: true } }); return }
      // Case 2: any other error (wrong password, too many tries...): show the message, empty the password field,
      // and unlock the form.
      setErr(errMsg(x)); setP(''); setBusy(false)
      // Put the cursor back in the password field. setTimeout waits until React has enabled the fieldset again,
      // because a disabled input cannot take focus.
      setTimeout(() => document.getElementById('login-password')?.focus())
    }
  }
  // What the page shows: the form inside the shared sign-in layout.
  return (
    <AuthLayout>
        {/* noValidate turns off the browser's own error popups, so our messages are shown instead. */}
        <form onSubmit={submit} noValidate>
          {/* Title and subtitle. */}
          <h1 className="text-2xl font-medium">Welcome back</h1>
          <p className="mt-2 text-sm text-muted">Sign in with your SMU email.</p>
          {/* A disabled fieldset disables every field and button inside it, so nothing changes during the request. */}
          <fieldset disabled={busy} className="mt-8 grid min-w-0 grid-cols-1 gap-4">
            {/* Email input:
                - value and onChange make it a controlled input (React holds the value, the input shows it);
                - typing saves the new value and clears the old error;
                - autoFocus puts the cursor here when the page opens;
                - the placeholder shows the expected shape with the first allowed SMU domain ('smu.tn' if the list
                  is empty);
                - aria-invalid tells screen readers the field is wrong when there is an error.
                  ARIA attributes are extra labels for assistive tools such as screen readers. */}
            <label><span className="label">SMU email</span><input className="field !h-10" type="email" inputMode="email" autoComplete="email" autoFocus value={email} onChange={(e) => { setEmail(e.target.value); setErr('') }} placeholder={`firstname.lastname@${ALLOWED_DOMAINS[0] ?? 'smu.tn'}`} aria-invalid={!!err} required /></label>
            {/* Password block. */}
            <div>
              {/* Label row: the "Password" label (htmlFor links it to the input by id) and the "Forgot your password?" link.
                  The link passes the typed email to /forgot in router state, so the student does not type it twice. */}
              <div className="flex items-baseline justify-between"><label htmlFor="login-password" className="label">Password</label><Link to="/forgot" state={{ email: email.trim() }} className={`text-xs ${authLink}`}>Forgot your password?</Link></div>
              {/* Password input, with the show/hide button placed inside it on the right. */}
              <div className="relative">
                {/* type switches between "text" (visible) and "password" (dots). autoComplete="current-password" lets
                    password managers fill the saved password. Typing clears the old error. */}
                <input id="login-password" className="field !h-10 !pr-10" type={showPw ? 'text' : 'password'} autoComplete="current-password" value={p} onChange={(e) => { setP(e.target.value); setErr('') }} aria-invalid={!!err} required />
                {/* Show/hide button. A real <button> can be reached with Tab and pressed with Enter or Space.
                    type="button" so it never submits the form. A click flips showPw.
                    aria-label and title name the button; aria-pressed says if it is on;
                    aria-controls links it to the field. */}
                <button type="button" onClick={() => setShowPw((v) => !v)} aria-label={showPw ? 'Hide password' : 'Show password'} aria-pressed={showPw} aria-controls="login-password" title={showPw ? 'Hide password' : 'Show password'}
                  className="absolute right-1 top-1/2 grid size-8 -translate-y-1/2 place-items-center rounded-sm text-muted transition-colors hover:bg-hover hover:text-ink">
                  {/* The icon shows what a click will do: crossed eye to hide, open eye to show. */}
                  {showPw ? <EyeOff size={16} aria-hidden /> : <Eye size={16} aria-hidden />}
                </button>
              </div>
            </div>
            {/* Error message, only when there is one. role="alert" makes screen readers read it out at once. */}
            {err && <p role="alert" className="rounded-md bg-danger-soft px-3 py-2 text-sm text-danger">{err}</p>}
            {/* Submit button. Disabled while busy or while a field is empty. aria-busy tells screen readers it is working.
                Shows a spinner while busy, otherwise the word "Continue". */}
            <button className="btn btn-accent mt-1 !h-10 text-sm" disabled={busy || !email || !p} aria-busy={busy}>{busy ? <Spinner /> : 'Continue'}</button>
          </fieldset>
          {/* Link to the sign-up page. */}
          <p className="mt-6 text-sm text-muted">New to SMUhub? <Link to="/signup" className={authLink}>Create an account</Link></p>
          {/* The email domains allowed to sign in, each with "@" in front, separated by commas. */}
          <p className="mt-3 text-xs leading-relaxed text-muted">Only SMU students can sign in: {ALLOWED_DOMAINS.map((d) => '@' + d).join(', ')}.</p>
        </form>
    </AuthLayout>
  )
}