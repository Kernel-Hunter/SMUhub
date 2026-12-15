/**
 * The frame around every signed-in page: sidebar navigation, top bar (search, theme, notifications,
 * "New" menu), the mobile drawer, and the main area where the current page renders.
 *
 * Where it fits: main.tsx -> providers -> App routes -> Shell (this file) -> pages -> api client -> server.
 * App wraps all signed-in routes in <Shell>, so this file is rendered once and stays on screen while the
 * pages inside it change. It also owns the global shortcuts: Cmd/Ctrl+K opens the search palette.
 */
// React hooks used below: state, refs to DOM nodes, side effects, and memoised values.
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
// NavLink knows if its link is the current page (for the highlighted nav row). useNavigate changes page from code.
import { NavLink, Link, useLocation, useNavigate } from 'react-router-dom'
// Icon components (SVG) from the lucide icon set.
import { BookOpen, CalendarDays, HelpCircle, LayoutGrid, LogOut, Megaphone, Menu, Moon, Newspaper, PackageOpen, Plus, Search, Settings, Sun, Trophy, UserRound, X } from 'lucide-react'
import { useAuth } from '@/auth/AuthContext'
import { GraduationCap } from 'lucide-react'
import { Avatar } from './ui'
// The Cmd+K search dialog.
import Palette from './Palette'
// Decorative wave drawing inside the XP card.
import Flow from './Flow'
// Bell icon with the unread count and the notification list.
import NotificationBell from './Notifications'
import { blockedFor, cn, levelOf } from '@/lib/utils'

/**
 * Main navigation, in sidebar order. "end: true" on Home means it is only active on "/" exactly,
 * otherwise every URL (they all start with "/") would highlight Home. "hue" picks the section colour.
 */
const MAIN = [
  { to: '/', label: 'Home', icon: LayoutGrid, end: true, hue: 'blue' },
  { to: '/courses', label: 'Courses', icon: GraduationCap, hue: 'plum' },
  { to: '/resources', label: 'Library', icon: BookOpen, hue: 'blue' },
  { to: '/qa', label: 'Questions', icon: HelpCircle, hue: 'violet' },
  { to: '/voice', label: 'Campus Voice', icon: Megaphone, hue: 'orange' },
  { to: '/events', label: 'Calendar & news', icon: CalendarDays, hue: 'rose' },
  { to: '/rentals', label: 'Rentals', icon: PackageOpen, hue: 'green' },
  { to: '/leaderboard', label: 'Leaderboard', icon: Trophy, hue: 'gold' },
]
/** The "New" menu. Each letter works while the menu is open. */
// "?new=..." tells the Events and Rentals pages to open their create form straight away.
const NEW_ITEMS = [
  { to: '/resources/new', icon: BookOpen, label: 'Share a file', key: 'U' },
  { to: '/qa/new', icon: HelpCircle, label: 'Ask a question', key: 'Q' },
  { to: '/voice/new', icon: Megaphone, label: 'Post to Campus Voice', key: 'V' },
  { to: '/events?new=announcement', icon: Newspaper, label: 'Post an announcement', key: 'N' },
  { to: '/events?new=event', icon: CalendarDays, label: 'Add an event', key: 'E' },
  { to: '/rentals?new=item', icon: PackageOpen, label: 'Lend something', key: 'R' },
]
/** Section name in the top bar, keyed by the first part of the URL ("" is the home page "/"). */
const TITLES: Record<string, string> = { '': 'Home', resources: 'Library', qa: 'Questions', voice: 'Campus Voice', events: 'Calendar & news', rentals: 'Rentals', leaderboard: 'Leaderboard', settings: 'Settings', u: 'Profile', courses: 'Courses' }

/** SMU logo and app name, linking home. Also used by the sign-in pages (AuthLayout). */
export function Logo({ className }: { className?: string }) {
  return (
    // aria-label gives the link a clear name, since the image and text are inside it.
    <Link to="/" aria-label="SMUhub home" className={cn('flex items-center gap-3', className)}>
      {/* Official SMU mark, kept intact. Its background is transparent and blue on dark is hard to read,
          so in dark mode it sits on a small white rounded tile. */}
      <span className="grid size-8 shrink-0 place-items-center rounded-sm dark:bg-white dark:p-0.5">
        {/* width and height reserve the space before the image loads, so the layout does not jump. */}
        <img src="/smu-mark.png" alt="Logo South Mediterranean University" width={32} height={32} className="size-full object-contain" />
      </span>
      <span className="text-base font-medium text-heading">SMUhub</span>
    </Link>
  )
}

/** One sidebar link: icon tile and label. Uses NavLink so the current page gets the raised "nav-on" style. */
function Item({ to, label, icon: Icon, end, hue = 'blue' }: { to: string; label: string; icon: typeof Search; end?: boolean; hue?: string }) {
  return (
    // NavLink calls className and children with { isActive }, so the look can depend on being the current page.
    <NavLink to={to} end={end} className={({ isActive }) => cn(`hue-${hue}`, 'group relative flex h-9 min-w-0 items-center gap-3 rounded-lg px-3 text-sm font-medium transition-colors', isActive ? 'nav-on text-ink' : 'nav-row text-muted hover:text-ink')}>
      {({ isActive }) => <>
        {/* Icon takes the section colour when active or hovered. aria-hidden: the label already says it all. */}
        <span className={cn('grid size-6 shrink-0 place-items-center transition-colors', isActive ? 'text-hue' : 'group-hover:text-hue')}><Icon size={16} aria-hidden /></span>
        {/* truncate: a long label ends with "..." instead of widening the sidebar. */}
        <span className="truncate">{label}</span></>}
    </NavLink>
  )
}

/** Sidebar content. Shown fixed on desktop and inside the drawer on mobile. onNav closes the drawer after a click. */
function Sidebar({ onNav }: { onNav?: () => void }) {
  const { me, logout } = useAuth()
  // Shell only renders when signed in, but this keeps TypeScript sure that "me" exists below.
  if (!me) return null
  // Level, XP needed for the next level, and progress (0 to 1) for the bar.
  const { level, hi, progress } = levelOf(me.xp)
  // At least 4% so a new level still shows a small bit of bar instead of nothing.
  const pct = Math.max(4, progress * 100)
  // Layout: every block spans the same box (12px from the sidebar edges) and pads its content by 12px (px-3),
  // so logo, nav labels, section title, XP card and user row all line up on the same left and right edges.
  // Stacks are flex columns, not CSS grids: an implicit grid column grows to its widest child's min-content,
  // and nowrap (truncated) text made that wider than the sidebar.
  return (
    // A click anywhere inside (on a link) bubbles up here and closes the mobile drawer.
    <div className="flex h-full min-w-0 flex-col px-3 py-4" onClick={onNav}>
      {/* Logo. */}
      <div className="flex items-center justify-between gap-2 px-3"><Logo /></div>
      {/* Main navigation. Alumni do not see pages they cannot use. aria-label names this nav for screen readers. */}
      <nav className="mt-6 flex flex-col gap-0.5" aria-label="Main">{MAIN.filter((n) => !blockedFor(me.role, n.to)).map((n) => <Item key={n.to} {...n} />)}</nav>
      {/* Personal section: profile and settings. */}
      <p className="mt-8 px-3 pb-2 text-xs font-medium text-faint">You</p>
      <nav className="flex flex-col gap-1" aria-label="Account"><Item to={`/u/${me.id}`} label="Profile" icon={UserRound} /><Item to="/settings" label="Settings" icon={Settings} /></nav>
      {/* Bottom block. mt-auto pushes it to the bottom of the sidebar. */}
      <div className="mt-auto flex flex-col gap-2 pt-4">
        {/* XP card: level, XP count, progress bar and rank. Clicking it opens the leaderboard. */}
        <Link to="/leaderboard" className="night relative block overflow-hidden rounded-[10px] px-3 py-3 transition-colors hover:bg-[var(--night-2)]">
          <Flow className="w-full text-[#3fb0d0] opacity-40" />
          <div className="relative flex items-baseline justify-between gap-2"><span className="text-xs font-semibold">Level {level}</span><span className="num truncate text-xs text-white/70">{me.xp} / {hi} XP</span></div>
          {/* Progress bar. scaleX animates smoothly (transform is cheap for the browser). aria-hidden: the numbers above say the same. */}
          <div className="relative mt-2 h-1.5 overflow-hidden rounded-full bg-white/15" aria-hidden><span className="block h-full w-full origin-left rounded-full bg-[#3fb0d0] transition-transform duration-300 ease-out" style={{ transform: `scaleX(${pct / 100})` }} /></div>
          {/* rank is 0 until the student has any XP. */}
          <p className="relative mt-2 text-xs text-white/70">{me.rank ? `#${me.rank} on campus` : 'Share something to get ranked'}</p>
        </Link>
        {/* Signed-in student: avatar, name, major, and the sign-out button. title shows the full text on hover when it is cut off. */}
        <div className="flex items-center gap-3 rounded-md px-3 py-2 transition-colors hover:bg-hover">
          <Avatar user={me} size={28} />
          <span className="min-w-0 flex-1 leading-tight"><span className="block truncate text-sm font-medium" title={me.name}>{me.name}</span><span className="block truncate text-xs text-muted" title={me.major ? `${me.major}, year ${me.year}` : `Year ${me.year}`}>{me.major ? `${me.major}, year ${me.year}` : `Year ${me.year}`}</span></span>
          {/* stopPropagation: signing out should not also trigger the drawer's onNav click handler. */}
          <button type="button" aria-label="Sign out" title="Sign out" onClick={(e) => { e.stopPropagation(); logout() }} className="icon-btn -mr-1"><LogOut size={16} aria-hidden /></button>
        </div>
      </div>
    </div>
  )
}

/** The page frame. children is the current page chosen by the router in App. */
export default function Shell({ children }: { children: ReactNode }) {
  const { me } = useAuth()
  // menu: mobile drawer open or not. search: Cmd+K palette open or not.
  const [menu, setMenu] = useState(false); const [search, setSearch] = useState(false)
  // Start with the theme already on the page (index.html sets the "dark" class before React loads, to avoid a flash).
  const [dark, setDark] = useState(() => document.documentElement.classList.contains('dark'))
  // Current URL path. Changing page re-runs the effects that depend on it.
  const { pathname } = useLocation()
  // menuBtn: to give focus back when the drawer closes. drawer: to find links inside it. lastPath: the previous URL.
  const menuBtn = useRef<HTMLButtonElement>(null); const drawer = useRef<HTMLDivElement>(null); const lastPath = useRef(pathname)
  // Close the mobile drawer whenever the page changes.
  useEffect(() => { setMenu(false) }, [pathname])
  // After a client-side navigation, move focus to the new page so screen readers and keyboards start there.
  useEffect(() => {
    if (lastPath.current === pathname) return // first render (and StrictMode's second run)
    lastPath.current = pathname
    // preventScroll: focusing should not make the page jump.
    document.getElementById('main')?.focus({ preventScroll: true })
  }, [pathname])
  // Mobile menu: focus inside, Tab stays inside, Escape closes, focus goes back to the menu button.
  // This is a "focus trap", the standard behaviour for a modal dialog (WAI-ARIA dialog pattern).
  useEffect(() => {
    // Only while the drawer is open.
    if (!menu) return
    // Put focus on the first button or link in the drawer.
    drawer.current?.querySelector<HTMLElement>('button, a')?.focus()
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.preventDefault(); setMenu(false); return }
      if (e.key !== 'Tab' || !drawer.current) return
      // All focusable elements in the drawer, first and last.
      const f = [...drawer.current.querySelectorAll<HTMLElement>('a[href], button:not([disabled])')]
      const first = f[0], last = f[f.length - 1]
      // Shift+Tab on the first element wraps to the last, Tab on the last wraps to the first.
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last?.focus() }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first?.focus() }
    }
    window.addEventListener('keydown', onKey)
    // Cleanup when the drawer closes: stop listening, and if focus was lost (the focused element was removed), return it to the menu button.
    return () => { window.removeEventListener('keydown', onKey); if (document.activeElement === document.body) menuBtn.current?.focus() }
  }, [menu])
  // Stop the page behind the drawer from scrolling while the drawer is open.
  useEffect(() => { document.body.style.overflow = menu ? 'hidden' : '' }, [menu])
  // Global shortcut: Cmd+K (Mac) or Ctrl+K (Windows, Linux) opens or closes search. Added once, removed on unmount.
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); setSearch((v) => !v) } }
    window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k)
  }, [])
  /** Switches light/dark: updates state, the "dark" class on <html> (which swaps the CSS tokens), and remembers the choice. */
  const toggle = () => {
    const next = !dark; setDark(next)
    document.documentElement.classList.toggle('dark', next)
    // localStorage can throw (private mode, storage full). The theme still works for this visit, so we ignore it.
    try { localStorage.setItem('smuhub.theme', next ? 'dark' : 'light') } catch { /* ignore */ }
  }
  // Hooks above must always run in the same order, so this early return comes after them.
  if (!me) return null
  // "/resources/123" -> "resources" -> "Library". Unknown sections fall back to "SMUhub".
  const section = TITLES[pathname.split('/')[1] ?? ''] ?? 'SMUhub'
  return (
    <div className="min-h-dvh bg-shell">
      {/* Skip link: hidden until a keyboard user presses Tab, then lets them jump past the navigation to the page. */}
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-[100] focus:rounded-lg focus:bg-ink focus:px-3 focus:py-2 focus:text-paper">Skip to content</a>
      {/* Desktop sidebar, fixed on the left. Hidden below the lg breakpoint, where the drawer is used instead. */}
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-60 lg:block"><Sidebar /></aside>
      {/* Desktop: the page is a sheet inset 8px into the stone frame. This strip hides content scrolling above the sticky header. */}
      <div aria-hidden className="fixed right-0 top-0 z-30 hidden h-2 bg-shell lg:left-60 lg:block" />
      {/* The white "sheet" that holds the header and the page, pushed right of the sidebar on desktop. */}
      <div className="lg:py-2 lg:pl-60 lg:pr-2">
      <div className="min-h-dvh bg-bg lg:min-h-[calc(100dvh-16px)] lg:rounded-2xl lg:border lg:border-line lg:shadow-sheet">
        {/* Top bar. sticky: stays visible while the page scrolls. */}
        <header className="sticky top-0 z-20 border-b border-line bg-bg lg:top-2 lg:rounded-t-[17px]">
          <div className="mx-auto flex h-12 max-w-[1120px] items-center gap-2 px-4 sm:gap-3 sm:px-8">
            {/* Mobile only: opens the drawer. aria-expanded tells screen readers whether the menu is open. */}
            <button ref={menuBtn} type="button" className="icon-btn -ml-1 text-ink lg:hidden" aria-label="Open menu" aria-expanded={menu} onClick={() => setMenu(true)}><Menu size={18} aria-hidden /></button>
            {/* Breadcrumb: "SMUhub / Library". The "/" is decorative, so screen readers skip it. */}
            <span className="flex min-w-0 items-center gap-2 text-sm"><span className="hidden text-faint sm:inline">SMUhub</span><span className="hidden text-faint sm:inline" aria-hidden>/</span><span className="min-w-0 truncate font-medium">{section}</span></span>
            {/* Right-side actions. ml-auto pushes them to the right edge. */}
            <div className="ml-auto flex shrink-0 items-center gap-1 sm:gap-2">
              {/* Wide search button with the shortcut hint (tablet and desktop), and an icon-only version on phones. */}
              <button type="button" onClick={() => setSearch(true)} className="hidden h-8 w-60 items-center gap-2 rounded-sm border border-line bg-surface px-3 text-sm text-faint transition-colors hover:border-line-strong hover:text-muted md:flex"><Search size={14} aria-hidden />Search SMUhub<span className="kbd ml-auto" aria-hidden>⌘K</span></button>
              <button type="button" onClick={() => setSearch(true)} aria-label="Search" className="icon-btn md:hidden"><Search size={16} aria-hidden /></button>
              {/* Theme switch. The label says what will happen on click, not the current state. */}
              <button type="button" onClick={toggle} aria-label={dark ? 'Use light theme' : 'Use dark theme'} title={dark ? 'Light theme' : 'Dark theme'} className="icon-btn">{dark ? <Sun size={16} aria-hidden /> : <Moon size={16} aria-hidden />}</button>
              <NotificationBell />
              <NewMenu />
            </div>
          </div>
        </header>
        {/* The current page. key={pathname} remounts it on each navigation so page state resets.
            tabIndex -1 lets the focus effect above focus it from code without adding it to the Tab order. */}
        <main id="main" key={pathname} tabIndex={-1} className="mx-auto w-full max-w-[1120px] px-4 pb-24 pt-8 outline-none sm:px-8 sm:pt-12">{children}</main>
      </div>
      </div>
      {/* Mobile drawer, only in the DOM while open. role="dialog" + aria-modal: screen readers treat the rest as inactive. */}
      {menu && (
        <div className="fixed inset-0 z-50 lg:hidden" role="dialog" aria-modal aria-label="Menu">
          {/* Dark overlay. Clicking it closes the drawer. */}
          <div className="absolute inset-0 bg-[var(--overlay)]" style={{ animation: 'fade .15s' }} onClick={() => setMenu(false)} />
          {/* The sliding panel with a close button and the same Sidebar as on desktop. */}
          <div ref={drawer} className="drawer absolute inset-y-0 left-0 w-[272px] border-r border-line bg-shell shadow-popover"><button type="button" aria-label="Close menu" className="icon-btn absolute right-3 top-3" onClick={() => setMenu(false)}><X size={16} aria-hidden /></button><Sidebar onNav={() => setMenu(false)} /></div>
        </div>
      )}
      {/* Search palette. Always mounted; it shows itself when open is true. */}
      <Palette open={search} onClose={() => setSearch(false)} />
    </div>
  )
}

/** The "+ New" button and its dropdown of create actions, with arrow keys and single-letter shortcuts. */
function NewMenu() {
  const [open, setOpen] = useState(false)
  // btn: to return focus to the button on Escape. list: to find the menu items.
  const btn = useRef<HTMLButtonElement>(null); const list = useRef<HTMLDivElement>(null)
  const nav = useNavigate(); const { pathname } = useLocation()
  const role = useAuth().me?.role
  // Entries this role may use. useMemo keeps the same array between renders, so the effect below does not re-run for nothing.
  const entries = useMemo(() => NEW_ITEMS.filter((x) => !blockedFor(role, x.to)), [role])
  // Close the menu when the page changes.
  useEffect(() => { setOpen(false) }, [pathname])
  // Keyboard support while the menu is open (WAI-ARIA menu pattern).
  useEffect(() => {
    if (!open) return
    // Focus the first item so arrow keys work at once.
    list.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus()
    const onKey = (e: KeyboardEvent) => {
      // Leave browser and system shortcuts (Cmd+C, Ctrl+K...) alone.
      if (e.metaKey || e.ctrlKey || e.altKey) return
      // Menu items and the index of the one that has focus (-1 if none).
      const items = [...(list.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [])]
      const i = items.indexOf(document.activeElement as HTMLElement)
      // Escape: close and give focus back to the button.
      if (e.key === 'Escape') { e.preventDefault(); setOpen(false); btn.current?.focus() }
      // Arrows move through the items and wrap around (the % keeps the index inside the list).
      else if (e.key === 'ArrowDown') { e.preventDefault(); items[(i + 1) % items.length]?.focus() }
      else if (e.key === 'ArrowUp') { e.preventDefault(); items[(i - 1 + items.length) % items.length]?.focus() }
      // Tab leaves the menu, so close it.
      else if (e.key === 'Tab') setOpen(false)
      else {
        // A letter key (U, Q, V...) jumps straight to that action.
        const hit = entries.find((x) => x.key === e.key.toUpperCase())
        if (hit) { e.preventDefault(); setOpen(false); nav(hit.to) }
      }
    }
    // Listen while open; the cleanup removes the listener when the menu closes.
    window.addEventListener('keydown', onKey); return () => window.removeEventListener('keydown', onKey)
  }, [open, nav, entries])
  return (
    <div className="relative">
      {/* The trigger. aria-haspopup="menu" and aria-expanded tell screen readers it opens a menu and whether it is open. */}
      <button ref={btn} type="button" onClick={() => setOpen(!open)} className="btn btn-primary btn-sm" aria-expanded={open} aria-haspopup="menu"><Plus size={14} aria-hidden />New</button>
      {open && (<>
        {/* Invisible full-screen layer: a click outside the menu closes it. */}
        <div className="fixed inset-0 z-10" onClick={() => setOpen(false)} aria-hidden />
        {/* The menu itself. role="menu" with role="menuitem" children is what screen readers expect. */}
        <div ref={list} role="menu" aria-label="Create" className="popover pop absolute right-0 top-10 z-20 w-64 p-1">
          {/* One row per action: icon, label, and its shortcut letter (decorative, so aria-hidden). */}
          {entries.map(({ to, icon: Icon, label, key }) => (
            <Link role="menuitem" key={to} to={to} onClick={() => setOpen(false)} className="flex items-center gap-3 rounded-sm px-3 py-2 text-sm outline-none hover:bg-hover focus-visible:bg-hover">
              <Icon size={16} className="text-muted" aria-hidden />{label}<span className="kbd ml-auto" aria-hidden>{key}</span>
            </Link>))}
        </div></>)}
    </div>
  )
}
