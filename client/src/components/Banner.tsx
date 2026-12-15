/**
 * Banner: the big header at the top of a section page (Library, Questions, Leaderboard...), with the
 * section label and colour, the title, a subtitle, action buttons and an optional row of figures.
 *
 * Where it fits: main.tsx -> providers -> App routes -> Shell -> pages -> Banner (this file).
 * Pure display component: no data loading. Used by Resources, Upload, Threads, Compose, Courses, Course,
 * Events, Rentals, Leaderboard and Settings.
 */
import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'

/** Section colour. Each area of the app keeps one muted hue (see .hue-* in index.css). */
export type Tone = 'blue' | 'violet' | 'orange' | 'rose' | 'green' | 'gold' | 'plum'

/**
 * Page header: section label in its hue, a Newsreader title, context line, actions, and figures in one quiet strip.
 */
// Props: tone (colour), icon and label (small section name), title, sub (one line of context),
// stats (list of [label, value] pairs), action (buttons), children (anything extra at the end).
export default function Banner({ tone = 'blue', icon, label, title, sub, stats, action, children }: {
  tone?: Tone; icon: ReactNode; label: string; title: ReactNode; sub?: string
  stats?: [string, ReactNode][]; action?: ReactNode; children?: ReactNode
}) {
  return (
    // The hue-* class sets CSS variables (--hue...) that text-hue and tile below read. "rise" plays the entrance animation.
    <header className={cn(`hue-${tone}`, 'rise mb-10 flex flex-wrap items-end justify-between gap-x-10 gap-y-6 border-b border-line pb-8')}>
      {/* Left: label, title, subtitle and buttons. */}
      <div className="min-w-0 max-w-2xl">
        {/* Section label with its icon tile. The icon is decorative, the label text already names the section. */}
        <p className="flex items-center gap-2 text-sm font-medium text-hue"><span className="tile size-6 rounded-md [&_svg]:size-3.5" aria-hidden>{icon}</span>{label}</p>
        {/* The page's one h1, for screen readers and search engines. */}
        <h1 className="mt-4 text-[34px] leading-[40px] sm:text-[40px] sm:leading-[46px]">{title}</h1>
        {sub && <p className="mt-3 max-w-xl text-[15px] leading-6 text-muted">{sub}</p>}
        {action && <div className="mt-6 flex flex-wrap gap-2">{action}</div>}
      </div>
      {/* Right: the figures. A description list (dl/dt/dd) is the right HTML for "label: value" pairs.
          flex-col-reverse shows the number above its label while the HTML keeps label first for screen readers. */}
      {stats && (
        <dl className="grid w-full auto-cols-fr grid-flow-col divide-x divide-line rounded-xl border border-line bg-surface shadow-card sm:flex sm:w-auto">
          {stats.map(([l, v]) => (
            <div key={l} className="flex min-w-0 flex-col-reverse px-3 py-3.5 sm:min-w-28 sm:px-5">
              <dt className="text-xs text-muted [overflow-wrap:anywhere]">{l}</dt>
              <dd className="num display text-[28px] leading-8 text-heading">{v}</dd>
            </div>
          ))}
        </dl>
      )}
      {children}
    </header>
  )
}

/** Class names for the main button inside a Banner. */
export const bannerBtn = 'btn btn-primary h-9'
/** Class names for a secondary button inside a Banner. */
export const bannerGhost = 'btn btn-secondary h-9'
