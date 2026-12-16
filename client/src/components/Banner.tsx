/**
 * Banner: the big header at the top of a section page (Library, Questions, Leaderboard...), with the
 * section label and colour, the title, a subtitle, action buttons and an optional row of figures.
 *
 * Where it fits: main.tsx -> providers -> App routes -> Shell -> pages -> Banner (this file).
 * Pure display component: no data loading. Used by Resources, Upload, Threads, Compose, Courses, Course,
 * Events, Rentals, Leaderboard and Settings.
 */
// ReactNode: the type for "anything React can draw" (text, an element, a list...).
import type { ReactNode } from 'react'
// cn() joins class names and skips empty ones.
import { cn } from '@/lib/utils'

/** Section colour. Each area of the app keeps one muted hue (see the hue-* classes in index.css). */
export type Tone = 'blue' | 'violet' | 'orange' | 'rose' | 'green' | 'gold' | 'plum'

/**
 * Page header: section label in its colour, a title in the Newsreader font, one line of context, the actions,
 * and the figures in one quiet strip on the right.
 */
// Props (the inputs the page gives this component):
// tone (section colour, blue by default), icon and label (small section name), title, sub (one line of context),
// stats (list of [label, value] pairs), action (buttons), children (anything extra, added at the end).
export default function Banner({ tone = 'blue', icon, label, title, sub, stats, action, children }: {
  tone?: Tone; icon: ReactNode; label: string; title: ReactNode; sub?: string
  stats?: [string, ReactNode][]; action?: ReactNode; children?: ReactNode
}) {
  return (
    // The hue-<tone> class sets CSS variables (--hue, --hue-ink...: named values defined in index.css) that
    // "text-hue" and "tile" below read, so the label and icon take the section colour.
    // "rise" plays the entrance animation. flex-wrap puts the figures under the text on narrow screens.
    // A bottom border (border-b) separates the header from the page.
    <header className={cn(`hue-${tone}`, 'rise mb-10 flex flex-wrap items-end justify-between gap-x-10 gap-y-6 border-b border-line pb-8')}>
      {/* Left: label, title, subtitle and buttons. min-w-0 lets it shrink, max-w-2xl keeps lines readable. */}
      <div className="min-w-0 max-w-2xl">
        {/* Section label in the section colour, after a small coloured tile holding the icon.
            [&_svg]:size-3.5 sets the size of the icon inside the tile. The tile is decorative (aria-hidden),
            because the label text already names the section. */}
        <p className="flex items-center gap-2 text-sm font-medium text-hue"><span className="tile size-6 rounded-md [&_svg]:size-3.5" aria-hidden>{icon}</span>{label}</p>
        {/* The page's only h1, for screen readers and search engines. 34 px on phones, 40 px from "sm" up. */}
        <h1 className="mt-4 text-[34px] leading-[40px] sm:text-[40px] sm:leading-[46px]">{title}</h1>
        {/* Subtitle in grey, only if given. */}
        {sub && <p className="mt-3 max-w-xl text-[15px] leading-6 text-muted">{sub}</p>}
        {/* Action buttons in a row that can wrap, only if given. */}
        {action && <div className="mt-6 flex flex-wrap gap-2">{action}</div>}
      </div>
      {/* Right: the figures. A description list (dl/dt/dd) is the right HTML for "label: value" pairs.
          On phones it is a full-width grid with equal columns side by side (grid-flow-col auto-cols-fr);
          from "sm" up it becomes a row (sm:flex) as wide as its content. divide-x draws a line between items. */}
      {stats && (
        <dl className="grid w-full auto-cols-fr grid-flow-col divide-x divide-line rounded-xl border border-line bg-surface shadow-card sm:flex sm:w-auto">
          {/* One box per [label, value] pair. The label is used as the React key (each label is unique).
              flex-col-reverse shows the number above its label, while the HTML keeps the label first for screen readers. */}
          {stats.map(([l, v]) => (
            <div key={l} className="flex min-w-0 flex-col-reverse px-3 py-3.5 sm:min-w-28 sm:px-5">
              {/* The label, small and grey. [overflow-wrap:anywhere] lets a long word break instead of overflowing. */}
              <dt className="text-xs text-muted [overflow-wrap:anywhere]">{l}</dt>
              {/* The value, big, in the display font with same-width digits. */}
              <dd className="num display text-[28px] leading-8 text-heading">{v}</dd>
            </div>
          ))}
        </dl>
      )}
      {/* Anything extra the page passed inside <Banner>...</Banner>. */}
      {children}
    </header>
  )
}

/** Class names for the main button inside a Banner (blue filled button, 36 px high). */
export const bannerBtn = 'btn btn-primary h-9'
/** Class names for a secondary button inside a Banner (surface background with a border, 36 px high). */
export const bannerGhost = 'btn btn-secondary h-9'
