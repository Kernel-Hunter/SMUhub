/**
 * TypeScript shapes ("types") of the data the server sends back: users, files, threads, events, rentals...
 *
 * Where it fits: main.tsx -> providers -> App routes -> Shell -> pages -> api client -> server.
 * client.ts uses these as the return types of its methods. Pages and components use them for their props
 * (the inputs a parent component passes to a child component).
 * Types exist only while compiling: this file produces no JavaScript at all. If the server changes a
 * field, updating it here makes TypeScript point at every place in the UI that must change too.
 *
 * Dates are numbers: milliseconds since 1 January 1970 (what Date.now() returns), easy to compare and sort.
 * Fields like "mine", "iVoted", "iDownloaded", "iGo" and "isMe" are computed by the server for the student
 * who makes the request, so two students can get different values for the same item.
 * A "?" after a field name means the field may be missing.
 */
// The types below describe the app's data (its "domain"): what the client expects from the REST API.

/** What anyone may see about a person. It never contains the email address. */
export type PublicUser = {
  /** Database id, used in profile links (/u/:id). */
  id: string
  /** Full name shown on posts. */
  name: string
  /** Study programme. */
  major: string
  /** Year of study. */
  year: number
  /** True for graduates. The UI shows an "Alumni" badge next to their name. */
  alumni?: boolean
}

/** The signed-in student: the public fields plus private ones only they can see. "&" joins two types into one. */
export type Me = PublicUser & {
  /** Short text about themselves (240 characters at most). */
  bio: string
  /** Account creation time. */
  joinedAt: number
  /**
   * What the person is allowed to do. One of three exact strings (a "union" type: any other value is refused).
   * Alumni cannot use Rentals or post to Campus Voice; admins can delete other people's posts.
   */
  role: 'student' | 'alumni' | 'admin'
  /** Total XP ever earned. */
  xp: number
  /** XP earned in the last 7 days (weekly leaderboard). */
  weeklyXp: number
  /** Position on the all-time leaderboard (1 = first). */
  rank: number
  /** How many files they have shared. */
  uploads: number
  /** Codes of the courses they follow, e.g. ["CS101", "MATH205"]. */
  courses: string[]
}

// Fields of Course (from GET /api/courses):
// - code: course code, e.g. "CS101". name: full title. dept: department, used for the colour dot.
// - resources: how many files were shared for it. questions: how many Q&A questions are about it.
// - open: how many of those questions have no accepted answer yet.
// - events: how many of its events are still on the calendar.
// - students: how many students have it in their course list.
/** One course with its live counts. */
export type Course = { code: string; name: string; dept: string; resources: number; questions: number; open: number; events: number; students: number }

/** The kinds of study file a student can share. A union of strings: TypeScript refuses any other value. */
export type ResourceKind = 'notes' | 'exam' | 'summary' | 'slides' | 'tutorial'

/** A shared study file (notes, past exam...) with its stats. */
export type Resource = {
  /** Database id. */
  id: string
  /** Title written by the uploader. */
  title: string
  /** What the file covers. */
  description: string
  /** Course it belongs to, e.g. "CS224". */
  courseCode: string
  /** Type of file (notes, exam...). */
  kind: ResourceKind
  /** First or second semester. */
  semester: 'S1' | 'S2'
  /** School year, e.g. "2026/27". */
  academicYear: string
  /** Original file name, shown on the download button. */
  fileName: string
  /** Size in bytes (shown in KB or MB with formatSize). */
  fileSize: number
  /** File extension, e.g. "pdf". */
  ext: string
  /** Who shared it. */
  uploader: PublicUser
  /** Upload time. */
  createdAt: number
  /** Download count. */
  downloads: number
  /** How many students rated it helpful. */
  helpful: number
  /** True once enough different downloaders rated it helpful (RULES.verifyThreshold). */
  verified: boolean
  /** True when the signed-in student uploaded it (shows edit and delete). */
  mine: boolean
  /** True when the signed-in student already rated it (the button is disabled). */
  iVoted: boolean
  /** True when the signed-in student downloaded it. Rating is only allowed after a download. */
  iDownloaded: boolean
}

/** Two kinds of discussion share the same structure: Q&A questions and Campus Voice posts. */
export type ThreadKind = 'question' | 'voice'
/** Topic of a Campus Voice post. */
export type VoiceCategory = 'academics' | 'facilities' | 'admin' | 'campus-life' | 'praise' | 'idea'

/** A Q&A question or a Campus Voice post. */
export type Thread = {
  /** Database id. */
  id: string
  /** Question or voice post. */
  kind: ThreadKind
  /** Headline. */
  title: string
  /** Full text. */
  body: string
  /** Questions only: the course it is about. */
  courseCode?: string
  /** Voice posts only: the topic. */
  category?: VoiceCategory
  /** Who wrote it, or null when the post is anonymous. */
  author: PublicUser | null // null = anonymous
  /** True when the signed-in student wrote it (even if it is anonymous to others). */
  mine: boolean
  /** Post time. */
  createdAt: number
  /** Upvote count. */
  votes: number
  /** True when the signed-in student already upvoted it. */
  iVoted: boolean
  /** Number of replies. */
  replyCount: number
  /** Questions only: true once an answer is accepted. */
  solved: boolean
}

/** An answer to a question or a reply to a Campus Voice post. */
export type Reply = {
  /** Database id. */
  id: string
  /** The thread it belongs to. */
  threadId: string
  /** Reply text. */
  body: string
  /** Who wrote it, or null when anonymous. */
  author: PublicUser | null
  /** True when the signed-in student wrote it. */
  mine: boolean
  /** Post time. */
  createdAt: number
  /** Upvote count. */
  votes: number
  /** True when the signed-in student already upvoted it. */
  iVoted: boolean
  /** True for the answer the asker accepted (shown first, with a check mark). */
  accepted: boolean
}

/** An entry on the campus calendar. Named CampusEvent because "Event" is already a built-in browser type. */
export type CampusEvent = {
  /** Database id. */
  id: string
  /** Name of the event. */
  title: string
  /** A normal event, an assignment or exam deadline, or a club meeting. */
  kind: 'event' | 'deadline' | 'club'
  /** Start time. */
  startsAt: number
  /** Room or place. */
  location: string
  /** Optional course it is linked to. */
  courseCode?: string
  /** Details. */
  description: string
  /** Who added it. */
  author: PublicUser
  /** How many students said they are going. */
  going: number
  /** True when the signed-in student said they are going. */
  iGo: boolean
}

/** A short notice shown above the calendar. */
export type Announcement = {
  /** Database id. */
  id: string
  /** Headline. */
  title: string
  /** Text. */
  body: string
  /** Optional course it concerns. Empty means everyone. */
  courseCode?: string
  /** Who posted it. */
  author: PublicUser
  /** Pinned notices stay on top. Only admins and alumni can pin. */
  pinned: boolean
  /** Post time. */
  createdAt: number
  /** Optional time after which it is hidden. */
  expiresAt?: number
  /** True when the signed-in student posted it (shows delete). */
  mine: boolean
}

/** What kind of item is lent. */
export type RentalCategory = 'calculator' | 'lab' | 'books' | 'tech' | 'other'
/** An item a student lends to others. */
export type RentalItem = {
  /** Database id. */
  id: string
  /** Name of the item. */
  title: string
  /** Its category (used for the filter tabs). */
  category: RentalCategory
  /** Price for one day, in TND (Tunisian dinar). */
  pricePerDay: number // TND
  /** Money paid up front and returned with the item (TND). */
  deposit: number
  /** State of the item. */
  condition: 'new' | 'good' | 'worn'
  /** Details from the owner. */
  description: string
  /** Who lends it. */
  owner: PublicUser
  /** True when the signed-in student is the owner. */
  mine: boolean
  /** False while it is lent out. */
  available: boolean
  /** When it was listed. */
  createdAt: number
  /** The signed-in student's own request for this item, if they made one. */
  myRequest?: RentalRequest
  /** Owner only: how many requests wait for an answer. */
  pendingRequests: number
}
/** A request to borrow an item. */
export type RentalRequest = {
  /** Database id. */
  id: string
  /** The item asked for. */
  itemId: string
  /** Who wants to borrow it. */
  renter: PublicUser
  /** First day (timestamp). */
  from: number
  /** Last day (timestamp). */
  to: number
  /** Message from the renter to the owner. */
  note: string
  /** Where the request stands: waiting, accepted, declined, or item given back. */
  status: 'pending' | 'accepted' | 'declined' | 'returned'
  /** How to reach the owner (phone, Instagram...). The server only sends it to the renter once the owner says yes. */
  contact?: string // revealed to renter only once accepted
}

// Fields of XpRow:
// - id: database id. points: XP won, or a negative number for a penalty. kind: the reason (see XpKind).
// - label: text shown in the history, e.g. the file title. at: when it happened.
/** One line of a student's XP history (GET /api/me/xp). */
export type XpRow = { id: string; points: number; kind: XpKind; label: string; at: number }
/**
 * Every reason XP can change. XP only comes from other students' actions, never from your own.
 * "removal_penalty" takes XP back when a post is removed. The leading "|" only lets the list start on a new line.
 */
export type XpKind =
  | 'resource_verified' | 'resource_helpful' | 'answer_accepted' | 'answer_upvoted'
  | 'question_upvoted' | 'voice_upvoted' | 'removal_penalty'

/** Why an in-app notification was sent (GET /api/notifications). A notification never says who caused it. */
// The reasons: a new answer, a reply on Campus Voice, an accepted answer, a file rated helpful or verified,
// a rental request, accepted or declined, and a new announcement.
export type NotificationKind =
  | 'answer' | 'voice_reply' | 'answer_accepted' | 'resource_helpful' | 'resource_verified'
  | 'rental_request' | 'rental_accepted' | 'rental_declined' | 'announcement'
// Fields of AppNotification:
// - id: database id. kind: the reason above, which also picks the icon.
// - title: the main line. body: an optional second line. link: the page to open on click.
// - read: false means it still counts in the red badge. createdAt: when it was sent.
/** One notification in the bell menu. Named AppNotification because "Notification" is a built-in browser type. */
export type AppNotification = { id: string; kind: NotificationKind; title: string; body?: string; link: string; read: boolean; createdAt: number }

// Fields of LeaderRow:
// - user: who. xp: points for the chosen period (this week or all time). rank: position, 1 = first.
// - uploads: files shared. isMe: true for the signed-in student, so their row is highlighted.
/** One row of the leaderboard. */
export type LeaderRow = { user: PublicUser; xp: number; rank: number; uploads: number; isMe: boolean }

/**
 * The filters of the resource list. Every field is optional.
 * '' (empty string) means "no filter": it is the value of the "All" option in a drop-down.
 */
export type ResourceQuery = {
  /** Search text. */
  q?: string
  /** Course code filter. */
  course?: string
  /** File type filter. */
  kind?: ResourceKind | ''
  /** Semester filter. */
  semester?: 'S1' | 'S2' | ''
  /** Order: newest, most rated helpful, or most downloaded. */
  sort?: 'new' | 'top' | 'downloads'
}
