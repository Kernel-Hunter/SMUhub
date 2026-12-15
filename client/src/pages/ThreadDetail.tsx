/**
 * Thread page for one question or one Campus Voice post. Shown at /qa/:id (kind="question") and at
 * /voice/:id (kind="voice"). App.tsx passes the kind, because an id alone does not say which one it is.
 *
 * What a student can do here:
 * - read the post and every reply;
 * - upvote the post and the replies (never their own);
 * - write a reply; on Campus Voice they can reply without their name;
 * - on a question they asked, accept one answer (not their own), which marks the question as solved.
 * Alumni can read Campus Voice but cannot reply or vote there (readOnly below).
 *
 * API calls (client/src/api/client.ts, api.threads) and the server routes that answer them
 * (server/src/routes/questions.ts at /api/questions, server/src/routes/voice.ts at /api/voice):
 * - api.threads.get(id, kind)          GET  /api/questions/:id            or /api/voice/:id   the post and its replies
 * - api.threads.vote(id, kind)         POST /api/questions/:id/vote       or /api/voice/:id/vote
 * - api.threads.voteReply(rid, kind)   POST /api/questions/replies/:id/vote  or /api/voice/replies/:id/vote
 * - api.threads.reply(...)             POST /api/questions/:id/replies    or /api/voice/:id/replies
 * - api.threads.accept(rid)            POST /api/questions/replies/:id/accept   (questions only, the asker only)
 */
import { useState, type FormEvent } from 'react'
import { Link, useParams } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowLeft, CheckCircle2, EyeOff, MessageSquare, ThumbsUp } from 'lucide-react'
import { api } from '@/api/client'
import { useAuth } from '@/auth/AuthContext'
import { Avatar, AlumniBadge, ErrorBox, Skeleton, Spinner, VoteButton, useToast } from '@/components/ui'
import { VOICE_LABEL, VOICE_TONE, blockedFor, cn, errMsg, timeAgo } from '@/lib/utils'
import type { ThreadKind } from '@/api/types'

/**
 * The page component. kind tells it which API to call: questions or Campus Voice.
 */
export default function ThreadDetail({ kind }: { kind: ThreadKind }) {
  // id from the URL, qc to refresh cached data, toast for messages.
  const { id = '' } = useParams(); const qc = useQueryClient(); const toast = useToast()
  // Alumni permission check: blockedFor says whether this role may open /voice/new. For alumni it is blocked,
  // so Campus Voice is read-only for them: no reply form and no vote buttons. The server also refuses their writes
  // (blockAlumniWrites in server/src/app.ts).
  const readOnly = kind === 'voice' && blockedFor(useAuth().me?.role, '/voice/new')
  // The post and its replies. Key ['thread', id]: one cache entry per thread.
  const { data, error, isLoading } = useQuery({ queryKey: ['thread', id], queryFn: () => api.threads.get(id, kind) })
  // Reply form state: the text, and "reply without my name" (Campus Voice only).
  const [body, setBody] = useState(''); const [anon, setAnon] = useState(false)
  // After any change, refetch this thread and every thread list (their vote and reply counts changed).
  const refresh = () => { qc.invalidateQueries({ queryKey: ['thread', id] }); qc.invalidateQueries({ queryKey: ['threads'] }) }
  // One error handler shared by all the mutations below: show the server's message as a red toast.
  const onError = (e: unknown) => toast(errMsg(e), 'err')
  // Upvote the post.
  const vote = useMutation({ mutationFn: () => api.threads.vote(id, kind), onSuccess: refresh, onError })
  // Upvote one reply. rid is the reply's id.
  const voteReply = useMutation({ mutationFn: (rid: string) => api.threads.voteReply(rid, kind), onSuccess: refresh, onError })
  // Accept an answer (questions only, the asker only). The server marks the question solved and gives XP to the answer's author.
  const accept = useMutation({ mutationFn: (rid: string) => api.threads.accept(rid), onSuccess: () => { toast('Marked as the accepted answer.'); refresh() }, onError })
  // Post a reply. On success: empty the text box and refresh, so the new reply appears.
  const reply = useMutation({ mutationFn: () => api.threads.reply(id, body, anon, kind), onSuccess: () => { setBody(''); refresh() }, onError })
  // Loading placeholder.
  if (isLoading) return <Skeleton rows={3} />
  // Error or not found.
  if (error || !data) return <ErrorBox error={error} />
  // t is the post and replies its replies. qa is true for a question, false for a Campus Voice post.
  const { thread: t, replies } = data; const qa = t.kind === 'question'
  // Reply form submit: stop the page reload, then send.
  const submit = (e: FormEvent) => { e.preventDefault(); reply.mutate() }
  // Layout: back link, then the post and replies on the left and the author card on the right.
  return (
    <div>
      {/* Back link to the matching list. */}
      <Link to={qa ? '/qa' : '/voice'} className="mb-5 inline-flex items-center gap-2 text-sm font-medium text-muted hover:text-ink"><ArrowLeft size={14} />{qa ? 'Questions' : 'Campus Voice'}</Link>
      {/* Two columns on large screens. */}
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_280px]">
        <div className="grid min-w-0 content-start gap-6">
          {/* The post itself. */}
          <article className="card overflow-hidden">
            <div className="flex gap-5 p-6">
              {/* Vote button. Disabled on my own post (no self-votes; the server refuses them too) and for alumni on
                 Campus Voice. voted is also true on my own post, so the button shows as already used. */}
              <VoteButton votes={t.votes} voted={t.iVoted || t.mine} disabled={t.mine || readOnly} onVote={() => vote.mutate()} />
              <div className="min-w-0 flex-1">
                {/* Chips: course code on questions (links to the course forum), category on Campus Voice posts, and
                   "Solved" once an answer was accepted. */}
                <div className="flex flex-wrap gap-2">{t.courseCode && <Link to={`/courses/${t.courseCode}`} className="chip num hover:text-ink" title="Open the course forum">{t.courseCode}</Link>}{t.category && <span className={cn('chip', VOICE_TONE[t.category])}>{VOICE_LABEL[t.category]}</span>}{t.solved && <span className="chip bg-success-soft text-success"><CheckCircle2 size={12} />Solved</span>}</div>
                {/* Title and body. whitespace-pre-line keeps the line breaks. */}
                <h1 className="mt-3 text-2xl font-medium">{t.title}</h1>
                <p className="mt-3 whitespace-pre-line text-sm leading-relaxed">{t.body}</p>
              </div>
            </div>
          </article>

          <section>
            {/* Heading with the number of answers (questions) or replies (Campus Voice), singular or plural. */}
            <h2 className="mb-3 flex items-center gap-2 px-1 text-base font-medium"><MessageSquare size={15} className="text-muted" />{replies.length} {qa ? (replies.length === 1 ? 'answer' : 'answers') : (replies.length === 1 ? 'reply' : 'replies')}</h2>
            {/* Reply list, only when there is at least one reply. */}
            {replies.length > 0 && (
              <div className="rows">
                {replies.map((r) => (
                  <div key={r.id} className={cn('relative flex gap-4 px-5 py-4', r.accepted && 'bg-success-soft')}>
                    {/* Green bar on the left of the accepted answer. */}
                    {r.accepted && <span className="absolute inset-y-0 left-0 w-1 bg-success" />}
                    {/* Vote on this reply: not on my own reply, and not for alumni on Campus Voice. */}
                    <VoteButton votes={r.votes} voted={r.iVoted || r.mine} disabled={r.mine || readOnly} onVote={() => voteReply.mutate(r.id)} />
                    <div className="min-w-0 flex-1">
                      {/* "Accepted answer" label. */}
                      {r.accepted && <p className="mb-2 flex items-center gap-2 text-xs font-semibold text-success"><CheckCircle2 size={13} />Accepted answer</p>}
                      {/* Reply text. */}
                      <p className="whitespace-pre-line text-sm leading-relaxed">{r.body}</p>
                      {/* Author (link to their profile, or "Anonymous"), alumni badge and time.
                         Then the owner-only Accept button: only on a question, only for its asker, only while it is unsolved,
                         and not on the asker's own answer. */}
                      <div className="mt-3 flex flex-wrap items-center gap-2 text-xs text-muted"><Avatar user={r.author} size={20} />{r.author ? <Link className="font-medium text-ink hover:text-accent" to={`/u/${r.author.id}`}>{r.author.name}</Link> : 'Anonymous'}<AlumniBadge user={r.author} /><span className="text-faint">·</span>{timeAgo(r.createdAt)}
                        {qa && t.mine && !t.solved && !r.mine && <button className="btn btn-ghost btn-sm ml-auto" onClick={() => accept.mutate(r.id)}><CheckCircle2 size={13} />Accept</button>}</div>
                    </div>
                  </div>
                ))}
              </div>
            )}
            {/* Reply area: a note for alumni on Campus Voice, otherwise the reply form. */}
            {readOnly ? <p className="card mt-4 p-4 text-sm text-muted">Alumni can read Campus Voice. Only current students can reply or vote.</p> : <form onSubmit={submit} className="card mt-4 grid gap-3 p-4">
              {/* Reply text box, 3000 characters max like on the server. */}
              <textarea className="field min-h-28" maxLength={3000} placeholder={qa ? 'Write an answer. Explain why it works, not only what to do.' : 'Add your reply'} value={body} onChange={(e) => setBody(e.target.value)} aria-label="Your reply" />
              {/* Anonymous checkbox on Campus Voice (on questions an empty span keeps the button on the right),
                 and the submit button, disabled until there are at least 2 characters. */}
              <div className="flex flex-wrap items-center justify-between gap-3">
                {!qa ? <label className="flex items-center gap-2 text-sm text-muted"><input type="checkbox" className="size-4 accent-[var(--orange)]" checked={anon} onChange={(e) => setAnon(e.target.checked)} /><EyeOff size={14} />Reply without my name</label> : <span />}
                <button className="btn btn-primary" disabled={reply.isPending || body.trim().length < 2}>{reply.isPending ? <Spinner /> : qa ? 'Post answer' : 'Reply'}</button>
              </div>
            </form>}
          </section>
        </div>

        {/* Sidebar: who posted, the counts, and the posting rules. */}
        <aside className="grid h-fit gap-4 lg:sticky lg:top-16">
          <div className="card p-5">
            <p className="text-xs font-medium text-faint">Posted by</p>
            {/* Author card, or "Anonymous student" for a Campus Voice post without a name ("(you)" when it is mine). */}
            {t.author ? (
              <Link to={`/u/${t.author.id}`} className="mt-3 flex items-center gap-3"><Avatar user={t.author} size={38} /><span className="leading-tight"><span className="block text-sm font-semibold">{t.author.name}<AlumniBadge user={t.author} /></span><span className="text-xs text-muted">{t.author.major && `${t.author.major}, `}year {t.author.year}</span></span></Link>
            ) : <p className="mt-3 flex items-center gap-3"><span className="grid size-10 place-items-center rounded-full bg-hover text-muted"><EyeOff size={16} /></span><span className="text-sm font-semibold">Anonymous student{t.mine && ' (you)'}</span></p>}
            {/* Vote and reply counts. */}
            <div className="mt-5 grid grid-cols-2 gap-2 text-center">
              <div className="rounded-md bg-hover py-3"><p className="num flex items-center justify-center gap-1 text-base font-medium text-heading"><ThumbsUp size={13} />{t.votes}</p><p className="text-xs text-muted">votes</p></div>
              <div className="rounded-md bg-hover py-3"><p className="num text-base font-medium text-heading">{replies.length}</p><p className="text-xs text-muted">{qa ? 'answers' : 'replies'}</p></div>
            </div>
            {/* When it was posted. */}
            <p className="mt-4 text-xs text-muted">Posted {timeAgo(t.createdAt)}</p>
          </div>
          {/* Tips: how to write a good answer, or the Campus Voice house rules. */}
          <div className="card p-5 text-xs leading-relaxed text-muted">
            <p className="mb-2 text-sm font-semibold text-ink">{qa ? 'Good answers' : 'House rules'}</p>
            {qa ? 'Explain the reasoning, link the slide or chapter if you can, and keep it about the course.' : 'Criticise decisions, not people. Be specific about what happened and what would fix it. Moderators can see who posted if a post breaks the rules.'}
          </div>
        </aside>
      </div>
    </div>
  )
}
