/**
 * Thread page for one question or one Campus Voice post. URLs: /qa/:id (kind="question") and /voice/:id
 * (kind="voice"). App.tsx passes the kind as a prop (an input given by the parent component), because an id alone
 * does not say which one it is.
 *
 * What a student can do here:
 * - read the post and every reply;
 * - upvote the post and the replies (never their own);
 * - write a reply; on Campus Voice they can reply without their name;
 * - on a question they asked, accept one answer (not their own), which marks the question as solved.
 * Alumni can read Campus Voice but cannot reply or vote there (readOnly below).
 *
 * API calls (functions in client/src/api/client.ts, api.threads) and the server routes that answer them
 * (server/src/routes/questions.ts at /api/questions, server/src/routes/voice.ts at /api/voice):
 * - api.threads.get(id, kind)          GET  /api/questions/:id            or /api/voice/:id   the post and its replies
 * - api.threads.vote(id, kind)         POST /api/questions/:id/vote       or /api/voice/:id/vote
 * - api.threads.voteReply(rid, kind)   POST /api/questions/replies/:id/vote  or /api/voice/replies/:id/vote
 * - api.threads.reply(...)             POST /api/questions/:id/replies    or /api/voice/:id/replies
 * - api.threads.accept(rid)            POST /api/questions/replies/:id/accept   (questions only, the asker only)
 */
// React: useState keeps a value between renders (state). FormEvent is the type of a form submit event.
import { useState, type FormEvent } from 'react'
// Routing: Link for in-app links, useParams to read :id from the URL.
import { Link, useParams } from 'react-router-dom'
// TanStack Query: useQuery reads data, useMutation sends a change to the server, useQueryClient gives access to
// the cache (the shared memory store of loaded data).
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
// Icons.
import { ArrowLeft, CheckCircle2, EyeOff, MessageSquare, ThumbsUp } from 'lucide-react'
// API client, and useAuth for the logged-in user (me), used to read their role.
import { api } from '@/api/client'
import { useAuth } from '@/auth/AuthContext'
// Shared UI pieces: avatar, alumni badge, error box, loading rows, spinner, vote button, toast messages.
import { Avatar, AlumniBadge, ErrorBox, Skeleton, Spinner, VoteButton, useToast } from '@/components/ui'
// Helpers: topic labels and colours, the alumni permission check, class joiner, error text, "3 hours ago" formatting.
import { VOICE_LABEL, VOICE_TONE, blockedFor, cn, errMsg, timeAgo } from '@/lib/utils'
// TypeScript type of the kind: 'question' or 'voice'.
import type { ThreadKind } from '@/api/types'

/**
 * The page component. kind tells it which API to call: questions or Campus Voice.
 */
export default function ThreadDetail({ kind }: { kind: ThreadKind }) {
  // id: the :id part of the URL ('' if missing). qc: the query client, used to refresh cached data.
  // toast: shows a short message at the bottom of the screen.
  const { id = '' } = useParams(); const qc = useQueryClient(); const toast = useToast()
  // Alumni permission check. blockedFor(role, link) is true when this role may not open that link; for alumni
  // /voice/new is blocked. So on Campus Voice, readOnly is true for alumni: no reply form and no vote buttons.
  // The server also refuses their writes (blockAlumniWrites in server/src/app.ts).
  const readOnly = kind === 'voice' && blockedFor(useAuth().me?.role, '/voice/new')
  // Load the post and its replies in one request. The query key ['thread', id] is the name of this data in the cache:
  // one cache entry per thread.
  const { data, error, isLoading } = useQuery({ queryKey: ['thread', id], queryFn: () => api.threads.get(id, kind) })
  // Reply form state: body is the text, anon is "reply without my name" (Campus Voice only).
  const [body, setBody] = useState(''); const [anon, setAnon] = useState(false)
  // After any change: invalidate (mark as out of date, so they are fetched again) this thread and every thread list,
  // because their vote and reply counts changed. ['threads'] matches every key that starts with 'threads'.
  const refresh = () => { qc.invalidateQueries({ queryKey: ['thread', id] }); qc.invalidateQueries({ queryKey: ['threads'] }) }
  // One error handler shared by all the mutations below: show the server's message as a red toast.
  const onError = (e: unknown) => toast(errMsg(e), 'err')
  // The four actions are mutations: requests that change data on the server. x.mutate() starts one, and onSuccess
  // runs when the server says OK.
  // Upvote the post, then refresh.
  const vote = useMutation({ mutationFn: () => api.threads.vote(id, kind), onSuccess: refresh, onError })
  // Upvote one reply. rid is the reply's id, given to voteReply.mutate(rid). Then refresh.
  const voteReply = useMutation({ mutationFn: (rid: string) => api.threads.voteReply(rid, kind), onSuccess: refresh, onError })
  // Accept an answer (questions only, the asker only). The server marks the question solved and gives XP to the
  // answer's author. On success: confirm with a toast and refresh.
  const accept = useMutation({ mutationFn: (rid: string) => api.threads.accept(rid), onSuccess: () => { toast('Marked as the accepted answer.'); refresh() }, onError })
  // Post a reply with the current text and the anonymous choice. On success: empty the text box and refresh, so the
  // new reply appears in the list.
  const reply = useMutation({ mutationFn: () => api.threads.reply(id, body, anon, kind), onSuccess: () => { setBody(''); refresh() }, onError })
  // While loading, show grey placeholder rows.
  if (isLoading) return <Skeleton rows={3} />
  // Network error or unknown id: show the error box. After this line TypeScript knows data is defined.
  if (error || !data) return <ErrorBox error={error} />
  // t is the post and replies its replies. qa is true for a question, false for a Campus Voice post.
  const { thread: t, replies } = data; const qa = t.kind === 'question'
  // Reply form submit: stop the browser's page reload, then send the reply.
  const submit = (e: FormEvent) => { e.preventDefault(); reply.mutate() }
  // Layout: back link, then the post and replies on the left and the author card on the right.
  return (
    <div>
      {/* Back link to the matching list: /qa ("Questions") or /voice ("Campus Voice"). */}
      <Link to={qa ? '/qa' : '/voice'} className="mb-5 inline-flex items-center gap-2 text-sm font-medium text-muted hover:text-ink"><ArrowLeft size={14} />{qa ? 'Questions' : 'Campus Voice'}</Link>
      {/* Two columns on large screens: post and replies, and a 280px sidebar. */}
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_280px]">
        <div className="grid min-w-0 content-start gap-6">
          {/* The post itself. */}
          <article className="card overflow-hidden">
            <div className="flex gap-5 p-6">
              {/* Vote button with the vote count.
                 voted: true if I already voted, and also on my own post, so the button looks already used.
                 disabled: on my own post (no self-votes, the server refuses them too) and for alumni on Campus Voice.
                 Click: starts the vote mutation. */}
              <VoteButton votes={t.votes} voted={t.iVoted || t.mine} disabled={t.mine || readOnly} onVote={() => vote.mutate()} />
              <div className="min-w-0 flex-1">
                {/* Chips, each only when it applies: course code on questions (links to the course forum), topic on
                   Campus Voice posts (label and colour from VOICE_LABEL and VOICE_TONE), and "Solved" once an answer
                   was accepted. */}
                <div className="flex flex-wrap gap-2">{t.courseCode && <Link to={`/courses/${t.courseCode}`} className="chip num hover:text-ink" title="Open the course forum">{t.courseCode}</Link>}{t.category && <span className={cn('chip', VOICE_TONE[t.category])}>{VOICE_LABEL[t.category]}</span>}{t.solved && <span className="chip bg-success-soft text-success"><CheckCircle2 size={12} />Solved</span>}</div>
                {/* Title and body. whitespace-pre-line keeps the author's line breaks. */}
                <h1 className="mt-3 text-2xl font-medium">{t.title}</h1>
                <p className="mt-3 whitespace-pre-line text-sm leading-relaxed">{t.body}</p>
              </div>
            </div>
          </article>

          <section>
            {/* Heading: a speech icon and the number of answers (questions) or replies (Campus Voice), singular when
               there is exactly one. */}
            <h2 className="mb-3 flex items-center gap-2 px-1 text-base font-medium"><MessageSquare size={15} className="text-muted" />{replies.length} {qa ? (replies.length === 1 ? 'answer' : 'answers') : (replies.length === 1 ? 'reply' : 'replies')}</h2>
            {/* Reply list, only when there is at least one reply. */}
            {replies.length > 0 && (
              <div className="rows">
                {/* One row per reply. The accepted answer gets a light green background. */}
                {replies.map((r) => (
                  <div key={r.id} className={cn('relative flex gap-4 px-5 py-4', r.accepted && 'bg-success-soft')}>
                    {/* Green bar on the left edge of the accepted answer. */}
                    {r.accepted && <span className="absolute inset-y-0 left-0 w-1 bg-success" />}
                    {/* Vote on this reply. Same rules as the post: not on my own reply, not for alumni on Campus Voice.
                       Click: voteReply with this reply's id. */}
                    <VoteButton votes={r.votes} voted={r.iVoted || r.mine} disabled={r.mine || readOnly} onVote={() => voteReply.mutate(r.id)} />
                    <div className="min-w-0 flex-1">
                      {/* "Accepted answer" label, only on the accepted one. */}
                      {r.accepted && <p className="mb-2 flex items-center gap-2 text-xs font-semibold text-success"><CheckCircle2 size={13} />Accepted answer</p>}
                      {/* Reply text, keeping its line breaks. */}
                      <p className="whitespace-pre-line text-sm leading-relaxed">{r.body}</p>
                      {/* Footer of the reply: avatar, author name linking to their profile /u/:id (or "Anonymous" when
                         r.author is null), alumni badge (only shows for alumni), a dot, and how long ago it was posted.
                         Then the Accept button, pushed to the right (ml-auto). It shows only on a question (qa), only to
                         its asker (t.mine), only while unsolved (!t.solved), and not on the asker's own answer
                         (!r.mine). Click: accept this reply. */}
                      <div className="mt-3 flex flex-wrap items-center gap-2 text-xs text-muted"><Avatar user={r.author} size={20} />{r.author ? <Link className="font-medium text-ink hover:text-accent" to={`/u/${r.author.id}`}>{r.author.name}</Link> : 'Anonymous'}<AlumniBadge user={r.author} /><span className="text-faint">·</span>{timeAgo(r.createdAt)}
                        {qa && t.mine && !t.solved && !r.mine && <button className="btn btn-ghost btn-sm ml-auto" onClick={() => accept.mutate(r.id)}><CheckCircle2 size={13} />Accept</button>}</div>
                    </div>
                  </div>
                ))}
              </div>
            )}
            {/* Reply area. readOnly (alumni on Campus Voice): a note that only current students can reply or vote.
               Otherwise: the reply form, which calls submit() when sent. */}
            {readOnly ? <p className="card mt-4 p-4 text-sm text-muted">Alumni can read Campus Voice. Only current students can reply or vote.</p> : <form onSubmit={submit} className="card mt-4 grid gap-3 p-4">
              {/* Reply text box, 3000 characters max like on the server. Its value comes from body and each key press
                 updates body. The placeholder depends on the kind. aria-label names it for screen readers
                 (ARIA = attributes that describe the page to screen readers). */}
              <textarea className="field min-h-28" maxLength={3000} placeholder={qa ? 'Write an answer. Explain why it works, not only what to do.' : 'Add your reply'} value={body} onChange={(e) => setBody(e.target.value)} aria-label="Your reply" />
              {/* Bottom row of the form. */}
              <div className="flex flex-wrap items-center justify-between gap-3">
                {/* Campus Voice: the "Reply without my name" checkbox, linked to anon.
                   Questions: an empty span, so justify-between still keeps the button on the right. */}
                {!qa ? <label className="flex items-center gap-2 text-sm text-muted"><input type="checkbox" className="size-4 accent-[var(--orange)]" checked={anon} onChange={(e) => setAnon(e.target.checked)} /><EyeOff size={14} />Reply without my name</label> : <span />}
                {/* Submit button: "Post answer" or "Reply". Disabled while sending, and until the text has at least
                   2 characters (spaces at the ends not counted). Shows a spinner while sending. */}
                <button className="btn btn-primary" disabled={reply.isPending || body.trim().length < 2}>{reply.isPending ? <Spinner /> : qa ? 'Post answer' : 'Reply'}</button>
              </div>
            </form>}
          </section>
        </div>

        {/* Sidebar: who posted, the counts, and the posting rules. lg:sticky keeps it in view while scrolling. */}
        <aside className="grid h-fit gap-4 lg:sticky lg:top-16">
          <div className="card p-5">
            <p className="text-xs font-medium text-faint">Posted by</p>
            {/* Author card when the post has an author: avatar, name, alumni badge, major (if any) and year, all linking
               to their profile /u/:id.
               No author (an anonymous Campus Voice post): an icon and "Anonymous student", plus " (you)" when it is
               my own post. */}
            {t.author ? (
              <Link to={`/u/${t.author.id}`} className="mt-3 flex items-center gap-3"><Avatar user={t.author} size={38} /><span className="leading-tight"><span className="block text-sm font-semibold">{t.author.name}<AlumniBadge user={t.author} /></span><span className="text-xs text-muted">{t.author.major && `${t.author.major}, `}year {t.author.year}</span></span></Link>
            ) : <p className="mt-3 flex items-center gap-3"><span className="grid size-10 place-items-center rounded-full bg-hover text-muted"><EyeOff size={16} /></span><span className="text-sm font-semibold">Anonymous student{t.mine && ' (you)'}</span></p>}
            {/* Two small stat boxes: votes on the post, and the number of answers or replies. */}
            <div className="mt-5 grid grid-cols-2 gap-2 text-center">
              <div className="rounded-md bg-hover py-3"><p className="num flex items-center justify-center gap-1 text-base font-medium text-heading"><ThumbsUp size={13} />{t.votes}</p><p className="text-xs text-muted">votes</p></div>
              <div className="rounded-md bg-hover py-3"><p className="num text-base font-medium text-heading">{replies.length}</p><p className="text-xs text-muted">{qa ? 'answers' : 'replies'}</p></div>
            </div>
            {/* When it was posted, for example "Posted 3h ago". */}
            <p className="mt-4 text-xs text-muted">Posted {timeAgo(t.createdAt)}</p>
          </div>
          {/* Tips card: how to write a good answer (questions), or the Campus Voice house rules. */}
          <div className="card p-5 text-xs leading-relaxed text-muted">
            <p className="mb-2 text-sm font-semibold text-ink">{qa ? 'Good answers' : 'House rules'}</p>
            {qa ? 'Explain the reasoning, link the slide or chapter if you can, and keep it about the course.' : 'Criticise decisions, not people. Be specific about what happened and what would fix it. Moderators can see who posted if a post breaks the rules.'}
          </div>
        </aside>
      </div>
    </div>
  )
}
