/**
 * Small helpers shared by many components and pages: joining CSS class names, formatting dates and file sizes,
 * labels for each category, department colours, the alumni page rules and the XP level formula.
 *
 * Where it fits: main.tsx -> providers -> App routes -> Shell -> pages -> (these helpers) -> api client -> server.
 * Pure functions only: the result depends only on the inputs, with no React and no network calls.
 * That makes them easy to test and safe to call from anywhere.
 * Used by App.tsx, Shell, the shared components and almost every page.
 */
// "import type" brings in TypeScript types only. Types disappear when the code is compiled, so this import
// adds nothing from api/types to the final JS file sent to the browser.
import type { ResourceKind, VoiceCategory, RentalCategory } from '@/api/types'

/**
 * Joins CSS class names with spaces and skips false, null and undefined.
 * It lets us write cn('btn', isActive && 'btn-primary'): when isActive is false, only "btn" is kept.
 * filter(Boolean) drops every "falsy" value (false, null, undefined, ""), then join(' ') builds one string.
 */
export const cn = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ')

/** Turns a timestamp (in milliseconds) into "just now", "5m ago", "3h ago", "2d ago", or a date when older than 30 days. */
export function timeAgo(t: number) {
  // Seconds between t and now. At least 1, so if the computer's clock is a bit behind the server's,
  // we never show a negative age.
  const s = Math.max(1, Math.round((Date.now() - t) / 1000))
  // Less than a minute.
  if (s < 60) return 'just now'
  // Convert to minutes, then hours, then days. Each line only returns if the value is still small enough
  // for that unit; otherwise we move on to the bigger unit on the next line.
  const m = Math.round(s / 60); if (m < 60) return `${m}m ago`
  const h = Math.round(m / 60); if (h < 24) return `${h}h ago`
  const d = Math.round(h / 24); if (d < 30) return `${d}d ago`
  // Older than about a month: a real date (for example "Dec 3, 2026" in English) reads better than "45d ago".
  // undefined as the language means "use the browser's language".
  return new Date(t).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })
}
/**
 * File size for people. 1048576 bytes is 1 MB (1024 x 1024).
 * From 1 MB up: megabytes with one decimal, like "2.4 MB". Below that: whole kilobytes, at least 1 (never "0 KB").
 */
export const formatSize = (b: number) => (b >= 1048576 ? `${(b / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`)
/** Short day label such as "Mon 14 Dec", in the browser's language. */
export const formatDay = (t: number) => new Date(t).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' })
/** Clock time such as "14:30", in the browser's language (12 or 24 hour clock, as the browser prefers). */
export const formatTime = (t: number) => new Date(t).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })
/** "Today", "Tomorrow", "In 3 days" or "Yesterday". Counted in calendar days (midnight to midnight), not in 24-hour blocks. */
export function daysUntil(t: number) {
  // Helper: moves a timestamp back to midnight of the same day. So 23:00 today and 01:00 tomorrow are 1 day apart,
  // even though they are only 2 hours apart.
  const day = (x: number) => { const d = new Date(x); d.setHours(0, 0, 0, 0); return d.getTime() }
  // Number of days between the two midnights. 86400000 ms is one day.
  // Rounding absorbs the 1-hour difference on the days the clocks change (daylight saving time).
  const d = Math.round((day(t) - day(Date.now())) / 86400000)
  // Pick the label. Anything in the past (d below 0) is shown as "Yesterday".
  return d < 0 ? 'Yesterday' : d === 0 ? 'Today' : d === 1 ? 'Tomorrow' : `In ${d} days`
}
/** Academic year of a date, for example "2026/27" from September 2026 to August 2027. Defaults to today. */
export function academicYear(t = Date.now()) {
  // getMonth() counts from 0 (January), so 8 is September. From September on, the academic year starts this
  // calendar year; before September we are still in the academic year that started last year.
  const d = new Date(t), y = d.getMonth() >= 8 ? d.getFullYear() : d.getFullYear() - 1
  // Second part: last two digits of the next year, padded with a zero if needed (so 2099 gives "2099/00").
  return `${y}/${String((y + 1) % 100).padStart(2, '0')}`
}

/**
 * Display name of each resource type.
 * Record<ResourceKind, string> is an object with exactly one entry per type: TypeScript complains if one is missing.
 */
export const KIND_LABEL: Record<ResourceKind, string> = { notes: 'Notes', exam: 'Past exam', summary: 'Summary', slides: 'Slides', tutorial: 'Tutorial' }
// Design choice: types and categories are told apart by their label, not by colour.
// Colour is kept for the accent colour and for states (active, error...).
/** Tailwind classes for a neutral grey chip: light grey background and muted text. */
const NEUTRAL = 'bg-subtle text-muted'
/** Chip classes per resource type. All neutral today; kept as a map so one type could get its own colour later. */
export const KIND_TONE: Record<ResourceKind, string> = { notes: NEUTRAL, exam: NEUTRAL, summary: NEUTRAL, slides: NEUTRAL, tutorial: NEUTRAL }
/** Display name of each Campus Voice category. */
export const VOICE_LABEL: Record<VoiceCategory, string> = { academics: 'Academics', facilities: 'Facilities', admin: 'Administration', 'campus-life': 'Campus life', praise: 'Praise', idea: 'Idea' }
/** Chip classes per Campus Voice category (all neutral, for the same reason as KIND_TONE). */
export const VOICE_TONE: Record<VoiceCategory, string> = { academics: NEUTRAL, facilities: NEUTRAL, admin: NEUTRAL, 'campus-life': NEUTRAL, praise: NEUTRAL, idea: NEUTRAL }
/** Display name of each rental category. Plural, because they are used as filter tabs. */
export const RENTAL_LABEL: Record<RentalCategory, string> = { calculator: 'Calculators', lab: 'Lab gear', books: 'Books', tech: 'Tech', other: 'Other' }

/**
 * Text to show for any caught error. In JavaScript you can throw any value, not only an Error object,
 * so if it is not an Error we fall back to a general message.
 */
export function errMsg(e: unknown) { return e instanceof Error ? e.message : 'Something went wrong. Try again.' }

/** One soft colour per department (a hex colour code), shown only as a small dot to tell courses apart. */
export const DEPT: Record<string, { dot: string }> = {
  'Computer Science': { dot: '#4f86a6' },
  Mathematics: { dot: '#7d72a8' },
  Physics: { dot: '#4a9690' },
  Engineering: { dot: '#b08350' },
  Languages: { dot: '#a86a78' },
  Business: { dot: '#6b8f5e' },
  Law: { dot: '#8f8257' },
}
/** Colour entry of a department. An unknown name falls back to Computer Science, so a new department never crashes the UI. */
export const deptOf = (d: string) => DEPT[d] ?? DEPT['Computer Science']
/**
 * Inline styles for a course-code tag, built from the department dot colour.
 * color-mix() is a CSS function that blends two colours. The text is 55% dot colour + 45% normal text colour,
 * so it is dark enough to pass the 4.5:1 contrast rule (readability standard) in light and dark themes.
 * The background is only 12% dot colour on the card colour (a light tint).
 */
export const deptTag = (dot: string) => ({ color: `color-mix(in srgb, ${dot} 55%, var(--text))`, background: `color-mix(in srgb, ${dot} 12%, var(--surface))` })

/**
 * Pages alumni cannot use: Rentals, and posting to Campus Voice (they can still read it).
 * The server refuses these for alumni too (server/src/middleware/blockAlumni.ts), so this list is only for the UI.
 */
export const ALUMNI_BLOCKED = ['/rentals', '/voice/new']
/**
 * True when this role may not open this link. Only the role 'alumni' is ever blocked.
 * The query string (after "?") is cut off first, so "/rentals?x=1" is still blocked.
 * Used by App (StudentsOnly), Shell and Palette (to hide links), and the Home, Threads and ThreadDetail pages.
 */
export const blockedFor = (role: string | undefined, to: string) => role === 'alumni' && ALUMNI_BLOCKED.includes(to.split('?')[0])

/**
 * Level from total XP. Level n starts at 20 x n x n XP (0, 20, 80, 180...), so each level needs more XP than the last.
 * Returns the level, the XP where it starts (lo) and where the next level starts (hi), and the progress (0 to 1).
 */
export function levelOf(xp: number) {
  // level: the reverse of 20 x n x n, which is n = floor(square root of (xp / 20)). Negative XP counts as 0.
  // lo: XP where this level starts. hi: XP where the next level starts.
  const level = Math.floor(Math.sqrt(Math.max(0, xp) / 20)), lo = level * level * 20, hi = (level + 1) ** 2 * 20
  // progress: how far the student is between lo and hi, as a fraction. It fills the XP bars (sidebar and Home page).
  return { level, lo, hi, progress: (xp - lo) / (hi - lo) }
}
