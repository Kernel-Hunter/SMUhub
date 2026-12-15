/**
 * Calendar: a grid of the current month with a coloured dot on days that have events.
 *
 * Where it fits: main.tsx -> providers -> App routes -> Shell -> pages (Home: small, Events: large and
 * clickable) -> Calendar (this file). It does not load data: the page passes which days have events.
 */
import { cn } from '@/lib/utils'

/** Month grid with a dot on days that have events. */
// Props: days maps a day number (1..31) to the kind of its event ('event', 'deadline' or 'club').
// size 'lg' is the big version. selected and onSelect make the days clickable (used on the Events page to filter).
export default function Calendar({ days, size = 'sm', selected, onSelect }: { days: Map<number, string>; size?: 'sm' | 'lg'; selected?: number; onSelect?: (d: number) => void }) {
  // Today, and the year and month (0 = January) to draw.
  const now = new Date(), y = now.getFullYear(), m = now.getMonth()
  // first: how many empty cells before day 1. getDay() counts from Sunday = 0; "+ 6) % 7" makes Monday the first column.
  // total: days in this month. Day 0 of next month is the last day of this month, a common JavaScript trick.
  const first = (new Date(y, m, 1).getDay() + 6) % 7, total = new Date(y, m + 1, 0).getDate()
  // All cells: zeros for the blank start, then 1, 2, ... total.
  const cells = [...Array(first).fill(0), ...Array.from({ length: total }, (_, i) => i + 1)]
  const lg = size === 'lg'
  return (
    // 7 columns, one per weekday.
    <div className={cn('grid grid-cols-7 text-center', lg ? 'gap-2 text-sm' : 'gap-y-1 text-xs')}>
      {/* Weekday headings: "Mon" in the large version, just "M" in the small one. */}
      {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((d) => <span key={d} className="pb-1 font-medium text-faint">{lg ? d : d[0]}</span>)}
      {/* One cell per day (or blank). */}
      {cells.map((d, i) => {
        // kind: event type on this day. today / past: for the highlight and the greyed-out old days.
        const kind = d ? days.get(d) : undefined, today = d === now.getDate(), past = d && d < now.getDate()
        // Clickable days are real <button>s (keyboard and screen reader friendly); otherwise a plain <span>.
        const Tag = onSelect && d ? 'button' : 'span'
        return (
          <span key={i} className="grid place-items-center">
            {/* Button-only props: aria-pressed marks the selected day, aria-label reads the full date and whether it has events
                (the dot alone is invisible to screen readers). onSelect! is safe because Tag is only a button when onSelect exists. */}
            <Tag {...(Tag === 'button' ? { type: 'button' as const, onClick: () => onSelect!(d), 'aria-pressed': selected === d, 'aria-label': `${new Date(y, m, d).toLocaleDateString(undefined, { day: 'numeric', month: 'long' })}${kind ? ', has events' : ''}` } : {})}
              className={cn('num relative grid place-items-center rounded-full transition-colors', lg ? 'size-10' : 'size-7',
                today ? 'bg-accent-fill font-semibold text-on-accent' : selected === d ? 'bg-ink text-paper' : d ? 'hover:bg-hover' : '', past && !today && 'text-faint')}>
              {/* The day number (nothing for blanks) and the dot: red for deadlines, grey for clubs, blue for events. */}
              {d || ''}{kind && !today && <span className={cn('absolute bottom-1 size-1 rounded-full', kind === 'deadline' ? 'bg-danger' : kind === 'club' ? 'bg-faint' : 'bg-accent')} />}
            </Tag>
          </span>)
      })}
    </div>
  )
}
