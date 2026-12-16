/**
 * Flow: decorative wavy lines (like sea contour lines) drawn in SVG behind dark header panels.
 *
 * Where it fits: main.tsx -> providers -> App routes -> Shell (sidebar XP card) and the Home page hero -> Flow.
 * Pure decoration: no data, no interaction, hidden from screen readers.
 */
// cn() joins class names, so the parent can add its own classes.
import { cn } from '@/lib/utils'

/**
 * A smooth wave line made of curves, from x = 0 to at least `width`.
 * Returns an SVG path string (the "d" attribute: a list of drawing commands).
 * y: the middle height of the wave. amp: how far the waves go up and down. period: length of one full wave.
 * width: how far to draw, 600 (the drawing width) plus one wave by default, so the line never stops too early.
 */
function wave(y: number, amp: number, period: number, width = 600 + period) {
  // Half a wave: one hump up or one hump down.
  const half = period / 2
  // "M" moves the pen to the start (0, y). "Q" draws one curve over half a wave: its control point is
  // amp above the line, so the curve bends up and comes back down to y.
  let d = `M0 ${y} Q${half / 2} ${y - amp} ${half} ${y}`
  // "T" draws the next curve as a mirror of the previous one, so the humps alternate up and down.
  // Add one every half wave until we are past the width.
  for (let x = period; x <= width; x += half) d += ` T${x} ${y}`
  return d
}

/**
 * The six lines: y (height), amp (wave size), period (wave length) and op (opacity, how see-through it is).
 * The values all differ, so the lines do not look copy-pasted.
 */
const LINES = [
  { y: 46, amp: 14, period: 240, op: 0.55 },
  { y: 70, amp: 22, period: 300, op: 0.35 },
  { y: 92, amp: 12, period: 200, op: 0.7 },
  { y: 116, amp: 26, period: 340, op: 0.3 },
  { y: 138, amp: 16, period: 260, op: 0.5 },
  { y: 160, amp: 20, period: 320, op: 0.25 },
]

/** Still contour lines in the current text colour, behind header content, fading out at both ends. */
export default function Flow({ className }: { className?: string }) {
  return (
    // The drawing uses a 600 x 200 coordinate box (viewBox). preserveAspectRatio="none" stretches it to any box size.
    // aria-hidden: decoration only, so screen readers skip it.
    // Classes: placed over the right 75% of the parent (absolute, full height). pointer-events-none so it never
    // blocks clicks on the content above it. The CSS mask is a left-to-right gradient that fades both ends
    // to transparent, so the lines appear and disappear softly. className: extra classes from the parent.
    <svg viewBox="0 0 600 200" preserveAspectRatio="none" aria-hidden
      className={cn('pointer-events-none absolute inset-y-0 right-0 h-full w-[75%] [mask-image:linear-gradient(90deg,transparent,#000_40%,#000_85%,transparent)]', className)}>
      {/* One path per line, with no fill (only the stroke). stroke="currentColor" uses the text colour set by
          the parent. strokeOpacity comes from LINES. vectorEffect="non-scaling-stroke" keeps the lines the same
          thickness even though the SVG is stretched. Round line ends look softer. */}
      {LINES.map((l, i) => (
        <path key={i} d={wave(l.y, l.amp, l.period)} fill="none" stroke="currentColor" strokeWidth={1.25} strokeOpacity={l.op} vectorEffect="non-scaling-stroke" strokeLinecap="round" />
      ))}
    </svg>
  )
}
