/**
 * The notification bell in the top bar: unread count badge and a dropdown panel listing notifications.
 *
 * Where it fits: main.tsx -> providers -> App routes -> Shell (top bar) -> NotificationBell (this file)
 * -> api.notifications -> server/src/routes/notifications.ts.
 * The server creates notifications (new answer, accepted answer, rental reply...); this component only
 * shows them, marks them read and deletes them.
 */
import { useEffect, useId, useRef, useState, type FocusEvent } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Bell, X } from 'lucide-react'
import { api } from '@/api/client'
import type { AppNotification } from '@/api/types'
import { cn, errMsg, timeAgo } from '@/lib/utils'
import { Skeleton, useToast } from './ui'

/** React Query cache key for the notification list. One constant so every read and update uses the same key. */
const KEY = ['notifications']
/** Shape of the cached data: the list and the unread count. */
type Data = { notifications: AppNotification[]; unread: number }

/**
 * Bell in the top bar (US-23): unread badge, polled every 15 s and on window focus, and a panel with the newest 30.
 * Opening one marks it read. Escape or a click outside closes the panel and focus returns to the bell.
 */
export default function NotificationBell() {
  const qc = useQueryClient()
  const toast = useToast()
  // Whether the panel is open.
  const [open, setOpen] = useState(false)
  // bell: the button, to give focus back to it. panel: the dropdown, to focus it and check where focus goes.
  const bell = useRef<HTMLButtonElement>(null)
  const panel = useRef<HTMLDivElement>(null)
  // Unique id that links the panel to its heading (aria-labelledby), so screen readers announce "Notifications".
  const titleId = useId()
  const { pathname } = useLocation()

  // Load the list, and poll every 15 s so new notifications appear without a page reload.
  // There is no push from the server (no WebSocket), so polling is the simple way to stay up to date.
  const q = useQuery({ queryKey: KEY, queryFn: api.notifications.list, refetchInterval: 15_000, refetchOnWindowFocus: true })
  // Safe defaults while loading.
  const unread = q.data?.unread ?? 0
  const list = q.data?.notifications ?? []

  // Optimistic: the dot and the badge change at once, the server's answer corrects the count.
  // patch edits the cached data in place, which re-renders the bell immediately without a request.
  const patch = (fn: (d: Data) => Data) => qc.setQueryData<Data>(KEY, (d) => (d ? fn(d) : d))
  // On any error: show it, and reload the real list to undo the optimistic change.
  const fail = (e: unknown) => { toast(errMsg(e), 'err'); void qc.invalidateQueries({ queryKey: KEY }) }
  // Mark as read: some ids, or all when ids is undefined.
  // onMutate runs before the request: mark the matching unread items as read in the cache and lower the count.
  // onSuccess: use the exact unread count the server sends back.
  const read = useMutation({
    mutationFn: (ids?: string[]) => api.notifications.read(ids),
    onMutate: (ids) => patch((d) => {
      // An item is affected if it is unread and in the list of ids (or every unread one when there are no ids).
      const hit = (n: AppNotification) => !n.read && (!ids || ids.includes(n.id))
      return { notifications: d.notifications.map((n) => (hit(n) ? { ...n, read: true } : n)), unread: Math.max(0, d.unread - d.notifications.filter(hit).length) }
    }),
    onSuccess: (count) => patch((d) => ({ ...d, unread: count })),
    onError: fail,
  })
  // Delete one notification: remove it from the cache at once (and lower the count if it was unread),
  // then reload the list from the server when the request finishes, whether it worked or not (onSettled).
  const remove = useMutation({
    mutationFn: (id: string) => api.notifications.remove(id),
    onMutate: (id) => patch((d) => {
      const gone = d.notifications.find((n) => n.id === id)
      return { notifications: d.notifications.filter((n) => n.id !== id), unread: Math.max(0, d.unread - (gone && !gone.read ? 1 : 0)) }
    }),
    onError: fail,
    onSettled: () => qc.invalidateQueries({ queryKey: KEY }),
  })

  /** Closes the panel. refocus: put keyboard focus back on the bell (after Escape), so the keyboard user is not lost. */
  const close = (refocus: boolean) => { setOpen(false); if (refocus) bell.current?.focus() }
  // Close the panel when the page changes (for example after clicking a notification).
  useEffect(() => { setOpen(false) }, [pathname])
  // While open: focus the panel so keyboard users land in it, and close on Escape.
  // The listener is removed when the panel closes (cleanup function).
  useEffect(() => {
    if (!open) return
    panel.current?.focus()
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.preventDefault(); setOpen(false); bell.current?.focus() } }
    window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k)
  }, [open])
  // Tabbing out of the panel closes it, like a click outside.
  // relatedTarget is the element receiving focus. Moving to the bell is ignored, since the bell toggles the panel itself.
  const onBlur = (e: FocusEvent) => { const to = e.relatedTarget as Node | null; if (to && !panel.current?.contains(to) && to !== bell.current) close(false) }

  /** Opens or closes the panel. When opening, refresh the list so it is up to date. */
  const toggle = () => {
    if (!open) void qc.invalidateQueries({ queryKey: KEY })
    setOpen(!open)
  }

  return (
    <div className="relative">
      {/* The bell button. Its label includes the unread count, because the red badge is only visual.
          aria-haspopup="dialog" and aria-expanded say it opens a panel and whether it is open. */}
      <button ref={bell} type="button" onClick={toggle} aria-label={unread ? `Notifications, ${unread} unread` : 'Notifications'} title="Notifications"
        aria-expanded={open} aria-haspopup="dialog" className="icon-btn relative">
        <Bell size={16} aria-hidden />
        {/* Unread badge, capped at "99+" so it never gets wider than the bell. */}
        {unread > 0 && <span aria-hidden className="num absolute -right-1 -top-1 grid h-[18px] min-w-[18px] place-items-center rounded-full bg-accent-fill px-1 text-xs font-semibold leading-none text-on-accent ring-2 ring-bg">{unread > 99 ? '99+' : unread}</span>}
      </button>
      {open && (<>
        {/* Invisible full-screen layer: a click outside the panel closes it. */}
        <div className="fixed inset-0 z-10" onClick={() => close(false)} aria-hidden />
        {/* The panel. role="dialog" named by its heading. tabIndex -1 lets code focus it without adding a Tab stop.
            On phones it spans the screen width (fixed); from sm up it hangs under the bell (absolute). */}
        <div ref={panel} role="dialog" aria-labelledby={titleId} tabIndex={-1} onBlur={onBlur}
          className="popover fixed inset-x-4 top-14 z-20 flex max-h-[min(32rem,calc(100dvh-5rem))] flex-col overflow-hidden focus:outline-none pop sm:absolute sm:inset-x-auto sm:right-0 sm:top-10 sm:w-96">
          {/* Panel header: title and "Mark all as read". */}
          <div className="flex items-center justify-between gap-3 border-b border-line px-4 py-3">
            <h2 id={titleId} className="text-sm font-semibold">Notifications</h2>
            {unread > 0 && <button type="button" onClick={() => read.mutate(undefined)} className="rounded-sm text-xs font-medium text-accent hover:underline">Mark all as read</button>}
          </div>
          {/* Body: loading, error (only if we have no older list to show), empty, or the list. */}
          {q.isPending ? <div className="p-3"><Skeleton rows={3} className="h-12" /></div>
            : q.isError && !q.data ? <p role="alert" className="px-4 py-6 text-sm text-muted">Could not load your notifications. Try again in a moment.</p>
            : list.length === 0 ? <p className="px-6 py-10 text-center text-sm text-muted">Nothing new. Answers to your questions and course news show up here.</p>
            : (
              <ul className="overflow-y-auto py-1">
                {/* One row per notification: a link to the related page, and a dismiss button on top of it. */}
                {list.map((n) => (
                  <li key={n.id} className="group relative">
                    {/* Clicking marks it read (if it was unread) and closes the panel; the link then opens the page. */}
                    <Link to={n.link} onClick={() => { if (!n.read) read.mutate([n.id]); close(false) }} className="flex gap-3 py-2.5 pl-4 pr-11 transition-colors hover:bg-hover focus-visible:bg-hover">
                      {/* Blue dot for unread. The "(unread)" text below says the same thing to screen readers. */}
                      <span aria-hidden className={cn('mt-1.5 size-2 shrink-0 rounded-full', n.read ? 'bg-transparent' : 'bg-accent-fill')} />
                      <span className="min-w-0 flex-1">
                        <span className={cn('block text-sm', n.read ? 'text-muted' : 'font-medium text-ink')}>{n.title}{!n.read && <span className="sr-only"> (unread)</span>}</span>
                        {n.body && <span className="mt-0.5 block truncate text-xs text-muted">{n.body}</span>}
                        <span className="mt-0.5 block text-xs text-faint">{timeAgo(n.createdAt)}</span>
                      </span>
                    </Link>
                    {/* Dismiss button. A separate button (not inside the link), because a button inside a link is invalid HTML.
                        Focus goes back to the panel so it does not fall to the page when this row disappears.
                        It appears on hover with a mouse, and is always visible on touch screens and when focused by keyboard. */}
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
