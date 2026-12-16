/**
 * The search palette (Cmd/Ctrl+K): one box to jump to a page, start an action, or find a file or a thread.
 *
 * Where it fits: main.tsx -> providers -> App routes -> Shell (owns the open state and the shortcut) -> Palette
 * (this file) -> api.resources.list and api.threads.list -> server.
 * All results are in one list that works fully with the keyboard: arrows to move, Enter to open, Escape to close.
 */
// React hooks: useState (values that re-draw the component), useRef (holds the input element), useEffect (code
// that runs after drawing), useMemo (remembers a computed value until its inputs change).
import { useEffect, useMemo, useRef, useState } from 'react'
// useNavigate: change page from code.
import { useNavigate } from 'react-router-dom'
// useQuery: fetch server data and keep it in the React Query cache (an in-memory store of server answers).
import { useQuery } from '@tanstack/react-query'
// Icons (small SVG drawings) from the lucide set.
import { BookOpen, CornerDownLeft, GraduationCap, HelpCircle, Megaphone, Search, CalendarDays, PackageOpen, Trophy, Home, Upload, Plus } from 'lucide-react'
// The API client (functions that call the server).
import { api } from '@/api/client'
// useAuth: the signed-in student, used here for their role.
import { useAuth } from '@/auth/AuthContext'
// blockedFor: true for pages alumni may not use.
import { blockedFor } from '@/lib/utils'

/** One row of the result list. hint is the small grey text on the right; to is the URL to open; icon is drawn on the left. */
type Item = { id: string; label: string; hint: string; to: string; icon: typeof Search }
/** Fixed entries: every main page ("Go to") and the create actions ("Action"). They are filtered by the typed text. */
const PAGES: Item[] = [
  { id: 'p-home', label: 'Home', hint: 'Go to', to: '/', icon: Home },
  { id: 'p-courses', label: 'Courses', hint: 'Go to', to: '/courses', icon: GraduationCap },
  { id: 'p-lib', label: 'Library', hint: 'Go to', to: '/resources', icon: BookOpen },
  { id: 'p-qa', label: 'Questions', hint: 'Go to', to: '/qa', icon: HelpCircle },
  { id: 'p-voice', label: 'Campus Voice', hint: 'Go to', to: '/voice', icon: Megaphone },
  { id: 'p-ev', label: 'Calendar & news', hint: 'Go to', to: '/events', icon: CalendarDays },
  { id: 'p-rent', label: 'Rentals', hint: 'Go to', to: '/rentals', icon: PackageOpen },
  { id: 'p-rank', label: 'Leaderboard', hint: 'Go to', to: '/leaderboard', icon: Trophy },
  { id: 'a-up', label: 'Share a file', hint: 'Action', to: '/resources/new', icon: Upload },
  { id: 'a-ask', label: 'Ask a question', hint: 'Action', to: '/qa/new', icon: Plus },
  { id: 'a-voice', label: 'Post to Campus Voice', hint: 'Action', to: '/voice/new', icon: Plus },
]

/** The dialog. Shell passes two props (values from the parent): open (show it or not) and onClose (function to close it). */
export default function Palette({ open, onClose }: { open: boolean; onClose: () => void }) {
  // nav: change page from code. role: the student's role (for example 'alumni'), used to hide blocked pages.
  const nav = useNavigate(); const role = useAuth().me?.role
  // State. q: the text typed in the box. i: index (position) of the highlighted row in the list.
  const [q, setQ] = useState(''); const [i, setI] = useState(0)
  // Ref to the search input, to put focus in it when the palette opens.
  const ref = useRef<HTMLInputElement>(null)
  // The typed text without spaces at the start and end.
  const term = q.trim()
  // Search files and threads on the server. "enabled" makes each query run only when the palette is open and at
  // least 2 characters are typed (1 letter would match almost everything).
  // The query key (the name the result is cached under) includes the search term, so each term is cached
  // separately: deleting letters back to an earlier term shows its results at once.
  // res: files (resources). th: threads. Questions and Campus Voice posts come from two separate requests, so the
  // two answers are awaited one after the other and joined into one array with the spread operator (...).
  const res = useQuery({ queryKey: ['palette', 'res', term], queryFn: () => api.resources.list({ q: term }), enabled: open && term.length > 1 })
  const th = useQuery({ queryKey: ['palette', 'th', term], queryFn: async () => [...(await api.threads.list('question', { q: term })), ...(await api.threads.list('voice', { q: term }))], enabled: open && term.length > 1 })
  // Build the result list. useMemo only rebuilds it when the term, the results or the role change.
  // Order: up to 5 files, then up to 5 threads, then the matching fixed pages.
  const items = useMemo<Item[]>(() => {
    // Fixed pages: first drop the ones this role cannot use, then keep those whose label contains the text
    // (case is ignored by comparing in lowercase). With no text typed, all are kept.
    const pages = PAGES.filter((p) => !blockedFor(role, p.to)).filter((p) => !term || p.label.toLowerCase().includes(term.toLowerCase()))
    // Files: the first 5 results (an empty list before any answer), each turned into a row. The hint is the course code.
    const r: Item[] = (res.data ?? []).slice(0, 5).map((x) => ({ id: x.id, label: x.title, hint: x.courseCode, to: `/resources/${x.id}`, icon: BookOpen }))
    // Threads: the first 5, each turned into a row. For a question: hint "Question", URL /qa/<id>, question icon.
    // For a Campus Voice post: hint "Campus Voice", URL /voice/<id>, megaphone icon.
    const t: Item[] = (th.data ?? []).slice(0, 5).map((x) => ({ id: x.id, label: x.title, hint: x.kind === 'question' ? 'Question' : 'Campus Voice', to: `/${x.kind === 'question' ? 'qa' : 'voice'}/${x.id}`, icon: x.kind === 'question' ? HelpCircle : Megaphone }))
    // One array: files, then threads, then pages.
    return [...r, ...t, ...pages]
  }, [term, res.data, th.data, role])
  // Runs each time "open" changes.
  useEffect(() => {
    // Closed: nothing to set up.
    if (!open) return
    // Remember which element had focus before opening (the opener), to give focus back on close.
    const opener = document.activeElement as HTMLElement | null
    // Start with an empty search and the first row highlighted. The short timeout (20 ms) waits until the input
    // is on the screen before putting focus in it.
    setQ(''); setI(0); setTimeout(() => ref.current?.focus(), 20)
    // Cleanup, which runs when open turns false: if focus fell to <body> (nothing focused), give it back to the
    // opener, but only if that element is still on the page (isConnected).
    return () => { if (opener?.isConnected && document.activeElement === document.body) opener.focus() }
  }, [open])
  // When the search text changes: highlight the first result again.
  useEffect(() => setI(0), [term])
  // Closed: draw nothing. This comes after all the hooks, because hooks must run in the same order on every render.
  if (!open) return null
  /** Opens an item: close the palette, then go to its URL. Does nothing when there is no item (empty list). */
  const go = (it?: Item) => { if (!it) return; onClose(); nav(it.to) }
  return (
    // Full-screen layer above everything (z-70), with the box centred horizontally and placed 14% down the screen.
    // role="dialog" + aria-modal tell screen readers (programs that read the page aloud) that the page behind is inactive.
    <div className="fixed inset-0 z-[70] flex items-start justify-center px-4 pt-[14vh]" role="dialog" aria-modal aria-label="Search">
      {/* Dark see-through overlay behind the box. Clicking it closes the palette. */}
      <div className="absolute inset-0 bg-[var(--overlay)]" onClick={onClose} />
      {/* The box (card look from "popover", at most 576px wide). The key handler is on this box, so it works wherever
          focus is inside it. Key presses inside "bubble up" (travel up to parent elements) to here. */}
      <div className="popover relative w-full max-w-xl overflow-hidden" onKeyDown={(e) => {
        // Down arrow: highlight the next row, but never past the last one. preventDefault stops the input's cursor moving.
        if (e.key === 'ArrowDown') { e.preventDefault(); setI((v) => Math.min(v + 1, items.length - 1)) }
        // Up arrow: highlight the previous row, but never above the first one.
        if (e.key === 'ArrowUp') { e.preventDefault(); setI((v) => Math.max(v - 1, 0)) }
        // Enter: open the highlighted row.
        if (e.key === 'Enter') go(items[i])
        // Escape: close the palette.
        if (e.key === 'Escape') onClose()
      }}>
        {/* Search row with a line under it: a magnifier icon, the input and an "esc" key hint. */}
        <div className="flex items-center gap-3 border-b border-line px-4"><Search size={16} className="text-faint" aria-hidden />
          {/* The input. value + onChange make it "controlled": React state q always holds what is typed.
              autoFocus and the timeout above both put focus here. No visible label, so aria-label names it.
              outline-none and focus-visible:!outline-none: no focus ring on the input itself (it is the only field). */}
          <input ref={ref} autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search files, questions and pages" className="h-12 w-full bg-transparent py-3 text-base outline-none focus-visible:!outline-none placeholder:text-faint" aria-label="Search" /><span className="kbd" aria-hidden>esc</span></div>
        {/* Result list. At most half the screen high (50vh); it scrolls when longer. */}
        <ul className="max-h-[50vh] overflow-auto p-2">
          {/* Nothing found: say so, and suggest a course code, which matches most content. */}
          {items.length === 0 && <li className="px-3 py-8 text-center text-sm text-muted">Nothing matches “{term}”. Try a course code like CS224</li>}
          {/* One button per result (n is its position). Moving the mouse over a row highlights it, so the mouse and
              the keyboard share one highlight. Clicking opens it. The highlighted row (n === i) gets a grey
              background (bg-hover). Inside: the icon, the label (cut with "..." if too long), the grey hint, and an
              Enter-key icon only on the highlighted row, to show what Enter will open. */}
          {items.map((it, n) => { const Icon = it.icon; return (
            <li key={it.id}><button onMouseMove={() => setI(n)} onClick={() => go(it)} className={`flex w-full items-center gap-3 rounded-sm px-3 py-2 text-left text-sm ${n === i ? 'bg-hover' : ''}`}>
              <Icon size={16} className="shrink-0 text-muted" aria-hidden /><span className="min-w-0 flex-1 truncate">{it.label}</span><span className="text-xs text-faint">{it.hint}</span>{n === i && <CornerDownLeft size={14} className="text-faint" aria-hidden />}</button></li>) })}
        </ul>
      </div>
    </div>
  )
}
