/**
 * Sign-up page, shown at /signup. Only reachable when signed out (App.tsx lists it in the signed-out routes).
 *
 * What a student can do here: create an account with their SMU email, a password and their name, plus their
 * major and year if they want. They are then sent to /verify to type the 6-digit code from their inbox.
 *
 * API call (client/src/api/auth.ts) and the server route that answers it
 * (server/src/routes/auth.ts, mounted at /api/auth):
 * - authApi.register(...)   POST /api/auth/register   creates an unconfirmed account and mails a code.
 *   It gives the same answer whether or not the email already has an account, so nobody can use it to find
 *   out who is registered.
 *
 * The name, email and password checks here only give a faster message; the server checks everything again.
 */
import { useState, type FormEvent } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { ALLOWED_DOMAINS, authApi, checkNewPassword, checkSmuEmail, rememberPendingPassword } from '@/api/auth'
import { AuthLayout, PasswordInput, authLink } from '@/components/AuthLayout'
import { Spinner } from '@/components/ui'
import { errMsg } from '@/lib/utils'

/**
 * The sign-up form.
 */
export default function Signup() {
  // navigate changes page from code (after a successful sign-up).
  const navigate = useNavigate()
  // Coming back from the code screen ("Wrong email?"): start from the address typed before.
  const prefill = (useLocation().state as { email?: string } | null)?.email ?? ''
  // One state per field. These are controlled inputs: React holds the value and the input shows it.
  const [firstName, setFirstName] = useState(''); const [lastName, setLastName] = useState('')
  // email starts with the prefill, so a student coming back from the code screen does not retype it.
  const [email, setEmail] = useState(prefill); const [password, setPassword] = useState('')
  // Major and year are optional. year is a string because a <select> gives strings; it becomes a number on submit.
  const [major, setMajor] = useState(''); const [year, setYear] = useState('1')
  // busy: the request is running (the form is disabled). err: the message shown above the button.
  const [busy, setBusy] = useState(false); const [err, setErr] = useState('')
  // edit(setter) returns an onChange handler that saves the value and clears the old error,
  // so the error goes away as soon as the student starts fixing it.
  const edit = (set: (v: string) => void) => (v: string) => { set(v); setErr('') }

  // Runs when the form is submitted (button click or Enter).
  async function submit(e: FormEvent) {
    // Stop the browser from reloading the page.
    e.preventDefault()
    // Ignore a second submit while the first one is still running.
    if (busy) return
    // Validation 1: both names are required (only spaces counts as empty).
    if (!firstName.trim() || !lastName.trim()) { setErr('Enter your first and last name.'); return }
    // Validation 2: the SMU email domain, then the password rules. ?? only runs the password check when the email is
    // fine, so the student sees one message at a time.
    const invalid = checkSmuEmail(email) ?? checkNewPassword(password)
    // Stop at the first problem and show it.
    if (invalid) { setErr(invalid); return }
    // All good: lock the form and clear the error.
    setBusy(true); setErr('')
    try {
      // POST /api/auth/register. The names and major are trimmed; year is sent as a number.
      await authApi.register({ email, password, firstName: firstName.trim(), lastName: lastName.trim(), major: major.trim(), year: Number(year) })
      // Keep the password in memory only (not in storage or the URL), so the code screen can sign in without asking again.
      rememberPendingPassword(password)
      // Go to the code screen. The email travels in router state, not in the URL, trimmed and in lower case like the
      // server stores it.
      navigate('/verify', { state: { email: email.trim().toLowerCase() } })
    // On failure: show the server's message and unlock the form so the student can try again.
    // On success busy stays true, because the page is left anyway.
    } catch (x) { setErr(errMsg(x)); setBusy(false) }
  }

  // The form, inside the shared layout of the sign-in pages.
  return (
    <AuthLayout>
      {/* noValidate turns off the browser's own error popups, so our messages are the only ones shown. */}
      <form onSubmit={submit} noValidate>
        {/* Title and a one-line explanation. */}
        <h1 className="text-2xl font-medium">Create your account</h1>
        <p className="mt-2 text-sm text-muted">Join with your SMU email. We'll send you a code to confirm it's yours.</p>
        {/* fieldset disabled={busy} disables every input and the button at once while the request runs. */}
        <fieldset disabled={busy} className="mt-8 grid min-w-0 grid-cols-1 gap-4">
          {/* First and last name side by side. autoComplete lets the browser fill them in. */}
          <div className="grid grid-cols-2 gap-3">
            <label><span className="label">First name</span><input className="field !h-10" autoComplete="given-name" autoFocus maxLength={50} value={firstName} onChange={(e) => edit(setFirstName)(e.target.value)} required /></label>
            <label><span className="label">Last name</span><input className="field !h-10" autoComplete="family-name" maxLength={50} value={lastName} onChange={(e) => edit(setLastName)(e.target.value)} required /></label>
          </div>
          {/* SMU email. The placeholder shows the expected shape with the first allowed domain. */}
          <label><span className="label">SMU email</span><input className="field !h-10" type="email" inputMode="email" autoComplete="email" value={email} onChange={(e) => edit(setEmail)(e.target.value)} placeholder={`firstname.lastname@${ALLOWED_DOMAINS[0] ?? 'smu.tn'}`} required /></label>
          {/* Password with a show/hide toggle (PasswordInput), and the rule in plain words. */}
          <div>
            <label htmlFor="signup-password" className="label">Password</label>
            <PasswordInput id="signup-password" autoComplete="new-password" value={password} onChange={edit(setPassword)} />
            <p className="mt-1 text-xs text-muted">At least 10 characters, not only digits.</p>
          </div>
          {/* Optional major, and year 1 to 6. */}
          <div className="grid grid-cols-[1fr_6rem] gap-3">
            <label><span className="label">Major <span className="font-normal text-muted">(optional)</span></span><input className="field !h-10" maxLength={60} value={major} onChange={(e) => edit(setMajor)(e.target.value)} placeholder="Computer Science" /></label>
            <label><span className="label">Year</span>
              <select className="field !h-10" value={year} onChange={(e) => edit(setYear)(e.target.value)}>
                {[1, 2, 3, 4, 5, 6].map((y) => <option key={y} value={y}>{y}</option>)}
              </select>
            </label>
          </div>
          {/* Error message, read out by screen readers (role="alert"). */}
          {err && <p role="alert" className="rounded-md bg-danger-soft px-3 py-2 text-sm text-danger">{err}</p>}
          {/* Submit. Disabled while busy or while email or password is empty. aria-busy tells screen readers it is working. */}
          <button className="btn btn-accent mt-1 !h-10 text-sm" disabled={busy || !email || !password} aria-busy={busy}>{busy ? <Spinner /> : 'Create account'}</button>
        </fieldset>
        {/* Link to sign in, for students who already have an account. */}
        <p className="mt-6 text-sm text-muted">Already have an account? <Link to="/login" className={authLink}>Sign in</Link></p>
        {/* The allowed email domains, read from the config (VITE_ALLOWED_EMAIL_DOMAINS). */}
        <p className="mt-3 text-xs leading-relaxed text-muted">Only SMU students can join: {ALLOWED_DOMAINS.map((d) => '@' + d).join(', ')}.</p>
      </form>
    </AuthLayout>
  )
}
