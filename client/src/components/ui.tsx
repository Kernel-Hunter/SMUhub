/**
 * Small shared UI building blocks used all over the app: toasts (short pop-up messages), avatar, badges,
 * chips, page header, empty state, loading skeleton, spinner, error box, vote button, form field,
 * segmented control and an animated number.
 *
 * Where it fits: main.tsx -> providers (ToastProvider lives here) -> App routes -> Shell -> pages -> api client -> server.
 * Pages and other components import these pieces so every screen looks and behaves the same way. The
 * accessibility details (roles, labels, live regions for screen readers) are written once here instead of
 * on every page.
 *
 * Words used below:
 * - component: a function that returns JSX (the HTML-like markup React draws on screen).
 * - prop: an input value a component receives from its parent, like a function argument.
 * - state: a value React remembers between renders; changing it redraws the component.
 * - hook: a React function whose name starts with "use" (useState, useEffect...). Only called inside components.
 * - context / provider: a way to share one value with every component below the provider, without passing props.
 * - ARIA: HTML attributes (role, aria-label, aria-live...) that tell screen readers what an element is or does.
 * - Tailwind utility class: a short class name that sets one style, e.g. "flex", "gap-2", "text-sm".
 */
// React functions and types: hooks (useState, useEffect...), context helpers, and tools to copy an element.
import { cloneElement, createContext, isValidElement, useCallback, useContext, useEffect, useId, useRef, useState, type ReactElement, type ReactNode } from 'react'
// cn() joins class names and skips the empty or false ones, so we can add classes on conditions.
import { cn } from '@/lib/utils'
// The type of a user as other students see it (name, alumni flag...). Used by Avatar and AlumniBadge.
import type { PublicUser } from '@/api/types'

// ---------- toasts ----------
/**
 * One toast message.
 * tone: 'ok' (normal), 'err' (error, stays until closed) or 'xp' (inverted colours, for XP rewards).
 * leaving: true while it fades out, just before it is removed.
 */
type Toast = { id: number; text: string; tone: 'ok' | 'err' | 'xp'; leaving?: boolean }
// The context holds one function: "show this text with this tone".
// The default value does nothing, so a component used outside the provider does not crash.
const ToastCtx = createContext<(text: string, tone?: Toast['tone']) => void>(() => {})
/** Hook to show a toast from any component: const toast = useToast(); toast('Saved') */
export const useToast = () => useContext(ToastCtx)
/** Keeps the list of visible toasts and draws them at the bottom of the screen. It wraps the whole app in main.tsx. */
export function ToastProvider({ children }: { children: ReactNode }) {
  // The toasts on screen right now (state, so adding or removing one redraws the list).
  const [items, setItems] = useState<Toast[]>([])
  // Closes one toast: fade it out first, then remove it.
  // useCallback keeps the same function between renders, so the components that receive it do not redraw for nothing.
  const dismiss = useCallback((id: number) => {
    // Step 1: mark it as leaving. That adds the "toast-leave" CSS class, which plays the fade-out.
    setItems((s) => s.map((t) => (t.id === id ? { ...t, leaving: true } : t)))
    // Step 2: after the 150 ms fade, take it out of the list.
    setTimeout(() => setItems((s) => s.filter((t) => t.id !== id)), 150)
  }, [])
  // The function the rest of the app gets through the context: it adds a new toast.
  const push = useCallback((text: string, tone: Toast['tone'] = 'ok') => {
    // An id that is unique enough, even for two toasts made in the same millisecond (the random part differs).
    const id = Date.now() + Math.random()
    // Keep at most 4 toasts on screen: the last 3 already shown plus the new one.
    setItems((s) => [...s.slice(-3), { id, text, tone }])
    // Normal and XP toasts close by themselves after 4.2 s. Errors stay, so the student has time to read them.
    if (tone !== 'err') setTimeout(() => dismiss(id), 4200)
  }, [dismiss])
  return (
    // The provider makes "push" available to every component inside it (the whole app).
    <ToastCtx.Provider value={push}>
      {/* The app itself. */}
      {children}
      {/* Toast area, fixed at the bottom centre of the screen, above the page (z-[80]).
          role="status" with aria-live="polite": screen readers read each new toast when they finish what they are saying.
          pointer-events-none on this wrapper, so its empty space never blocks clicks on the page below. */}
      <div className="pointer-events-none fixed inset-x-0 bottom-5 z-[80] flex flex-col items-center gap-2 px-4" role="status" aria-live="polite">
        {/* One box per toast. pointer-events-auto makes the box itself clickable again (for the close button).
            Less right padding for errors because the close button already adds space.
            "toast-leave" is added while the toast fades out.
            Colours by tone: xp = inverted colours (text colour as background, page colour as text, so dark in
            light mode and light in dark mode), err = soft red box with red text, ok = surface box with normal text. */}
        {items.map((t) => (
          <div key={t.id} className={cn('toast pointer-events-auto flex items-center gap-3 rounded-md border py-3 pl-4 text-sm font-medium shadow-popover', t.tone === 'err' ? 'pr-2' : 'pr-4', t.leaving && 'toast-leave', t.tone === 'xp' ? 'border-transparent bg-ink text-paper' : t.tone === 'err' ? 'border-danger/30 bg-danger-soft text-danger' : 'border-line bg-surface text-ink')}>
            {/* XP toasts start with an up arrow. aria-hidden hides it from screen readers, it is only decoration.
                Then the message text, for every tone. */}
            {t.tone === 'xp' && <span aria-hidden>↑</span>}<span>{t.text}</span>
            {/* Errors do not close by themselves, so they get a × button. Clicking it calls dismiss for this toast.
                aria-label gives the button a readable name, because "×" alone means nothing to a screen reader. */}
            {t.tone === 'err' && <button type="button" onClick={() => dismiss(t.id)} aria-label="Close message" className="icon-btn size-7 text-danger hover:bg-danger/10 hover:text-danger">×</button>}
          </div>
        ))}
      </div>
    </ToastCtx.Provider>
  )
}

// ---------- primitives ----------
/**
 * Round badge with the person's initials. A null user (anonymous post) shows "?" inside a thin ring.
 * The initials are in neutral grey on purpose: colour is kept for the accent and for states (success, error).
 */
export function Avatar({ user, size = 36 }: { user: PublicUser | null; size?: number }) {
  // "Amira Ben Salah" -> "AB": first letter of each word, keep the first two, in capitals. No user -> "?".
  const initials = user ? user.name.split(' ').map((p) => p[0]).slice(0, 2).join('').toUpperCase() : '?'
  return (
    // aria-hidden: the name is always written next to the avatar, so reading the initials too would only be noise.
    // Inline styles (style={...}) because the size comes from a prop and is not a fixed class.
    // With a user: grey circle and grey letters. Without: page-colour circle, lighter letters and a thin inner ring
    // (the inset box-shadow). The font size is 38% of the circle but never below 9 px, so it stays readable.
    // The colours are CSS variables (var(--...)) from index.css, so they change with light and dark mode.
    <span aria-hidden className="inline-flex shrink-0 items-center justify-center rounded-full font-semibold"
      style={{ width: size, height: size, background: user ? 'var(--subtle)' : 'var(--bg)', color: user ? 'var(--muted)' : 'var(--faint)', fontSize: Math.max(9, size * 0.38), boxShadow: user ? 'none' : 'inset 0 0 0 1px var(--line-strong)' }}>
      {initials}
    </span>
  )
}

/**
 * Small "Alumni" tag shown after a former student's name.
 * font-sans and tracking-normal reset the font and letter spacing, so it looks the same even inside a big
 * Newsreader (serif) page title.
 */
export function AlumniBadge({ user }: { user: PublicUser | null }) {
  // Returning null draws nothing. Most people are not alumni, and anonymous posts have no user.
  if (!user?.alumni) return null
  // align-middle lines it up with the text of the name. Accent colours on a soft accent background.
  return <span className="ml-2 inline-block shrink-0 rounded-sm bg-accent-soft px-1.5 align-middle font-sans text-xs font-medium leading-5 tracking-normal text-accent">Alumni</span>
}

/**
 * Small label (course code, category).
 * tone: extra colour classes. When given, the border is made transparent (!border-transparent; "!" means
 * "important", so this border colour always applies). className: any extra classes from the caller.
 */
export function Chip({ children, tone, className }: { children: ReactNode; tone?: string; className?: string }) {
  return <span className={cn('chip', tone && `${tone} !border-transparent`, className)}>{children}</span>
}

/**
 * Title block at the top of a page: an optional small "eyebrow" line above the title, the big title,
 * an optional subtitle, and an optional action (usually a button) on the right.
 */
export function PageHeader({ eyebrow, title, sub, action }: { eyebrow?: string; title: ReactNode; sub?: string; action?: ReactNode }) {
  return (
    // <header> and <h1> give the page a clear structure for screen readers. "rise" plays a short entrance animation.
    // flex-wrap lets the action button drop under the title on narrow screens. A line (border-b) closes the block.
    <header className="rise mb-10 flex flex-wrap items-end justify-between gap-4 border-b border-line pb-8">
      {/* Left side: text, limited in width so long lines stay easy to read. */}
      <div className="max-w-2xl">
        {/* Eyebrow line, only if one was given. */}
        {eyebrow && <p className="eyebrow mb-3">{eyebrow}</p>}
        {/* The page title: 34 px on phones, 40 px from the "sm" screen size up. */}
        <h1 className="text-[34px] leading-[40px] sm:text-[40px] sm:leading-[46px]">{title}</h1>
        {/* Subtitle in grey, only if one was given. */}
        {sub && <p className="mt-3 max-w-xl text-[15px] leading-6 text-muted">{sub}</p>}
      </div>
      {/* Right side: the action, if any. */}
      {action}
    </header>
  )
}

/** Empty state: a dashed box with a message when a list has nothing to show, plus an optional hint and button. */
export function Empty({ title, hint, action }: { title: string; hint?: string; action?: ReactNode }) {
  return (
    // Centred column inside a dashed border, so it clearly reads as "nothing here" and not as a real card.
    <div className="flex flex-col items-center rounded-lg border border-dashed border-line-strong bg-surface px-6 py-12 text-center">
      {/* The main message. */}
      <p className="text-base font-medium text-heading">{title}</p>
      {/* Optional hint in grey under it. */}
      {hint && <p className="mt-1 max-w-sm text-sm text-muted">{hint}</p>}
      {/* Optional button, for example "Post an announcement". */}
      {action && <div className="mt-5">{action}</div>}
    </div>
  )
}

/** Loading placeholder: grey pulsing bars shaped like the content that is coming. It feels faster than a spinner. */
export function Skeleton({ rows = 4, className }: { rows?: number; className?: string }) {
  return (
    // role="status" + aria-busy tell screen readers that this area is loading.
    <div className="grid gap-3" role="status" aria-busy>
      {/* Hidden text (sr-only = visible only to screen readers) so they say "Loading" instead of nothing. */}
      <span className="sr-only">Loading</span>
      {/* Array.from({ length: rows }) makes an array with "rows" empty slots, so we can draw one bar per slot.
          Each bar is 64 px high (h-16) and pulses (animate-pulse). The bars are decorative, so aria-hidden.
          className lets the page change the bar shape, for example a different height. */}
      {Array.from({ length: rows }).map((_, i) => <div key={i} aria-hidden className={cn('h-16 animate-pulse rounded-md bg-hover', className)} />)}
    </div>
  )
}

/**
 * Small spinning circle for buttons that are working.
 * It is a round border with the top side transparent, turned by animate-spin. border-current uses the text colour,
 * so it matches the button. role="status" and the hidden word "Working" tell screen readers something is happening.
 */
export function Spinner() { return <span role="status" className="inline-block size-4 animate-spin rounded-full border-2 border-current border-t-transparent"><span className="sr-only">Working</span></span> }

/**
 * Red box for a failed request. role="alert" makes screen readers announce it right away.
 * error is "unknown" because anything can be thrown: if it is a real Error we show its message,
 * otherwise a general sentence.
 */
export function ErrorBox({ error }: { error: unknown }) {
  return <div role="alert" className="rounded-md border border-danger/30 bg-danger-soft p-4 text-sm font-medium text-danger">{error instanceof Error ? error.message : 'Could not load this. Try again.'}</div>
}

/**
 * Upvote button with the vote count. Votes are final, so the button is disabled once the student voted.
 * Props: votes (the count), voted (this student already voted), disabled (the page can block it: own post, or a read-only view),
 * onVote (what to do on click), label (the name screen readers read, "Upvote" by default).
 */
export function VoteButton({ votes, voted, disabled, onVote, label = 'Upvote' }: { votes: number; voted: boolean; disabled?: boolean; onVote: () => void; label?: string }) {
  return (
    // type="button" so it never submits a form. aria-label names it, because it only shows a triangle and a number.
    // aria-pressed tells screen readers whether this toggle is on (already voted).
    // Disabled when already voted or when the page says so. Clicking it calls onVote.
    // Classes: a narrow column (triangle above the number). Voted: accent colours, no border.
    // Not voted: grey border, light hover background, and faded (opacity-60) if disabled.
    <button type="button" aria-label={label} aria-pressed={voted} disabled={voted || disabled} onClick={onVote}
      className={cn('flex w-10 shrink-0 flex-col items-center self-start rounded-sm border py-1 transition-colors disabled:cursor-default', voted ? 'border-transparent bg-accent-soft text-accent' : 'border-line-strong bg-surface hover:bg-hover disabled:opacity-60 disabled:hover:border-line-strong')}>
      {/* Up triangle drawn in SVG. fill="currentColor" paints it in the button's text colour. Decorative, so aria-hidden. */}
      <svg viewBox="0 0 16 16" className="size-3.5" fill="currentColor" aria-hidden><path d="M8 3l5 7H3z" /></svg>
      {/* The count. "num" gives same-width digits. */}
      <span className="num text-xs font-semibold">{votes}</span>
    </button>
  )
}

/**
 * A form field: label, then the control (input, select...), then an optional hint.
 * The hint is linked to the control with aria-describedby, so screen readers read it together with the field.
 */
export function Field({ label, children, hint }: { label: string; children: ReactNode; hint?: string }) {
  // useId gives an id that is unique on the page and stays the same between renders. It becomes the hint's id.
  const hintId = useId()
  // If there is a hint and the child is a real element, make a copy of the control with aria-describedby added,
  // pointing at the hint. cloneElement lets us add this prop without the page having to pass the id itself.
  // Otherwise keep the child as it is.
  const control = hint && isValidElement(children) ? cloneElement(children as ReactElement<{ 'aria-describedby'?: string }>, { 'aria-describedby': hintId }) : children
  return (
    // Wrapping the control in <label> links them: clicking the text focuses the field, and screen readers read the label.
    <label className="block">
      {/* The label text, styled by the .label class in index.css. */}
      <span className="label">{label}</span>
      {/* The control (with the extra attribute if there is a hint). */}
      {control}
      {/* The hint under the field, small and grey, with the id the control points to. */}
      {hint && <span id={hintId} className="mt-2 block text-xs text-faint">{hint}</span>}
    </label>
  )
}

/**
 * A row of toggle buttons where exactly one is selected (e.g. "This week | All time").
 * The generic type T means value, onChange and options all use the same string values, so TypeScript catches typos.
 */
export function Segmented<T extends string>({ value, onChange, options }: { value: T; onChange: (v: T) => void; options: { value: T; label: string }[] }) {
  return (
    // role="group" tells screen readers these buttons belong together.
    <div role="group" className="inline-flex rounded-sm border border-line bg-subtle p-1">
      {/* One button per option. Clicking it calls onChange with that option's value.
          aria-pressed marks the selected one, because colour alone is not enough for everyone.
          Selected: surface background (white in light mode), normal text and a thin ring. Others: grey text that darkens on hover. */}
      {options.map((o) => (
        <button key={o.value} type="button" aria-pressed={value === o.value} onClick={() => onChange(o.value)}
          className={cn('h-7 rounded-sm px-3 text-xs font-medium transition-colors', value === o.value ? 'bg-surface text-ink ring-1 ring-line' : 'text-muted hover:text-ink')}>
          {o.label}
        </button>
      ))}
    </div>
  )
}

/**
 * A number that counts smoothly to its new value when the value changes.
 * It does not animate on first display: it starts at the value it is given.
 */
export function CountUp({ value, className }: { value: number; className?: string }) {
  // n: the number shown right now (state).
  // from: the number the current animation starts from. It is a ref (useRef): a box that keeps a value between
  // renders, and changing it does not redraw the component.
  const [n, setN] = useState(value); const from = useRef(value)
  // useEffect runs code after React draws the component. Here it runs again every time "value" changes.
  useEffect(() => {
    // The value did not really change: no animation.
    if (from.current === value) return
    // Students who asked their system for less motion get the new number at once.
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) { setN(value); from.current = value; return }
    // start: when the animation began. a: the start number. d: duration, 500 ms.
    const start = performance.now(), a = from.current, d = 500
    // The id of the next planned frame, so we can cancel it.
    let raf = 0
    // One animation step. t is the current time.
    // p = progress from 0 to 1. e = "ease out cubic" of p (moves fast at first, slows down at the end).
    // Show the rounded number at that point. If not finished, plan the next step; when done, remember the end value.
    // requestAnimationFrame runs the next step right before the browser paints, about 60 times a second.
    const tick = (t: number) => { const p = Math.min(1, (t - start) / d), e = 1 - Math.pow(1 - p, 3); setN(Math.round(a + (value - a) * e)); if (p < 1) raf = requestAnimationFrame(tick); else from.current = value }
    // Start the animation. The returned function is the cleanup: React calls it if the value changes again or the
    // component is removed, and it cancels the planned frame so no old animation keeps running.
    raf = requestAnimationFrame(tick); return () => cancelAnimationFrame(raf)
  }, [value])
  // toLocaleString adds thousands separators (1,250). "num" uses same-width digits so the text does not wobble.
  return <span className={cn('num', className)}>{n.toLocaleString()}</span>
}
