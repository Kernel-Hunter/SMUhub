import type { ResourceKind, VoiceCategory, RentalCategory } from '@/api/types'

export const cn = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ')

export function timeAgo(t: number) {
  const s = Math.max(1, Math.round((Date.now() - t) / 1000))
  if (s < 60) return 'just now'
  const m = Math.round(s / 60); if (m < 60) return `${m}m ago`
  const h = Math.round(m / 60); if (h < 24) return `${h}h ago`
  const d = Math.round(h / 24); if (d < 30) return `${d}d ago`
  return new Date(t).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })
}
export const formatSize = (b: number) => (b >= 1048576 ? `${(b / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`)
export const formatDay = (t: number) => new Date(t).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' })
export const formatTime = (t: number) => new Date(t).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })
/** "Today", "Tomorrow", "In 3 days" or "Yesterday", counted in calendar days (midnight to midnight), not 24-hour blocks. */
export function daysUntil(t: number) {
  const day = (x: number) => { const d = new Date(x); d.setHours(0, 0, 0, 0); return d.getTime() }
  const d = Math.round((day(t) - day(Date.now())) / 86400000)
  return d < 0 ? 'Yesterday' : d === 0 ? 'Today' : d === 1 ? 'Tomorrow' : `In ${d} days`
}
/** Academic year of a date, e.g. "2026/27" from September 2026 to August 2027. */
export function academicYear(t = Date.now()) {
  const d = new Date(t), y = d.getMonth() >= 8 ? d.getFullYear() : d.getFullYear() - 1
  return `${y}/${String((y + 1) % 100).padStart(2, '0')}`
}

export const KIND_LABEL: Record<ResourceKind, string> = { notes: 'Notes', exam: 'Past exam', summary: 'Summary', slides: 'Slides', tutorial: 'Tutorial' }
// Types and categories are told apart by their label, not by colour (colour is for the accent and states).
const NEUTRAL = 'bg-subtle text-muted'
export const KIND_TONE: Record<ResourceKind, string> = { notes: NEUTRAL, exam: NEUTRAL, summary: NEUTRAL, slides: NEUTRAL, tutorial: NEUTRAL }
export const VOICE_LABEL: Record<VoiceCategory, string> = { academics: 'Academics', facilities: 'Facilities', admin: 'Administration', 'campus-life': 'Campus life', praise: 'Praise', idea: 'Idea' }
export const VOICE_TONE: Record<VoiceCategory, string> = { academics: NEUTRAL, facilities: NEUTRAL, admin: NEUTRAL, 'campus-life': NEUTRAL, praise: NEUTRAL, idea: NEUTRAL }
export const RENTAL_LABEL: Record<RentalCategory, string> = { calculator: 'Calculators', lab: 'Lab gear', books: 'Books', tech: 'Tech', other: 'Other' }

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
export const deptOf = (d: string) => DEPT[d] ?? DEPT['Computer Science']
/** Course-code tag colours: the department dot mixed toward the text colour, so the code passes 4.5:1 in both themes. */
export const deptTag = (dot: string) => ({ color: `color-mix(in srgb, ${dot} 55%, var(--text))`, background: `color-mix(in srgb, ${dot} 12%, var(--surface))` })

/** Pages alumni cannot use: Rentals, and posting to Campus Voice (they can still read it). The server refuses them too (server/src/middleware/blockAlumni.ts). */
export const ALUMNI_BLOCKED = ['/rentals', '/voice/new']
export const blockedFor = (role: string | undefined, to: string) => role === 'alumni' && ALUMNI_BLOCKED.includes(to.split('?')[0])

/** Level from total XP: level n starts at 20*n^2 XP. Returns the level, the XP range of that level and the progress (0..1). */
export function levelOf(xp: number) {
  const level = Math.floor(Math.sqrt(Math.max(0, xp) / 20)), lo = level * level * 20, hi = (level + 1) ** 2 * 20
  return { level, lo, hi, progress: (xp - lo) / (hi - lo) }
}
