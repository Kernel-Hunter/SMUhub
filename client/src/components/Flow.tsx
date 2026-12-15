/**
 * Flow: decorative wavy lines (like sea contour lines) drawn in SVG behind dark header panels.
 *
 * Where it fits: main.tsx -> providers -> App routes -> Shell (sidebar XP card) and the Home page hero -> Flow.
 * Pure decoration: no data, no interaction, hidden from screen readers.
 */
import { cn } from '@/lib/utils'

/** A smooth sine line built from quadratic curves, from x=0 to at least `width`. */
// Builds an SVG path string. y: the middle height, amp: how high the waves go, period: length of one full wave.
function wave(y: number, amp: number, period: number, width = 600 + period) {
  const half = period / 2
  // M = move to the start. Q = one curve up and back down over half a wave (the control point is amp above the line).
  let d = `M0 ${y} Q${half / 2} ${y - amp} ${half} ${y}`
  // T repeats the previous curve mirrored, so each half wave alternates up and down. Repeat until past the width.
  for (let x = period; x <= width; x += half) d += ` T${x} ${y}`
  return d
}

/** The six lines: height, wave size, wave length and opacity. Different values so they do not look copy-pasted. */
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
    // preserveAspectRatio="none" stretches the drawing to any box size. The CSS mask fades both ends to transparent.
    // pointer-events-none so it never blocks clicks on the content above it.
    <svg viewBox="0 0 600 200" preserveAspectRatio="none" aria-hidden
      className={cn('pointer-events-none absolute inset-y-0 right-0 h-full w-[75%] [mask-image:linear-gradient(90deg,transparent,#000_40%,#000_85%,transparent)]', className)}>
      {/* One path per line. currentColor uses the text colour set by the parent. non-scaling-stroke keeps the
          lines the same thickness even though the SVG is stretched. */}
      {LINES.map((l, i) => (
        <path key={i} d={wave(l.y, l.amp, l.period)} fill="none" stroke="currentColor" strokeWidth={1.25} strokeOpacity={l.op} vectorEffect="non-scaling-stroke" strokeLinecap="round" />
      ))}
    </svg>
  )
}
