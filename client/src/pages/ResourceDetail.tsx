/**
 * Resource detail page, shown at /resources/:id. It opens when a student clicks a file in the library,
 * on a course page or on a profile.
 *
 * What a student can do here:
 * - read the file's details (course, type, semester, uploader) and download it;
 * - rate it "This helped me", but only after downloading it, and never their own file;
 * - if they uploaded it: edit its details or delete it;
 * - open other files from the same course.
 *
 * API calls (client/src/api/client.ts) and the server routes that answer them
 * (server/src/routes/resources.ts at /api/resources, server/src/routes/courses.ts at /api/courses):
 * - api.resources.get(id)        GET    /api/resources/:id                    the file's details
 * - api.courses.list()           GET    /api/courses                          course names for the header and the edit form
 * - api.resources.list(...)      GET    /api/resources?course=...&sort=top    "More from this course"
 * - api.resources.download(id)   GET    /api/resources/:id, then the browser downloads GET /api/resources/:id/file;
 *                                the server records the download, which unlocks rating
 * - api.resources.rate(id)       POST   /api/resources/:id/rate               "This helped me" (the uploader gets XP)
 * - api.resources.update(...)    PATCH  /api/resources/:id                    edit details (uploader or admin)
 * - api.resources.remove(id)     DELETE /api/resources/:id                    delete (uploader or admin), its XP is taken back
 */
import { useState, type FormEvent } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowLeft, BadgeCheck, Download, Info, Pencil, ThumbsUp, Trash2 } from 'lucide-react'
import { api } from '@/api/client'
import { RULES } from '@/api/rules'
import type { Course, Resource, ResourceKind } from '@/api/types'
import { FileBadge, ResourceCard } from '@/components/Cards'
import { Avatar, ErrorBox, Field, Skeleton, Spinner, useToast } from '@/components/ui'
import { KIND_LABEL, KIND_TONE, cn, deptOf, errMsg, formatSize, timeAgo } from '@/lib/utils'

/**
 * The page component. It reads the id from the URL, loads the file, and shows its details and the actions sidebar.
 */
export default function ResourceDetail() {
  // id comes from the :id part of the URL ('' if missing). nav changes page from code, qc refreshes cached
  // queries, toast shows short messages.
  const { id = '' } = useParams(); const nav = useNavigate(); const qc = useQueryClient(); const toast = useToast()
  // Edit mode for the uploader: null when the form is closed (see the note at the end of the line for why it holds an id).
  const [editing, setEditing] = useState<string | null>(null) // the id being edited, so the form closes on another file
  // The file itself. Key ['resource', id]: one cache entry per file, so coming back to a file shows it at once.
  // r is the resource; error and isLoading drive the loading and error screens below.
  const { data: r, error, isLoading } = useQuery({ queryKey: ['resource', id], queryFn: () => api.resources.get(id) })
  // Course catalogue (key ['courses'], shared with other pages), for the course name and the edit form.
  const courses = useQuery({ queryKey: ['courses'], queryFn: api.courses.list })
  // Other files of the same course, most helpful first. enabled: !!r waits until the file has loaded, because its
  // course code is needed first (so r! is safe: the query only runs when r exists).
  const more = useQuery({ queryKey: ['resources', 'course', r?.courseCode], queryFn: () => api.resources.list({ course: r!.courseCode, sort: 'top' }), enabled: !!r })
  // Refetch this file (new counts) and every resource list (their counts changed too). ['resources'] matches every
  // key that starts with 'resources', including the "More from this course" list above.
  const refresh = () => { qc.invalidateQueries({ queryKey: ['resource', id] }); qc.invalidateQueries({ queryKey: ['resources'] }) }
  // The browser downloads the file itself; the server records it, so rating unlocks now and the counts catch up just after.
  // setQueryData edits the cached file right away (iDownloaded: true), so the rating button unlocks without waiting.
  // refresh runs 1.5 seconds later to pick up the new download count.
  const dl = useMutation({ mutationFn: () => api.resources.download(id), onSuccess: () => { qc.setQueryData<Resource>(['resource', id], (old) => old && { ...old, iDownloaded: true }); setTimeout(refresh, 1500) }, onError: (e) => toast(errMsg(e), 'err') })
  // "This helped me". The server only accepts it after a download, once per student, and never on your own file.
  // On success: thank the student and refresh the counts.
  const rate = useMutation({ mutationFn: () => api.resources.rate(id), onSuccess: () => { toast('Thanks. The uploader gets points for this.'); refresh() }, onError: (e) => toast(errMsg(e), 'err') })
  // Delete (uploader only, checked by the server). On success: refresh the library lists, confirm, and go back to
  // /resources, because this page no longer exists.
  const del = useMutation({ mutationFn: () => api.resources.remove(id), onSuccess: () => { qc.invalidateQueries({ queryKey: ['resources'] }); toast('File deleted.'); nav('/resources') }, onError: (e) => toast(errMsg(e), 'err') })
  // While the file loads, show grey placeholder rows.
  if (isLoading) return <Skeleton rows={3} />
  // Network error or unknown id: show the error box. After this line TypeScript knows r is defined.
  if (error || !r) return <ErrorBox error={error} />
  // The full course record for this file (name and department), once the catalogue has loaded.
  const course = courses.data?.find((c) => c.code === r.courseCode)
  // Department style (its colour dot). deptOf falls back to a default when the course is not known yet.
  const d = deptOf(course?.dept ?? '')
  // Layout: back link, then the file card and the actions sidebar side by side, then related files.
  return (
    <div>
      {/* Back link to the library. */}
      <Link to="/resources" className="mb-5 inline-flex items-center gap-2 text-sm font-medium text-muted hover:text-ink"><ArrowLeft size={14} />Library</Link>
      {/* Two columns on large screens: file details on the left, actions sidebar on the right (300px). */}
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_300px]">
        <article className="card overflow-hidden">
          {/* Card header: file type badge and course name. */}
          <div className="flex items-center gap-4 border-b border-line px-6 py-4">
            <FileBadge ext={r.ext} size="lg" />
            <span className="min-w-0 truncate text-sm text-muted">{course?.name ?? r.courseCode}</span>
          </div>
          {/* Owner-only edit: after the uploader clicks "Edit details", the form replaces the details view.
             r.mine is checked again so nobody else can open it, and editing === r.id closes it when another file is shown. */}
          {editing === r.id && r.mine ? <EditDetails r={r} courses={courses.data} onDone={() => setEditing(null)} /> : <div className="px-6 pb-6 pt-6">
            {/* Chips: course code (links to the course forum), file type, semester and year, and "Verified" once enough
               classmates rated it helpful. */}
            <div className="flex flex-wrap items-center gap-2">
              <Link to={`/courses/${r.courseCode}`} className="chip mono hover:text-ink" title="Open the course forum"><span className="size-2 rounded-full" style={{ background: d.dot }} aria-hidden />{r.courseCode}</Link><span className={cn('chip', KIND_TONE[r.kind])}>{KIND_LABEL[r.kind]}</span><span className="chip">{r.semester} · {r.academicYear}</span>
              {r.verified && <span className="chip bg-accent-soft text-accent"><BadgeCheck size={12} />Verified by classmates</span>}
            </div>
            {/* Title and optional description. whitespace-pre-line keeps the uploader's line breaks. */}
            <h1 className="mt-3 text-2xl font-medium">{r.title}</h1>
            {r.description && <p className="mt-3 max-w-2xl whitespace-pre-line text-sm leading-relaxed text-muted">{r.description}</p>}
            {/* Uploader card, links to their public profile at /u/:id. */}
            <Link to={`/u/${r.uploader.id}`} className="mt-6 flex w-fit items-center gap-3 rounded-md border border-line py-2 pl-2 pr-4 transition-colors hover:bg-hover">
              <Avatar user={r.uploader} size={34} /><span className="leading-tight"><span className="block text-sm font-semibold">{r.uploader.name}</span><span className="text-xs text-muted">{r.uploader.major} · shared {timeAgo(r.createdAt)}</span></span>
            </Link>
          </div>}
        </article>

        <aside className="grid h-fit gap-4 lg:sticky lg:top-16">
          {/* Actions card. */}
          <div className="card p-5">
            {/* Download button, with a spinner while the server check runs. */}
            <button className="btn btn-primary h-11 w-full text-sm" onClick={() => dl.mutate()} disabled={dl.isPending}>{dl.isPending ? <Spinner /> : <Download size={16} />}Download {r.ext.toUpperCase()}</button>
            {/* Rating button, hidden on my own file. Disabled when I already rated it, when I have not downloaded it yet
               (rating only after download), or while the rating is being sent. */}
            {!r.mine && <button className={cn('btn mt-2 h-11 w-full text-sm', r.iVoted ? 'bg-accent-soft text-accent' : 'btn-ghost')} disabled={r.iVoted || !r.iDownloaded || rate.isPending} onClick={() => rate.mutate()}><ThumbsUp size={15} />{r.iVoted ? 'You rated this' : 'This helped me'}</button>}
            {/* Owner-only buttons: Edit details and Delete. Delete asks for confirmation first, because the XP the file
               earned is taken back. confirm() returns false on Cancel, so && stops the delete. */}
            {r.mine && <div className="mt-2 grid grid-cols-2 gap-2">
              <button className="btn btn-secondary h-11" disabled={editing === r.id} onClick={() => setEditing(r.id)}><Pencil size={15} />Edit details</button>
              <button className="btn btn-secondary h-11 text-danger" onClick={() => confirm('Delete this file? Points it earned are removed too.') && del.mutate()}><Trash2 size={15} />Delete</button>
            </div>}
            {/* Three small stats: downloads, helpful ratings and file size. */}
            <div className="mt-5 grid grid-cols-3 gap-2 text-center">
              {[[r.downloads, 'downloads', 'text-heading'], [r.helpful, 'helpful', 'text-heading'], [formatSize(r.fileSize), 'size', 'text-heading']].map(([v, l, c]) => (
                <div key={l as string} className="rounded-md bg-hover px-2 py-3"><p className={cn('num text-base font-medium', c as string)}>{v}</p><p className="text-xs text-muted">{l}</p></div>))}
            </div>
            {/* Hint that depends on the situation: the uploader sees how XP is earned, others see why the rating button
               is locked or whose ratings count. */}
            <p className="mt-4 flex gap-2 text-xs leading-relaxed text-muted"><Info size={14} className="mt-1 shrink-0" />{r.mine ? `You get ${RULES.points.helpful} XP each time a classmate rates it, and ${RULES.points.verified} XP once ${RULES.verifyThreshold} of them do.` : !r.iDownloaded ? 'Download it first. After that you can tell others if it helped. Ratings can\'t be undone.' : 'Ratings only count from students who downloaded the file.'}</p>
          </div>
        </aside>
      </div>
      {/* "More from this course": only when the course has other files. The current file is filtered out and at most
         4 are shown. */}
      {more.data && more.data.length > 1 && (
        <section className="mt-8"><h2 className="mb-3 px-1 text-base font-medium">More from {r.courseCode}</h2><div className="rows">{more.data.filter((x) => x.id !== r.id).slice(0, 4).map((x) => <ResourceCard key={x.id} r={x} />)}</div></section>
      )}
    </div>
  )
}

// The fields an uploader may edit. Pick takes only these keys from the Resource type.
type Details = Pick<Resource, 'title' | 'description' | 'courseCode' | 'kind' | 'semester' | 'academicYear'>
// The same field names as a runtime array, so submit() can loop over them. as const keeps the exact names.
const DETAILS = ['title', 'description', 'courseCode', 'kind', 'semester', 'academicYear'] as const

/** Inline form for the uploader: same fields as Upload, prefilled. Sends only what changed. The file itself stays. */
function EditDetails({ r, courses, onDone }: { r: Resource; courses?: Course[]; onDone: () => void }) {
  // Query client for cache updates, and the toast helper.
  const qc = useQueryClient(); const toast = useToast()
  // Form state, prefilled with the file's current details.
  const [f, setF] = useState<Details>({ title: r.title, description: r.description, courseCode: r.courseCode, kind: r.kind, semester: r.semester, academicYear: r.academicYear })
  // Error message from the server, shown above the buttons.
  const [err, setErr] = useState('')
  // Sends the changed fields with PATCH /api/resources/:id. On success (below) the cache is updated; on error the
  // server's message (for example "You can only edit your own files.") is shown inside the form.
  const m = useMutation({
    mutationFn: (patch: Partial<Details>) => api.resources.update(r.id, patch),
    onSuccess: (fresh) => {
      // Put the fresh file straight into the cache, so the page updates without another request.
      qc.setQueryData(['resource', r.id], fresh)
      // Then refetch every view that shows these details: this file, the library lists, course counts, profiles and
      // the search palette.
      for (const key of [['resource', r.id], ['resources'], ['courses'], ['profile'], ['palette']]) qc.invalidateQueries({ queryKey: key })
      // Confirm, and close the form.
      toast('Details saved.'); onDone()
    },
    onError: (e) => setErr(errMsg(e)),
  })
  // Form submit: build a patch with only the fields that changed.
  const submit = (e: FormEvent) => {
    // Stop the browser's full page reload, and clear the old error.
    e.preventDefault(); setErr('')
    // Keep each field whose value differs from the saved one, then turn the [key, value] pairs back into an object.
    const patch = Object.fromEntries(DETAILS.filter((k) => f[k] !== r[k]).map((k) => [k, f[k]])) as Partial<Details>
    // Nothing changed: just close the form (the server would answer 400 "Change at least one detail" anyway).
    if (Object.keys(patch).length === 0) return onDone()
    // Send the patch.
    m.mutate(patch)
  }
  // The edit form: the same fields as the Upload page.
  return (
    <form onSubmit={submit} className="grid gap-5 px-6 pb-6 pt-6">
      {/* Title, required. autoFocus puts the cursor here when the form opens. */}
      <Field label="Title"><input className="field" maxLength={120} value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} required autoFocus /></Field>
      {/* Course, type, semester and academic year in a two-column grid. */}
      <div className="grid gap-4 sm:grid-cols-2">
        {/* Course list from the catalogue. While it loads, only the current course is offered. */}
        <Field label="Course"><select className="field" value={f.courseCode} onChange={(e) => setF({ ...f, courseCode: e.target.value })} required>{courses ? courses.map((c) => <option key={c.code} value={c.code}>{c.code} · {c.name}</option>) : <option value={f.courseCode}>{f.courseCode}</option>}</select></Field>
        {/* File type, built from KIND_LABEL (notes, past exam, summary, slides, tutorial). */}
        <Field label="Type"><select className="field" value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value as ResourceKind })}>{Object.entries(KIND_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></Field>
        {/* Semester, S1 or S2. */}
        <Field label="Semester"><select className="field" value={f.semester} onChange={(e) => setF({ ...f, semester: e.target.value as 'S1' | 'S2' })}><option>S1</option><option>S2</option></select></Field>
        {/* Academic year, for example 2025/26. */}
        <Field label="Academic year"><input className="field" value={f.academicYear} onChange={(e) => setF({ ...f, academicYear: e.target.value })} /></Field>
      </div>
      {/* Optional description, 600 characters max. */}
      <Field label="Description" hint="What does it cover, and who is it for?"><textarea className="field min-h-24" maxLength={600} value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} /></Field>
      {/* Reminder that the file itself cannot be replaced. */}
      <p className="flex gap-2 text-xs leading-relaxed text-muted"><Info size={14} className="mt-1 shrink-0" />You can change the details, not the file. To share a new version, upload it as a new file.</p>
      {/* Server error, read out by screen readers. */}
      {err && <p role="alert" className="rounded-md bg-danger-soft px-3 py-2 text-sm text-danger">{err}</p>}
      {/* Cancel closes without saving; Save sends the patch. Both are disabled while saving. */}
      <div className="flex justify-end gap-2 border-t border-line pt-5">
        <button type="button" className="btn btn-ghost h-10 px-4" disabled={m.isPending} onClick={onDone}>Cancel</button>
        <button className="btn btn-primary h-10 px-6" disabled={m.isPending}>{m.isPending ? <Spinner /> : 'Save changes'}</button>
      </div>
    </form>
  )
}
