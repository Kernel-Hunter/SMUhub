/**
 * Small helpers shared by many components and pages: class name joining, date and size formatting,
 * labels for each category, department colours, alumni page rules and the XP level formula.
 *
 * Where it fits: main.tsx -> providers -> App routes -> Shell -> pages -> (these helpers) -> api client -> server.
 * Pure functions only: no React, no network calls. That makes them easy to test and safe to call anywhere.
 * Used by App.tsx, Shell, the shared components and almost every page.
 */
// Only types are imported, so this file adds nothing from api/types to the final bundle.
import type { ResourceKind, VoiceCategory, RentalCategory } from '@/api/types'

/**
 * Joins CSS class names and skips false, null and undefined.
 * Lets us write cn('btn', isActive && 'btn-primary') instead of building strings by hand.
 */
export const cn = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ')

/** Turns a timestamp (milliseconds) into "just now", "5m ago", "3h ago", "2d ago", or a date when older than 30 days. */
export function timeAgo(t: number) {
  // Seconds since t. At least 1, so a clock slightly ahead of the server never shows a negative age.
  const s = Math.max(1, Math.round((Date.now() - t) / 1000))
  // Under a minute.
  if (s < 60) return 'just now'
  // Minutes, then hours, then days: each step only runs if the previous unit is too small.
  const m = Math.round(s / 60); if (m < 60) return `${m}m ago`
  const h = Math.round(m / 60); if (h < 24) return `${h}h ago`
  const d = Math.round(h / 24); if (d < 30) return `${d}d ago`
  // Older than a month: a real date reads better than "45d ago". undefined = the browser's language.
  return new Date(t).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })
}
/** File size for people: "2.4 MB" from 1 MB (1048576 bytes) up, otherwise whole KB (never "0 KB"). */
export const formatSize = (b: number) => (b >= 1048576 ? `${(b / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`)
/** Short day label such as "Mon 14 Dec", in the browser's language. */
export const formatDay = (t: number) => new Date(t).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' })
/** Clock time such as "14:30", in the browser's language (12 or 24 hour). */
export const formatTime = (t: number) => new Date(t).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })
/** "Today", "Tomorrow", "In 3 days" or "Yesterday", counted in calendar days (midnight to midnight), not 24-hour blocks. */
export function daysUntil(t: number) {
  // Moves a timestamp back to midnight of the same day, so 23:00 today and 01:00 tomorrow are 1 day apart.
  const day = (x: number) => { const d = new Date(x); d.setHours(0, 0, 0, 0); return d.getTime() }
  // 86400000 ms = one day. Rounding absorbs the 1-hour shift on daylight saving days.
  const d = Math.round((day(t) - day(Date.now())) / 86400000)
  // Anything in the past is shown as "Yesterday".
  return d < 0 ? 'Yesterday' : d === 0 ? 'Today' : d === 1 ? 'Tomorrow' : `In ${d} days`
}
/** Academic year of a date, e.g. "2026/27" from September 2026 to August 2027. */
export function academicYear(t = Date.now()) {
  // getMonth() counts from 0, so 8 is September. Before September we are still in last year's academic year.
  const d = new Date(t), y = d.getMonth() >= 8 ? d.getFullYear() : d.getFullYear() - 1
  // Second part: last two digits of the next year, with a leading zero (2099/00 style).
  return `${y}/${String((y + 1) % 100).padStart(2, '0')}`
}

/** Display name of each resource type. Record<ResourceKind, ...> makes TypeScript complain if a type is missing. */
export const KIND_LABEL: Record<ResourceKind, string> = { notes: 'Notes', exam: 'Past exam', summary: 'Summary', slides: 'Slides', tutorial: 'Tutorial' }
// Types and categories are told apart by their label, not by colour (colour is for the accent and states).
/** Tailwind classes for a neutral grey chip. */
const NEUTRAL = 'bg-subtle text-muted'
/** Chip colours per resource type. All neutral today; kept as a map so a type could get its own colour later. */
export const KIND_TONE: Record<ResourceKind, string> = { notes: NEUTRAL, exam: NEUTRAL, summary: NEUTRAL, slides: NEUTRAL, tutorial: NEUTRAL }
/** Display name of each Campus Voice category. */
export const VOICE_LABEL: Record<VoiceCategory, string> = { academics: 'Academics', facilities: 'Facilities', admin: 'Administration', 'campus-life': 'Campus life', praise: 'Praise', idea: 'Idea' }
/** Chip colours per Campus Voice category (neutral, same reason as KIND_TONE). */
export const VOICE_TONE: Record<VoiceCategory, string> = { academics: NEUTRAL, facilities: NEUTRAL, admin: NEUTRAL, 'campus-life': NEUTRAL, praise: NEUTRAL, idea: NEUTRAL }
/** Display name of each rental category (plural, used as filter tabs). */
export const RENTAL_LABEL: Record<RentalCategory, string> = { calculator: 'Calculators', lab: 'Lab gear', books: 'Books', tech: 'Tech', other: 'Other' }

/** Message to show for any caught error. A thrown value is not always an Error, so we fall back to a generic text. */
export function errMsg(e: unknown) { return e instanceof Error ? e.message : 'Something went wrong. Try again.' }

/** One muted colour per department, shown only as a small dot to tell courses apart. */
export const DEPT: Record<string, { dot: string }> = {
  'Computer Science': { dot: '#4f86a6' },
  Mathematics: { dot: '#7d72a8' },
  Physics: { dot: '#4a9690' },
  Engineering: { dot: '#b08350' },
  Languages: { dot: '#a86a78' },
  Business: { dot: '#6b8f5e' },
  Law: { dot: '#8f8257' },
}
/** Colour entry of a department. Unknown names fall back to Computer Science, so the UI never crashes on a new department. */
export const deptOf = (d: string) => DEPT[d] ?? DEPT['Computer Science']
/** Course-code tag colours: the department dot mixed toward the text colour, so the code passes 4.5:1 in both themes. */
export const deptTag = (dot: string) => ({ color: `color-mix(in srgb, ${dot} 55%, var(--text))`, background: `color-mix(in srgb, ${dot} 12%, var(--surface))` })

/** Pages alumni cannot use: Rentals, and posting to Campus Voice (they can still read it). The server refuses them too (server/src/middleware/blockAlumni.ts). */
export const ALUMNI_BLOCKED = ['/rentals', '/voice/new']
/**
 * True when this role may not open this link. The query string is cut off first, so "/rentals?x=1" is still blocked.
 * Used by App (StudentsOnly), Shell and Palette (to hide links), and the Home, Threads and ThreadDetail pages.
 */
export const blockedFor = (role: string | undefined, to: string) => role === 'alumni' && ALUMNI_BLOCKED.includes(to.split('?')[0])

/** Level from total XP: level n starts at 20*n^2 XP. Returns the level, the XP range of that level and the progress (0..1). */
export function levelOf(xp: number) {
  // Inverse of 20*n^2: n = floor(sqrt(xp / 20)). Each level needs more XP than the one before.
  // lo and hi are the XP where this level starts and where the next one starts. Negative XP counts as 0.
  const level = Math.floor(Math.sqrt(Math.max(0, xp) / 20)), lo = level * level * 20, hi = (level + 1) ** 2 * 20
  // progress drives the level ring: how far between lo and hi the student is.
  return { level, lo, hi, progress: (xp - lo) / (hi - lo) }
}
