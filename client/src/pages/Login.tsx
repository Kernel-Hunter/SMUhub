/**
 * Sign-in page.
 *
 * URL: /login. Shown to signed-out visitors (App.tsx sends every unknown address here too).
 *
 * What the student can do: sign in with their SMU email and password, show or hide the password,
 * go to "Forgot your password?" (/forgot) or "Create an account" (/signup).
 * If the account exists but the email was never confirmed, they are sent to /verify to enter a fresh code.
 *
 * API calls (client/src/api/auth.ts, through login() in auth/AuthContext.tsx):
 * - authApi.login(email, password) -> POST /api/auth/login (server/src/routes/auth.ts)
 *   On success the server sets the session cookie and answers with the user.
 *   The server also rate-limits failed sign-ins per IP and per account (loginPerIp, loginPerAccount).
 */
import { useState, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Eye, EyeOff } from 'lucide-react'
import { useAuth } from '@/auth/AuthContext'
import { ALLOWED_DOMAINS, checkSmuEmail, rememberPendingPassword } from '@/api/auth'
import { ApiError } from '@/api/client'
import { AuthLayout, authLink } from '@/components/AuthLayout'
import { Spinner } from '@/components/ui'
import { errMsg } from '@/lib/utils'

/** The sign-in form. */
export default function Login() {
  // login() calls the API and, on success, stores the user so the app switches to the signed-in pages.
  const { login } = useAuth()
  const navigate = useNavigate()
  // The two fields: email and p (the password).
  const [email, setEmail] = useState(''); const [p, setP] = useState('')
  // busy: a request is running. err: the error message to show.
  const [busy, setBusy] = useState(false); const [err, setErr] = useState('')
  // Whether the password is shown as plain text (eye button).
  const [showPw, setShowPw] = useState(false)
  async function submit(e: FormEvent) {
    // Stop the page reload, and ignore extra clicks while a request runs.
    e.preventDefault()
    if (busy) return
    // Quick checks in the browser: a valid SMU email and a non-empty password. The server checks again.
    const invalid = checkSmuEmail(email)
    if (invalid) { setErr(invalid); return }
    if (!p) { setErr('Enter your password.'); return }
    // Hide the password again before sending, so it is not left visible on screen.
    setBusy(true); setErr(''); setShowPw(false)
    // On success the app re-renders on the signed-in routes and this page unmounts.
    try { await login(email, p) } catch (x) {
      // Right password, email not confirmed yet: send a fresh code and ask for it.
      // rememberPendingPassword keeps the password in memory only, so /verify can sign in after the code without asking again.
      // resend: true tells the Verify page to mail a new code as soon as it opens.
      if (x instanceof ApiError && x.code === 'email_not_verified') { rememberPendingPassword(p); navigate('/verify', { state: { email: email.trim().toLowerCase(), resend: true } }); return }
      // Any other error (wrong password, too many tries...): show it, empty the password field and enable the form.
      setErr(errMsg(x)); setP(''); setBusy(false)
      // Put the cursor back in the password field. setTimeout waits until React has enabled the fieldset again,
      // because a disabled input cannot take focus.
      setTimeout(() => document.getElementById('login-password')?.focus())
    }
  }
  return (
    <AuthLayout>
        {/* noValidate turns off the browser's own popups so our messages are shown instead. */}
        <form onSubmit={submit} noValidate>
          {/* Title and subtitle. */}
          <h1 className="text-2xl font-medium">Welcome back</h1>
          <p className="mt-2 text-sm text-muted">Sign in with your SMU email.</p>
          {/* A disabled fieldset disables every field and button inside it while the request runs. */}
          <fieldset disabled={busy} className="mt-8 grid min-w-0 grid-cols-1 gap-4">
            {/* Email input. Typing clears the old error. The placeholder uses the first allowed SMU domain. */}
            <label><span className="label">SMU email</span><input className="field !h-10" type="email" inputMode="email" autoComplete="email" autoFocus value={email} onChange={(e) => { setEmail(e.target.value); setErr('') }} placeholder={`firstname.lastname@${ALLOWED_DOMAINS[0] ?? 'smu.tn'}`} aria-invalid={!!err} required /></label>
            {/* Password block. */}
            <div>
              {/* Label, and the "Forgot your password?" link, which passes the typed email to /forgot in the router state. */}
              <div className="flex items-baseline justify-between"><label htmlFor="login-password" className="label">Password</label><Link to="/forgot" state={{ email: email.trim() }} className={`text-xs ${authLink}`}>Forgot your password?</Link></div>
              {/* Password input with the show/hide button placed inside it on the right. */}
              <div className="relative">
                <input id="login-password" className="field !h-10 !pr-10" type={showPw ? 'text' : 'password'} autoComplete="current-password" value={p} onChange={(e) => { setP(e.target.value); setErr('') }} aria-invalid={!!err} required />
                {/* Native button: reachable with Tab, toggled with Enter or Space. type="button" so it never submits the form. */}
                <button type="button" onClick={() => setShowPw((v) => !v)} aria-label={showPw ? 'Hide password' : 'Show password'} aria-pressed={showPw} aria-controls="login-password" title={showPw ? 'Hide password' : 'Show password'}
                  className="absolute right-1 top-1/2 grid size-8 -translate-y-1/2 place-items-center rounded-sm text-muted transition-colors hover:bg-hover hover:text-ink">
                  {/* The icon shows what a click will do: crossed eye to hide, open eye to show. */}
                  {showPw ? <EyeOff size={16} aria-hidden /> : <Eye size={16} aria-hidden />}
                </button>
              </div>
            </div>
            {/* Error message, announced by screen readers (role="alert"). */}
            {err && <p role="alert" className="rounded-md bg-danger-soft px-3 py-2 text-sm text-danger">{err}</p>}
            {/* Submit: disabled while busy or while a field is empty, shows a spinner while busy. */}
            <button className="btn btn-accent mt-1 !h-10 text-sm" disabled={busy || !email || !p} aria-busy={busy}>{busy ? <Spinner /> : 'Continue'}</button>
          </fieldset>
          {/* Link to sign up, and the list of email domains allowed to sign in. */}
          <p className="mt-6 text-sm text-muted">New to SMUhub? <Link to="/signup" className={authLink}>Create an account</Link></p>
          <p className="mt-3 text-xs leading-relaxed text-muted">Only SMU students can sign in: {ALLOWED_DOMAINS.map((d) => '@' + d).join(', ')}.</p>
        </form>
    </AuthLayout>
  )
}