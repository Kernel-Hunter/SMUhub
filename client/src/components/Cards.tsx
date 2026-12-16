/**
 * List rows for the two main kinds of content: a shared file (ResourceCard) and a question or Campus
 * Voice post (ThreadCard), plus FileBadge, the coloured tile that shows the file type.
 *
 * Where it fits: main.tsx -> providers -> App routes -> Shell -> pages -> Cards (this file).
 * Pure display: the page loads the data and passes one item per card as a prop (an input value of the
 * component). Used by Home, Resources, ResourceDetail, Upload, Threads and Course.
 */
// Link: a link that changes the page inside the app without reloading the whole website.
import { Link } from 'react-router-dom'
// Icons drawn as SVG (lucide icon set).
import { BadgeCheck, ChevronRight, Download, MessageSquare, ThumbsUp } from 'lucide-react'
// The shapes of a shared file and of a thread, as the API returns them.
import type { Resource, Thread } from '@/api/types'
// Shared pieces from ui.tsx: the initials circle and the "Alumni" tag.
import { Avatar, AlumniBadge } from './ui'
// Labels and colours for file kinds and Voice categories, timeAgo ("3 h ago"), and cn() to join class names.
import { KIND_LABEL, VOICE_LABEL, VOICE_TONE, timeAgo, cn } from '@/lib/utils'


/**
 * Section colour (hue) per file extension, so a PDF and a slide deck are easy to tell apart at a glance.
 * The name matches a hue-* class in index.css (hue-rose, hue-blue...).
 */
const EXT_HUE: Record<string, string> = { pdf: 'rose', docx: 'blue', pptx: 'orange', xlsx: 'green', png: 'violet', jpg: 'violet' }

/** Small tile with the file extension ("PDF") in its colour. Unknown extensions use blue. size 'lg' is a taller tile. */
export function FileBadge({ ext, size = 'md' }: { ext: string; size?: 'md' | 'lg' }) {
  return (
    // hue-<colour> picks the colour (blue if the extension is not in EXT_HUE). "tile" draws the coloured square.
    // font-mono and uppercase show "PDF" in the code font. Size: 56x48 px for 'lg', 40x40 px otherwise.
    // aria-hidden: only a visual cue; the title and details next to it already describe the file.
    <span className={cn(`hue-${EXT_HUE[ext] ?? 'blue'}`, 'tile font-mono font-semibold uppercase', size === 'lg' ? 'h-14 w-12 text-xs' : 'h-10 w-10 text-xs')} aria-hidden>{ext}</span>
  )
}

/** One shared file in a list. The whole row is one link to the file's page, so it is a single Tab stop for keyboard users. */
export function ResourceCard({ r }: { r: Resource }) {
  return (
    // Link to /resources/<id>. The background changes slightly on hover.
    // "group" lets child elements react when the whole row is hovered (the arrow on the right appears).
    <Link to={`/resources/${r.id}`} className="group flex items-center gap-4 bg-surface px-4 py-3 transition-colors hover:bg-bg">
      {/* Left: the coloured file-type tile. */}
      <FileBadge ext={r.ext} />
      {/* Middle column. min-w-0 lets it shrink, so "truncate" can cut long text with "..." instead of overflowing. */}
      <span className="min-w-0 flex-1">
        {/* First line: the title (cut to one line), then a blue check icon only if the file is verified.
            aria-label="Verified" gives the icon a name for screen readers. */}
        <span className="flex items-center gap-2"><span className="truncate text-sm font-medium">{r.title}</span>{r.verified && <BadgeCheck size={14} className="shrink-0 text-accent" aria-label="Verified" />}</span>
        {/* Second line, small and grey: course code (code font, darker), file kind ("Past exam"), uploader name
            (the only part that may be cut), and how long ago it was shared (lighter). */}
        <span className="mt-1 flex min-w-0 items-center gap-x-3 text-xs text-muted"><span className="mono font-medium text-ink">{r.courseCode}</span><span className="shrink-0">{KIND_LABEL[r.kind]}</span><span className="min-w-0 truncate">{r.uploader.name}</span><span className="shrink-0 text-faint">{timeAgo(r.createdAt)}</span></span>
      </span>
      {/* Right: "found helpful" and download counts. hidden on phones, shown as flex from the "sm" size up.
          The icons are hidden from screen readers and replaced by sr-only words (visible to screen readers only),
          so they hear "Downloads: 12" instead of just "12". title shows the same word as a tooltip on hover. */}
      <span className="num hidden items-center gap-4 text-xs text-muted sm:flex">
        <span className="flex w-10 items-center gap-1" title="Found helpful"><ThumbsUp size={14} aria-hidden /><span className="sr-only">Found helpful:</span>{r.helpful}</span>
        <span className="flex w-12 items-center gap-1" title="Downloads"><Download size={14} aria-hidden /><span className="sr-only">Downloads:</span>{r.downloads}</span>
      </span>
      {/* Arrow, invisible until the row is hovered (group-hover). On touch screens (no hover) it is removed,
          because it could never appear there. Decorative, so aria-hidden. */}
      <ChevronRight size={16} className="text-faint opacity-0 transition-opacity group-hover:opacity-100 [@media(hover:none)]:hidden" aria-hidden />
    </Link>
  )
}

/** One question or Campus Voice post in a list: votes on the left, title, preview and details on the right. */
export function ThreadCard({ t }: { t: Thread }) {
  // Questions live under /qa, Voice posts under /voice.
  const base = t.kind === 'question' ? '/qa' : '/voice'
  return (
    // The whole row links to the thread page, e.g. /qa/<id>.
    <Link to={`${base}/${t.id}`} className="group flex gap-4 bg-surface px-4 py-4 transition-colors hover:bg-bg">
      {/* Left: a small up triangle (SVG, decorative) above the vote count.
          aria-label reads "12 votes" instead of a bare number next to a triangle. */}
      <span className="flex w-9 shrink-0 flex-col items-center pt-1 text-muted" aria-label={`${t.votes} votes`}><svg viewBox="0 0 12 12" className="size-2.5" fill="currentColor" aria-hidden><path d="M6 2l4.5 6h-9z" /></svg><span className="num text-sm font-semibold text-ink">{t.votes}</span></span>
      {/* Right: the text column. min-w-0 lets it shrink so long text is cut instead of overflowing. */}
      <span className="min-w-0 flex-1">
        {/* Title, then a one-line preview of the text (line-clamp-1 cuts the rest with "..."). */}
        <span className="block text-sm font-medium leading-snug">{t.title}</span>
        <span className="mt-1 line-clamp-1 text-xs text-muted">{t.body}</span>
        {/* Details row. flex-wrap lets items go to a second line on small screens. */}
        <span className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted">
          {/* Course code chip, only for questions about a course. */}
          {t.courseCode && <span className="chip num">{t.courseCode}</span>}
          {/* Voice category chip, with that category's label and colour. */}
          {t.category && <span className={cn('chip', VOICE_TONE[t.category])}>{VOICE_LABEL[t.category]}</span>}
          {/* Green "Solved" chip when a question has an accepted answer. */}
          {t.solved && <span className="chip bg-success-soft text-success">Solved</span>}
          {/* Author: small avatar, then the name and the Alumni tag, or "Anonymous" when there is no author. */}
          <span className="flex items-center gap-2"><Avatar user={t.author} size={16} />{t.author ? <>{t.author.name}<AlumniBadge user={t.author} /></> : 'Anonymous'}</span>
          {/* Reply count: icon hidden from screen readers, which hear "Replies:" instead. */}
          <span className="flex items-center gap-1" title="Replies"><MessageSquare size={14} aria-hidden /><span className="sr-only">Replies:</span>{t.replyCount}</span>
          {/* How long ago it was posted. */}
          <span className="text-faint">{timeAgo(t.createdAt)}</span>
        </span>
      </span>
    </Link>
  )
}
