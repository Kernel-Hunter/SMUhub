/**
 * Settings page, shown at /settings (from the account menu).
 *
 * What a student can do here:
 * - edit their profile: major, year and bio (the display name comes from the SMU account and is read-only);
 * - choose the colour theme: light, dark or system (saved in this browser only);
 * - see their XP total and recent point history.
 *
 * API calls (client/src/api/client.ts, api.me) and the server routes that answer them
 * (server/src/routes/me.ts, mounted at /api/me):
 * - api.me.update(f)   PATCH /api/me      saves major, year and bio (the name is not sent)
 * - api.me.xp()        GET   /api/me/xp   the student's XP ledger rows, newest first
 * The current profile comes from useAuth() (auth/AuthContext.tsx), which loads it with GET /api/me.
 */
import { useState, type FormEvent } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Check, Settings as Cog } from 'lucide-react'
import { api } from '@/api/client'
import { useAuth } from '@/auth/AuthContext'
import Banner from '@/components/Banner'
import { Avatar, Field, Spinner, useToast } from '@/components/ui'
import { cn, errMsg, timeAgo } from '@/lib/utils'

// The three theme choices.
type Theme = 'light' | 'dark' | 'system'
/**
 * Saves the theme choice and applies it now. The "dark" class on <html> switches the app to dark colours.
 * "system" follows the device setting through the prefers-color-scheme media query.
 */
function applyTheme(t: Theme) {
  // localStorage can throw (private mode, storage blocked), so the error is ignored: the theme still applies for this visit.
  try { localStorage.setItem('smuhub.theme', t) } catch { /* ignore */ }
  // Add the "dark" class for dark, or for system when the device is in dark mode; remove it otherwise.
  document.documentElement.classList.toggle('dark', t === 'dark' || (t === 'system' && matchMedia('(prefers-color-scheme: dark)').matches))
}

/**
 * A tiny drawing of the app (sidebar and cards) in light or dark colours, used on the theme buttons.
 * Fixed colour values, because it must show the other theme, not the one that is active now.
 */
function Preview({ dark }: { dark: boolean }) {
  // Background, sidebar and line colours for each theme.
  const bg = dark ? '#10161d' : '#f6f8fa', side = dark ? '#161e26' : '#ffffff', line = dark ? '#2a3541' : '#dfe4ea'
  // Made of spans only, because it sits inside a <button> (a div inside a button is not valid HTML).
  return (
    <span className="flex h-full w-full" style={{ background: bg }}>
      {/* Fake sidebar: an accent bar and two grey lines. */}
      <span className="w-[30%] p-2" style={{ background: side, borderRight: `1px solid ${line}` }}><span className="block h-1.5 w-3/4 rounded-full bg-[#007fa4]" /><span className="mt-2 block h-1 w-1/2 rounded-full" style={{ background: line }} /><span className="mt-1 block h-1 w-2/3 rounded-full" style={{ background: line }} /></span>
      {/* Fake main area: a header bar and two cards. */}
      <span className="flex-1 p-2"><span className="block h-5 rounded-sm" style={{ background: side, border: `1px solid ${line}` }} /><span className="mt-2 grid grid-cols-2 gap-1"><span className="h-4 rounded-sm" style={{ background: side, border: `1px solid ${line}` }} /><span className="h-4 rounded-sm" style={{ background: side, border: `1px solid ${line}` }} /></span></span>
    </span>
  )
}

/**
 * The Settings page component.
 */
export default function Settings() {
  // me: the signed-in student from AuthContext. qc updates the cache, toast shows messages.
  const { me } = useAuth(); const qc = useQueryClient(); const toast = useToast()
  // Profile form state, prefilled from me. App.tsx only shows the signed-in pages once me has loaded, so the values
  // are there on the first render. me is still typed as "Me or null", so ?? gives safe defaults to satisfy TypeScript.
  const [f, setF] = useState({ name: me?.name ?? '', major: me?.major ?? '', year: me?.year ?? 1, bio: me?.bio ?? '' })
  // Current theme. The function form reads localStorage only once, on the first render.
  // 'system' is the default when nothing is saved or storage is blocked.
  const [theme, setTheme] = useState<Theme>(() => { try { return (localStorage.getItem('smuhub.theme') as Theme) ?? 'system' } catch { return 'system' } })
  // XP history (key ['xp']). refetchInterval asks again every 20 seconds, so new points show up without a reload.
  const xp = useQuery({ queryKey: ['xp'], queryFn: api.me.xp, refetchInterval: 20_000 })
  // Saves the profile. On success the server's answer replaces the ['me'] cache, so the header and the sidebar
  // show the new details at once, without another request.
  const save = useMutation({ mutationFn: () => api.me.update(f), onSuccess: (m) => { qc.setQueryData(['me'], m); toast('Profile saved.') }, onError: (e) => toast(errMsg(e), 'err') })
  // Form submit: stop the page reload, then save.
  const submit = (e: FormEvent) => { e.preventDefault(); save.mutate() }
  // Total XP: add up the points of every ledger row (some rows are negative, for example a removal penalty).
  const total = (xp.data ?? []).reduce((s, x) => s + x.points, 0)
  // Layout: banner, then the forms on the left and the XP card on the right.
  return (
    <div>
      {/* Banner, without an action button on this page. */}
      <Banner tone="blue" icon={<Cog size={13} />} label="Settings" title="Your account" sub="Your name comes from your SMU account. Everything else here is yours to change." />
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
        {/* Left column: profile form and appearance. */}
        <div className="grid content-start gap-6">
          {/* Profile form. */}
          <form onSubmit={submit} className="card grid gap-5 p-6">
            {/* Avatar and a short title for the section. */}
            <div className="flex items-center gap-4"><Avatar user={me ?? null} size={52} /><div><p className="text-base font-medium">Profile</p><p className="text-xs text-muted">Shown on your uploads, answers and public posts.</p></div></div>
            {/* Display name, read-only: it comes from the SMU account, and api.me.update does not send it. */}
            <Field label="Display name" hint="Comes from your SMU account. It cannot be changed here."><input className="field" readOnly value={f.name} /></Field>
            {/* Major (required, 40 characters max) and year (1 to 6). +e.target.value turns the text into a number. */}
            <div className="grid gap-4 sm:grid-cols-2"><Field label="Major"><input className="field" required maxLength={40} value={f.major} onChange={(e) => setF({ ...f, major: e.target.value })} /></Field><Field label="Year"><select className="field" value={f.year} onChange={(e) => setF({ ...f, year: +e.target.value })}>{[1, 2, 3, 4, 5, 6].map((y) => <option key={y} value={y}>Year {y}</option>)}</select></Field></div>
            {/* Bio, 240 characters max (the API client also trims it to 240). */}
            <Field label="Bio"><textarea className="field min-h-24" maxLength={240} value={f.bio} onChange={(e) => setF({ ...f, bio: e.target.value })} placeholder="What you study, what you can help with" /></Field>
            {/* Save button, disabled while saving so the form is not sent twice. */}
            <div className="flex justify-end border-t border-line pt-5"><button className="btn btn-primary h-10 px-6" disabled={save.isPending}>{save.isPending ? <Spinner /> : 'Save changes'}</button></div>
          </form>

          {/* Appearance: one button per theme, each with a tiny preview. */}
          <section className="card p-6">
            <p className="text-base font-medium">Appearance</p><p className="text-xs text-muted">Light is the default. System follows your device.</p>
            {/* Clicking a theme stores it in state (for the ring and the check mark) and applies it to the page at once. */}
            <div className="mt-4 grid grid-cols-3 gap-3">{(['light', 'dark', 'system'] as const).map((k) => (
              <button key={k} type="button" aria-pressed={theme === k} onClick={() => { setTheme(k); applyTheme(k) }} className="group text-left">
                <span className={cn('relative block h-24 overflow-hidden rounded-lg ring-2 transition-shadow', theme === k ? 'ring-accent' : 'ring-line group-hover:ring-line-strong')}>
                  {/* Preview. "system" shows the light preview on the left half and the dark preview on the right half. */}
                  {k === 'system' ? <span className="flex h-full"><span className="w-1/2 overflow-hidden"><span className="block h-full w-[200%]"><Preview dark={false} /></span></span><span className="w-1/2 overflow-hidden"><span className="block h-full w-[200%] -translate-x-1/2"><Preview dark /></span></span></span> : <Preview dark={k === 'dark'} />}
                  {/* Check mark on the selected theme. */}
                  {theme === k && <span className="absolute right-2 top-2 grid size-5 place-items-center rounded-full bg-accent-fill text-on-accent"><Check size={12} /></span>}
                </span>
                {/* Theme name under the preview. */}
                <span className={cn('mt-2 block text-sm font-medium capitalize', theme === k ? 'text-ink' : 'text-muted')}>{k}</span>
              </button>))}</div>
          </section>
        </div>

        {/* Right column: XP total and recent activity. */}
        <aside className="grid h-fit gap-4 lg:sticky lg:top-16">
          <section className="card overflow-hidden">
            {/* Total points. */}
            <div className="border-b border-line px-5 py-4"><p className="text-xs text-muted">Points earned so far</p><p className="num text-2xl font-medium text-heading">{total}</p></div>
            <div className="p-5">
              {/* Recent activity: the 12 latest XP rows. Each shows the points (red when negative, green otherwise, with a +
                 for gains), what they were for, and when. An empty message when there are none yet. */}
              <p className="mb-3 text-sm font-semibold">Recent activity</p>
              {xp.data?.length ? <ul className="grid gap-3">{xp.data.slice(0, 12).map((x) => <li key={x.id} className="flex items-center gap-3 text-sm"><span className={cn('num grid h-6 w-11 shrink-0 place-items-center rounded-sm text-xs font-semibold', x.points < 0 ? 'bg-danger-soft text-danger' : 'bg-success-soft text-success')}>{x.points > 0 ? '+' : ''}{x.points}</span><span className="min-w-0 flex-1 truncate text-muted">{x.label}</span><span className="shrink-0 text-xs text-faint">{timeAgo(x.at)}</span></li>)}</ul> : <p className="text-sm text-muted">No points yet. Upload a file or answer a question.</p>}
            </div>
          </section>
        </aside>
      </div>
    </div>
  )
}
