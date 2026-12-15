/**
 * Shared pieces of the signed-out screens: the two-column page frame, the password field with a
 * show/hide button, the 6-digit code field, and a countdown hook for "send the code again".
 *
 * Where it fits: main.tsx -> providers -> App routes (signed out) -> pages (Login, Signup, Verify, Forgot)
 * -> these components. They never call the API themselves; the pages do, through api/auth.ts.
 */
import { useEffect, useState, type ReactNode } from 'react'
import { BadgeCheck, ThumbsUp, Download, FileText, Eye, EyeOff } from 'lucide-react'
// Same logo as the sidebar, so the brand looks identical before and after sign-in.
import { Logo } from '@/components/Shell'
// Used to show the real XP value of an accepted answer in the preview.
import { RULES } from '@/api/rules'

/** Decorative picture on the right: three fake cards that show what the app offers (a file, a Voice post, XP). */
function Preview() {
  return (
    // Same composition as before the redesign: three overlapping, slightly rotated cards.
    // Depth comes from a neutral popover shadow only; no gradient, glow or coloured shadow.
    // aria-hidden: it is only an illustration, so screen readers skip all of it.
    <div className="relative mx-auto h-80 w-full max-w-md" aria-hidden>
      {/* Card 1: a verified past exam in the library. */}
      <div className="card absolute left-0 top-4 w-[88%] -rotate-3 p-4 shadow-popover">
        <div className="flex items-start gap-3"><span className="grid size-10 place-items-center rounded-md bg-subtle text-muted"><FileText size={18} /></span><div className="flex-1"><p className="text-xs text-muted"><span className="mono font-medium text-ink">CS224</span> · Past exam</p><p className="mt-1 text-sm font-semibold">Databases final 2025, solved</p><p className="mt-2 flex gap-3 text-xs text-muted"><span className="flex items-center gap-1"><ThumbsUp size={11} />Rated helpful</span><span className="flex items-center gap-1"><Download size={11} />PDF</span></p></div><span className="flex items-center gap-1 text-xs font-medium text-success"><BadgeCheck size={13} />Verified</span></div>
      </div>
      {/* Card 2: an anonymous Campus Voice post. */}
      <div className="card absolute right-0 top-32 w-[84%] rotate-2 p-4 shadow-popover">
        <p className="text-xs text-muted">Campus Voice · anonymous</p><p className="mt-1 text-sm font-semibold">The library closes at 6pm during exam weeks</p><p className="mt-2 text-xs text-muted">Upvote or reply, no names shown</p>
      </div>
      {/* Card 3: XP for an accepted answer, with the real number from RULES. */}
      <div className="card absolute left-6 top-52 flex w-[80%] -rotate-1 items-center gap-3 p-4 shadow-popover">
        <span className="grid size-9 place-items-center rounded-full bg-accent-soft text-xs font-semibold text-accent">You</span><div className="flex-1"><p className="text-sm font-semibold">Your answer was accepted</p><p className="text-xs text-muted">Points go to the leaderboard</p></div><span className="num text-sm font-medium">+{RULES.points.accepted} XP</span>
      </div>
    </div>
  )
}

/** Shared frame of the signed-out pages (sign in, sign up, code, password reset): form on the left, preview on the right. */
export function AuthLayout({ children }: { children: ReactNode }) {
  return (
    // Two columns from the lg breakpoint up; one column (form only) on phones and tablets.
    <div className="grid min-h-dvh bg-bg lg:grid-cols-[1fr_1.1fr]">
      {/* Left column: logo at the top, the page's form in the middle, footer at the bottom. */}
      <section className="flex flex-col justify-between px-6 py-8 sm:px-12">
        <Logo />
        <div className="rise mx-auto w-full max-w-sm py-12">
          {/* Full SMU logo; on dark backgrounds it sits on a white rounded tile so the blue stays readable. */}
          <span className="mb-8 inline-block rounded-md dark:bg-white dark:px-3 dark:py-2">
            <img src="/smu-logo.png" alt="Logo South Mediterranean University" width={153} height={64} className="h-16 w-auto object-contain" />
          </span>
          {/* The form of the current page (Login, Signup, Verify or Forgot). */}
          {children}
        </div>
        <p className="text-xs text-faint">© SMUhub · Made by students, for students</p>
      </section>
      {/* Right column: tagline and the preview cards. Hidden on small screens to keep the form first. */}
      <section className="hidden flex-col justify-center gap-10 border-l border-line bg-[color-mix(in_srgb,var(--accent-soft)_50%,var(--bg))] px-12 lg:flex">
        <div className="mx-auto max-w-md text-center"><h2 className="text-lg font-medium">Everything your courses never gave you.</h2><p className="mt-3 text-sm text-muted">Notes, past exams and honest answers from the students who just took the course.</p></div>
        <Preview />
      </section>
    </div>
  )
}

/** Tailwind classes for the small text links on the sign-in pages ("Forgot password?", "Create an account"). */
export const authLink = 'font-medium text-accent hover:underline'

/** Password input with a show/hide toggle, same look as the one on the sign-in page. */
// autoComplete tells password managers what to do: 'new-password' suggests a strong new one, 'current-password' fills the saved one.
export function PasswordInput({ id, value, onChange, autoComplete, invalid }: { id: string; value: string; onChange: (v: string) => void; autoComplete: 'new-password' | 'current-password'; invalid?: boolean }) {
  // Whether the password is shown as plain text.
  const [show, setShow] = useState(false)
  return (
    <div className="relative">
      {/* The field. Switching type between "password" and "text" is what hides or shows the characters.
          aria-invalid marks the field as wrong for screen readers when the page found an error. */}
      <input id={id} className="field !h-10 !pr-10" type={show ? 'text' : 'password'} autoComplete={autoComplete} value={value} onChange={(e) => onChange(e.target.value)} aria-invalid={invalid} required />
      {/* Eye button inside the field. type="button" so it does not submit the form.
          aria-pressed says if it is on, aria-controls links it to the field it changes. */}
      <button type="button" onClick={() => setShow((v) => !v)} aria-label={show ? 'Hide password' : 'Show password'} aria-pressed={show} aria-controls={id} title={show ? 'Hide password' : 'Show password'}
        className="absolute right-1 top-1/2 grid size-8 -translate-y-1/2 place-items-center rounded-sm text-muted transition-colors hover:bg-hover hover:text-ink">
        {show ? <EyeOff size={16} aria-hidden /> : <Eye size={16} aria-hidden />}
      </button>
    </div>
  )
}

/** 6-digit code input: digits only, filled by the phone's one-time-code suggestion. */
export function CodeInput({ id, value, onChange, invalid, autoFocus }: { id: string; value: string; onChange: (v: string) => void; invalid?: boolean; autoFocus?: boolean }) {
  return (
    // inputMode="numeric" opens the number keypad on phones. autoComplete="one-time-code" lets the phone offer
    // the code from the email or SMS. onChange removes every non-digit (\D) and keeps at most 6, so pasting
    // "123 456" still works. pattern lets the browser refuse anything that is not exactly 6 digits.
    <input id={id} className="field mono !h-12 text-center !text-2xl tracking-[0.5em]" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} autoFocus={autoFocus}
      value={value} onChange={(e) => onChange(e.target.value.replace(/\D/g, '').slice(0, 6))} placeholder="000000" aria-invalid={invalid} required />
  )
}

/** Seconds left before another code can be requested. The server sends at most one mail per minute. */
// Returns [secondsLeft, restart]. The page disables "Send again" while secondsLeft > 0.
export function useCooldown(initial = 60) {
  const [left, setLeft] = useState(initial)
  // Every time "left" changes, wait one second and count down by one. Stops at 0.
  // The cleanup clears the timer if the component unmounts, so it never updates a removed component.
  useEffect(() => {
    if (left <= 0) return
    const t = setTimeout(() => setLeft((s) => s - 1), 1000)
    return () => clearTimeout(t)
  }, [left])
  // "as const" makes this a fixed 2-item tuple, so the page can destructure it with the right types.
  return [left, () => setLeft(60)] as const
}
