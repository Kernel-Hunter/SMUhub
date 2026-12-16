/**
 * The frame around every signed-in page: the sidebar navigation, the top bar (search, theme switch,
 * notifications, "New" menu), the mobile drawer (sliding menu on phones), and the main area where the page shows.
 *
 * Where it fits: main.tsx -> providers -> App routes -> Shell (this file) -> pages -> api client -> server.
 * App wraps all signed-in routes in <Shell>, so Shell is rendered once and stays on screen while the page
 * inside it changes. It also owns the global keyboard shortcut: Cmd/Ctrl+K opens the search palette.
 * It also exports Logo, which the sign-in pages (AuthLayout) reuse.
 */
// React hooks (special functions that give a component memory and behaviour):
// useState: a value that re-draws the component when it changes. useRef: a box that holds a DOM element
// (a real element on the page) or a value, without re-drawing. useEffect: code that runs after drawing
// (an "effect"), for example to add a keyboard listener. useMemo: remembers a computed value between renders.
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
// Router pieces. NavLink: a link that knows if it points to the current page (to highlight it). Link: a normal
// in-app link. useLocation: reads the current URL. useNavigate: changes page from code.
import { NavLink, Link, useLocation, useNavigate } from 'react-router-dom'
// Icon components (small SVG drawings) from the lucide icon set.
import { BookOpen, CalendarDays, HelpCircle, LayoutGrid, LogOut, Megaphone, Menu, Moon, Newspaper, PackageOpen, Plus, Search, Settings, Sun, Trophy, UserRound, X } from 'lucide-react'
// useAuth: who is signed in (profile, role, XP) and the logout action.
import { useAuth } from '@/auth/AuthContext'
// One more icon (the graduation cap for Courses).
import { GraduationCap } from 'lucide-react'
// Round profile picture (or initials) of a student.
import { Avatar } from './ui'
// The Cmd+K search dialog.
import Palette from './Palette'
// Decorative wave drawing inside the XP card.
import Flow from './Flow'
// Bell icon with the unread count and the notification list.
import NotificationBell from './Notifications'
// blockedFor: hides pages alumni cannot use. cn: joins class names. levelOf: turns XP into a level and progress.
import { blockedFor, cn, levelOf } from '@/lib/utils'

/**
 * Main navigation links, in sidebar order. Each has a URL (to), a text (label), an icon and a section colour (hue).
 * "end: true" on Home means it is active only on "/" exactly. Without it, every URL (they all start with "/")
 * would also highlight Home.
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
/** Entries of the "New" menu. "key" is the letter that opens that entry while the menu is open. */
// "?new=..." in the URL tells the Events and Rentals pages to open their create form straight away.
const NEW_ITEMS = [
  { to: '/resources/new', icon: BookOpen, label: 'Share a file', key: 'U' },
  { to: '/qa/new', icon: HelpCircle, label: 'Ask a question', key: 'Q' },
  { to: '/voice/new', icon: Megaphone, label: 'Post to Campus Voice', key: 'V' },
  { to: '/events?new=announcement', icon: Newspaper, label: 'Post an announcement', key: 'N' },
  { to: '/events?new=event', icon: CalendarDays, label: 'Add an event', key: 'E' },
  { to: '/rentals?new=item', icon: PackageOpen, label: 'Lend something', key: 'R' },
]
/** Section name shown in the top bar, looked up by the first part of the URL ("" is the home page "/"). */
const TITLES: Record<string, string> = { '': 'Home', resources: 'Library', qa: 'Questions', voice: 'Campus Voice', events: 'Calendar & news', rentals: 'Rentals', leaderboard: 'Leaderboard', settings: 'Settings', u: 'Profile', courses: 'Courses' }

/** SMU logo and app name, as a link to home. Also used by the sign-in pages (AuthLayout). className adds extra classes. */
export function Logo({ className }: { className?: string }) {
  return (
    // A row with a gap between logo and name. aria-label gives the link one clear name for screen readers
    // (programs that read the page aloud for blind users).
    <Link to="/" aria-label="SMUhub home" className={cn('flex items-center gap-3', className)}>
      {/* A 32px square box for the official SMU mark (kept as is). The image has a transparent background and
          blue is hard to read on dark, so in dark mode (dark: classes) the box gets a white background and a
          little padding, like a small white tile. */}
      <span className="grid size-8 shrink-0 place-items-center rounded-sm dark:bg-white dark:p-0.5">
        {/* width and height reserve the space before the image loads, so the layout does not jump.
            object-contain scales the image to fit without cropping it. */}
        <img src="/smu-mark.png" alt="Logo South Mediterranean University" width={32} height={32} className="size-full object-contain" />
      </span>
      {/* App name in the heading colour. */}
      <span className="text-base font-medium text-heading">SMUhub</span>
    </Link>
  )
}

/**
 * One sidebar link: an icon and a label. It uses NavLink so the current page gets the raised "nav-on" style.
 * Props (values passed in by the parent): to, label, icon (renamed Icon so JSX can use it as a component),
 * end (exact match only), and hue (section colour, blue by default).
 */
function Item({ to, label, icon: Icon, end, hue = 'blue' }: { to: string; label: string; icon: typeof Search; end?: boolean; hue?: string }) {
  return (
    // NavLink calls the className function (and the children function below) with { isActive }, true when this
    // link is the current page. Classes: hue-<colour> sets the section colour for the icon; "group" lets the
    // icon react when the whole row is hovered. Active: "nav-on" (raised white pill) and dark text.
    // Not active: "nav-row" (light hover background) and muted text that darkens on hover.
    <NavLink to={to} end={end} className={({ isActive }) => cn(`hue-${hue}`, 'group relative flex h-9 min-w-0 items-center gap-3 rounded-lg px-3 text-sm font-medium transition-colors', isActive ? 'nav-on text-ink' : 'nav-row text-muted hover:text-ink')}>
      {({ isActive }) => <>
        {/* Icon box. It takes the section colour (text-hue) when active, or when the row is hovered
            (group-hover). aria-hidden hides the icon from screen readers: the label already says it all. */}
        <span className={cn('grid size-6 shrink-0 place-items-center transition-colors', isActive ? 'text-hue' : 'group-hover:text-hue')}><Icon size={16} aria-hidden /></span>
        {/* The label. truncate: a long label ends with "..." instead of making the sidebar wider. */}
        <span className="truncate">{label}</span></>}
    </NavLink>
  )
}

/** Sidebar content. Shown fixed on the left on desktop, and inside the drawer on mobile. onNav closes the drawer after a click. */
function Sidebar({ onNav }: { onNav?: () => void }) {
  // The signed-in profile and the sign-out function.
  const { me, logout } = useAuth()
  // Shell only renders when signed in, but this check lets TypeScript know that "me" exists below.
  if (!me) return null
  // The current level, the XP where the next level starts (hi), and the progress (0 to 1) for the bar.
  const { level, hi, progress } = levelOf(me.xp)
  // Progress as a percentage, at least 4%, so right after a level-up the bar still shows a small piece instead of nothing.
  const pct = Math.max(4, progress * 100)
  // Layout: every block uses the same box (12px from the sidebar edges, px-3) and pads its content by 12px (px-3),
  // so logo, nav labels, section title, XP card and user row all line up on the same left and right edges.
  // The stacks are flex columns, not CSS grids: a grid column grows to fit its widest child, and the long
  // non-wrapping (truncated) text made it wider than the sidebar.
  return (
    // Full-height column. A click anywhere inside (for example on a link) "bubbles up" (travels up to parent
    // elements) to this div and calls onNav, which closes the mobile drawer. On desktop onNav is undefined.
    <div className="flex h-full min-w-0 flex-col px-3 py-4" onClick={onNav}>
      {/* Logo row. */}
      <div className="flex items-center justify-between gap-2 px-3"><Logo /></div>
      {/* Main navigation. filter() removes the pages this role cannot use (alumni), map() draws one Item per link.
          key: React needs a unique key per item in a list to track it. {...n} passes all fields of n as props.
          aria-label="Main" names this nav for screen readers, since there are two navs. */}
      <nav className="mt-6 flex flex-col gap-0.5" aria-label="Main">{MAIN.filter((n) => !blockedFor(me.role, n.to)).map((n) => <Item key={n.to} {...n} />)}</nav>
      {/* Small grey title for the personal section. */}
      <p className="mt-8 px-3 pb-2 text-xs font-medium text-faint">You</p>
      {/* Personal links: the student's own profile page (/u/ + their id) and Settings. */}
      <nav className="flex flex-col gap-1" aria-label="Account"><Item to={`/u/${me.id}`} label="Profile" icon={UserRound} /><Item to="/settings" label="Settings" icon={Settings} /></nav>
      {/* Bottom block. mt-auto (automatic top margin) pushes it to the bottom of the sidebar. */}
      <div className="mt-auto flex flex-col gap-2 pt-4">
        {/* XP card: level, XP count, progress bar and rank. The whole card is a link to the leaderboard.
            "night" gives a dark background with white text; it gets a bit lighter (--night-2) on hover.
            overflow-hidden cuts the wave drawing at the rounded corners. */}
        <Link to="/leaderboard" className="night relative block overflow-hidden rounded-[10px] px-3 py-3 transition-colors hover:bg-[var(--night-2)]">
          {/* Decorative wave in a light blue at 40% opacity. */}
          <Flow className="w-full text-[#3fb0d0] opacity-40" />
          {/* Row with "Level N" on the left and "xp / hi XP" on the right. "num" makes digits equal width so the
              numbers do not shift. "relative" keeps the text above the wave. */}
          <div className="relative flex items-baseline justify-between gap-2"><span className="text-xs font-semibold">Level {level}</span><span className="num truncate text-xs text-white/70">{me.xp} / {hi} XP</span></div>
          {/* Progress bar: a thin rounded track (white at 15%) with a blue fill inside. The fill is full width, then
              shrunk with scaleX(pct / 100) from its left edge (origin-left). A transform animates smoothly and is cheap
              for the browser. aria-hidden: the numbers above already say the same thing. */}
          <div className="relative mt-2 h-1.5 overflow-hidden rounded-full bg-white/15" aria-hidden><span className="block h-full w-full origin-left rounded-full bg-[#3fb0d0] transition-transform duration-300 ease-out" style={{ transform: `scaleX(${pct / 100})` }} /></div>
          {/* Rank line. rank is 0 (false) until the student has any XP, so we then show a hint instead. */}
          <p className="relative mt-2 text-xs text-white/70">{me.rank ? `#${me.rank} on campus` : 'Share something to get ranked'}</p>
        </Link>
        {/* Signed-in student row: avatar, name, major, and the sign-out button. */}
        <div className="flex items-center gap-3 rounded-md px-3 py-2 transition-colors hover:bg-hover">
          <Avatar user={me} size={28} />
          {/* Name on the first line, "Major, year N" (or just "Year N" with no major) on the second. Both are cut
              with "..." if too long (truncate); the title attribute shows the full text on mouse hover. */}
          <span className="min-w-0 flex-1 leading-tight"><span className="block truncate text-sm font-medium" title={me.name}>{me.name}</span><span className="block truncate text-xs text-muted" title={me.major ? `${me.major}, year ${me.year}` : `Year ${me.year}`}>{me.major ? `${me.major}, year ${me.year}` : `Year ${me.year}`}</span></span>
          {/* Sign-out button (icon only, so aria-label gives it a name). On click: stopPropagation stops the click
              from bubbling up to the sidebar's onNav handler, then logout() signs the student out. */}
          <button type="button" aria-label="Sign out" title="Sign out" onClick={(e) => { e.stopPropagation(); logout() }} className="icon-btn -mr-1"><LogOut size={16} aria-hidden /></button>
        </div>
      </div>
    </div>
  )
}

/** The page frame. children is the current page, chosen by the router in App. */
export default function Shell({ children }: { children: ReactNode }) {
  // The signed-in profile.
  const { me } = useAuth()
  // State: menu = is the mobile drawer open. search = is the Cmd+K palette open.
  const [menu, setMenu] = useState(false); const [search, setSearch] = useState(false)
  // Is dark theme on. It starts from the page itself: index.html adds the "dark" class to <html> before React
  // loads, to avoid a white flash. The function form means this check runs only on the first render.
  const [dark, setDark] = useState(() => document.documentElement.classList.contains('dark'))
  // Current URL path. When it changes (new page), the effects that list it as a dependency run again.
  const { pathname } = useLocation()
  // Refs. menuBtn: the menu button, to give focus back to it when the drawer closes. drawer: the drawer panel,
  // to find links inside it. lastPath: the previous URL, to tell a real page change from the first render.
  const menuBtn = useRef<HTMLButtonElement>(null); const drawer = useRef<HTMLDivElement>(null); const lastPath = useRef(pathname)
  // Close the mobile drawer whenever the page changes.
  useEffect(() => { setMenu(false) }, [pathname])
  // After moving to another page inside the app, put keyboard focus on the new page (the <main> element),
  // so screen readers and keyboard users start there and not at the old link.
  useEffect(() => {
    // Same path as before: this is the first render (or React StrictMode running the effect twice in development).
    if (lastPath.current === pathname) return // first render (and StrictMode's second run)
    // Remember the new path for next time.
    lastPath.current = pathname
    // Focus <main id="main">. preventScroll: focusing should not make the page jump.
    document.getElementById('main')?.focus({ preventScroll: true })
  }, [pathname])
  // Mobile menu keyboard rules: focus moves inside, Tab stays inside, Escape closes, focus goes back to the menu button.
  // This is called a "focus trap": keyboard focus cannot leave the open dialog. It is the standard behaviour
  // for a modal dialog in the WAI-ARIA rules (the web standard for accessible widgets).
  useEffect(() => {
    // Only while the drawer is open.
    if (!menu) return
    // Put focus on the first button or link in the drawer (the close button).
    drawer.current?.querySelector<HTMLElement>('button, a')?.focus()
    // Runs on every key press while the drawer is open.
    const onKey = (e: KeyboardEvent) => {
      // Escape: stop the browser's default action and close the drawer.
      if (e.key === 'Escape') { e.preventDefault(); setMenu(false); return }
      // Any other key except Tab: nothing to do.
      if (e.key !== 'Tab' || !drawer.current) return
      // All elements in the drawer that can take focus (links, enabled buttons), as an array.
      const f = [...drawer.current.querySelectorAll<HTMLElement>('a[href], button:not([disabled])')]
      // The first and the last of them.
      const first = f[0], last = f[f.length - 1]
      // Shift+Tab on the first element jumps to the last one; Tab on the last jumps to the first.
      // preventDefault stops the browser from moving focus outside the drawer.
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last?.focus() }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first?.focus() }
    }
    // Listen to key presses on the whole window.
    window.addEventListener('keydown', onKey)
    // Cleanup (runs when the drawer closes): stop listening. If focus was lost (the focused element was removed,
    // so focus fell back to <body>), give it back to the menu button.
    return () => { window.removeEventListener('keydown', onKey); if (document.activeElement === document.body) menuBtn.current?.focus() }
  }, [menu])
  // Stop the page behind the drawer from scrolling while the drawer is open ('' restores the normal value).
  useEffect(() => { document.body.style.overflow = menu ? 'hidden' : '' }, [menu])
  // Global shortcut: Cmd+K (Mac) or Ctrl+K (Windows, Linux) opens or closes the search palette.
  // The empty dependency list [] means the listener is added once, and the cleanup removes it on unmount.
  useEffect(() => {
    // metaKey is Cmd, ctrlKey is Ctrl. preventDefault stops the browser's own Ctrl+K action.
    // setSearch((v) => !v) flips the value: open becomes closed and closed becomes open.
    const k = (e: KeyboardEvent) => { if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); setSearch((v) => !v) } }
    window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k)
  }, [])
  /** Switches between light and dark theme. */
  const toggle = () => {
    // The new value, saved in state (this re-draws the sun/moon button).
    const next = !dark; setDark(next)
    // Add or remove the "dark" class on <html>. The CSS colour variables change with it, so the whole page switches.
    document.documentElement.classList.toggle('dark', next)
    // Remember the choice for the next visit (index.html reads 'smuhub.theme'). localStorage can throw an error
    // (private browsing, storage full). The theme still works for this visit, so we ignore the error.
    try { localStorage.setItem('smuhub.theme', next ? 'dark' : 'light') } catch { /* ignore */ }
  }
  // Not signed in: draw nothing. React hooks must always run in the same order on every render,
  // so this early return comes after all of them.
  if (!me) return null
  // Section name for the top bar: "/resources/123" -> split by "/" -> "resources" -> "Library".
  // Unknown sections fall back to "SMUhub".
  const section = TITLES[pathname.split('/')[1] ?? ''] ?? 'SMUhub'
  return (
    // Whole screen at least the viewport height (min-h-dvh), on the stone "shell" background colour.
    <div className="min-h-dvh bg-shell">
      {/* Skip link. sr-only hides it visually (screen readers still see it). When a keyboard user presses Tab, it
          gets focus and the focus: classes show it as a dark pill in the top-left corner. It jumps to #main,
          past the navigation. */}
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-[100] focus:rounded-lg focus:bg-ink focus:px-3 focus:py-2 focus:text-paper">Skip to content</a>
      {/* Desktop sidebar: fixed on the left, full height, 240px wide (w-60). "hidden lg:block": hidden on screens
          smaller than the lg breakpoint (1024px), where the drawer is used instead. */}
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-60 lg:block"><Sidebar /></aside>
      {/* Desktop only: the page is a white sheet inset 8px into the stone frame. This 8px-high strip (h-2) in the
          frame colour sits at the very top, so page content scrolling up under the sticky header is hidden. */}
      <div aria-hidden className="fixed right-0 top-0 z-30 hidden h-2 bg-shell lg:left-60 lg:block" />
      {/* Outer wrapper. On desktop it leaves room for the sidebar (pl-60) and an 8px frame on the other sides. */}
      <div className="lg:py-2 lg:pl-60 lg:pr-2">
      {/* The white "sheet" (bg-bg) holding the header and the page. On desktop it has rounded corners, a border and
          a shadow, and its height is the screen minus the 16px frame. */}
      <div className="min-h-dvh bg-bg lg:min-h-[calc(100dvh-16px)] lg:rounded-2xl lg:border lg:border-line lg:shadow-sheet">
        {/* Top bar. sticky top-0: it stays visible at the top while the page scrolls (top-2 on desktop, below the
            strip). z-20 keeps it above the page content. */}
        <header className="sticky top-0 z-20 border-b border-line bg-bg lg:top-2 lg:rounded-t-[17px]">
          {/* Inner row, 48px high (h-12), centred, no wider than 1120px. */}
          <div className="mx-auto flex h-12 max-w-[1120px] items-center gap-2 px-4 sm:gap-3 sm:px-8">
            {/* Menu button, mobile only (lg:hidden). It opens the drawer. aria-expanded tells screen readers whether
                the menu is open. ref lets the focus trap give focus back to it. */}
            <button ref={menuBtn} type="button" className="icon-btn -ml-1 text-ink lg:hidden" aria-label="Open menu" aria-expanded={menu} onClick={() => setMenu(true)}><Menu size={18} aria-hidden /></button>
            {/* Breadcrumb "SMUhub / Library". "SMUhub" and "/" only show from the sm size up. The "/" is decorative,
                so aria-hidden hides it from screen readers. The section name is cut with "..." if too long. */}
            <span className="flex min-w-0 items-center gap-2 text-sm"><span className="hidden text-faint sm:inline">SMUhub</span><span className="hidden text-faint sm:inline" aria-hidden>/</span><span className="min-w-0 truncate font-medium">{section}</span></span>
            {/* Right-side actions. ml-auto (automatic left margin) pushes them to the right edge. */}
            <div className="ml-auto flex shrink-0 items-center gap-1 sm:gap-2">
              {/* Two search buttons, both open the palette. The first is a wide fake search box with the "⌘K" hint,
                  shown only from the md size up (hidden md:flex). The second is icon-only, shown on phones (md:hidden). */}
              <button type="button" onClick={() => setSearch(true)} className="hidden h-8 w-60 items-center gap-2 rounded-sm border border-line bg-surface px-3 text-sm text-faint transition-colors hover:border-line-strong hover:text-muted md:flex"><Search size={14} aria-hidden />Search SMUhub<span className="kbd ml-auto" aria-hidden>⌘K</span></button>
              <button type="button" onClick={() => setSearch(true)} aria-label="Search" className="icon-btn md:hidden"><Search size={16} aria-hidden /></button>
              {/* Theme switch: shows a sun in dark mode and a moon in light mode, and calls toggle on click.
                  The label says what the click will do ("Use light theme"), not the current state. */}
              <button type="button" onClick={toggle} aria-label={dark ? 'Use light theme' : 'Use dark theme'} title={dark ? 'Light theme' : 'Dark theme'} className="icon-btn">{dark ? <Sun size={16} aria-hidden /> : <Moon size={16} aria-hidden />}</button>
              {/* Notification bell (Notifications.tsx) and the "+ New" menu (NewMenu, below). */}
              <NotificationBell />
              <NewMenu />
            </div>
          </div>
        </header>
        {/* The current page. key={pathname}: when the key changes React throws the old element away and builds a new
            one, so each navigation starts the page with fresh state. tabIndex -1 lets the focus effect above focus it
            from code without adding it to the Tab order. outline-none hides the focus ring on this big area. */}
        <main id="main" key={pathname} tabIndex={-1} className="mx-auto w-full max-w-[1120px] px-4 pb-24 pt-8 outline-none sm:px-8 sm:pt-12">{children}</main>
      </div>
      </div>
      {/* Mobile drawer, only in the DOM (the page's element tree) while open. Hidden on desktop (lg:hidden).
          role="dialog" + aria-modal tell screen readers it is a dialog and the rest of the page is inactive. */}
      {menu && (
        <div className="fixed inset-0 z-50 lg:hidden" role="dialog" aria-modal aria-label="Menu">
          {/* Dark see-through overlay covering the page, with a short fade-in. Clicking it closes the drawer. */}
          <div className="absolute inset-0 bg-[var(--overlay)]" style={{ animation: 'fade .15s' }} onClick={() => setMenu(false)} />
          {/* The panel, 272px wide on the left edge. The "drawer" class slides it in from the left. It holds a close
              button (X, top right) and the same Sidebar as on desktop. onNav closes the drawer after a link click. */}
          <div ref={drawer} className="drawer absolute inset-y-0 left-0 w-[272px] border-r border-line bg-shell shadow-popover"><button type="button" aria-label="Close menu" className="icon-btn absolute right-3 top-3" onClick={() => setMenu(false)}><X size={16} aria-hidden /></button><Sidebar onNav={() => setMenu(false)} /></div>
        </div>
      )}
      {/* Search palette. Always mounted (present in the tree); it draws itself only when open is true.
          onClose sets search back to false. */}
      <Palette open={search} onClose={() => setSearch(false)} />
    </div>
  )
}

/** The "+ New" button and its dropdown of create actions. Works with arrow keys and single-letter shortcuts. */
function NewMenu() {
  // Is the dropdown open.
  const [open, setOpen] = useState(false)
  // btn: the button, to give focus back to it on Escape. list: the menu box, to find its items.
  const btn = useRef<HTMLButtonElement>(null); const list = useRef<HTMLDivElement>(null)
  // nav: function to change page from code. pathname: the current URL path.
  const nav = useNavigate(); const { pathname } = useLocation()
  // Role of the signed-in student (for example 'alumni'), or undefined.
  const role = useAuth().me?.role
  // The entries this role may use. useMemo keeps the same array between renders (until role changes),
  // so the keyboard effect below, which depends on it, does not re-run for nothing.
  const entries = useMemo(() => NEW_ITEMS.filter((x) => !blockedFor(role, x.to)), [role])
  // Close the menu when the page changes.
  useEffect(() => { setOpen(false) }, [pathname])
  // Keyboard support while the menu is open (follows the WAI-ARIA menu pattern).
  useEffect(() => {
    // Nothing to do while closed.
    if (!open) return
    // Focus the first item, so the arrow keys work straight away.
    list.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus()
    // Runs on every key press while the menu is open.
    const onKey = (e: KeyboardEvent) => {
      // Leave browser and system shortcuts alone (Cmd+C, Ctrl+K...).
      if (e.metaKey || e.ctrlKey || e.altKey) return
      // All menu items, and the index of the one that has focus (-1 if none).
      const items = [...(list.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [])]
      const i = items.indexOf(document.activeElement as HTMLElement)
      // Escape: close and give focus back to the button.
      if (e.key === 'Escape') { e.preventDefault(); setOpen(false); btn.current?.focus() }
      // Arrow keys move to the next or previous item and wrap around at the ends.
      // % (remainder) keeps the index inside the list; "+ items.length" avoids a negative index going up from 0.
      else if (e.key === 'ArrowDown') { e.preventDefault(); items[(i + 1) % items.length]?.focus() }
      else if (e.key === 'ArrowUp') { e.preventDefault(); items[(i - 1 + items.length) % items.length]?.focus() }
      // Tab moves focus out of the menu, so close it.
      else if (e.key === 'Tab') setOpen(false)
      else {
        // A letter key (U, Q, V...): find the entry with that shortcut letter.
        const hit = entries.find((x) => x.key === e.key.toUpperCase())
        // Found: close the menu and go straight to that page.
        if (hit) { e.preventDefault(); setOpen(false); nav(hit.to) }
      }
    }
    // Listen while open. The cleanup removes the listener when the menu closes.
    window.addEventListener('keydown', onKey); return () => window.removeEventListener('keydown', onKey)
  }, [open, nav, entries])
  return (
    // "relative" so the dropdown below can be positioned against this box.
    <div className="relative">
      {/* The "+ New" button (small primary style). A click opens or closes the menu. aria-haspopup="menu" and
          aria-expanded tell screen readers that it opens a menu, and whether the menu is open. */}
      <button ref={btn} type="button" onClick={() => setOpen(!open)} className="btn btn-primary btn-sm" aria-expanded={open} aria-haspopup="menu"><Plus size={14} aria-hidden />New</button>
      {open && (<>
        {/* Invisible full-screen layer behind the menu: a click anywhere outside the menu closes it. */}
        <div className="fixed inset-0 z-10" onClick={() => setOpen(false)} aria-hidden />
        {/* The menu box, 256px wide, under the button on its right side. "popover" gives the card look, "pop" the
            small open animation. role="menu" with role="menuitem" children is what screen readers expect. */}
        <div ref={list} role="menu" aria-label="Create" className="popover pop absolute right-0 top-10 z-20 w-64 p-1">
          {/* One link per action: icon, label, and its shortcut letter on the right (ml-auto). The letter is
              decorative, so aria-hidden. Clicking closes the menu and the link opens the page.
              outline-none + focus-visible:bg-hover: the keyboard-focused row is shown by its background. */}
          {entries.map(({ to, icon: Icon, label, key }) => (
            <Link role="menuitem" key={to} to={to} onClick={() => setOpen(false)} className="flex items-center gap-3 rounded-sm px-3 py-2 text-sm outline-none hover:bg-hover focus-visible:bg-hover">
              <Icon size={16} className="text-muted" aria-hidden />{label}<span className="kbd ml-auto" aria-hidden>{key}</span>
            </Link>))}
        </div></>)}
    </div>
  )
}
