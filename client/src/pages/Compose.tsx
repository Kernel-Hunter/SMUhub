/**
 * Compose page: the form for writing a new post.
 *
 * URLs: /qa/new (ask a question, kind="question") and /voice/new (write a Campus Voice post, kind="voice").
 * The same component serves both; App.tsx passes the kind as a prop (an input given by the parent component).
 * /qa/new?course=CS224 is opened from a course forum: the course is already picked, and after posting the student
 * goes back to that forum.
 * /voice/new is wrapped in StudentsOnly in App.tsx, so alumni never see this form for Campus Voice.
 * The server blocks them too (blockAlumniWrites on /api/voice in server/src/app.ts).
 *
 * What the student can do: pick a course (questions) or a topic (voice), write a title and details,
 * choose to post without their name (voice only), then publish.
 *
 * API calls (functions in client/src/api/client.ts) and the server routes that answer them:
 * - api.courses.list()    -> GET /api/courses                       (server/src/routes/courses.ts), fills the course dropdown
 * - api.threads.create()  -> POST /api/questions or POST /api/voice (server/src/routes/questions.ts, voice.ts)
 */
// React: useState keeps a value between renders (state). FormEvent is the type of a form submit event.
import { useState, type FormEvent } from 'react'
// Routing: Link for in-app links, useNavigate to change page from code, useSearchParams to read ?course= from the URL.
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
// TanStack Query: useQuery reads data, useMutation sends a change to the server, useQueryClient gives access to
// the cache (the shared memory store of loaded data).
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
// Icons.
import { ArrowLeft, EyeOff, HelpCircle, Megaphone } from 'lucide-react'
// API client, and the fixed course list (used to check ?course= without a network request).
import { api } from '@/api/client'
import { COURSES } from '@/api/courses'
// Shared UI pieces: page banner, form field, spinner, toast messages.
import Banner from '@/components/Banner'
import { Field, Spinner, useToast } from '@/components/ui'
// Helpers: topic labels, class joiner, error text.
import { VOICE_LABEL, cn, errMsg } from '@/lib/utils'
// TypeScript types: the kind ('question' or 'voice') and a Campus Voice topic.
import type { ThreadKind, VoiceCategory } from '@/api/types'

/** The new-post form. `kind` says whether this is a course question or a Campus Voice post. */
export default function Compose({ kind }: { kind: ThreadKind }) {
  // nav: moves to another page after posting. qc: the query client, used to refresh cached lists.
  // toast: shows a small "Posted." message. qa: shortcut for "this is a course question".
  const nav = useNavigate(); const qc = useQueryClient(); const toast = useToast(); const qa = kind === 'question'
  // Course catalogue, to fill the course dropdown with codes and names. The query key ['courses'] is the name of this
  // data in the cache; it is shared with the Courses page and Home, so the list is often already loaded.
  const courses = useQuery({ queryKey: ['courses'], queryFn: api.courses.list })
  // from: the ?course= value from the URL, in capitals ('' when missing).
  // forum: that course code, but only for questions and only if it is a real code in COURSES (c[0] is the code);
  // otherwise ''. We do not trust the URL blindly, because anyone can type anything there.
  // When forum is set, the course is pre-picked and posting goes back to that forum.
  const from = (useSearchParams()[0].get('course') ?? '').toUpperCase(); const forum = qa && COURSES.some((c) => c[0] === from) ? from : ''
  // f holds every form field in one object: title, body, course (starts on forum, or ''), topic (starts on
  // 'academics') and the anonymous choice (starts off).
  // err holds the error message shown above the Publish button ('' when none).
  const [f, setF] = useState({ title: '', body: '', courseCode: forum, category: 'academics' as VoiceCategory, anonymous: false }); const [err, setErr] = useState('')
  // The publish mutation (a request that changes data on the server; m.mutate() starts it).
  // api.threads.create first checks the title (8+ characters), the details (10+ characters) and, for questions, the
  // course, so the student gets a quick message. The server checks all of it again.
  // On success (t is the new post):
  // - invalidate ['threads'] (mark it out of date) so every question and voice list fetches again and shows the post,
  // - invalidate ['courses'] because each course card shows a post count that just went up,
  // - show "Posted.",
  // - then go back to the course forum (when opened from one), or open the new post's page (/qa/:id or /voice/:id).
  // On error: the message is shown in the form.
  const m = useMutation({
    mutationFn: () => api.threads.create({ kind, ...f }),
    onSuccess: (t) => { qc.invalidateQueries({ queryKey: ['threads'] }); qc.invalidateQueries({ queryKey: ['courses'] }); toast('Posted.'); nav(forum ? `/courses/${t.courseCode ?? f.courseCode}` : `/${qa ? 'qa' : 'voice'}/${t.id}`) }, onError: (e) => setErr(errMsg(e)),
  })
  // Form submit. preventDefault stops the browser from reloading the page. Clear the old error, then send.
  const submit = (e: FormEvent) => { e.preventDefault(); setErr(''); m.mutate() }
  return (
    <div>
      {/* Back link to the course forum ("CS224 forum"), only when the page was opened from one. */}
      {forum && <Link to={`/courses/${forum}`} className="mb-5 inline-flex items-center gap-2 text-sm font-medium text-muted hover:text-ink"><ArrowLeft size={14} />{forum} forum</Link>}
      {/* Banner. Colour, icon and label change with the kind. Title: "New post in CS224" when opened from a forum,
         "Ask a question" for other questions, "Write a post" for Campus Voice. The subtitle also depends on the kind. */}
      <Banner tone={qa ? 'violet' : 'orange'} icon={qa ? <HelpCircle size={13} /> : <Megaphone size={13} />} label={qa ? 'Questions' : 'Campus Voice'} title={qa ? (forum ? `New post in ${forum}` : 'Ask a question') : 'Write a post'} sub={qa ? 'Specific questions get answered faster.' : 'Say what happened and what would make it better.'} />
      {/* Two columns on large screens: the form on the left, a tips sidebar (280px) on the right. */}
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_280px]">
        {/* The form. onSubmit runs submit() when the student clicks Publish or presses Enter in the title box. */}
        <form onSubmit={submit} className="card grid gap-5 p-6">
          {/* Questions: a required course dropdown ("Select a course" with an empty value, then one option per course
             once the catalogue has loaded).
             Campus Voice: a "Topic" row of chips, one per entry of VOICE_LABEL. Clicking a chip selects that topic.
             The selected chip is highlighted. */}
          {/* aria-pressed tells screen readers which topic chip is selected
             (ARIA = attributes that describe the page to screen readers). */}
          {qa ? <Field label="Course"><select className="field" required value={f.courseCode} onChange={(e) => setF({ ...f, courseCode: e.target.value })}><option value="">Select a course</option>{courses.data?.map((c) => <option key={c.code} value={c.code}>{c.code} · {c.name}</option>)}</select></Field>
            : <div><span className="label">Topic</span><div className="flex flex-wrap gap-2">{Object.entries(VOICE_LABEL).map(([k, l]) => <button type="button" key={k} aria-pressed={f.category === k} onClick={() => setF({ ...f, category: k as VoiceCategory })} className={cn('chip h-8 cursor-pointer px-3 text-xs transition-colors', f.category === k ? 'bg-accent-soft text-accent ring-1 ring-accent' : 'hover:text-ink')}>{l}</button>)}</div></div>}
          {/* Title and details, both required. Each value comes from f and each key press writes a copy of f with the
             new value. maxLength matches the limits the API client and the server cut to (140 and 4000).
             The title placeholder depends on the kind. */}
          <Field label="Title"><input className="field" required maxLength={140} value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} placeholder={qa ? 'What exactly are you stuck on?' : 'Sum it up in one line'} /></Field>
          <Field label="Details"><textarea className="field min-h-44" required maxLength={4000} value={f.body} onChange={(e) => setF({ ...f, body: e.target.value })} /></Field>
          {/* Anonymous switch, Campus Voice only. Clicking flips f.anonymous. role="switch" with aria-checked makes
             screen readers read it as an on/off switch. The whole card is highlighted when it is on. */}
          {/* The text explains why anonymous posts earn no points: otherwise a points change could reveal the author. */}
          {!qa && (
            <button type="button" role="switch" aria-checked={f.anonymous} onClick={() => setF({ ...f, anonymous: !f.anonymous })} className={cn('flex items-center gap-3 rounded-md border p-4 text-left transition-colors', f.anonymous ? 'border-accent bg-accent-soft' : 'border-line bg-surface hover:bg-hover')}>
              {/* Icon tile, filled with the accent colour when the switch is on. */}
              <span className={cn('grid size-9 place-items-center rounded-md', f.anonymous ? 'bg-accent-fill text-on-accent' : 'bg-subtle text-muted')}><EyeOff size={16} /></span>
              {/* Label and explanation. */}
              <span className="flex-1"><span className="block text-sm font-medium text-ink">Post without my name</span><span className="text-xs text-muted">Classmates won't see who wrote it. Moderators can, if the post breaks the rules. Anonymous posts earn no points, so upvotes can't give you away.</span></span>
              {/* The drawn switch: a track, and a knob that slides right (translate-x-4) when on.
                 aria-hidden because the button already tells screen readers whether it is on. */}
              <span aria-hidden className={cn('relative h-5 w-9 shrink-0 rounded-full transition-colors', f.anonymous ? 'bg-accent-fill' : 'bg-line-strong')}><span className={cn('absolute left-0.5 top-0.5 size-4 rounded-full bg-white ring-1 ring-black/10 transition-transform duration-150 ease-out', f.anonymous && 'translate-x-4')} /></span>
            </button>
          )}
          {/* Error message from the client checks or the server, only when there is one. role="alert" makes screen
             readers read it out at once. */}
          {err && <p role="alert" className="rounded-md bg-danger-soft px-3 py-2 text-sm text-danger">{err}</p>}
          {/* Publish button, on the right. Disabled while the request runs, so a double click cannot post twice.
             Shows a spinner meanwhile. */}
          <div className="flex justify-end border-t border-line pt-5"><button className="btn btn-primary h-10 px-6" disabled={m.isPending}>{m.isPending ? <Spinner /> : 'Publish'}</button></div>
        </form>
        {/* Sidebar with writing tips. Heading "Tips" (questions) or "Before you post" (Campus Voice). The list of tips
           also depends on the kind; each tip is drawn as a bullet dot and its text (the text is the React key). */}
        <aside className="card h-fit p-5 text-xs leading-relaxed text-muted">
          <p className="mb-2 text-sm font-semibold text-ink">{qa ? 'Tips' : 'Before you post'}</p>
          <ul className="grid gap-2">{(qa ? ['Name the chapter, slide or exercise.', 'Say what you already tried.', 'Mark the answer that worked so others find it.'] : ['Stick to things you saw or lived.', 'Suggest a fix when you can.', 'Personal attacks get removed.']).map((x) => <li key={x} className="flex gap-2"><span className={cn('mt-2 size-1.5 shrink-0 rounded-full', 'bg-faint')} />{x}</li>)}</ul>
        </aside>
      </div>
    </div>
  )
}
