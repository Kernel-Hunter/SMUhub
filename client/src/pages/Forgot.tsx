/**
 * Forgot password page.
 *
 * URL: /forgot. Only reachable when signed out (App.tsx). The Login page's "Forgot your password?" link
 * passes the typed email in the router state, so the student does not type it twice.
 *
 * What the student can do, in two steps:
 * 1. EmailForm: type their SMU email and ask for a reset code.
 * 2. ResetForm: type the 6-digit code from the email and a new password. On success they are signed in.
 *
 * API calls (client/src/api/auth.ts, not client.ts: sign-in calls live in their own file):
 * - authApi.forgot(email)               -> POST /api/auth/forgot (server/src/routes/auth.ts), mails a code
 * - authApi.reset(email, code, password) -> POST /api/auth/reset (server/src/routes/auth.ts), sets the password and opens a session
 */
import { useState, type FormEvent } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { ArrowLeft } from 'lucide-react'
import { useAuth } from '@/auth/AuthContext'
import { ALLOWED_DOMAINS, authApi, checkNewPassword, checkSmuEmail } from '@/api/auth'
import { AuthLayout, CodeInput, PasswordInput, authLink, useCooldown } from '@/components/AuthLayout'
import { Spinner } from '@/components/ui'
import { errMsg } from '@/lib/utils'

/** Forgot password: ask for the email, then the mailed code and a new password. */
export default function Forgot() {
  // Email passed by the Login page in the router state, or empty when the page was opened directly.
  const prefill = (useLocation().state as { email?: string } | null)?.email ?? ''
  // email: what is typed in step 1. It lives here (not in EmailForm) so it survives going back from step 2.
  const [email, setEmail] = useState(prefill)
  // sentTo: the address a code was sent to. Empty means we are still on step 1.
  const [sentTo, setSentTo] = useState('')
  return (
    <AuthLayout>
      {/* Step 2 once a code was sent, otherwise step 1. "Wrong email?" in step 2 clears sentTo to go back. */}
      {sentTo ? <ResetForm email={sentTo} onChangeEmail={() => setSentTo('')} /> : <EmailForm email={email} setEmail={setEmail} onSent={setSentTo} />}
      {/* Link back to the sign-in page. */}
      <Link to="/login" className="mt-6 inline-flex items-center gap-2 text-sm font-medium text-muted hover:text-ink"><ArrowLeft size={14} />Back to sign in</Link>
    </AuthLayout>
  )
}

/** Step 1: the email form. Calls onSent with the cleaned address once the server accepted the request. */
function EmailForm({ email, setEmail, onSent }: { email: string; setEmail: (v: string) => void; onSent: (email: string) => void }) {
  // busy: a request is running (disables the form). err: the error message to show.
  const [busy, setBusy] = useState(false); const [err, setErr] = useState('')
  async function submit(e: FormEvent) {
    // Stop the browser from reloading the page, and ignore a second click while a request runs.
    e.preventDefault()
    if (busy) return
    // Check the email format and the SMU domain in the browser first, for a quick message. The server checks again.
    const invalid = checkSmuEmail(email)
    if (invalid) { setErr(invalid); return }
    setBusy(true); setErr('')
    // Ask the server to mail a code, then move to step 2 with the trimmed, lower-case email.
    // The server answers the same way whether the account exists or not, so nobody can test which emails have accounts.
    // On error we show the message and enable the form again.
    try { await authApi.forgot(email); onSent(email.trim().toLowerCase()) } catch (x) { setErr(errMsg(x)); setBusy(false) }
  }
  // noValidate on the form turns off the browser's own popups, so our own messages are shown instead.
  return (
    <form onSubmit={submit} noValidate>
      {/* Title and explanation. */}
      <h1 className="text-2xl font-medium">Reset your password</h1>
      <p className="mt-2 text-sm text-muted">Enter your SMU email. If you have an account, we'll send you a code to choose a new password.</p>
      {/* A disabled fieldset disables every input and button inside it at once while busy. */}
      <fieldset disabled={busy} className="mt-8 grid min-w-0 grid-cols-1 gap-4">
        {/* Email input. Typing clears the old error. The placeholder uses the first allowed SMU domain. */}
        <label><span className="label">SMU email</span><input className="field !h-10" type="email" inputMode="email" autoComplete="email" autoFocus value={email} onChange={(e) => { setEmail(e.target.value); setErr('') }} placeholder={`firstname.lastname@${ALLOWED_DOMAINS[0] ?? 'smu.tn'}`} aria-invalid={!!err} required /></label>
        {/* Error message, announced by screen readers (role="alert"). */}
        {err && <p role="alert" className="rounded-md bg-danger-soft px-3 py-2 text-sm text-danger">{err}</p>}
        {/* Submit button: disabled while busy or when the email is empty, shows a spinner while busy. */}
        <button className="btn btn-accent mt-1 !h-10 text-sm" disabled={busy || !email} aria-busy={busy}>{busy ? <Spinner /> : 'Send me a code'}</button>
      </fieldset>
    </form>
  )
}

/** Step 2: the code and the new password. On success the student is signed in. */
function ResetForm({ email, onChangeEmail }: { email: string; onChangeEmail: () => void }) {
  // adopt() stores the signed-in user in the auth context, which switches the app to the signed-in pages.
  const { adopt } = useAuth()
  // The two fields of this step.
  const [code, setCode] = useState(''); const [password, setPassword] = useState('')
  // busy: request running. err: error message. note: a neutral message, used after "Resend code".
  const [busy, setBusy] = useState(false); const [err, setErr] = useState(''); const [note, setNote] = useState('')
  // A 60 second countdown before "Resend code" works again, so the student cannot flood the mailbox.
  // The server also limits how many mails it sends (mailLimiter in auth.ts).
  const [cooldown, restartCooldown] = useCooldown()

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (busy) return
    // Validation in the browser: the code must have 6 digits and the password must pass the strength rules.
    if (code.length !== 6) { setErr('Enter the 6-digit code from the email.'); return }
    const weak = checkNewPassword(password)
    if (weak) { setErr(weak); return }
    setBusy(true); setErr(''); setNote('')
    // On success the app switches to the signed-in routes and lands on Home.
    try { adopt(await authApi.reset(email, code, password)) } catch (x) { setErr(errMsg(x)); setBusy(false) }
  }
  // Sends a new code. It does nothing while the countdown runs; otherwise it restarts the countdown first.
  async function resend() {
    if (cooldown > 0) return
    restartCooldown(); setErr(''); setNote('')
    try { await authApi.forgot(email); setNote('If you have an account, a new code is on its way. It replaces the previous one.') } catch (x) { setErr(errMsg(x)) }
  }

  return (
    <form onSubmit={submit} noValidate>
      {/* Title, and a reminder of which address the code went to and how long it is valid. */}
      <h1 className="text-2xl font-medium">Choose a new password</h1>
      <p className="mt-2 text-sm text-muted">If <span className="font-medium text-ink">{email}</span> has an account, we sent it a 6-digit code. It's valid for 15 minutes.</p>
      {/* Every field is disabled while the request runs. */}
      <fieldset disabled={busy} className="mt-8 grid min-w-0 grid-cols-1 gap-4">
        {/* Code input. htmlFor links the label to the input by its id, for screen readers and clicks. */}
        <div>
          <label htmlFor="reset-code" className="label">Code</label>
          <CodeInput id="reset-code" value={code} onChange={(v) => { setCode(v); setErr('') }} invalid={!!err} autoFocus />
        </div>
        {/* New password input with its rules. autoComplete="new-password" lets password managers suggest one. */}
        <div>
          <label htmlFor="reset-password" className="label">New password</label>
          <PasswordInput id="reset-password" autoComplete="new-password" value={password} onChange={(v) => { setPassword(v); setErr('') }} invalid={!!err} />
          <p className="mt-1 text-xs text-muted">At least 10 characters, not only digits. You'll be signed out everywhere else.</p>
        </div>
        {/* Error (role="alert") and neutral note (role="status"). */}
        {err && <p role="alert" className="rounded-md bg-danger-soft px-3 py-2 text-sm text-danger">{err}</p>}
        {note && <p role="status" className="text-sm text-muted">{note}</p>}
        {/* Submit: enabled only with a 6-digit code and a password. */}
        <button className="btn btn-accent mt-1 !h-10 text-sm" disabled={busy || code.length !== 6 || !password} aria-busy={busy}>{busy ? <Spinner /> : 'Save and sign in'}</button>
      </fieldset>
      {/* Resend (shows the seconds left while waiting) and "Wrong email?" which goes back to step 1. */}
      {/* type="button" so neither of them submits the form. */}
      <div className="mt-6 flex flex-wrap items-center justify-between gap-3 text-sm text-muted">
        <button type="button" onClick={resend} disabled={cooldown > 0} className={cooldown > 0 ? 'text-faint' : authLink}>
          {cooldown > 0 ? `Resend code in ${cooldown}s` : 'Resend code'}
        </button>
        <button type="button" onClick={onChangeEmail} className={authLink}>Wrong email?</button>
      </div>
    </form>
  )
}
