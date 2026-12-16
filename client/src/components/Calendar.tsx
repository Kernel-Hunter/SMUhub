/**
 * Calendar: a grid of the current month with a coloured dot on days that have events.
 *
 * Where it fits: main.tsx -> providers -> App routes -> Shell -> pages (Home: small, Events: large and
 * clickable) -> Calendar (this file). It does not load data: the page passes which days have events.
 */
// cn() joins class names and skips the empty or false ones, so classes can depend on conditions.
import { cn } from '@/lib/utils'

/** Month grid with a dot on days that have events. */
// Props (the inputs the page gives this component):
// days: a Map from a day number (1..31) to the kind of event that day ('event', 'deadline' or 'club').
// size: 'sm' (default, small) or 'lg' (the big version).
// selected and onSelect: the chosen day and the function to call on a click. Only the Events page passes them,
// to filter its list by day; without onSelect the days are not clickable.
export default function Calendar({ days, size = 'sm', selected, onSelect }: { days: Map<number, string>; size?: 'sm' | 'lg'; selected?: number; onSelect?: (d: number) => void }) {
  // Today, plus the year and month to draw (months count from 0 = January).
  const now = new Date(), y = now.getFullYear(), m = now.getMonth()
  // first: how many empty cells before day 1. getDay() counts from Sunday = 0; "+ 6) % 7" makes Monday the first column.
  // total: number of days in this month. "Day 0" of next month is the last day of this month, a common JavaScript trick.
  const first = (new Date(y, m, 1).getDay() + 6) % 7, total = new Date(y, m + 1, 0).getDate()
  // All cells in order: zeros for the blank start, then 1, 2, ... total.
  const cells = [...Array(first).fill(0), ...Array.from({ length: total }, (_, i) => i + 1)]
  // Shortcut: true for the big version.
  const lg = size === 'lg'
  return (
    // A grid of 7 columns, one per weekday. More space and bigger text in the large version.
    <div className={cn('grid grid-cols-7 text-center', lg ? 'gap-2 text-sm' : 'gap-y-1 text-xs')}>
      {/* Weekday headings, Monday first: "Mon" in the large version, only the first letter ("M") in the small one. */}
      {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((d) => <span key={d} className="pb-1 font-medium text-faint">{lg ? d : d[0]}</span>)}
      {/* One cell per day, or per blank (d = 0). */}
      {cells.map((d, i) => {
        // kind: the event type on this day (undefined if none or blank).
        // today: is it today (gets the filled highlight). past: an earlier day of the month (greyed out).
        const kind = d ? days.get(d) : undefined, today = d === now.getDate(), past = d && d < now.getDate()
        // Clickable days are real <button>s (work with the keyboard and screen readers); everything else is a plain <span>.
        const Tag = onSelect && d ? 'button' : 'span'
        return (
          // Wrapper that centres the day circle in its grid cell. The index is the key because blanks repeat 0.
          <span key={i} className="grid place-items-center">
            {/* The day circle. Button-only props are added only when Tag is a button:
                type="button", a click that calls onSelect with this day, aria-pressed (true on the selected day),
                and aria-label with the full date like "14 March", plus ", has events" if there is a dot
                (the dot alone is invisible to screen readers).
                onSelect! ("!" tells TypeScript it is not undefined) is safe: Tag is only a button when onSelect exists.
                Classes: 40 px circles in the large version, 28 px in the small one. Today: filled accent with bold
                on-accent text. Selected day: inverted colours (text colour as fill). Other real days: light background on hover. Past days: lighter text. */}
            <Tag {...(Tag === 'button' ? { type: 'button' as const, onClick: () => onSelect!(d), 'aria-pressed': selected === d, 'aria-label': `${new Date(y, m, d).toLocaleDateString(undefined, { day: 'numeric', month: 'long' })}${kind ? ', has events' : ''}` } : {})}
              className={cn('num relative grid place-items-center rounded-full transition-colors', lg ? 'size-10' : 'size-7',
                today ? 'bg-accent-fill font-semibold text-on-accent' : selected === d ? 'bg-ink text-paper' : d ? 'hover:bg-hover' : '', past && !today && 'text-faint')}>
              {/* The day number (empty for blanks). Then the dot, if the day has an event and is not today
                  (today's filled circle already stands out): red for deadlines, grey for clubs, blue for other events.
                  It sits at the bottom of the circle (absolute bottom-1). */}
              {d || ''}{kind && !today && <span className={cn('absolute bottom-1 size-1 rounded-full', kind === 'deadline' ? 'bg-danger' : kind === 'club' ? 'bg-faint' : 'bg-accent')} />}
            </Tag>
          </span>)
      })}
    </div>
  )
}
