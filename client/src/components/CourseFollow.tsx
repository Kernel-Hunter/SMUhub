/**
 * "My courses": a hook to add or remove a course from the student's list, and the button that uses it.
 * (A hook is a React function whose name starts with "use"; components call it to get shared logic.)
 *
 * Where it fits: main.tsx -> providers -> App routes -> Shell -> pages (Courses, Course) -> FollowButton
 * -> useFollow -> api.me.update -> PATCH /api/me (server/src/routes/me.ts).
 * The followed courses are stored on the student's profile on the server (me.courses), so they are the same
 * on every device.
 *
 * Words used below (TanStack Query, the library that loads and saves server data):
 * - cache: the copy of server data kept in the browser, so pages can show it without asking the server again.
 * - query key: the name of one cache entry, e.g. ['me'] for the profile or ['courses'] for the course lists.
 * - mutation: a request that changes data on the server (here: save the new course list).
 * - invalidate: mark cached data as old, so it is loaded again from the server the next time it is shown.
 */
// useMutation runs a change request. useQueryClient gives access to the cache.
// useIsMutating counts running mutations with a given key, across every button on the page.
import { useIsMutating, useMutation, useQueryClient } from '@tanstack/react-query'
// Icons: a check (already followed) and a plus (add).
import { Check, Plus } from 'lucide-react'
// The API client that sends requests to the server.
import { api } from '@/api/client'
// The type of the signed-in student's own profile.
import type { Me } from '@/api/types'
// useAuth gives the signed-in student (me).
import { useAuth } from '@/auth/AuthContext'
// Shared UI: the small spinner and the toast (pop-up message) function.
import { Spinner, useToast } from './ui'
// cn() joins class names; errMsg() turns any error into a readable sentence.
import { cn, errMsg } from '@/lib/utils'

/** Most courses a student can follow. Same limit as PATCH /api/me (server/src/routes/me.ts). */
export const MAX_COURSES = 12

/** Adds a course to the student's own courses (me.courses) or takes it off, through PATCH /api/me. */
export function useFollow() {
  // me: the signed-in student. qc: the query client (the cache). toast: shows a pop-up message.
  const { me } = useAuth(); const qc = useQueryClient(); const toast = useToast()
  // Course codes the student follows right now (an empty list if not loaded yet).
  const mine = me?.courses ?? []
  // The save request. One change at a time, each built from the latest saved list, so two quick clicks never lose a course.
  const m = useMutation({
    // mutationKey ['follow'] names these requests, so useIsMutating below can tell if one is running.
    mutationKey: ['follow'],
    // The request itself. It reads the freshest course list from the ['me'] cache (not "mine", which may be older),
    // falling back to "mine" if the cache is empty. If the code is in the list it is removed, otherwise added.
    // Then it sends the whole new list to the server.
    mutationFn: (code: string) => { const now = qc.getQueryData<Me>(['me'])?.courses ?? mine; return api.me.update({ courses: now.includes(code) ? now.filter((c) => c !== code) : [...now, code] }) },
    // After a successful save. next: the new profile the server sent back. code: the course that was clicked.
    onSuccess: (next, code) => {
      // Put the new profile straight into the ['me'] cache (no extra request). Mark the ['courses'] lists as old,
      // because their "students" counts changed.
      qc.setQueryData(['me'], next); qc.invalidateQueries({ queryKey: ['courses'] })
      // Confirm with a toast that says whether the course was added or removed.
      toast(next.courses.includes(code) ? `${code} is in your courses now.` : `${code} was taken off your courses.`)
    },
    // If the save failed: show the error in a red toast.
    onError: (e) => toast(errMsg(e), 'err'),
  })
  // True while any follow request is running, from any button. All follow buttons are disabled meanwhile.
  const saving = useIsMutating({ mutationKey: ['follow'] }) > 0
  // What the button needs:
  // mine: followed codes. toggle: call it with a code to add or remove it.
  // pending: the course code this hook is saving right now (so the spinner shows on the right button), else undefined.
  // saving: any follow request running. full: the limit of MAX_COURSES is reached.
  return { mine, toggle: m.mutate, pending: m.isPending ? m.variables : undefined, saving, full: mine.length >= MAX_COURSES }
}

/** "Add to my courses" / "In my courses" button. `compact` is the small square version used on course cards. */
export function FollowButton({ code, compact, className }: { code: string; compact?: boolean; className?: string }) {
  const { mine, toggle, pending, saving, full } = useFollow()
  // on: this course is already followed. busy: this exact course is being saved.
  const on = mine.includes(code), busy = pending === code
  // Text for screen readers and the hover tooltip. When the list is full, it explains why the button is disabled.
  const label = on ? `Remove ${code} from my courses` : full ? `You can keep up to ${MAX_COURSES} courses` : `Add ${code} to my courses`
  // Icon: a spinner while saving, a check when followed, a plus otherwise (slightly smaller in the compact version).
  const icon = busy ? <Spinner /> : on ? <Check size={compact ? 14 : 15} /> : <Plus size={compact ? 14 : 15} />
  // Small square icon button for course cards.
  if (compact) {
    return (
      // Clicking it adds or removes this course.
      // Disabled while any follow request runs, or when the list is full and this course is not followed yet
      // (removing is always allowed).
      // aria-pressed makes it a toggle for screen readers (ARIA: attributes that describe elements to them).
      // It has no visible text, so aria-label names it; title shows the same text as a tooltip.
      // Classes: 28 px square, faded when disabled. Followed: section-colour background, no border.
      // Not followed: surface background with a border, darker on hover. className: extra classes from the card.
      <button type="button" onClick={() => toggle(code)} disabled={saving || (!on && full)} aria-pressed={on} aria-label={label} title={label}
        className={cn('grid size-7 place-items-center rounded-sm border transition-colors disabled:opacity-50', on ? 'border-transparent bg-hue-soft text-hue' : 'border-line bg-surface text-muted hover:border-line-strong hover:text-ink', className)}>{icon}</button>
    )
  }
  return (
    // Full button with text, used on the course page. Same click, disabled rule and aria-pressed as above.
    // Its visible text names it, so no aria-label is needed; title still explains the full-list case on hover.
    <button type="button" onClick={() => toggle(code)} disabled={saving || (!on && full)} aria-pressed={on} title={label} className={cn('btn btn-secondary h-9', className)}>
      {/* The icon, then the text that matches the current state. */}
      {icon}{on ? 'In my courses' : 'Add to my courses'}
    </button>
  )
}
