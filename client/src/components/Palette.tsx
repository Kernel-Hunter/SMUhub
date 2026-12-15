/**
 * The search palette (Cmd/Ctrl+K): one box to jump to a page, start an action, or find a file or a thread.
 *
 * Where it fits: main.tsx -> providers -> App routes -> Shell (owns the open state and the shortcut) -> Palette
 * (this file) -> api.resources.list and api.threads.list -> server.
 * Results are shown in one list that works fully with the keyboard: arrows to move, Enter to open, Escape to close.
 */
import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { BookOpen, CornerDownLeft, GraduationCap, HelpCircle, Megaphone, Search, CalendarDays, PackageOpen, Trophy, Home, Upload, Plus } from 'lucide-react'
import { api } from '@/api/client'
import { useAuth } from '@/auth/AuthContext'
import { blockedFor } from '@/lib/utils'

/** One row of the result list. hint is the small grey text on the right; to is the URL to open. */
type Item = { id: string; label: string; hint: string; to: string; icon: typeof Search }
/** Fixed entries: every main page ("Go to") and the create actions ("Action"). Filtered by the search text. */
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

/** The dialog. Shell passes open (show or not) and onClose. */
export default function Palette({ open, onClose }: { open: boolean; onClose: () => void }) {
  const nav = useNavigate(); const role = useAuth().me?.role
  // q: the text typed. i: index of the highlighted row.
  const [q, setQ] = useState(''); const [i, setI] = useState(0)
  // The search input, to focus it when the palette opens.
  const ref = useRef<HTMLInputElement>(null)
  const term = q.trim()
  // Search files and threads on the server, only when open and at least 2 characters are typed (1 letter matches almost everything).
  // The search term is part of each query key, so every term is cached separately and typing back is instant.
  // Threads: questions and Voice posts are two endpoints, so the two results are joined into one list.
  const res = useQuery({ queryKey: ['palette', 'res', term], queryFn: () => api.resources.list({ q: term }), enabled: open && term.length > 1 })
  const th = useQuery({ queryKey: ['palette', 'th', term], queryFn: async () => [...(await api.threads.list('question', { q: term })), ...(await api.threads.list('voice', { q: term }))], enabled: open && term.length > 1 })
  // Build the result list. useMemo only rebuilds it when the term, the results or the role change.
  // Order: up to 5 files, up to 5 threads, then matching pages (pages the role cannot use are left out).
  const items = useMemo<Item[]>(() => {
    const pages = PAGES.filter((p) => !blockedFor(role, p.to)).filter((p) => !term || p.label.toLowerCase().includes(term.toLowerCase()))
    const r: Item[] = (res.data ?? []).slice(0, 5).map((x) => ({ id: x.id, label: x.title, hint: x.courseCode, to: `/resources/${x.id}`, icon: BookOpen }))
    const t: Item[] = (th.data ?? []).slice(0, 5).map((x) => ({ id: x.id, label: x.title, hint: x.kind === 'question' ? 'Question' : 'Campus Voice', to: `/${x.kind === 'question' ? 'qa' : 'voice'}/${x.id}`, icon: x.kind === 'question' ? HelpCircle : Megaphone }))
    return [...r, ...t, ...pages]
  }, [term, res.data, th.data, role])
  // Opens with an empty search; on close, focus goes back to whatever opened it.
  // The short timeout waits until the input is on screen before focusing it.
  // The cleanup runs when open turns false: if focus fell to <body>, give it back to the opener (if still on the page).
  useEffect(() => {
    if (!open) return
    const opener = document.activeElement as HTMLElement | null
    setQ(''); setI(0); setTimeout(() => ref.current?.focus(), 20)
    return () => { if (opener?.isConnected && document.activeElement === document.body) opener.focus() }
  }, [open])
  // New search text: highlight the first result again.
  useEffect(() => setI(0), [term])
  // Closed: render nothing. This comes after all hooks, because hooks must run in the same order every render.
  if (!open) return null
  /** Opens an item: close the palette, then go to its URL. Does nothing if the list is empty. */
  const go = (it?: Item) => { if (!it) return; onClose(); nav(it.to) }
  return (
    // Modal dialog: role="dialog" + aria-modal tell screen readers the page behind is inactive.
    <div className="fixed inset-0 z-[70] flex items-start justify-center px-4 pt-[14vh]" role="dialog" aria-modal aria-label="Search">
      {/* Dark overlay. Clicking it closes the palette. */}
      <div className="absolute inset-0 bg-[var(--overlay)]" onClick={onClose} />
      {/* The box. Key handling sits here so it works wherever focus is inside:
          arrows move the highlight (kept inside the list), Enter opens it, Escape closes. */}
      <div className="popover relative w-full max-w-xl overflow-hidden" onKeyDown={(e) => {
        if (e.key === 'ArrowDown') { e.preventDefault(); setI((v) => Math.min(v + 1, items.length - 1)) }
        if (e.key === 'ArrowUp') { e.preventDefault(); setI((v) => Math.max(v - 1, 0)) }
        if (e.key === 'Enter') go(items[i])
        if (e.key === 'Escape') onClose()
      }}>
        {/* Search field with an icon and an "esc" hint. aria-label names it, since there is no visible label. */}
        <div className="flex items-center gap-3 border-b border-line px-4"><Search size={16} className="text-faint" aria-hidden />
          <input ref={ref} autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search files, questions and pages" className="h-12 w-full bg-transparent py-3 text-base outline-none focus-visible:!outline-none placeholder:text-faint" aria-label="Search" /><span className="kbd" aria-hidden>esc</span></div>
        {/* Results. */}
        <ul className="max-h-[50vh] overflow-auto p-2">
          {/* Nothing found: suggest a course code, which matches most content. */}
          {items.length === 0 && <li className="px-3 py-8 text-center text-sm text-muted">Nothing matches “{term}”. Try a course code like CS224</li>}
          {/* One button per result. Moving the mouse over a row highlights it, so mouse and keyboard share one highlight.
              The Enter icon on the highlighted row shows what Enter will open. */}
          {items.map((it, n) => { const Icon = it.icon; return (
            <li key={it.id}><button onMouseMove={() => setI(n)} onClick={() => go(it)} className={`flex w-full items-center gap-3 rounded-sm px-3 py-2 text-left text-sm ${n === i ? 'bg-hover' : ''}`}>
              <Icon size={16} className="shrink-0 text-muted" aria-hidden /><span className="min-w-0 flex-1 truncate">{it.label}</span><span className="text-xs text-faint">{it.hint}</span>{n === i && <CornerDownLeft size={14} className="text-faint" aria-hidden />}</button></li>) })}
        </ul>
      </div>
    </div>
  )
}
