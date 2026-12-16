/**
 * The notification bell in the top bar: a badge with the unread count, and a dropdown panel listing notifications.
 *
 * Where it fits: main.tsx -> providers -> App routes -> Shell (top bar) -> NotificationBell (this file)
 * -> api.notifications -> server/src/routes/notifications.ts.
 * The server creates the notifications (new answer, accepted answer, rental reply...). This component only
 * shows them, marks them as read and deletes them.
 */
// React hooks: useState (a value that re-draws the component), useRef (holds a page element), useEffect (code that
// runs after drawing), useId (a unique id for linking elements). FocusEvent is the type of a focus/blur event.
import { useEffect, useId, useRef, useState, type FocusEvent } from 'react'
// Link: in-app link without page reload. useLocation: the current URL.
import { Link, useLocation } from 'react-router-dom'
// React Query. useQuery reads server data and keeps it in the cache (an in-memory store of server answers).
// useMutation sends a change to the server (a "mutation"). useQueryClient gives direct access to the cache.
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
// Icons: the bell, and the X for the dismiss button.
import { Bell, X } from 'lucide-react'
// The API client (functions that call the server).
import { api } from '@/api/client'
// Type of one notification.
import type { AppNotification } from '@/api/types'
// cn joins class names, errMsg turns an error into text, timeAgo turns a time into "5m ago".
import { cn, errMsg, timeAgo } from '@/lib/utils'
// Skeleton: grey loading rows. useToast: small pop-up messages.
import { Skeleton, useToast } from './ui'

/** Cache key (the name the data is stored under in React Query) for the notification list. One constant, so every read and update uses the same key. */
const KEY = ['notifications']
/** Shape of the cached data: the list and the unread count. */
type Data = { notifications: AppNotification[]; unread: number }

/**
 * Bell in the top bar (user story US-23): unread badge, refreshed every 15 s and when the tab gets focus again,
 * and a panel with the newest 30 notifications.
 * Opening one marks it read. Escape or a click outside closes the panel; after Escape, focus returns to the bell.
 */
export default function NotificationBell() {
  // The React Query cache, to update or refresh the list by hand.
  const qc = useQueryClient()
  // Function that shows a toast (a small pop-up message).
  const toast = useToast()
  // Whether the panel is open.
  const [open, setOpen] = useState(false)
  // Refs. bell: the button, to give focus back to it. panel: the dropdown, to focus it and to check where focus goes.
  const bell = useRef<HTMLButtonElement>(null)
  const panel = useRef<HTMLDivElement>(null)
  // A unique id that links the panel to its heading (aria-labelledby), so screen readers (programs that read the
  // page aloud) announce the panel as "Notifications".
  const titleId = useId()
  // The current URL path, used to close the panel on page change.
  const { pathname } = useLocation()

  // Load the list and "poll" it (ask again) every 15 s, so new notifications appear without reloading the page.
  // The server cannot push news to the browser here (there is no WebSocket), so polling is the simple way to stay
  // up to date. refetchOnWindowFocus: also ask again when the student comes back to the tab.
  const q = useQuery({ queryKey: KEY, queryFn: api.notifications.list, refetchInterval: 15_000, refetchOnWindowFocus: true })
  // Safe defaults while the data is not there yet: 0 unread and an empty list.
  const unread = q.data?.unread ?? 0
  const list = q.data?.notifications ?? []

  // "Optimistic update": we change the screen at once, before the server answers, as if the request worked.
  // The server's answer then corrects the count, and on error we reload the real list.
  // patch(fn) edits the cached data directly with fn (only if there is data), which re-draws the bell at once
  // without any request.
  const patch = (fn: (d: Data) => Data) => qc.setQueryData<Data>(KEY, (d) => (d ? fn(d) : d))
  // On any error: show the message, and mark the list as out of date ("invalidate") so it reloads from the server.
  // That undoes the optimistic change. "void" says on purpose that we do not wait for the reload.
  const fail = (e: unknown) => { toast(errMsg(e), 'err'); void qc.invalidateQueries({ queryKey: KEY }) }
  // Mutation "mark as read": for some ids, or for all of them when ids is undefined (POST /api/notifications/read).
  const read = useMutation({
    // The request itself. It answers with the new unread count.
    mutationFn: (ids?: string[]) => api.notifications.read(ids),
    // onMutate runs before the request: mark the matching items as read in the cache and lower the count.
    onMutate: (ids) => patch((d) => {
      // An item is affected if it is unread and its id is in the list (or every unread item when there is no list).
      const hit = (n: AppNotification) => !n.read && (!ids || ids.includes(n.id))
      // New data: affected items copied with read: true, and the count lowered by how many were affected (never below 0).
      return { notifications: d.notifications.map((n) => (hit(n) ? { ...n, read: true } : n)), unread: Math.max(0, d.unread - d.notifications.filter(hit).length) }
    }),
    // When the server answers: use the exact unread count it sent back.
    onSuccess: (count) => patch((d) => ({ ...d, unread: count })),
    // When it fails: show the error and reload the real list.
    onError: fail,
  })
  // Mutation "delete one notification" (DELETE /api/notifications/:id).
  const remove = useMutation({
    mutationFn: (id: string) => api.notifications.remove(id),
    // Before the request: remove it from the cache at once.
    onMutate: (id) => patch((d) => {
      // Find the item being removed, to know if it was unread.
      const gone = d.notifications.find((n) => n.id === id)
      // New data: the list without it, and the count lowered by 1 only if it was unread (never below 0).
      return { notifications: d.notifications.filter((n) => n.id !== id), unread: Math.max(0, d.unread - (gone && !gone.read ? 1 : 0)) }
    }),
    // When it fails: show the error and reload.
    onError: fail,
    // onSettled runs when the request finishes, whether it worked or not: reload the list from the server.
    onSettled: () => qc.invalidateQueries({ queryKey: KEY }),
  })

  /** Closes the panel. refocus: also put keyboard focus back on the bell, so a keyboard user is not lost. */
  const close = (refocus: boolean) => { setOpen(false); if (refocus) bell.current?.focus() }
  // Close the panel when the page changes (for example after clicking a notification).
  useEffect(() => { setOpen(false) }, [pathname])
  // While the panel is open: put focus on the panel so keyboard users land in it, and close it on Escape.
  useEffect(() => {
    // Nothing to do while closed.
    if (!open) return
    // Focus the panel itself.
    panel.current?.focus()
    // Escape: stop the browser's default action, close the panel, and give focus back to the bell.
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.preventDefault(); setOpen(false); bell.current?.focus() } }
    // Listen to key presses on the whole window. The cleanup function removes the listener when the panel closes.
    window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k)
  }, [open])
  // Runs when focus leaves an element inside the panel ("blur"). Tabbing out of the panel closes it, like a click
  // outside. relatedTarget is the element that receives focus next. We close only if it exists, is outside the
  // panel, and is not the bell (a click on the bell already opens or closes the panel by itself).
  const onBlur = (e: FocusEvent) => { const to = e.relatedTarget as Node | null; if (to && !panel.current?.contains(to) && to !== bell.current) close(false) }

  /** Opens or closes the panel. When opening, it also refreshes the list so it is up to date. */
  const toggle = () => {
    // Opening: mark the cached list as out of date, so React Query reloads it.
    if (!open) void qc.invalidateQueries({ queryKey: KEY })
    setOpen(!open)
  }

  return (
    // "relative" so the panel can be positioned against this box on bigger screens.
    <div className="relative">
      {/* The bell button. Its aria-label (name for screen readers) includes the unread count, because the badge is
          only visual. title shows "Notifications" on mouse hover. aria-haspopup="dialog" and aria-expanded say that
          it opens a panel, and whether the panel is open. ARIA attributes describe the page to assistive tools. */}
      <button ref={bell} type="button" onClick={toggle} aria-label={unread ? `Notifications, ${unread} unread` : 'Notifications'} title="Notifications"
        aria-expanded={open} aria-haspopup="dialog" className="icon-btn relative">
        <Bell size={16} aria-hidden />
        {/* Unread badge, only when there is at least one. A small round pill on the top-right corner of the bell,
            in the accent colour, with a ring in the page colour around it so it stands out. It shows "99+" above 99
            so it never gets wider than the bell. aria-hidden: the button label already says the count. */}
        {unread > 0 && <span aria-hidden className="num absolute -right-1 -top-1 grid h-[18px] min-w-[18px] place-items-center rounded-full bg-accent-fill px-1 text-xs font-semibold leading-none text-on-accent ring-2 ring-bg">{unread > 99 ? '99+' : unread}</span>}
      </button>
      {open && (<>
        {/* Invisible full-screen layer behind the panel: a click anywhere outside the panel closes it. */}
        <div className="fixed inset-0 z-10" onClick={() => close(false)} aria-hidden />
        {/* The panel. role="dialog", named by its heading (aria-labelledby). tabIndex -1 lets code focus it without
            adding a Tab stop. onBlur closes it when focus leaves.
            On phones it is fixed and spans the screen width (inset-x-4); from the sm size up it hangs under the bell
            (absolute, right-0, 384px wide). Its height is at most 32rem or the screen height minus 5rem, whichever is
            smaller; the list inside scrolls. "pop" plays a small open animation. */}
        <div ref={panel} role="dialog" aria-labelledby={titleId} tabIndex={-1} onBlur={onBlur}
          className="popover fixed inset-x-4 top-14 z-20 flex max-h-[min(32rem,calc(100dvh-5rem))] flex-col overflow-hidden focus:outline-none pop sm:absolute sm:inset-x-auto sm:right-0 sm:top-10 sm:w-96">
          {/* Panel header: the title, and "Mark all as read" (only when something is unread). */}
          <div className="flex items-center justify-between gap-3 border-b border-line px-4 py-3">
            <h2 id={titleId} className="text-sm font-semibold">Notifications</h2>
            {/* read.mutate(undefined) starts the "mark as read" mutation with no ids, which means all of them. */}
            {unread > 0 && <button type="button" onClick={() => read.mutate(undefined)} className="rounded-sm text-xs font-medium text-accent hover:underline">Mark all as read</button>}
          </div>
          {/* Body. A chain of conditions (a ? b : c) picks one of four views. */}
          {/* 1. First load still running: 3 grey loading rows. */}
          {q.isPending ? <div className="p-3"><Skeleton rows={3} className="h-12" /></div>
            // 2. The request failed and we have no older list to show: an error message. role="alert" makes screen
            // readers read it out at once.
            : q.isError && !q.data ? <p role="alert" className="px-4 py-6 text-sm text-muted">Could not load your notifications. Try again in a moment.</p>
            // 3. No notifications: a friendly empty message.
            : list.length === 0 ? <p className="px-6 py-10 text-center text-sm text-muted">Nothing new. Answers to your questions and course news show up here.</p>
            // 4. Otherwise: the list, which scrolls when it is long.
            : (
              <ul className="overflow-y-auto py-1">
                {/* One row per notification: a link to the related page, and a dismiss button placed on top of it.
                    "group" lets the dismiss button react when the row is hovered. */}
                {list.map((n) => (
                  <li key={n.id} className="group relative">
                    {/* The link to the related page (n.link). Clicking marks it read (only if it was unread) and closes
                        the panel; the link then opens the page. pr-11 leaves room on the right for the dismiss button. */}
                    <Link to={n.link} onClick={() => { if (!n.read) read.mutate([n.id]); close(false) }} className="flex gap-3 py-2.5 pl-4 pr-11 transition-colors hover:bg-hover focus-visible:bg-hover">
                      {/* Small round dot: accent colour when unread, transparent when read. aria-hidden, because the
                          "(unread)" text below says the same thing to screen readers. */}
                      <span aria-hidden className={cn('mt-1.5 size-2 shrink-0 rounded-full', n.read ? 'bg-transparent' : 'bg-accent-fill')} />
                      {/* Text column. min-w-0 lets the text shrink so truncate can work. */}
                      <span className="min-w-0 flex-1">
                        {/* Title: muted when read, bold and dark when unread. "sr-only" text is hidden on screen but read
                            by screen readers, so they hear "(unread)". */}
                        <span className={cn('block text-sm', n.read ? 'text-muted' : 'font-medium text-ink')}>{n.title}{!n.read && <span className="sr-only"> (unread)</span>}</span>
                        {/* Optional body text, on one line cut with "..." if too long. */}
                        {n.body && <span className="mt-0.5 block truncate text-xs text-muted">{n.body}</span>}
                        {/* When it was created, for example "5m ago". */}
                        <span className="mt-0.5 block text-xs text-faint">{timeAgo(n.createdAt)}</span>
                      </span>
                    </Link>
                    {/* Dismiss button, placed in the top-right corner of the row. It is a separate button, not inside the
                        link, because a button inside a link is invalid HTML. Its label names the notification.
                        On click: start the delete mutation, then move focus to the panel, so focus does not fall to the
                        page when this row disappears.
                        Visibility: from sm up it is hidden (opacity-0) and appears when the row is hovered
                        (group-hover) or when it has keyboard focus (focus-visible). On touch screens, which cannot
                        hover ([@media(hover:none)]), and on phones, it is always visible. */}
                    <button type="button" aria-label={`Dismiss: ${n.title}`} title="Dismiss" onClick={() => { remove.mutate(n.id); panel.current?.focus() }}
                      className="absolute right-2 top-2 grid size-7 place-items-center rounded-sm text-faint transition-[color,background-color,opacity] hover:bg-surface hover:text-ink focus-visible:opacity-100 sm:opacity-0 sm:group-hover:opacity-100 [@media(hover:none)]:opacity-100"><X size={14} aria-hidden /></button>
                  </li>
                ))}
              </ul>
            )}
        </div>
      </>)}
    </div>
  )
}
