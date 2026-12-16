/**
 * Sign-up page.
 *
 * URL: /signup. Only reachable when signed out (App.tsx lists it among the signed-out routes).
 *
 * What a student can do here: create an account with their SMU email, a password and their first and last name.
 * Major and year are optional. After sign-up they are sent to /verify to type the 6-digit code from their inbox.
 *
 * API call (client/src/api/auth.ts) and the server route that answers it
 * (server/src/routes/auth.ts, mounted at /api/auth):
 * - authApi.register(...) -> POST /api/auth/register: creates an unconfirmed account and mails a code.
 *   The answer is the same whether or not the email already has an account,
 *   so nobody can use this form to find out who is registered.
 *
 * The name, email and password checks on this page only give a faster message. The server checks everything again.
 */
// React: useState keeps a value between renders. FormEvent is the type of the form submit event.
import { useState, type FormEvent } from 'react'
// Router tools: Link (page link without reload), useLocation (read the router state), useNavigate (change page
// from code).
import { Link, useLocation, useNavigate } from 'react-router-dom'
// Auth helpers: allowed domains, the sign-up API call, the email and password checks, and the in-memory password store.
import { ALLOWED_DOMAINS, authApi, checkNewPassword, checkSmuEmail, rememberPendingPassword } from '@/api/auth'
// Shared sign-in layout, the password field with a show/hide button, the link style, a spinner, and an
// error-to-text helper.
import { AuthLayout, PasswordInput, authLink } from '@/components/AuthLayout'
import { Spinner } from '@/components/ui'
import { errMsg } from '@/lib/utils'

/**
 * The sign-up form.
 */
export default function Signup() {
  // navigate('/path') changes page from code (used after a successful sign-up).
  const navigate = useNavigate()
  // Router state is data passed along with a page change, not shown in the URL.
  // When the student comes back from the code screen ("Wrong email?"), it holds the email typed before.
  // ?. and ?? give '' when there is no state (page opened directly).
  const prefill = (useLocation().state as { email?: string } | null)?.email ?? ''
  // One piece of state per field (state = a value React remembers and that redraws the page when it changes).
  // These are controlled inputs: React holds the value and the input shows it.
  const [firstName, setFirstName] = useState(''); const [lastName, setLastName] = useState('')
  // email starts with the prefill, so a student coming back from the code screen does not retype it.
  const [email, setEmail] = useState(prefill); const [password, setPassword] = useState('')
  // Major and year are optional. year is a string because a <select> gives strings; it becomes a number on submit.
  const [major, setMajor] = useState(''); const [year, setYear] = useState('1')
  // busy: the request is running (the form is locked). err: the message shown above the button ('' means none).
  const [busy, setBusy] = useState(false); const [err, setErr] = useState('')
  // edit(setter) builds a change handler: it saves the new value and clears the old error,
  // so the error goes away as soon as the student starts fixing it.
  const edit = (set: (v: string) => void) => (v: string) => { set(v); setErr('') }

  // Runs when the form is submitted (button click or Enter key).
  async function submit(e: FormEvent) {
    // Stop the browser from reloading the page.
    e.preventDefault()
    // Ignore a second submit while the first one is still running.
    if (busy) return
    // Check 1: both names are required. trim() removes spaces, so a name made only of spaces counts as empty.
    if (!firstName.trim() || !lastName.trim()) { setErr('Enter your first and last name.'); return }
    // Check 2: the SMU email, then the password rules. Each check returns a message or null.
    // ?? runs the password check only when the email check returned null, so the student sees one message at a time.
    const invalid = checkSmuEmail(email) ?? checkNewPassword(password)
    // Stop at the first problem and show it.
    if (invalid) { setErr(invalid); return }
    // All good: lock the form and clear the error.
    setBusy(true); setErr('')
    try {
      // POST /api/auth/register. The names and major are trimmed; year is turned into a number.
      await authApi.register({ email, password, firstName: firstName.trim(), lastName: lastName.trim(), major: major.trim(), year: Number(year) })
      // Keep the password in memory only (not in storage or the URL), so the code screen can sign in without
      // asking again.
      rememberPendingPassword(password)
      // Go to the code screen. The email travels in router state, not in the URL,
      // trimmed and in lower case like the server stores it.
      navigate('/verify', { state: { email: email.trim().toLowerCase() } })
    // On failure: show the server's message and unlock the form so the student can try again.
    // On success busy stays true, because the student leaves the page anyway.
    } catch (x) { setErr(errMsg(x)); setBusy(false) }
  }

  // What the page shows: the form inside the shared layout of the sign-in pages.
  return (
    <AuthLayout>
      {/* noValidate turns off the browser's own error popups, so our messages are the only ones shown. */}
      <form onSubmit={submit} noValidate>
        {/* Title and a one-line explanation. */}
        <h1 className="text-2xl font-medium">Create your account</h1>
        <p className="mt-2 text-sm text-muted">Join with your SMU email. We'll send you a code to confirm it's yours.</p>
        {/* fieldset disabled={busy} disables every input and the button at once while the request runs. */}
        <fieldset disabled={busy} className="mt-8 grid min-w-0 grid-cols-1 gap-4">
          {/* First and last name side by side. autoComplete lets the browser fill them in.
              autoFocus puts the cursor in "First name" when the page opens. maxLength stops typing after 50 characters.
              Typing goes through edit(), which saves the value and clears the error. */}
          <div className="grid grid-cols-2 gap-3">
            <label><span className="label">First name</span><input className="field !h-10" autoComplete="given-name" autoFocus maxLength={50} value={firstName} onChange={(e) => edit(setFirstName)(e.target.value)} required /></label>
            <label><span className="label">Last name</span><input className="field !h-10" autoComplete="family-name" maxLength={50} value={lastName} onChange={(e) => edit(setLastName)(e.target.value)} required /></label>
          </div>
          {/* SMU email. inputMode="email" opens the email keyboard on phones.
              The placeholder shows the expected shape with the first allowed domain ('smu.tn' if the list is
              empty). */}
          <label><span className="label">SMU email</span><input className="field !h-10" type="email" inputMode="email" autoComplete="email" value={email} onChange={(e) => edit(setEmail)(e.target.value)} placeholder={`firstname.lastname@${ALLOWED_DOMAINS[0] ?? 'smu.tn'}`} required /></label>
          {/* Password with a show/hide button (PasswordInput), and the rule in plain words.
              htmlFor links the label to the input by its id. autoComplete="new-password" lets password managers
              suggest a strong one. edit(setPassword) is passed directly,
              because PasswordInput gives the text, not the event. */}
          <div>
            <label htmlFor="signup-password" className="label">Password</label>
            <PasswordInput id="signup-password" autoComplete="new-password" value={password} onChange={edit(setPassword)} />
            <p className="mt-1 text-xs text-muted">At least 10 characters, not only digits.</p>
          </div>
          {/* Optional major (60 characters max) and a year picker from 1 to 6. */}
          <div className="grid grid-cols-[1fr_6rem] gap-3">
            <label><span className="label">Major <span className="font-normal text-muted">(optional)</span></span><input className="field !h-10" maxLength={60} value={major} onChange={(e) => edit(setMajor)(e.target.value)} placeholder="Computer Science" /></label>
            <label><span className="label">Year</span>
              <select className="field !h-10" value={year} onChange={(e) => edit(setYear)(e.target.value)}>
                {/* One <option> per year. key helps React tell the items of a list apart. */}
                {[1, 2, 3, 4, 5, 6].map((y) => <option key={y} value={y}>{y}</option>)}
              </select>
            </label>
          </div>
          {/* Error message, only when there is one. role="alert" makes screen readers read it out at once. */}
          {err && <p role="alert" className="rounded-md bg-danger-soft px-3 py-2 text-sm text-danger">{err}</p>}
          {/* Submit button. Disabled while busy or while email or password is empty.
              aria-busy tells screen readers it is working (ARIA attributes are extra info for assistive tools).
              Shows a spinner while busy, otherwise "Create account". */}
          <button className="btn btn-accent mt-1 !h-10 text-sm" disabled={busy || !email || !password} aria-busy={busy}>{busy ? <Spinner /> : 'Create account'}</button>
        </fieldset>
        {/* Link to sign in, for students who already have an account. */}
        <p className="mt-6 text-sm text-muted">Already have an account? <Link to="/login" className={authLink}>Sign in</Link></p>
        {/* The allowed email domains, read from the config (VITE_ALLOWED_EMAIL_DOMAINS), each with "@" in front. */}
        <p className="mt-3 text-xs leading-relaxed text-muted">Only SMU students can join: {ALLOWED_DOMAINS.map((d) => '@' + d).join(', ')}.</p>
      </form>
    </AuthLayout>
  )
}
