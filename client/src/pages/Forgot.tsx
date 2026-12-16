/**
 * Forgot password page.
 *
 * URL: /forgot. Only reachable when signed out (App.tsx). The Login page's "Forgot your password?" link
 * passes the typed email in router state, so the student does not type it twice.
 *
 * What the student can do, in two steps:
 * 1. EmailForm: type their SMU email and ask for a reset code.
 * 2. ResetForm: type the 6-digit code from the email and a new password. On success they are signed in.
 *
 * API calls (client/src/api/auth.ts, not client.ts: the sign-in calls live in their own file):
 * - authApi.forgot(email)                -> POST /api/auth/forgot (server/src/routes/auth.ts): mails a code.
 * - authApi.reset(email, code, password) -> POST /api/auth/reset (server/src/routes/auth.ts): sets the new password
 *   and opens a session.
 */
// React: useState keeps a value between renders. FormEvent is the type of the form submit event.
import { useState, type FormEvent } from 'react'
// Router tools: Link (page link without reload) and useLocation (read the router state).
import { Link, useLocation } from 'react-router-dom'
// Back arrow icon for the "Back to sign in" link.
import { ArrowLeft } from 'lucide-react'
// useAuth gives adopt(), which stores the signed-in user for the whole app.
import { useAuth } from '@/auth/AuthContext'
// Auth helpers: allowed domains, the API calls, and the password and email checks.
import { ALLOWED_DOMAINS, authApi, checkNewPassword, checkSmuEmail } from '@/api/auth'
// Shared sign-in layout, code and password inputs, link style, and the 60-second resend countdown.
import { AuthLayout, CodeInput, PasswordInput, authLink, useCooldown } from '@/components/AuthLayout'
// A loading spinner, and a helper that turns any error into text.
import { Spinner } from '@/components/ui'
import { errMsg } from '@/lib/utils'

/** Forgot password: ask for the email, then the mailed code and a new password. */
export default function Forgot() {
  // Router state is data passed with a page change, not shown in the URL.
  // Here it holds the email from the Login page, or nothing when the page was opened directly ('' then).
  const prefill = (useLocation().state as { email?: string } | null)?.email ?? ''
  // State (a value React remembers and that redraws the page when it changes).
  // email: what is typed in step 1. It lives here, not in EmailForm, so it survives going back from step 2.
  const [email, setEmail] = useState(prefill)
  // sentTo: the address a code was sent to. Empty means we are still on step 1.
  const [sentTo, setSentTo] = useState('')
  return (
    <AuthLayout>
      {/* Step 2 once a code was sent, otherwise step 1. Props (the inputs of a component) pass the data down:
          - ResetForm gets the address, and onChangeEmail, which clears sentTo to go back to step 1 ("Wrong email?");
          - EmailForm gets the email and its setter, and onSent=setSentTo, which moves to step 2. */}
      {sentTo ? <ResetForm email={sentTo} onChangeEmail={() => setSentTo('')} /> : <EmailForm email={email} setEmail={setEmail} onSent={setSentTo} />}
      {/* Link back to the sign-in page, with a small arrow icon. */}
      <Link to="/login" className="mt-6 inline-flex items-center gap-2 text-sm font-medium text-muted hover:text-ink"><ArrowLeft size={14} />Back to sign in</Link>
    </AuthLayout>
  )
}

/** Step 1: the email form. Calls onSent with the cleaned address once the server accepted the request. */
function EmailForm({ email, setEmail, onSent }: { email: string; setEmail: (v: string) => void; onSent: (email: string) => void }) {
  // busy: a request is running (the form is locked). err: the error message to show ('' means none).
  const [busy, setBusy] = useState(false); const [err, setErr] = useState('')
  // Runs when the form is submitted (button click or Enter key).
  async function submit(e: FormEvent) {
    // Stop the browser from reloading the page, and ignore a second click while a request runs.
    e.preventDefault()
    if (busy) return
    // Check the email format and the SMU domain in the browser first, for a quick message. The server checks again.
    const invalid = checkSmuEmail(email)
    if (invalid) { setErr(invalid); return }
    // Lock the form and clear the old error.
    setBusy(true); setErr('')
    // Ask the server to mail a code, then move to step 2 with the trimmed, lower-case email.
    // The server answers the same way whether the account exists or not, so nobody can test which emails have accounts.
    // On error: show the message and unlock the form.
    try { await authApi.forgot(email); onSent(email.trim().toLowerCase()) } catch (x) { setErr(errMsg(x)); setBusy(false) }
  }
  // noValidate on the form turns off the browser's own error popups, so our own messages are shown instead.
  return (
    <form onSubmit={submit} noValidate>
      {/* Title and explanation. */}
      <h1 className="text-2xl font-medium">Reset your password</h1>
      <p className="mt-2 text-sm text-muted">Enter your SMU email. If you have an account, we'll send you a code to choose a new password.</p>
      {/* A disabled fieldset disables every input and button inside it at once while busy. */}
      <fieldset disabled={busy} className="mt-8 grid min-w-0 grid-cols-1 gap-4">
        {/* Email input. value and onChange make it a controlled input (React holds the value). Typing clears the old error.
            autoFocus puts the cursor here. The placeholder uses the first allowed SMU domain ('smu.tn' if none).
            aria-invalid tells screen readers the field is wrong (ARIA = extra info for assistive tools). */}
        <label><span className="label">SMU email</span><input className="field !h-10" type="email" inputMode="email" autoComplete="email" autoFocus value={email} onChange={(e) => { setEmail(e.target.value); setErr('') }} placeholder={`firstname.lastname@${ALLOWED_DOMAINS[0] ?? 'smu.tn'}`} aria-invalid={!!err} required /></label>
        {/* Error message, only when there is one. role="alert" makes screen readers read it out at once. */}
        {err && <p role="alert" className="rounded-md bg-danger-soft px-3 py-2 text-sm text-danger">{err}</p>}
        {/* Submit button: disabled while busy or when the email is empty. Shows a spinner while busy. */}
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
  // A 60-second countdown before "Resend code" works again, so the student cannot flood the mailbox.
  // The server also limits how many mails it sends (mailLimiter in auth.ts).
  const [cooldown, restartCooldown] = useCooldown()

  // Runs when the form is submitted.
  async function submit(e: FormEvent) {
    // Stop the page reload, and ignore a second click while a request runs.
    e.preventDefault()
    if (busy) return
    // Checks in the browser: the code must have 6 digits, and the password must pass the strength rules.
    if (code.length !== 6) { setErr('Enter the 6-digit code from the email.'); return }
    const weak = checkNewPassword(password)
    if (weak) { setErr(weak); return }
    // Lock the form and clear old messages.
    setBusy(true); setErr(''); setNote('')
    // Send email, code and new password. On success adopt() switches the app to the signed-in routes (Home).
    // On error: show the message and unlock the form.
    try { adopt(await authApi.reset(email, code, password)) } catch (x) { setErr(errMsg(x)); setBusy(false) }
  }
  // Sends a new code. It does nothing while the countdown runs; otherwise it restarts the countdown first,
  // clears the messages, asks the server again (POST /api/auth/forgot) and shows a note or the error.
  async function resend() {
    if (cooldown > 0) return
    restartCooldown(); setErr(''); setNote('')
    try { await authApi.forgot(email); setNote('If you have an account, a new code is on its way. It replaces the previous one.') } catch (x) { setErr(errMsg(x)) }
  }

  // noValidate turns off the browser's own error popups.
  return (
    <form onSubmit={submit} noValidate>
      {/* Title, and a reminder of which address the code went to and how long it is valid. */}
      <h1 className="text-2xl font-medium">Choose a new password</h1>
      <p className="mt-2 text-sm text-muted">If <span className="font-medium text-ink">{email}</span> has an account, we sent it a 6-digit code. It's valid for 15 minutes.</p>
      {/* Every field is disabled while the request runs. */}
      <fieldset disabled={busy} className="mt-8 grid min-w-0 grid-cols-1 gap-4">
        {/* Code input. htmlFor links the label to the input by its id, for screen readers and clicks.
            Typing saves the code and clears the error. invalid turns it red on error. */}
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
        {/* Error (role="alert", read out at once) and neutral note (role="status"), each only when not empty. */}
        {err && <p role="alert" className="rounded-md bg-danger-soft px-3 py-2 text-sm text-danger">{err}</p>}
        {note && <p role="status" className="text-sm text-muted">{note}</p>}
        {/* Submit: enabled only with a 6-digit code and a password. Shows a spinner while busy. */}
        <button className="btn btn-accent mt-1 !h-10 text-sm" disabled={busy || code.length !== 6 || !password} aria-busy={busy}>{busy ? <Spinner /> : 'Save and sign in'}</button>
      </fieldset>
      {/* Resend (greyed out and showing the seconds left during the countdown) and "Wrong email?", which goes
          back to step 1. type="button" so neither of them submits the form. */}
      <div className="mt-6 flex flex-wrap items-center justify-between gap-3 text-sm text-muted">
        <button type="button" onClick={resend} disabled={cooldown > 0} className={cooldown > 0 ? 'text-faint' : authLink}>
          {cooldown > 0 ? `Resend code in ${cooldown}s` : 'Resend code'}
        </button>
        <button type="button" onClick={onChangeEmail} className={authLink}>Wrong email?</button>
      </div>
    </form>
  )
}
