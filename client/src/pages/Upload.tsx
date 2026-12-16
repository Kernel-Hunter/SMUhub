/**
 * Upload page. URL: /resources/new (the "Share a file" button in the library). A course page can link to
 * /resources/new?course=CS224 so that course is already selected.
 *
 * What a student can do here: pick or drag a file (PDF, DOCX, PPTX, XLSX, PNG or JPG, 10 KB to 25 MB), fill in
 * its details (title, course, type, semester, academic year, description) and publish it to the course library.
 *
 * API calls (functions in client/src/api/client.ts) and the server routes that answer them:
 * - api.courses.list()          GET  /api/courses     (server/src/routes/courses.ts) for the course dropdown
 * - api.resources.upload(...)   POST /api/resources   (server/src/routes/resources.ts) the file and its details, sent as
 *   multipart/form-data (a FormData object: the format browsers use to send files)
 *   The server checks the real file type from its bytes, its size, duplicates (SHA-256 fingerprint) and the
 *   daily upload limit. The checks in pick() below only give a faster message; the server is the real guard.
 */
// React: useRef (a handle on a DOM element), useState (component state), and the event types we use.
import { useRef, useState, type DragEvent, type FormEvent } from 'react'
// Routing: useNavigate to open the new file's page, useSearchParams to read ?course= from the URL.
import { useNavigate, useSearchParams } from 'react-router-dom'
// TanStack Query: useQuery reads data, useMutation sends a change, useQueryClient gives access to the cache
// (the shared memory store of loaded data).
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
// Icons.
import { BookOpen, CloudUpload, FileCheck2, ShieldCheck, X } from 'lucide-react'
// API client, shared rule numbers (allowed types, size limits, points) and the fixed course list.
import { api } from '@/api/client'
import { RULES } from '@/api/rules'
import { COURSES } from '@/api/courses'
// Shared UI pieces: page banner, file type badge, form field, spinner, toast messages.
import Banner from '@/components/Banner'
import { FileBadge } from '@/components/Cards'
import { Field, Spinner, useToast } from '@/components/ui'
// Helpers: current academic year, class joiner, error text, size formatting, file type labels.
import { academicYear, cn, errMsg, formatSize, KIND_LABEL } from '@/lib/utils'
// TypeScript type of a file type ('notes', 'exam', ...).
import type { ResourceKind } from '@/api/types'

/**
 * The upload form with its drop zone, and a sidebar that explains how points are earned.
 */
export default function Upload() {
  // nav opens the new file's page, qc refreshes cached lists, toast shows short messages.
  const nav = useNavigate(); const qc = useQueryClient(); const toast = useToast()
  // Course catalogue for the course dropdown. The query key ['courses'] names this data in the cache and is shared
  // with other pages, so it is often already loaded.
  const courses = useQuery({ queryKey: ['courses'], queryFn: api.courses.list })
  // Three pieces of state:
  // file: the chosen file (null when none). drag: true while a file is dragged over the drop zone (for the highlight).
  // err: the error message shown in the form ('' when none).
  const [file, setFile] = useState<File | null>(null); const [drag, setDrag] = useState(false); const [err, setErr] = useState('')
  // ?course= from the URL (set when the page is opened from a course page), in capitals. '' when missing.
  // useSearchParams()[0] is the current query string.
  const course = (useSearchParams()[0].get('course') ?? '').toUpperCase() // /resources/new?course=CS224 from a course page
  // Form fields in one object. courseCode starts on the URL's course only if it is a real course code
  // (c[0] is the code in each COURSES row); otherwise it stays empty. The type starts on 'notes' and the semester on S1.
  // academicYear() gives the current academic year, for example 2025/26.
  const [f, setF] = useState({ title: '', description: '', courseCode: COURSES.some((c) => c[0] === course) ? course : '', kind: 'notes' as ResourceKind, semester: 'S1' as 'S1' | 'S2', academicYear: academicYear() })
  // A ref (a handle on a real page element) to the hidden <input type="file">, so the drop zone can open the file
  // picker by calling its click().
  const input = useRef<HTMLInputElement>(null)
  // The upload request. A mutation is a request that changes data on the server; m.mutate() starts it.
  // mutationFn sends every form field plus the file. file! tells TypeScript the file is not null, which is safe
  // because submit() stops when there is no file.
  const m = useMutation({
    mutationFn: () => api.resources.upload({ ...f, file: file! }),
    // On success (r is the new file): invalidate (mark as out of date so they reload) the library lists and my own
    // profile data ['me'], whose upload count went up. Then confirm with a toast and open the new file's page.
    onSuccess: (r) => { qc.invalidateQueries({ queryKey: ['resources'] }); qc.invalidateQueries({ queryKey: ['me'] }); toast('Shared. Classmates can find it now.'); nav(`/resources/${r.id}`) },
    // On error: show the server's message in the form (wrong type, duplicate, daily limit...).
    onError: (e) => setErr(errMsg(e)),
  })
  /**
   * Checks a chosen file before keeping it, so the student gets an instant message instead of a failed upload.
   * Called by the file picker and by drag and drop. x is undefined when no file was given.
   */
  function pick(x?: File) {
    // Clear the old error. No file (for example the picker was cancelled): stop here.
    setErr(''); if (!x) return
    // Extension: the text after the last dot, in lower case ('' when there is none).
    const ext = x.name.split('.').pop()?.toLowerCase() ?? ''
    // Check 1: the extension is in the allowed list. The cast lets includes() accept any string.
    // "return setErr(...)" shows the message and stops the function.
    if (!(RULES.allowedExt as readonly string[]).includes(ext)) return setErr(`That file type isn't allowed. Use ${RULES.allowedExt.join(', ').toUpperCase()}.`)
    // Check 2: not over the size limit (RULES.maxBytes, 25 MB).
    if (x.size > RULES.maxBytes) return setErr('That file is over 25 MB.')
    // Check 3: not under the minimum (RULES.minBytes, 10 KB), to stop empty or junk files.
    if (x.size < RULES.minBytes) return setErr('That file is too small to be a real resource (10 KB min).')
    // Keep the file. If the title is still empty, suggest one from the file name: remove the extension, and turn
    // runs of _ and - into spaces. "My_notes-ch1.pdf" becomes "My notes ch1".
    setFile(x); if (!f.title) setF((s) => ({ ...s, title: x.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ') }))
  }
  // A file was dropped on the zone: preventDefault stops the browser from opening the file itself, then remove the
  // highlight and check the first dropped file.
  const drop = (e: DragEvent) => { e.preventDefault(); setDrag(false); pick(e.dataTransfer.files[0]) }
  // Form submit: stop the page reload and clear the old error. Then require a file and a course, and only then send.
  const submit = (e: FormEvent) => { e.preventDefault(); setErr(''); if (!file) return setErr('Choose a file first.'); if (!f.courseCode) return setErr('Pick a course.'); m.mutate() }
  // Short name for the point values used in the sidebar.
  const P = RULES.points
  // Layout: banner, then the form on the left and the points sidebar on the right.
  return (
    <div>
      {/* Banner, without an action button. */}
      <Banner tone="blue" icon={<BookOpen size={13} />} label="Library" title="Share a file" sub="Upload notes, exams or slides for a course. You earn points when classmates find it useful." />
      {/* Two columns on large screens: form, and a 300px sidebar. */}
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_300px]">
        <form onSubmit={submit} className="card grid gap-5 p-6">
          {/* Drop zone.
             - onDragOver: a file is over the zone. preventDefault is needed so the browser allows a drop; turn on the
               highlight. onDragLeave turns it off. onDrop calls drop().
             - onClick: only when no file is chosen yet, open the hidden file picker.
             - While no file is chosen it also acts as a button for keyboard users: role="button" and an aria-label
               for screen readers, tabIndex 0 so Tab can reach it, and Enter or Space opens the picker.
               (ARIA = attributes that describe the page to screen readers.)
             - Border and background turn to the accent colour while dragging. */}
          <div onDragOver={(e) => { e.preventDefault(); setDrag(true) }} onDragLeave={() => setDrag(false)} onDrop={drop} onClick={() => !file && input.current?.click()}
            role={file ? undefined : 'button'} tabIndex={file ? undefined : 0} aria-label={file ? undefined : 'Choose a file to upload'}
            onKeyDown={(e) => { if (!file && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); input.current?.click() } }}
            className={cn('flex cursor-pointer flex-col items-center rounded-lg border-2 border-dashed px-6 py-10 text-center transition-colors', drag ? 'border-accent bg-accent-soft' : 'border-line-strong bg-hover hover:border-accent/50')}>
            {/* With a chosen file: its type badge, a green check with the name, its size, and a remove button.
               The remove button calls stopPropagation so the click does not also reach the zone, then clears the file.
               Without a file: an upload icon and the instructions, with the allowed types from RULES. */}
            {file ? (
              <div className="flex items-center gap-3 text-left"><FileBadge ext={file.name.split('.').pop()?.toLowerCase() ?? 'pdf'} /><span><span className="flex items-center gap-2 text-sm font-medium"><FileCheck2 size={14} className="text-success" />{file.name}</span><span className="text-xs text-muted">{formatSize(file.size)}</span></span>
                <button type="button" aria-label="Remove file" className="btn btn-ghost btn-sm ml-2 !px-2" onClick={(e) => { e.stopPropagation(); setFile(null) }}><X size={14} /></button></div>
            ) : (<>
              <span className="grid size-12 place-items-center rounded-md bg-subtle text-muted"><CloudUpload size={22} /></span>
              <p className="mt-3 text-sm font-semibold">Drop your file here, or click to browse</p>
              <p className="mt-1 text-xs text-muted">{RULES.allowedExt.join(', ').toUpperCase()} up to 25 MB</p>
            </>)}
            {/* The hidden file input, opened through the ref. accept limits the picker to the allowed types
               (".pdf,.docx,..."). When a file is chosen, onChange passes the first one to pick(). */}
            <input ref={input} type="file" hidden accept={RULES.allowedExt.map((e) => '.' + e).join(',')} onChange={(e) => pick(e.target.files?.[0])} />
          </div>
          {/* Title, required, 120 characters max. Like every field below, its value comes from f and each change writes
             a copy of f with the new value. */}
          <Field label="Title"><input className="field" maxLength={120} value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} placeholder="e.g. Data Structures full course summary" required /></Field>
          {/* Course (required), type, semester and academic year, in two columns from small screens up. */}
          <div className="grid gap-4 sm:grid-cols-2">
            {/* Course dropdown: a "Select a course" option with an empty value, then one option per course once the
               catalogue has loaded. */}
            <Field label="Course"><select className="field" value={f.courseCode} onChange={(e) => setF({ ...f, courseCode: e.target.value })} required><option value="">Select a course</option>{courses.data?.map((c) => <option key={c.code} value={c.code}>{c.code} · {c.name}</option>)}</select></Field>
            {/* Type of file, one option per entry of KIND_LABEL. */}
            <Field label="Type"><select className="field" value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value as ResourceKind })}>{Object.entries(KIND_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></Field>
            {/* Semester, S1 or S2. */}
            <Field label="Semester"><select className="field" value={f.semester} onChange={(e) => setF({ ...f, semester: e.target.value as 'S1' | 'S2' })}><option>S1</option><option>S2</option></select></Field>
            {/* Academic year, prefilled with the current one. */}
            <Field label="Academic year"><input className="field" value={f.academicYear} onChange={(e) => setF({ ...f, academicYear: e.target.value })} /></Field>
          </div>
          {/* Optional description, 600 characters max, with a hint under the label. */}
          <Field label="Description" hint="What does it cover, and who is it for?"><textarea className="field min-h-24" maxLength={600} value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} /></Field>
          {/* Error message, only when there is one. role="alert" makes screen readers read it out at once. */}
          {err && <p role="alert" className="rounded-md bg-danger-soft px-3 py-2 text-sm text-danger">{err}</p>}
          {/* Footer: the daily limit reminder (RULES.uploadsPerDay), and the Publish button. Publish submits the form,
             is disabled while uploading, and shows a spinner meanwhile. */}
          <div className="flex items-center justify-between gap-4 border-t border-line pt-5"><p className="text-xs text-muted">Up to {RULES.uploadsPerDay} uploads a day.</p><button className="btn btn-primary h-10 px-6" disabled={m.isPending}>{m.isPending ? <Spinner /> : 'Publish'}</button></div>
        </form>
        {/* Sidebar: how points are earned, and what the server checks. */}
        <aside className="grid h-fit gap-4">
          <div className="card p-5">
            <p className="text-sm font-semibold">How you earn points</p>
            {/* Three rows built from an array of [points, reason, colour classes]. The numbers come from RULES
               (api/rules.ts), so they are written in one place on the client. The reason text is the React key. */}
            <ul className="mt-3 grid gap-3">
              {[[`+${P.helpful}`, 'each classmate who rates it helpful', 'bg-accent-soft text-accent'], [`+${P.verified}`, `when ${RULES.verifyThreshold} different students rate it`, 'bg-accent-soft text-accent'], ['0', 'for duplicates or files nobody rates', 'bg-hover text-muted']].map(([p, t, c]) => (
                <li key={t} className="flex items-center gap-3 text-sm"><span className={cn('num grid h-7 w-11 shrink-0 place-items-center rounded-md text-xs font-semibold', c)}>{p}</span><span className="text-muted">{t}</span></li>))}
            </ul>
          </div>
          {/* Note about the checks the server runs on every file. */}
          <div className="card flex gap-3 p-5 text-xs leading-relaxed text-muted"><ShieldCheck size={18} className="mt-1 shrink-0 text-muted" />The server checks every file's type, size and fingerprint. Copies of a file that's already here are rejected.</div>
        </aside>
      </div>
    </div>
  )
}
