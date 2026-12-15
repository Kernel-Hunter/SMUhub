/**
 * "My courses": a hook to add or remove a course from the student's list, and the button that uses it.
 *
 * Where it fits: main.tsx -> providers -> App routes -> Shell -> pages (Courses, Course) -> FollowButton
 * -> useFollow -> api.me.update -> PATCH /api/me (server/src/routes/me.ts).
 * The followed courses are stored on the student's profile (me.courses), so they follow them on every device.
 */
// useIsMutating counts running mutations with a given key, across every button on the page.
import { useIsMutating, useMutation, useQueryClient } from '@tanstack/react-query'
import { Check, Plus } from 'lucide-react'
import { api } from '@/api/client'
import type { Me } from '@/api/types'
import { useAuth } from '@/auth/AuthContext'
import { Spinner, useToast } from './ui'
import { cn, errMsg } from '@/lib/utils'

/** Same cap as PATCH /api/me (server/src/routes/me.ts). */
export const MAX_COURSES = 12

/** Adds a course to the student's own courses (me.courses) or takes it off, through PATCH /api/me. */
export function useFollow() {
  const { me } = useAuth(); const qc = useQueryClient(); const toast = useToast()
  // Codes the student follows right now.
  const mine = me?.courses ?? []
  // One change at a time, each built from the latest saved list, so two quick clicks never drop a course.
  // mutationKey ['follow'] names these requests so useIsMutating below can see if one is running.
  // mutationFn reads the freshest list from the ['me'] cache (not the possibly older "mine"), then adds or removes the code.
  // onSuccess: put the server's new profile straight into the ['me'] cache (no extra request), mark the ['courses']
  // lists as old because their "students" counts changed, and confirm with a toast. onError: red toast.
  const m = useMutation({
    mutationKey: ['follow'],
    mutationFn: (code: string) => { const now = qc.getQueryData<Me>(['me'])?.courses ?? mine; return api.me.update({ courses: now.includes(code) ? now.filter((c) => c !== code) : [...now, code] }) },
    onSuccess: (next, code) => {
      qc.setQueryData(['me'], next); qc.invalidateQueries({ queryKey: ['courses'] })
      toast(next.courses.includes(code) ? `${code} is in your courses now.` : `${code} was taken off your courses.`)
    },
    onError: (e) => toast(errMsg(e), 'err'),
  })
  // True while any follow request is running, from any button. Buttons are disabled meanwhile.
  const saving = useIsMutating({ mutationKey: ['follow'] }) > 0
  // pending: the course code being saved by this hook (to show the spinner on the right button). full: the cap is reached.
  return { mine, toggle: m.mutate, pending: m.isPending ? m.variables : undefined, saving, full: mine.length >= MAX_COURSES }
}

/** "Add to my courses" / "In my courses" button. `compact` is the small square version used on course cards. */
export function FollowButton({ code, compact, className }: { code: string; compact?: boolean; className?: string }) {
  const { mine, toggle, pending, saving, full } = useFollow()
  // on: already followed. busy: this exact course is being saved.
  const on = mine.includes(code), busy = pending === code
  // Text for screen readers and the hover tooltip. When the list is full it explains why the button is disabled.
  const label = on ? `Remove ${code} from my courses` : full ? `You can keep up to ${MAX_COURSES} courses` : `Add ${code} to my courses`
  // Spinner while saving, a check when followed, a plus otherwise.
  const icon = busy ? <Spinner /> : on ? <Check size={compact ? 14 : 15} /> : <Plus size={compact ? 14 : 15} />
  // Small square icon button for cards.
  // Disabled while saving, or when full and not yet followed (removing is always allowed).
  // aria-pressed makes it a toggle for screen readers. It has no visible text, so aria-label names it.
  if (compact) {
    return (
      <button type="button" onClick={() => toggle(code)} disabled={saving || (!on && full)} aria-pressed={on} aria-label={label} title={label}
        className={cn('grid size-7 place-items-center rounded-sm border transition-colors disabled:opacity-50', on ? 'border-transparent bg-hue-soft text-hue' : 'border-line bg-surface text-muted hover:border-line-strong hover:text-ink', className)}>{icon}</button>
    )
  }
  // Full button with text, used on the course page. Its visible text names it, so no aria-label is needed.
  return (
    <button type="button" onClick={() => toggle(code)} disabled={saving || (!on && full)} aria-pressed={on} title={label} className={cn('btn btn-secondary h-9', className)}>
      {icon}{on ? 'In my courses' : 'Add to my courses'}
    </button>
  )
}
