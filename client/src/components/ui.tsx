/**
 * Small shared UI building blocks: toasts, avatar, badges, chips, page header, empty state, loading
 * skeleton, spinner, error box, vote button, form field, segmented control and an animated number.
 *
 * Where it fits: main.tsx -> providers (ToastProvider lives here) -> App routes -> Shell -> pages -> api client -> server.
 * Pages and other components import these so every screen looks and behaves the same way, with the
 * accessibility details (roles, labels, live regions) written once instead of on every page.
 */
import { cloneElement, createContext, isValidElement, useCallback, useContext, useEffect, useId, useRef, useState, type ReactElement, type ReactNode } from 'react'
import { cn } from '@/lib/utils'
import type { PublicUser } from '@/api/types'

// ---------- toasts ----------
/** One toast message. tone: ok (normal), err (error, stays until closed), xp (dark, for XP rewards). leaving: fading out. */
type Toast = { id: number; text: string; tone: 'ok' | 'err' | 'xp'; leaving?: boolean }
// The context holds one function: "show this text". The default does nothing, so a component outside the provider does not crash.
const ToastCtx = createContext<(text: string, tone?: Toast['tone']) => void>(() => {})
/** Hook to show a toast: const toast = useToast(); toast('Saved') */
export const useToast = () => useContext(ToastCtx)
/** Keeps the list of visible toasts and draws them at the bottom of the screen. Wraps the app in main.tsx. */
export function ToastProvider({ children }: { children: ReactNode }) {
  // Toasts on screen right now.
  const [items, setItems] = useState<Toast[]>([])
  // Fade out first, then remove. Errors stay until the student closes them.
  // useCallback keeps the same function between renders, so components that use it do not re-render for nothing.
  const dismiss = useCallback((id: number) => {
    // Step 1: mark as leaving, which adds the fade-out CSS class.
    setItems((s) => s.map((t) => (t.id === id ? { ...t, leaving: true } : t)))
    // Step 2: after the 150 ms fade, remove it from the list.
    setTimeout(() => setItems((s) => s.filter((t) => t.id !== id)), 150)
  }, [])
  // The function given to the app through the context.
  const push = useCallback((text: string, tone: Toast['tone'] = 'ok') => {
    // A unique enough id, even for two toasts in the same millisecond.
    const id = Date.now() + Math.random()
    // Keep at most 4 on screen: the last 3 plus the new one.
    setItems((s) => [...s.slice(-3), { id, text, tone }])
    // Normal and XP toasts disappear by themselves after 4.2 s. Errors wait, so the student has time to read them.
    if (tone !== 'err') setTimeout(() => dismiss(id), 4200)
  }, [dismiss])
  return (
    <ToastCtx.Provider value={push}>
      {children}
      {/* Toast area. role="status" with aria-live="polite": screen readers read new toasts when they are free.
          pointer-events-none on the wrapper so the empty area never blocks clicks on the page below. */}
      <div className="pointer-events-none fixed inset-x-0 bottom-5 z-[80] flex flex-col items-center gap-2 px-4" role="status" aria-live="polite">
        {/* One box per toast. Its colours depend on the tone; toast-leave plays the fade-out. */}
        {items.map((t) => (
          <div key={t.id} className={cn('toast pointer-events-auto flex items-center gap-3 rounded-md border py-3 pl-4 text-sm font-medium shadow-popover', t.tone === 'err' ? 'pr-2' : 'pr-4', t.leaving && 'toast-leave', t.tone === 'xp' ? 'border-transparent bg-ink text-paper' : t.tone === 'err' ? 'border-danger/30 bg-danger-soft text-danger' : 'border-line bg-surface text-ink')}>
            {/* XP toasts get an up arrow (decorative, hidden from screen readers), then the text. */}
            {t.tone === 'xp' && <span aria-hidden>↑</span>}<span>{t.text}</span>
            {/* Errors do not disappear by themselves, so they get a close button with a readable label. */}
            {t.tone === 'err' && <button type="button" onClick={() => dismiss(t.id)} aria-label="Close message" className="icon-btn size-7 text-danger hover:bg-danger/10 hover:text-danger">×</button>}
          </div>
        ))}
      </div>
    </ToastCtx.Provider>
  )
}

// ---------- primitives ----------
// Neutral initials: colour is reserved for the accent and for states.
/** Round badge with the person's initials. A null user (anonymous post) shows "?" inside a thin ring. */
export function Avatar({ user, size = 36 }: { user: PublicUser | null; size?: number }) {
  // "Amira Ben Salah" -> "AB": first letter of the first two words, in capitals.
  const initials = user ? user.name.split(' ').map((p) => p[0]).slice(0, 2).join('').toUpperCase() : '?'
  return (
    // aria-hidden: the name is always written next to the avatar, so reading the initials too would be noise.
    // Inline styles because the size is a prop: font size scales with it but never goes below 9 px.
    <span aria-hidden className="inline-flex shrink-0 items-center justify-center rounded-full font-semibold"
      style={{ width: size, height: size, background: user ? 'var(--subtle)' : 'var(--bg)', color: user ? 'var(--muted)' : 'var(--faint)', fontSize: Math.max(9, size * 0.38), boxShadow: user ? 'none' : 'inset 0 0 0 1px var(--line-strong)' }}>
      {initials}
    </span>
  )
}

/** Shown after a name. Sans and tracking reset so it reads the same inside a Newsreader h1. */
export function AlumniBadge({ user }: { user: PublicUser | null }) {
  // Returning null renders nothing: most people are not alumni.
  if (!user?.alumni) return null
  return <span className="ml-2 inline-block shrink-0 rounded-sm bg-accent-soft px-1.5 align-middle font-sans text-xs font-medium leading-5 tracking-normal text-accent">Alumni</span>
}

/** Small label (course code, category). tone adds colour classes and hides the border. */
export function Chip({ children, tone, className }: { children: ReactNode; tone?: string; className?: string }) {
  return <span className={cn('chip', tone && `${tone} !border-transparent`, className)}>{children}</span>
}

/** Page title block used at the top of every page: optional small eyebrow line, big title, subtitle, and an action button on the right. */
export function PageHeader({ eyebrow, title, sub, action }: { eyebrow?: string; title: ReactNode; sub?: string; action?: ReactNode }) {
  return (
    // <header> and <h1> give the page a clear structure for screen readers. "rise" plays a short entrance animation.
    <header className="rise mb-10 flex flex-wrap items-end justify-between gap-4 border-b border-line pb-8">
      <div className="max-w-2xl">
        {eyebrow && <p className="eyebrow mb-3">{eyebrow}</p>}
        <h1 className="text-[34px] leading-[40px] sm:text-[40px] sm:leading-[46px]">{title}</h1>
        {sub && <p className="mt-3 max-w-xl text-[15px] leading-6 text-muted">{sub}</p>}
      </div>
      {action}
    </header>
  )
}

/** Empty state: a dashed box with a message when a list has nothing to show, plus an optional hint and button. */
export function Empty({ title, hint, action }: { title: string; hint?: string; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center rounded-lg border border-dashed border-line-strong bg-surface px-6 py-12 text-center">
      <p className="text-base font-medium text-heading">{title}</p>
      {hint && <p className="mt-1 max-w-sm text-sm text-muted">{hint}</p>}
      {action && <div className="mt-5">{action}</div>}
    </div>
  )
}

/** Loading placeholder: grey pulsing rows shaped like the content that is coming. Feels faster than a spinner. */
export function Skeleton({ rows = 4, className }: { rows?: number; className?: string }) {
  return (
    // role="status" + aria-busy tell screen readers that content is loading.
    <div className="grid gap-3" role="status" aria-busy>
      {/* Hidden text so screen readers say "Loading" instead of nothing. */}
      <span className="sr-only">Loading</span>
      {/* Array.from({ length: rows }) makes an array of "rows" empty slots to map over. The bars themselves are decorative. */}
      {Array.from({ length: rows }).map((_, i) => <div key={i} aria-hidden className={cn('h-16 animate-pulse rounded-md bg-hover', className)} />)}
    </div>
  )
}

/** Small spinning circle for buttons that are working. The hidden text gives screen readers a word to read. */
export function Spinner() { return <span role="status" className="inline-block size-4 animate-spin rounded-full border-2 border-current border-t-transparent"><span className="sr-only">Working</span></span> }

/** Red box for a failed request. role="alert" makes screen readers announce it right away. */
export function ErrorBox({ error }: { error: unknown }) {
  return <div role="alert" className="rounded-md border border-danger/30 bg-danger-soft p-4 text-sm font-medium text-danger">{error instanceof Error ? error.message : 'Could not load this. Try again.'}</div>
}

/** Upvote button with the count. Votes are final, so it is disabled once the student voted. */
export function VoteButton({ votes, voted, disabled, onVote, label = 'Upvote' }: { votes: number; voted: boolean; disabled?: boolean; onVote: () => void; label?: string }) {
  return (
    // aria-pressed tells screen readers whether this toggle is on (already voted).
    <button type="button" aria-label={label} aria-pressed={voted} disabled={voted || disabled} onClick={onVote}
      className={cn('flex w-10 shrink-0 flex-col items-center self-start rounded-sm border py-1 transition-colors disabled:cursor-default', voted ? 'border-transparent bg-accent-soft text-accent' : 'border-line-strong bg-surface hover:bg-hover disabled:opacity-60 disabled:hover:border-line-strong')}>
      {/* Up triangle drawn in SVG; it uses the text colour (currentColor). */}
      <svg viewBox="0 0 16 16" className="size-3.5" fill="currentColor" aria-hidden><path d="M8 3l5 7H3z" /></svg>
      <span className="num text-xs font-semibold">{votes}</span>
    </button>
  )
}

/** Label + control + optional hint. The hint is linked to the control so screen readers read it with the field. */
export function Field({ label, children, hint }: { label: string; children: ReactNode; hint?: string }) {
  // useId gives an id that is unique on the page and stable between renders.
  const hintId = useId()
  // If there is a hint, copy the control (input, select...) and add aria-describedby pointing at the hint.
  // cloneElement lets us add a prop without the page having to pass the id itself.
  const control = hint && isValidElement(children) ? cloneElement(children as ReactElement<{ 'aria-describedby'?: string }>, { 'aria-describedby': hintId }) : children
  return (
    // Wrapping the control in <label> links them: clicking the text focuses the field, and screen readers read the label.
    <label className="block">
      <span className="label">{label}</span>
      {control}
      {hint && <span id={hintId} className="mt-2 block text-xs text-faint">{hint}</span>}
    </label>
  )
}

/** A row of toggle buttons where exactly one is selected (e.g. "This week | All time"). Generic T keeps the values typed. */
export function Segmented<T extends string>({ value, onChange, options }: { value: T; onChange: (v: T) => void; options: { value: T; label: string }[] }) {
  return (
    // role="group" groups the buttons for screen readers.
    <div role="group" className="inline-flex rounded-sm border border-line bg-subtle p-1">
      {/* One button per option. aria-pressed marks the selected one, since the colour alone is not enough. */}
      {options.map((o) => (
        <button key={o.value} type="button" aria-pressed={value === o.value} onClick={() => onChange(o.value)}
          className={cn('h-7 rounded-sm px-3 text-xs font-medium transition-colors', value === o.value ? 'bg-surface text-ink ring-1 ring-line' : 'text-muted hover:text-ink')}>
          {o.label}
        </button>
      ))}
    </div>
  )
}

/** A number that tweens when its value changes (not on every visit: it starts at the value). */
export function CountUp({ value, className }: { value: number; className?: string }) {
  // n: the number shown right now. from: where the current animation started (a ref, so updating it does not re-render).
  const [n, setN] = useState(value); const from = useRef(value)
  // Runs when value changes.
  useEffect(() => {
    // Nothing changed: no animation.
    if (from.current === value) return
    // Students who asked the system for less motion get the new number at once.
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) { setN(value); from.current = value; return }
    // Animate from a to value over d = 500 ms.
    const start = performance.now(), a = from.current, d = 500
    let raf = 0
    // Each frame: p = progress 0..1, e = "ease out cubic" (fast start, slow end), then show the number at that point.
    // requestAnimationFrame runs the next step right before the browser paints, about 60 times a second.
    const tick = (t: number) => { const p = Math.min(1, (t - start) / d), e = 1 - Math.pow(1 - p, 3); setN(Math.round(a + (value - a) * e)); if (p < 1) raf = requestAnimationFrame(tick); else from.current = value }
    // Start, and cancel the frame if the value changes again or the component unmounts.
    raf = requestAnimationFrame(tick); return () => cancelAnimationFrame(raf)
  }, [value])
  // toLocaleString adds thousands separators (1,250). "num" uses same-width digits so the text does not wobble.
  return <span className={cn('num', className)}>{n.toLocaleString()}</span>
}
