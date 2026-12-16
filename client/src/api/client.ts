/**
 * Typed client for the SMUhub REST API (the server in server/).
 * An "endpoint" is one server address plus one HTTP method, e.g. GET /api/resources.
 * Every method below calls one endpoint through http.ts, so pages never build URLs or read responses themselves.
 *
 * The server enforces every rule (limits, duplicate files, XP paid only once, no voting on your own post).
 * The few checks done here only exist to show a message faster, without waiting for the network.
 *
 * Server routes used, all in server/src/routes: me.ts, resources.ts, questions.ts (threads of kind 'question'),
 * voice.ts (threads of kind 'voice'), events.ts, announcements.ts, rentals.ts, leaderboard.ts, users.ts,
 * courses.ts and notifications.ts.
 *
 * Where it fits: main.tsx -> providers -> App routes -> Shell -> pages -> api client (this file) -> http.ts -> server.
 * Pages call these methods through React Query: useQuery to read data, useMutation to change data.
 * The server wraps each answer in an object (e.g. { resource: {...} }). Each method unwraps it and returns the data.
 */
// Upload and XP numbers. They are exposed below as api.rules.
import { RULES } from './rules'
// Course list, used to check a question's course before sending it.
import { COURSES } from './courses'
// ApiError for our own validation errors, apiUrl for download links, http for every request.
import { ApiError, apiUrl, http } from './http'
// Types only: the shapes of the data the server returns. "import type" is removed from the compiled JavaScript.
import type {
  Course, LeaderRow, Me, PublicUser, Reply, Resource, ResourceKind, ResourceQuery, Thread,
  ThreadKind, VoiceCategory, CampusEvent, Announcement, RentalCategory, RentalItem, RentalRequest, XpRow, AppNotification,
} from './types'

// Re-exported so pages can import the error class from the same place as the client.
export { ApiError }
/**
 * Throws a client-side validation error.
 * The return type "never" tells TypeScript that this function never returns normally (it always throws).
 */
const fail = (code: string, msg: string): never => { throw new ApiError(code, msg) }

// An id does not say which kind of thread it is, so the caller passes the kind.
/** Base path for a thread kind: Campus Voice posts and Q&A questions live under different server routes. */
const threadApi = (kind: ThreadKind) => (kind === 'voice' ? '/api/voice' : '/api/questions')

/** A public profile, as returned by GET /api/users/:id. */
export type Profile = {
  /** The person, plus their bio, join date, total XP and leaderboard rank. "&" joins two types into one. */
  user: PublicUser & { bio: string; joinedAt: number; xp: number; rank: number }
  /** Files they shared. */
  resources: Resource[]
  /** Questions and Campus Voice posts they wrote (anonymous ones are never listed). */
  threads: Thread[]
  /** How many of their answers were marked as the accepted answer. */
  acceptedAnswers: number
}

/**
 * Cleans one-line text, for titles. Steps: turn every run of spaces, tabs and newlines into one space,
 * remove spaces at both ends, then cut to max characters.
 */
const clean = (s: string, max: number) => s.replace(/\s+/g, ' ').trim().slice(0, max)
/**
 * Cleans multi-line text, for bodies. Steps: drop Windows "\r" characters, replace 3 or more newlines
 * with 2 (so at most one empty line in a row), remove spaces at both ends, then cut to max characters.
 */
const cleanBlock = (s: string, max: number) => s.replace(/\r/g, '').replace(/\n{3,}/g, '\n\n').trim().slice(0, max)

/** The single API object the whole app uses, grouped by feature: api.resources.list(), api.threads.vote(), ... */
export const api = {
  /** Upload and XP rules, so a page can show the limits. */
  rules: RULES,

  /** Session check used when the app starts. */
  auth: {
    /**
     * Profile (XP, rank, courses) of the signed-in student, from GET /api/me.
     * Returns null when there is no valid session.
     */
    async session(): Promise<Me | null> {
      try {
        // The server answers { me: {...} }. We keep only the inner object.
        return (await http<{ me: Me }>('/api/me')).me
      } catch (e) {
        // 401 means "signed out". That is a normal answer, so return null instead of throwing.
        if ((e as { status?: number }).status === 401) return null
        // Any other error is real: pass it on.
        throw e
      }
    },
  },

  // GET /api/me, PATCH /api/me and GET /api/me/xp (server/src/routes/me.ts).
  me: {
    /** The signed-in student's profile. AuthContext asks for it again and again (polls) to keep XP up to date. */
    async get(): Promise<Me> { return (await http<{ me: Me }>('/api/me')).me },
    /** Saves profile changes. The name comes from the account and cannot be changed here, so it is not sent. */
    // PATCH means "change only some fields". Fields left undefined are dropped by JSON.stringify,
    // so the server only changes what the student actually edited.
    async update(p: { name?: string; major?: string; year?: number; bio?: string; courses?: string[] }): Promise<Me> {
      // The body we send:
      // - major: cleaned and cut to 40 characters, or undefined when not given.
      // - year: as it is.
      // - bio: multi-line cleaned and cut to 240 characters, or undefined when not given.
      // - courses: the list of course codes, as it is.
      const body = { major: p.major === undefined ? undefined : clean(p.major, 40), year: p.year, bio: p.bio === undefined ? undefined : cleanBlock(p.bio, 240), courses: p.courses }
      // Send it and return the updated profile.
      return (await http<{ me: Me }>('/api/me', { method: 'PATCH', body })).me
    },
    /** XP history of the signed-in student (one row per reward or penalty). */
    async xp(): Promise<XpRow[]> { return (await http<{ rows: XpRow[] }>('/api/me/xp')).rows },
  },

  /** Course catalogue with live counts. */
  courses: {
    // GET /api/courses (server/src/routes/courses.ts): every course with its counts (files, questions, events...).
    async list(): Promise<Course[]> { return (await http<{ courses: Course[] }>('/api/courses')).courses },
    /** One course by its code. encodeURIComponent escapes odd characters so they cannot break the URL. */
    async get(code: string): Promise<Course> { return (await http<{ course: Course }>(`/api/courses/${encodeURIComponent(code)}`)).course },
  },

  // server/src/routes/resources.ts. The server checks the file type from its real bytes, its size, its SHA-256
  // fingerprint (to find duplicates), the daily upload limit and every rating rule. XP is paid there too.
  resources: {
    /**
     * Searches and filters shared files. The "query string" is the part of the URL after "?", e.g. ?course=CS101.
     * Only filters that are set go into it, so the URL stays short.
     */
    async list(q: ResourceQuery = {}): Promise<Resource[]> {
      // URLSearchParams builds the query string and escapes each value, so a search like "C++ & you" is safe.
      const params = new URLSearchParams()
      // Search text, only if it is not just spaces.
      if (q.q?.trim()) params.set('q', q.q.trim())
      // Course, file type and semester filters, only when chosen.
      if (q.course) params.set('course', q.course)
      if (q.kind) params.set('kind', q.kind)
      if (q.semester) params.set('semester', q.semester)
      // 'new' is the server's default order, so it is not sent.
      if (q.sort && q.sort !== 'new') params.set('sort', q.sort)
      // The finished query string, e.g. "course=CS101&sort=top" (empty when no filter is set).
      const qs = params.toString()
      // Add "?..." to the URL only when there is at least one filter.
      return (await http<{ resources: Resource[] }>(`/api/resources${qs ? `?${qs}` : ''}`)).resources
    },
    /** One file's details. */
    async get(id: string): Promise<Resource> {
      return (await http<{ resource: Resource }>(`/api/resources/${encodeURIComponent(id)}`)).resource
    },
    /**
     * Uploads a file. It is sent as multipart/form-data (the format HTML forms use for files):
     * the file goes in the field `file`, and the details go in as text fields.
     */
    async upload(input: { file: File; title: string; description: string; courseCode: string; kind: ResourceKind; semester: 'S1' | 'S2'; academicYear: string }): Promise<Resource> {
      // Split the file from the text details ("...details" collects every other field).
      const { file, ...details } = input
      // FormData is the browser object that holds the fields of a multipart request.
      const form = new FormData()
      // Every detail becomes a text field of the form.
      for (const [k, v] of Object.entries(details)) form.append(k, v)
      // The file goes last, with its original name so the server can keep it.
      form.append('file', file, file.name)
      // POST /api/resources and return the new file's details.
      return (await http<{ resource: Resource }>('/api/resources', { method: 'POST', body: form })).resource
    },
    /**
     * Downloads a file. The browser fetches GET /api/resources/:id/file itself and saves it
     * (the session cookie is sent with it). The server records the download, which unlocks rating.
     * We check first that the file exists, so a missing file shows a message, not a broken download.
     */
    async download(id: string): Promise<void> {
      // Path of this file's details.
      const path = `/api/resources/${encodeURIComponent(id)}`
      // Step 1: make sure the file still exists. If not, http() throws and the page shows the error.
      await http<{ resource: Resource }>(path)
      // Step 2: create a hidden link (<a>) to /file with the "download" attribute.
      // The browser then streams the file to disk itself, which works for big files without loading them in memory.
      const a = Object.assign(document.createElement('a'), { href: apiUrl(`${path}/file`), download: '' })
      // Add the link to the page, click it, and remove it again.
      document.body.appendChild(a); a.click(); a.remove()
    },
    /**
     * PATCH /api/resources/:id. Only the uploader (or an admin) may do it; the server checks.
     * Only the details can change, not the file itself.
     */
    // Partial<Pick<...>> means: any subset of these six fields of Resource, each one optional.
    async update(id: string, patch: Partial<Pick<Resource, 'title' | 'description' | 'courseCode' | 'kind' | 'semester' | 'academicYear'>>): Promise<Resource> {
      return (await http<{ resource: Resource }>(`/api/resources/${encodeURIComponent(id)}`, { method: 'PATCH', body: patch })).resource
    },
    /** Marks the file as helpful. Returns the updated file so the page can show the new count. */
    async rate(id: string): Promise<Resource> {
      return (await http<{ resource: Resource }>(`/api/resources/${encodeURIComponent(id)}/rate`, { method: 'POST' })).resource
    },
    /** Deletes the file (uploader or admin only; the server checks). */
    async remove(id: string): Promise<void> {
      await http(`/api/resources/${encodeURIComponent(id)}`, { method: 'DELETE' })
    },
  },

  /** Q&A questions and Campus Voice posts. Both are "threads" with replies; the kind picks the server route. */
  threads: {
    /** Lists threads of one kind, with optional filters. The two kinds accept different filters, hence two branches. */
    async list(kind: ThreadKind, f: { q?: string; course?: string; category?: string; sort?: 'new' | 'top'; unsolved?: boolean } = {}): Promise<Thread[]> {
      if (kind === 'question') {
        // Questions: GET /api/questions?q=&course=&sort=&unsolved=
        const params = new URLSearchParams()
        // Search text, only if it is not just spaces.
        if (f.q?.trim()) params.set('q', f.q.trim())
        // Only questions of this course.
        if (f.course) params.set('course', f.course)
        // Most upvoted first. Newest first is the default, so it is not sent.
        if (f.sort === 'top') params.set('sort', 'top')
        // Only questions without an accepted answer.
        if (f.unsolved) params.set('unsolved', '1')
        const qs = params.toString()
        // Add "?..." only when there is a filter, then take the threads out of the answer.
        const { threads } = await http<{ threads: Thread[] }>(`/api/questions${qs ? `?${qs}` : ''}`)
        return threads
      }
      // Voice posts: GET /api/voice?q=&category=&sort=
      const params = new URLSearchParams()
      // Search text, topic, and "most upvoted first", each only when set.
      if (f.q?.trim()) params.set('q', f.q.trim())
      if (f.category) params.set('category', f.category)
      if (f.sort === 'top') params.set('sort', 'top')
      const qs = params.toString()
      const { threads } = await http<{ threads: Thread[] }>(`/api/voice${qs ? `?${qs}` : ''}`)
      return threads
    },
    /** One thread and all its replies, in one request. */
    async get(id: string, kind: ThreadKind = 'question'): Promise<{ thread: Thread; replies: Reply[] }> {
      return http<{ thread: Thread; replies: Reply[] }>(`${threadApi(kind)}/${id}`)
    },
    /** Posts a new question or Campus Voice post. Checks length and course first, for an instant message. */
    async create(i: { kind: ThreadKind; title: string; body: string; courseCode?: string; category?: VoiceCategory; anonymous?: boolean }): Promise<Thread> {
      // Same limits as the server: 140 characters for a title, 4000 for the body.
      const title = clean(i.title, 140), body = cleanBlock(i.body, 4000)
      // Too short? fail() throws, so the code below does not run.
      if (title.length < 8) fail('bad_title', 'Title is too short (8+ characters).')
      if (body.length < 10) fail('bad_body', 'Add a little more detail (10+ characters).')
      // A question must belong to a real course. Each COURSES row is [code, name, department], so c[0] is the code.
      if (i.kind === 'question' && !COURSES.some((c) => c[0] === i.courseCode)) fail('bad_course', 'Pick the course this question belongs to.')
      // What we send (the server checks everything above again):
      // - question: title, body and course code.
      // - voice post: title, body, category ('academics' when none is picked) and anonymous.
      //   !! turns undefined into false, so anonymous is always true or false.
      const payload = i.kind === 'question' ? { title, body, courseCode: i.courseCode } : { title, body, category: i.category ?? 'academics', anonymous: !!i.anonymous }
      // POST /api/questions or POST /api/voice, then take the new thread out of the answer.
      const { thread } = await http<{ thread: Thread }>(threadApi(i.kind), { method: 'POST', body: payload })
      return thread
    },
    /** Upvotes a thread. The server refuses a second vote and a vote on your own post. */
    async vote(id: string, kind: ThreadKind = 'question'): Promise<void> {
      await http(`${threadApi(kind)}/${id}/vote`, { method: 'POST' })
    },
    /** Adds a reply. Only Campus Voice replies can be anonymous, so "anonymous" is sent for voice only. */
    async reply(threadId: string, body: string, anonymous = false, kind: ThreadKind = 'question'): Promise<Reply> {
      // Clean the text and cut it to 3000 characters (the server limit).
      const b = cleanBlock(body, 3000)
      // Refuse an empty reply right away.
      if (b.length < 2) fail('bad_body', 'Write something first.')
      // POST .../:threadId/replies. The body is { body, anonymous } for voice, and just { body } for questions.
      const { reply } = await http<{ reply: Reply }>(`${threadApi(kind)}/${threadId}/replies`, { method: 'POST', body: kind === 'voice' ? { body: b, anonymous } : { body: b } })
      return reply
    },
    /** Upvotes a reply. */
    async voteReply(id: string, kind: ThreadKind = 'question'): Promise<void> {
      await http(`${threadApi(kind)}/replies/${id}/vote`, { method: 'POST' })
    },
    /** Marks an answer as the accepted one. Questions only, and only the person who asked can do it. */
    async accept(replyId: string): Promise<void> {
      await http(`/api/questions/replies/${replyId}/accept`, { method: 'POST' })
    },
  },

  // server/src/routes/events.ts (the server enforces every rule).
  events: {
    /** Upcoming events, deadlines and club meetings. */
    async list(): Promise<CampusEvent[]> { return (await http<{ events: CampusEvent[] }>('/api/events')).events },
    /** Adds an event. startsAt is a timestamp in milliseconds. The fields are sent as they are. */
    async create(i: { title: string; kind: 'event' | 'deadline' | 'club'; startsAt: number; location: string; description: string; courseCode?: string }): Promise<void> {
      await http('/api/events', { method: 'POST', body: i })
    },
    /** Switches "I am going" on or off for the signed-in student. */
    async toggleGoing(id: string): Promise<void> { await http(`/api/events/${id}/going`, { method: 'POST' }) },
  },

  // server/src/routes/announcements.ts: 3 per student per day, only admins and alumni can pin,
  // and only the author or an admin can delete.
  announcements: {
    /** Current announcements. When a course is given, only those for that course. */
    async list(course?: string): Promise<Announcement[]> {
      // Adds "?course=..." only when a course is given.
      return (await http<{ announcements: Announcement[] }>(`/api/announcements${course ? `?course=${encodeURIComponent(course)}` : ''}`)).announcements
    },
    /** Posts an announcement after the same length checks as the server. */
    async create(i: { title: string; body: string; courseCode?: string; expiresAt?: number; pinned?: boolean }): Promise<Announcement> {
      // Title up to 120 characters, body up to 2000.
      const title = clean(i.title, 120), body = cleanBlock(i.body, 2000)
      if (title.length < 5) fail('bad_title', 'Title is too short (5+ characters).')
      if (body.length < 10) fail('bad_body', 'Add a little more detail (10+ characters).')
      // Send every field ("...i" copies them), with the cleaned title and body in place of the raw ones.
      return (await http<{ announcement: Announcement }>('/api/announcements', { method: 'POST', body: { ...i, title, body } })).announcement
    },
    /** Deletes an announcement. */
    async remove(id: string): Promise<void> { await http(`/api/announcements/${encodeURIComponent(id)}`, { method: 'DELETE' }) },
  },

  // server/src/routes/rentals.ts. The owner's contact only comes back in myRequest.contact, once the request is accepted.
  rentals: {
    /** Every listed item, each with the signed-in student's own request on it, if they made one. */
    async list(): Promise<RentalItem[]> { return (await http<{ items: RentalItem[] }>('/api/rentals')).items },
    /** Lists an item to lend. Prices are in TND (Tunisian dinar). */
    async create(i: { title: string; category: RentalCategory; pricePerDay: number; deposit: number; condition: 'new' | 'good' | 'worn'; description: string; contact: string }): Promise<void> {
      await http('/api/rentals', { method: 'POST', body: i })
    },
    /** Asks to borrow an item between two dates (timestamps), with a short note to the owner. */
    async request(itemId: string, from: number, to: number, note: string): Promise<void> {
      await http(`/api/rentals/${itemId}/requests`, { method: 'POST', body: { from, to, note } })
    },
    /** Requests that other students made for my items. */
    async incoming(): Promise<RentalRequest[]> { return (await http<{ requests: RentalRequest[] }>('/api/rentals/incoming')).requests },
    /** The owner accepts (accept = true) or declines (accept = false) a request. */
    async respond(requestId: string, accept: boolean): Promise<void> {
      await http(`/api/rentals/requests/${requestId}/respond`, { method: 'POST', body: { accept } })
    },
    /** The owner confirms the item came back, so it can be lent again. */
    async markReturned(itemId: string): Promise<void> { await http(`/api/rentals/${itemId}/returned`, { method: 'POST' }) },
  },

  // server/src/routes/notifications.ts: only the signed-in student's own, the newest 30, plus the unread count.
  notifications: {
    /** Latest notifications and how many are unread (for the red badge on the bell). */
    async list(): Promise<{ notifications: AppNotification[]; unread: number }> {
      return http<{ notifications: AppNotification[]; unread: number }>('/api/notifications')
    },
    /** Marks these ids as read, or all of them when no ids are given. Returns the new unread count. */
    async read(ids?: string[]): Promise<number> {
      // Sends { ids } when ids are given, otherwise an empty object (which means "all").
      return (await http<{ unread: number }>('/api/notifications/read', { method: 'POST', body: ids ? { ids } : {} })).unread
    },
    /** Deletes one notification. */
    async remove(id: string): Promise<void> { await http(`/api/notifications/${encodeURIComponent(id)}`, { method: 'DELETE' }) },
  },

  /** XP ranking. */
  leaderboard: {
    // GET /api/leaderboard?period=week or ?period=all. The server builds it from the XP history (the ledger).
    async get(period: 'week' | 'all'): Promise<LeaderRow[]> {
      return (await http<{ rows: LeaderRow[] }>(`/api/leaderboard?period=${period}`)).rows
    },
  },

  /** Other people's public profiles. */
  users: {
    // GET /api/users/:id. The answer is already the Profile shape, so there is nothing to unwrap.
    async profile(id: string): Promise<Profile> { return http<Profile>(`/api/users/${id}`) },
  },
}
