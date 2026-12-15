/**
 * Upload page, shown at /resources/new (the "Share a file" button in the library). A course page can link to
 * /resources/new?course=CS224 so that course is already selected.
 *
 * What a student can do here: pick or drag a file (PDF, DOCX, PPTX, XLSX, PNG or JPG, 10 KB to 25 MB), fill in
 * its details (title, course, type, semester, academic year, description) and publish it to the course library.
 *
 * API calls (client/src/api/client.ts) and the server routes that answer them:
 * - api.courses.list()          GET  /api/courses     (server/src/routes/courses.ts) for the course dropdown
 * - api.resources.upload(...)   POST /api/resources   (server/src/routes/resources.ts) multipart/form-data with the file
 *   The server checks the real file type from its bytes, its size, duplicates (SHA-256 fingerprint) and the
 *   daily upload limit. The checks in pick() below only give a faster message.
 */
import { useRef, useState, type DragEvent, type FormEvent } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { BookOpen, CloudUpload, FileCheck2, ShieldCheck, X } from 'lucide-react'
import { api } from '@/api/client'
import { RULES } from '@/api/rules'
import { COURSES } from '@/api/courses'
import Banner from '@/components/Banner'
import { FileBadge } from '@/components/Cards'
import { Field, Spinner, useToast } from '@/components/ui'
import { academicYear, cn, errMsg, formatSize, KIND_LABEL } from '@/lib/utils'
import type { ResourceKind } from '@/api/types'

/**
 * The upload form with its drop zone, and a sidebar that explains how points are earned.
 */
export default function Upload() {
  // nav opens the new file's page, qc refreshes cached lists, toast shows messages.
  const nav = useNavigate(); const qc = useQueryClient(); const toast = useToast()
  // Course catalogue (key ['courses']) for the course dropdown.
  const courses = useQuery({ queryKey: ['courses'], queryFn: api.courses.list })
  // file: the chosen file. drag: is a file being dragged over the drop zone (for the highlight)?
  // err: the message shown in the form.
  const [file, setFile] = useState<File | null>(null); const [drag, setDrag] = useState(false); const [err, setErr] = useState('')
  // Course code from the URL, in capitals (see the note at the end of the line).
  const course = (useSearchParams()[0].get('course') ?? '').toUpperCase() // /resources/new?course=CS224 from a course page
  // Form fields. The course from the URL is only used if it is a real course code, otherwise it stays empty.
  // academicYear() gives the current academic year, for example 2025/26.
  const [f, setF] = useState({ title: '', description: '', courseCode: COURSES.some((c) => c[0] === course) ? course : '', kind: 'notes' as ResourceKind, semester: 'S1' as 'S1' | 'S2', academicYear: academicYear() })
  // A reference to the hidden <input type="file">, so the drop zone can open the file picker with click().
  const input = useRef<HTMLInputElement>(null)
  // The upload request. mutationFn sends the details and the file (file! is safe because submit() stops when there
  // is no file). On success: refresh the library lists and my profile (['me'], whose uploads count just went up),
  // confirm, and open the new file's page. On error: show the server's message (wrong type, duplicate, daily limit...) in the form.
  const m = useMutation({
    mutationFn: () => api.resources.upload({ ...f, file: file! }),
    onSuccess: (r) => { qc.invalidateQueries({ queryKey: ['resources'] }); qc.invalidateQueries({ queryKey: ['me'] }); toast('Shared. Classmates can find it now.'); nav(`/resources/${r.id}`) },
    onError: (e) => setErr(errMsg(e)),
  })
  /**
   * Checks a chosen file before keeping it, so the student gets an instant message instead of a failed upload.
   */
  function pick(x?: File) {
    // Clear the old error. No file (the dialog was cancelled): stop.
    setErr(''); if (!x) return
    // Extension: the text after the last dot, in lower case ('' when there is none).
    const ext = x.name.split('.').pop()?.toLowerCase() ?? ''
    // Check 1: the extension is in the allowed list.
    if (!(RULES.allowedExt as readonly string[]).includes(ext)) return setErr(`That file type isn't allowed. Use ${RULES.allowedExt.join(', ').toUpperCase()}.`)
    // Check 2: not over the size limit (RULES.maxBytes, 25 MB).
    if (x.size > RULES.maxBytes) return setErr('That file is over 25 MB.')
    // Check 3: not under the minimum (10 KB), to stop empty or junk files.
    if (x.size < RULES.minBytes) return setErr('That file is too small to be a real resource (10 KB min).')
    // Keep the file. If the title is still empty, suggest one from the file name: drop the extension, turn _ and - into spaces.
    setFile(x); if (!f.title) setF((s) => ({ ...s, title: x.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ') }))
  }
  // A file was dropped on the zone: stop the browser from opening it, remove the highlight, and check the file.
  const drop = (e: DragEvent) => { e.preventDefault(); setDrag(false); pick(e.dataTransfer.files[0]) }
  // Form submit: stop the reload, then require a file and a course before sending.
  const submit = (e: FormEvent) => { e.preventDefault(); setErr(''); if (!file) return setErr('Choose a file first.'); if (!f.courseCode) return setErr('Pick a course.'); m.mutate() }
  // Short name for the point values used in the sidebar.
  const P = RULES.points
  // Layout: banner, then the form on the left and the points sidebar on the right.
  return (
    <div>
      {/* Banner, without an action button. */}
      <Banner tone="blue" icon={<BookOpen size={13} />} label="Library" title="Share a file" sub="Upload notes, exams or slides for a course. You earn points when classmates find it useful." />
      {/* Two columns on large screens. */}
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_300px]">
        <form onSubmit={submit} className="card grid gap-5 p-6">
          {/* Drop zone. Dragging over it highlights it; dropping calls drop(). While no file is chosen it acts as a button
             (role, tabIndex, Enter or Space) that opens the hidden file input, so keyboard users can use it too. */}
          <div onDragOver={(e) => { e.preventDefault(); setDrag(true) }} onDragLeave={() => setDrag(false)} onDrop={drop} onClick={() => !file && input.current?.click()}
            role={file ? undefined : 'button'} tabIndex={file ? undefined : 0} aria-label={file ? undefined : 'Choose a file to upload'}
            onKeyDown={(e) => { if (!file && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); input.current?.click() } }}
            className={cn('flex cursor-pointer flex-col items-center rounded-lg border-2 border-dashed px-6 py-10 text-center transition-colors', drag ? 'border-accent bg-accent-soft' : 'border-line-strong bg-hover hover:border-accent/50')}>
            {/* Chosen file: badge, name and size, and a remove button. stopPropagation stops that click from also reaching
               the zone. Without a file: an icon and the instructions. */}
            {file ? (
              <div className="flex items-center gap-3 text-left"><FileBadge ext={file.name.split('.').pop()?.toLowerCase() ?? 'pdf'} /><span><span className="flex items-center gap-2 text-sm font-medium"><FileCheck2 size={14} className="text-success" />{file.name}</span><span className="text-xs text-muted">{formatSize(file.size)}</span></span>
                <button type="button" aria-label="Remove file" className="btn btn-ghost btn-sm ml-2 !px-2" onClick={(e) => { e.stopPropagation(); setFile(null) }}><X size={14} /></button></div>
            ) : (<>
              <span className="grid size-12 place-items-center rounded-md bg-subtle text-muted"><CloudUpload size={22} /></span>
              <p className="mt-3 text-sm font-semibold">Drop your file here, or click to browse</p>
              <p className="mt-1 text-xs text-muted">{RULES.allowedExt.join(', ').toUpperCase()} up to 25 MB</p>
            </>)}
            {/* The hidden file input. accept limits the picker to the allowed types (".pdf,.docx,..."). */}
            <input ref={input} type="file" hidden accept={RULES.allowedExt.map((e) => '.' + e).join(',')} onChange={(e) => pick(e.target.files?.[0])} />
          </div>
          {/* Title, required. */}
          <Field label="Title"><input className="field" maxLength={120} value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} placeholder="e.g. Data Structures full course summary" required /></Field>
          {/* Course (required), type, semester and academic year. */}
          <div className="grid gap-4 sm:grid-cols-2">
            {/* Course dropdown, filled from the catalogue once it has loaded. */}
            <Field label="Course"><select className="field" value={f.courseCode} onChange={(e) => setF({ ...f, courseCode: e.target.value })} required><option value="">Select a course</option>{courses.data?.map((c) => <option key={c.code} value={c.code}>{c.code} · {c.name}</option>)}</select></Field>
            {/* Type of file. */}
            <Field label="Type"><select className="field" value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value as ResourceKind })}>{Object.entries(KIND_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></Field>
            {/* Semester. */}
            <Field label="Semester"><select className="field" value={f.semester} onChange={(e) => setF({ ...f, semester: e.target.value as 'S1' | 'S2' })}><option>S1</option><option>S2</option></select></Field>
            {/* Academic year, prefilled. */}
            <Field label="Academic year"><input className="field" value={f.academicYear} onChange={(e) => setF({ ...f, academicYear: e.target.value })} /></Field>
          </div>
          {/* Optional description, 600 characters max. */}
          <Field label="Description" hint="What does it cover, and who is it for?"><textarea className="field min-h-24" maxLength={600} value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} /></Field>
          {/* Error message, read out by screen readers. */}
          {err && <p role="alert" className="rounded-md bg-danger-soft px-3 py-2 text-sm text-danger">{err}</p>}
          {/* Daily limit reminder and the Publish button, disabled while uploading. */}
          <div className="flex items-center justify-between gap-4 border-t border-line pt-5"><p className="text-xs text-muted">Up to {RULES.uploadsPerDay} uploads a day.</p><button className="btn btn-primary h-10 px-6" disabled={m.isPending}>{m.isPending ? <Spinner /> : 'Publish'}</button></div>
        </form>
        {/* Sidebar: how points are earned, and what the server checks. */}
        <aside className="grid h-fit gap-4">
          <div className="card p-5">
            <p className="text-sm font-semibold">How you earn points</p>
            {/* Three rows built from an array of [points, reason, colour classes]. The numbers come from RULES (api/rules.ts),
               so they are written in one place on the client. */}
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
