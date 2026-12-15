/**
 * Compose page: the form for writing a new post.
 *
 * URLs: /qa/new (ask a question, kind="question") and /voice/new (write a Campus Voice post, kind="voice").
 * The same component serves both; App.tsx passes the kind as a prop.
 * /qa/new?course=CS224 is opened from a course forum: the course is picked already and posting goes back to that forum.
 * /voice/new is wrapped in StudentsOnly in App.tsx, so alumni never see this form for Campus Voice.
 * The server blocks them too (blockAlumniWrites on /api/voice in server/src/app.ts).
 *
 * What the student can do: pick a course (questions) or a topic (voice), write a title and details,
 * choose to post without their name (voice only), then publish.
 *
 * API calls (client/src/api/client.ts):
 * - api.courses.list()    -> GET /api/courses                       (server/src/routes/courses.ts), fills the course dropdown
 * - api.threads.create()  -> POST /api/questions or POST /api/voice (server/src/routes/questions.ts, voice.ts)
 */
import { useState, type FormEvent } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowLeft, EyeOff, HelpCircle, Megaphone } from 'lucide-react'
import { api } from '@/api/client'
import { COURSES } from '@/api/courses'
import Banner from '@/components/Banner'
import { Field, Spinner, useToast } from '@/components/ui'
import { VOICE_LABEL, cn, errMsg } from '@/lib/utils'
import type { ThreadKind, VoiceCategory } from '@/api/types'

/** The new-post form. `kind` says whether this is a course question or a Campus Voice post. */
export default function Compose({ kind }: { kind: ThreadKind }) {
  // nav moves to another page after posting, qc is the React Query cache (to refresh lists),
  // toast shows a small "Posted." message, and qa is a shortcut for "this is a course question".
  const nav = useNavigate(); const qc = useQueryClient(); const toast = useToast(); const qa = kind === 'question'
  // Cache key ['courses'] is shared with the Courses page and Home, so the list is often already loaded.
  // We need it to fill the course dropdown with codes and names.
  const courses = useQuery({ queryKey: ['courses'], queryFn: api.courses.list })
  // Opened from a course forum (/qa/new?course=CS224): the course is picked, and posting goes back to that forum.
  // We only trust the ?course= value if it is a real course code from COURSES, and only for questions.
  const from = (useSearchParams()[0].get('course') ?? '').toUpperCase(); const forum = qa && COURSES.some((c) => c[0] === from) ? from : ''
  // f holds every form field in one object. The course starts on the forum's course when there is one.
  // err holds the error message shown above the Publish button.
  const [f, setF] = useState({ title: '', body: '', courseCode: forum, category: 'academics' as VoiceCategory, anonymous: false }); const [err, setErr] = useState('')
  // The mutation sends the form to the server. api.threads.create first checks the title (8+ characters),
  // the details (10+ characters) and the course, so the student gets a quick message; the server checks all of it again.
  // On success:
  // - invalidate ['threads'] so every question and voice list fetches again and shows the new post,
  // - invalidate ['courses'] because each course card shows a post count that just went up,
  // - then go back to the course forum, or open the new post's own page (/qa/:id or /voice/:id).
  // On error the server's message is shown in the form.
  const m = useMutation({
    mutationFn: () => api.threads.create({ kind, ...f }),
    onSuccess: (t) => { qc.invalidateQueries({ queryKey: ['threads'] }); qc.invalidateQueries({ queryKey: ['courses'] }); toast('Posted.'); nav(forum ? `/courses/${t.courseCode ?? f.courseCode}` : `/${qa ? 'qa' : 'voice'}/${t.id}`) }, onError: (e) => setErr(errMsg(e)),
  })
  // preventDefault stops the browser from reloading the page on submit. We clear the old error, then send.
  const submit = (e: FormEvent) => { e.preventDefault(); setErr(''); m.mutate() }
  return (
    <div>
      {/* Back link to the course forum, only when the page was opened from one. */}
      {forum && <Link to={`/courses/${forum}`} className="mb-5 inline-flex items-center gap-2 text-sm font-medium text-muted hover:text-ink"><ArrowLeft size={14} />{forum} forum</Link>}
      {/* Banner: colour, icon and wording change with the kind of post. */}
      <Banner tone={qa ? 'violet' : 'orange'} icon={qa ? <HelpCircle size={13} /> : <Megaphone size={13} />} label={qa ? 'Questions' : 'Campus Voice'} title={qa ? (forum ? `New post in ${forum}` : 'Ask a question') : 'Write a post'} sub={qa ? 'Specific questions get answered faster.' : 'Say what happened and what would make it better.'} />
      {/* Two columns on large screens: the form on the left, a tips sidebar on the right. */}
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_280px]">
        {/* The form. onSubmit runs submit() when the student presses Publish or Enter. */}
        <form onSubmit={submit} className="card grid gap-5 p-6">
          {/* Questions need a course (a required dropdown). Voice posts pick a topic instead, with toggle chips. */}
          {/* aria-pressed tells screen readers which topic chip is selected. */}
          {qa ? <Field label="Course"><select className="field" required value={f.courseCode} onChange={(e) => setF({ ...f, courseCode: e.target.value })}><option value="">Select a course</option>{courses.data?.map((c) => <option key={c.code} value={c.code}>{c.code} · {c.name}</option>)}</select></Field>
            : <div><span className="label">Topic</span><div className="flex flex-wrap gap-2">{Object.entries(VOICE_LABEL).map(([k, l]) => <button type="button" key={k} aria-pressed={f.category === k} onClick={() => setF({ ...f, category: k as VoiceCategory })} className={cn('chip h-8 cursor-pointer px-3 text-xs transition-colors', f.category === k ? 'bg-accent-soft text-accent ring-1 ring-accent' : 'hover:text-ink')}>{l}</button>)}</div></div>}
          {/* Title and details. maxLength matches the limits the API client and server cut to (140 and 4000). */}
          <Field label="Title"><input className="field" required maxLength={140} value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} placeholder={qa ? 'What exactly are you stuck on?' : 'Sum it up in one line'} /></Field>
          <Field label="Details"><textarea className="field min-h-44" required maxLength={4000} value={f.body} onChange={(e) => setF({ ...f, body: e.target.value })} /></Field>
          {/* Anonymous switch, Campus Voice only. role="switch" with aria-checked makes it read as an on/off switch. */}
          {/* The text explains why anonymous posts earn no points: otherwise a points change could reveal the author. */}
          {!qa && (
            <button type="button" role="switch" aria-checked={f.anonymous} onClick={() => setF({ ...f, anonymous: !f.anonymous })} className={cn('flex items-center gap-3 rounded-md border p-4 text-left transition-colors', f.anonymous ? 'border-accent bg-accent-soft' : 'border-line bg-surface hover:bg-hover')}>
              {/* Icon tile, highlighted when the switch is on. */}
              <span className={cn('grid size-9 place-items-center rounded-md', f.anonymous ? 'bg-accent-fill text-on-accent' : 'bg-subtle text-muted')}><EyeOff size={16} /></span>
              {/* Label and explanation. */}
              <span className="flex-1"><span className="block text-sm font-medium text-ink">Post without my name</span><span className="text-xs text-muted">Classmates won't see who wrote it. Moderators can, if the post breaks the rules. Anonymous posts earn no points, so upvotes can't give you away.</span></span>
              {/* The drawn switch track and knob. aria-hidden because the button already says on or off. */}
              <span aria-hidden className={cn('relative h-5 w-9 shrink-0 rounded-full transition-colors', f.anonymous ? 'bg-accent-fill' : 'bg-line-strong')}><span className={cn('absolute left-0.5 top-0.5 size-4 rounded-full bg-white ring-1 ring-black/10 transition-transform duration-150 ease-out', f.anonymous && 'translate-x-4')} /></span>
            </button>
          )}
          {/* Error message from validation or the server. role="alert" makes screen readers announce it. */}
          {err && <p role="alert" className="rounded-md bg-danger-soft px-3 py-2 text-sm text-danger">{err}</p>}
          {/* Publish button. Disabled while the request runs so a double click cannot post twice. */}
          <div className="flex justify-end border-t border-line pt-5"><button className="btn btn-primary h-10 px-6" disabled={m.isPending}>{m.isPending ? <Spinner /> : 'Publish'}</button></div>
        </form>
        {/* Sidebar with writing tips. The list of tips depends on the kind of post. */}
        <aside className="card h-fit p-5 text-xs leading-relaxed text-muted">
          <p className="mb-2 text-sm font-semibold text-ink">{qa ? 'Tips' : 'Before you post'}</p>
          <ul className="grid gap-2">{(qa ? ['Name the chapter, slide or exercise.', 'Say what you already tried.', 'Mark the answer that worked so others find it.'] : ['Stick to things you saw or lived.', 'Suggest a fix when you can.', 'Personal attacks get removed.']).map((x) => <li key={x} className="flex gap-2"><span className={cn('mt-2 size-1.5 shrink-0 rounded-full', 'bg-faint')} />{x}</li>)}</ul>
        </aside>
      </div>
    </div>
  )
}
