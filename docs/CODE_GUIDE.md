# SMUhub code guide (CS324 Group 5)

A study guide for the presentation. It explains how the code works and where each rule lives, so any of the four of us can answer an examiner's question by opening the right file.

How to install and run the project is in [README.md](../README.md#quick-start). The API rules are in [BACKEND.md](BACKEND.md). This guide does not repeat them.

How to read the citations: a path plus a function, route or test name, for example `server/src/lib/xp.ts`, `award()`. Line numbers are left out on purpose because comments are being added to the source and they would go stale.

Where the code and the older docs disagree, this guide follows the code. The differences are listed in section 11.

---

## Contents

1. [What SMUhub is](#1-what-smuhub-is)
2. [Architecture](#2-architecture)
3. [The life of one request: rating a file helpful](#3-the-life-of-one-request-rating-a-file-helpful)
4. [Folder and file map](#4-folder-and-file-map)
5. [Data model](#5-data-model)
6. [Security design](#6-security-design)
7. [XP and anti-gaming rules](#7-xp-and-anti-gaming-rules)
8. [Frontend architecture](#8-frontend-architecture)
9. [Testing](#9-testing)
10. [Bugs found and fixed in the final bug hunt](#10-bugs-found-and-fixed-in-the-final-bug-hunt)
11. [Known limits and deliberate trade-offs](#11-known-limits-and-deliberate-trade-offs)
12. [Likely examiner questions](#12-likely-examiner-questions)
13. [Five-minute demo script](#13-five-minute-demo-script)

---

## 1. What SMUhub is

SMUhub is a private web app for SMU students. Only addresses on the allowed SMU domains can sign up or sign in.
Students share course files, ask and answer questions, and post feedback about campus life, with or without their name.
They also find events and notices, and lend things to each other.
Points (XP) are earned only when other students find your work useful, and a leaderboard ranks them.
It is one repository with two apps: a React client (`client/`) and an Express + MongoDB API (`server/`).

### Features

| Feature | What it does | Main server file | Main client file |
| --- | --- | --- | --- |
| Library | Upload pdf, docx, pptx, xlsx, png, jpg (10 KB to 25 MB). Download, then rate "helpful" once. Verified after 3 paying ratings. Edit details, delete. | `server/src/routes/resources.ts` | `client/src/pages/Resources.tsx`, `ResourceDetail.tsx`, `Upload.tsx` |
| Q&A | Ask a question for a course, answer, upvote once, the asker accepts one answer. | `server/src/routes/questions.ts` | `client/src/pages/Threads.tsx`, `ThreadDetail.tsx`, `Compose.tsx` |
| Campus Voice | Posts by topic, named or anonymous, replies (also optionally anonymous), upvotes. | `server/src/routes/voice.ts` | same pages with `kind="voice"` |
| Events and announcements | Calendar events with "going", and short notices that can target a course, expire, or be pinned. | `server/src/routes/events.ts`, `announcements.ts` | `client/src/pages/Events.tsx`, `client/src/components/Announcements.tsx` |
| Rentals | List an item with a private contact. Others request dates. The owner accepts or declines. Only the accepted renter sees the contact. | `server/src/routes/rentals.ts` | `client/src/pages/Rentals.tsx` |
| XP and leaderboard | Append-only ledger, daily and per-pair caps, weekly and all-time boards, levels. | `server/src/lib/xp.ts`, `routes/leaderboard.ts`, `routes/me.ts` | `client/src/pages/Leaderboard.tsx`, sidebar in `Shell.tsx` |
| Notifications | In-app bell: answers, replies, accepted answers, ratings, verification, rental events, course announcements. | `server/src/lib/notify.ts`, `routes/notifications.ts` | `client/src/components/Notifications.tsx` |
| Courses | Fixed catalogue of 15 courses with live counts, and a "follow" list per student. | `server/src/routes/courses.ts`, `lib/courses.ts` | `client/src/pages/Courses.tsx`, `Course.tsx`, `components/CourseFollow.tsx` |
| Accounts | Sign up with a 6-digit email code, verify, sign in, forgot and reset password. | `server/src/routes/auth.ts`, `lib/codes.ts` | `client/src/pages/Signup.tsx`, `Verify.tsx`, `Login.tsx`, `Forgot.tsx` |
| Roles | `student` (default), `alumni`, `admin`. | `server/src/models/User.ts`, `middleware/blockAlumni.ts` | `client/src/lib/utils.ts` `ALUMNI_BLOCKED`, `App.tsx` `StudentsOnly` |

What each role can do:

- **student**: everything except pinning announcements.
- **alumni**: reads everything, uses Q&A, the library and events, and can pin announcements. Cannot use Rentals at all, and can read Campus Voice but not post, reply or vote. Shown with an "Alumni" badge.
- **admin**: can pin announcements, edit or delete anyone's file, and delete anyone's announcement.

There is no screen to change a role. It is set directly in the database (section 11).

---

## 2. Architecture

```text
 Browser
   |
   |  React 19 app (Vite build), client/src/main.tsx
   |    QueryClientProvider (TanStack Query) > ToastProvider > AuthProvider > BrowserRouter > App
   |    App.tsx picks signed-out routes or the Shell with lazy-loaded pages
   |
   |  pages call api.* in client/src/api/client.ts (auth calls in api/auth.ts)
   |    -> http() in client/src/api/http.ts
   |       fetch(..., credentials: 'include'), JSON body or FormData
   |
   v  HTTP  /api/...   (dev: Vite proxy :5173 -> :4000, prod: same origin)
 Express 5 app, server/src/app.ts  createApp()
   |  helmet()            security headers, CSP with the theme script hash in production
   |  cors()              origin = CLIENT_URL, credentials allowed
   |  express.json()      10 KB body limit
   |  cookieParser()
   |  cross-site check    non-GET /api requests must come from SMUhub (Origin / Sec-Fetch-Site)
   |
   |  /api/health                      no auth
   |  /api/auth/*  authRouter          login, register, verify, resend, forgot, reset, logout, me
   |                                   rate limits live here (express-rate-limit)
   |  /api/<area>  requireAuth  [blockAlumni | blockAlumniWrites]  <area>Router
   |      requireAuth: JWT cookie -> User.findById -> domain, tokenVersion, emailVerified
   |      blockAlumni on /api/rentals, blockAlumniWrites on /api/voice
   |
   v
 Route handler (server/src/routes/*.ts)
   |  zod schema validates the body / query
   |  ownership and role checks, per-feature caps (count queries inside serialize())
   |  conditional updates for votes, accepts, claims
   |
   +--> server/src/lib/*   xp.ts award()/compensate(), files.ts checkFile()/saveFile(),
   |                      notify.ts, codes.ts, session.ts, password.ts, people.ts, threads.ts
   |
   v
 Mongoose models (server/src/models/*.ts)
   |
   v
 MongoDB  (database SMUhub)
     collections: users, ledgers, resources, downloads, ratings, uploadlogs, threads, replies,
                  events, announcements, rentalitems, rentalrequests, notifications,
                  verificationcodes, codebudgets
     GridFS bucket "resources": resources.files + resources.chunks hold the uploaded bytes
```

Errors: every handler throws `HttpError(status, code, message)` from `server/src/lib/errors.ts`. Express 5 forwards errors thrown in async handlers to the error handler by itself, so the routes need no try/catch wrapper. `errorHandler` turns them into `{ error: { code, message } }`. Unknown errors become a generic 500 and are logged, so no stack trace reaches the browser.

### How production serves the client

- The root `package.json` has `npm run build`, which builds the client (`pnpm build` into `client/dist`) and compiles the server (`tsc` into `server/dist`). `npm start` runs `node server/dist/index.js`.
- `server/src/index.ts` loads `.env`, validates it with `loadConfig()` (`server/src/config/env.ts`), connects with `connectDb()` (`server/src/db.ts`), then starts `createApp()`.
- In `createApp()`, `loadWebApp()` looks for `client/dist/index.html`: from `CLIENT_DIST`, or by default in production. If found:
  - `/assets` is served with a one-year immutable cache, since Vite puts a hash in those file names.
  - Other static files are cached for one hour.
  - Every path that does not start with `/api` gets `index.html` with `Cache-Control: no-cache`, so React Router can handle client routes like `/qa/123` on reload.
  - `loadWebApp()` computes the SHA-256 of the inline theme script in `index.html` and adds it to helmet's CSP `script-src`. No other inline script can run.
- Because the API and the page share one origin, the session cookie is first-party and `SameSite=Lax` works without CORS tricks.
- In development the client runs on Vite (port 5173) and `client/vite.config.ts` proxies `/api` to port 4000, so the cookie is also first-party there.

---

## 3. The life of one request: rating a file helpful

Scenario: Ahmed opens a file that Yasmine uploaded, downloads it, and clicks "This helped me".

**1. The button (client).** In `client/src/pages/ResourceDetail.tsx` the button is disabled until `r.iDownloaded` is true, and hidden on your own file (`r.mine`). This is for the user only; the server checks it again. Clicking runs the `rate` mutation (`useMutation`), which calls `api.resources.rate(id)`.

**2. The typed client.** `api.resources.rate` in `client/src/api/client.ts` calls `http('/api/resources/<id>/rate', { method: 'POST' })`. It is a POST with no body.

**3. The fetch.** `http()` in `client/src/api/http.ts` sends it with `credentials: 'include'`, so the browser adds the `smuhub_session` cookie. JavaScript cannot read that cookie (httpOnly), but the browser still sends it.

**4. Global middleware.** In `server/src/app.ts`, in order: `helmet`, `cors`, `express.json({ limit: '10kb' })`, `cookieParser`, then the cross-site check. This POST has no body and no Content-Type. The `SameSite=Lax` cookie already blocks other websites, but it would not block a sibling site on the same parent domain. So the check refuses any non-GET request whose `Origin` is not `CLIENT_URL` or the app's own host, or whose `Sec-Fetch-Site` is `cross-site` or `same-site`. A normal click from SMUhub passes.

**5. Authentication.** `app.use('/api/resources', requireAuth, resourcesRouter())`. `requireAuth` in `server/src/middleware/requireAuth.ts`:
- calls `readSession()` (`server/src/lib/session.ts`), which runs `jwt.verify` with HS256 only;
- loads the user with `User.findById`;
- refuses (401, and clears the cookie) if the user is gone, the email domain is no longer allowed, the token's `tv` differs from `user.tokenVersion`, or `emailVerified === false`;
- otherwise sets `req.user`.

**6. The route.** `router.post('/:id/rate')` in `server/src/routes/resources.ts`:
1. `findResource(id)`: 404 if the id is malformed or unknown.
2. Your own file: 403 `self_vote`.
3. `Download.exists({ resource, user })`: no download, 403 `download_first`.
4. `Rating.create(...)`: the unique index `{ resource, user }` makes a second rating fail with 11000, which becomes 409 `already_voted`. Ratings are final.
5. `Resource.findOneAndUpdate(..., { $inc: { helpful: 1 } })`: if the file was deleted meanwhile, 404.
6. `pairCapSpent(uploader, me)` (`server/src/lib/xp.ts`) is read before paying, to know whether this rater has already used their 3 weekly paying interactions with this uploader.

**7. Paying XP.** `award({ user: uploader, actor: me, kind: 'resource_helpful', points: 5, refKey: 'helpful:<me>:<id>', onlyIf: exists })`. Inside `server/src/lib/xp.ts`:
1. `award()` runs `awardNow()` inside `serialize('xp:<uploader>')` (`server/src/lib/serial.ts`). All awards for one student run one after another, so parallel requests cannot all pass a cap check before any of them writes.
2. Points must be positive; self-awards return 0.
3. `Ledger.exists({ refKey })`: an event that was already paid pays 0.
4. Pair cap: count of positive rows from this actor to this user in the last 7 days. At 3 or more, pay 0.
5. Daily cap: sum of the user's positive rows in the last 24 hours. The award is clamped to what is left of 120.
6. `onlyIf()`: checks the file still exists. A delete runs `compensate()` in the same queue, so a removal either happens before this check (nothing paid) or after the payment (taken back).
7. `Ledger.create(...)`: `refKey` is unique, so even a race that slipped past step 3 fails with 11000 and pays 0.

**8. Notification.** `notify(uploader, { kind: 'resource_helpful', ... })` from `server/src/lib/notify.ts` writes one row. It never throws: a failed notification is logged and the rating still succeeds.

**9. Verification.** If this rating paid XP, or was blocked only by the daily cap (not the pair cap):
1. The rating is marked `paid: true`.
2. The route counts `Rating` rows with `paid: true` for this file.
3. At 3 or more, `Resource.updateOne({ _id, verified: false }, { verified: true })` flips the flag. This conditional update succeeds for exactly one request.
4. That request alone awards 30 XP from `actor: 'system'` with `refKey 'verify:<id>'`. A system award skips the self and pair checks but still respects the daily cap. It then sends a "verified" notification.

**10. Response.** `oneJson()` / `resourcesJson()` builds the client shape. It carries `iVoted`, `iDownloaded`, `mine` and the uploader's public profile, and never the hash, the GridFS id or any email.

**11. Back in the browser.** The `rate` mutation's `onSuccess` shows a toast and calls `refresh()`, which runs `invalidateQueries` on `['resource', id]` and `['resources']`, so the counts update.

**12. The uploader's side.** Yasmine's `AuthContext` polls `GET /api/me` every 20 seconds and again when the tab regains focus. When `me.xp` goes up, it shows "+5 XP" and invalidates the leaderboard. Her bell polls `GET /api/notifications` every 15 seconds.

---

## 4. Folder and file map

### server/src

| File | What it does |
| --- | --- |
| `index.ts` | Entry point: `loadConfig()`, `connectDb()`, `createApp()`, `listen`. Exits with a readable message on bad config or no database. |
| `app.ts` | `createApp(config)`: global middleware, the cross-site check, mounts every router with `requireAuth`, serves the built client in production (`loadWebApp()`), 404 and error handlers. Built without listening, so tests use it with supertest. |
| `db.ts` | `connectDb()`, `disconnectDb()`, and `explainConnectionError()`, which turns driver errors into a fix hint without printing the password. |
| `config/env.ts` | Zod schema for every environment variable, `loadConfig()` returns a typed `Config`. Refuses a `JWT_SECRET` under 32 characters, a placeholder Atlas URI, or `SMTP_URL` without `MAIL_FROM`. |
| `middleware/requireAuth.ts` | Session guard: valid JWT, user exists, domain still allowed, token version matches, email verified. Sets `req.user`. |
| `middleware/blockAlumni.ts` | `blockAlumni` (403 on every request) and `blockAlumniWrites` (403 on anything but GET/HEAD) for alumni. |
| `lib/session.ts` | `startSession()` signs the JWT and sets the cookie, `endSession()` clears it, `readSession()` verifies it. Cookie options in `baseCookie()`. |
| `lib/password.ts` | bcrypt with 12 rounds, `checkPasswordPolicy()` (10 to 128 characters, not only digits), `burnPasswordCheck()` against a dummy hash for unknown emails. |
| `lib/codes.ts` | 6-digit codes: `issueCode()` (one per minute, HMAC stored), `checkCode()` (atomic attempt claim, 5 per code, 15 failures per day), `generateCode()`. |
| `lib/mailer.ts` | `createMailer()`: test mode writes to an in-memory `outbox`, `SMTP_URL` sends with nodemailer, development prints the code in the console, production without SMTP is "unavailable" (503). |
| `lib/email.ts` | `normalizeEmail()`, `isEmail()`, `isAllowedDomain()` (exact domain match only). |
| `lib/errors.ts` | `HttpError`, `notFound`, `errorHandler` (one error shape, no stack traces to clients). |
| `lib/serial.ts` | `serialize(key, fn)`: a per-key promise queue so "count then insert" cannot race inside one process. |
| `lib/xp.ts` | `XP_RULES`, `award()`, `compensate()`, `pairCapSpent()`, `standings()`, `xpOf()`, `rankOf()`. The only place points are written. |
| `lib/files.ts` | `FILE_RULES`, `sniff()` (magic bytes), `zipEntries()` (reads a ZIP central directory for Office files), `checkFile()`, `sha256()`, `safeFileName()`, GridFS `filesBucket()`, `saveFile()`, `deleteFile()`. |
| `lib/notify.ts` | `notify()`, `notifyMany()`, `notifyAnnouncement()`. Never about your own action, never throws, anonymous actor stored as null, fan-out capped at 500. |
| `lib/people.ts` | `loadPeople()` loads public profiles by id. `personOr()` gives "Former student" for deleted accounts. |
| `lib/threads.ts` | Shared by Q&A and Voice: `LIMITS` (5 threads per hour, 8 replies per 10 minutes), `threadJson()` and `replyJson()` (author null when anonymous), `findThread()` and `findReply()` (kind-checked lookups), `escapeRegex()`. |
| `lib/courses.ts` | The fixed course catalogue and `isCourseCode()`. |
| `models/User.ts` | User schema, `toPublicUser()` (own account, has email), `toClientUser()` (what others see, never email), `toJSON` safety net that deletes `passwordHash`. |
| `models/VerificationCode.ts` | `VerificationCode` and `CodeBudget` schemas, both with TTL indexes. |
| `models/Ledger.ts` | XP ledger schema. Mongoose pre-hooks throw on every update or delete. |
| `models/Resource.ts` | `Resource`, `Download`, `Rating` schemas. |
| `models/UploadLog.ts` | One row per saved upload, kept 2 days, so deleting a file does not give an upload back. |
| `models/Thread.ts` | Questions and Voice posts in one collection, told apart by `kind`. |
| `models/Reply.ts` | Answers and Voice replies. |
| `models/Event.ts` | Calendar entries with `goers` and a mirrored `going` count. |
| `models/Announcement.ts` | Short notices, optional course, `pinned`, `expiresAt`. |
| `models/Rental.ts` | `RentalItem` (private `contact`) and `RentalRequest` (partial unique index). |
| `models/Notification.ts` | In-app notifications, TTL 60 days. |
| `routes/auth.ts` | Login, logout, me, register, verify, resend, forgot, reset, and all the rate limiters. |
| `routes/resources.ts` | Library: list, get, upload (`uploadSlot`, `quota`, `parseUpload`), download, rate, edit (PATCH), delete. |
| `routes/questions.ts` | Q&A: list, ask, get, vote, answer, vote answer, accept. |
| `routes/voice.ts` | Campus Voice: list, post, get, vote, reply, vote reply. |
| `routes/events.ts` | List upcoming, create (5 upcoming per student), toggle going. |
| `routes/announcements.ts` | Feed (pinned first, expired hidden), post (3 per day, pin for admin or alumni), delete (author or admin). |
| `routes/rentals.ts` | List items, list an item (10 max), incoming requests, request (10 per hour), respond, mark returned. |
| `routes/me.ts` | `GET /api/me` (`meJson()` with XP, weekly XP, rank, uploads, courses), `PATCH /api/me`, `GET /api/me/xp`. |
| `routes/users.ts` | Public profile: no email, no anonymous content. |
| `routes/leaderboard.ts` | Top 50 by XP for the week or all time, ties share a rank. |
| `routes/courses.ts` | Catalogue with counts, one aggregate per collection (`countAll()`). |
| `routes/notifications.ts` | List newest 30 with unread count, mark read, dismiss. Every query is scoped to `req.user`. |
| `scripts/seed.ts` | `npm run seed`: two test students and demo content. XP is paid through `award()`, so re-running never pays twice. |
| `scripts/sampleFiles.ts` | `makePdf()` and `makePng()`: small valid files built in code, used by the seed and the tests. |

### client/src

| File | What it does |
| --- | --- |
| `main.tsx` | Creates the `QueryClient` (15 s stale time, no retry, no refetch on focus by default) and nests the providers. |
| `App.tsx` | Routing and the auth gate: skeleton while loading, retry screen if the profile fails, signed-out routes, or the `Shell` with lazy pages. `ToLogin`, `FromLogin` (safe redirect back), `StudentsOnly` (alumni guard). |
| `index.css` | Design tokens (colors, type, radius, shadows) for light and dark, Tailwind v4 `@theme`, focus ring, reduced-motion rules. |
| `env.d.ts` | Types for `VITE_API_URL` and `VITE_ALLOWED_EMAIL_DOMAINS`. |
| `api/http.ts` | `http()` fetch wrapper: cookies included, JSON or FormData, turns error bodies into `HttpError`, fires `smuhub:signed-out` on a 401 outside `/api/auth/`. |
| `api/auth.ts` | `authApi` (login, logout, me, register, verify, resend, forgot, reset), `checkSmuEmail()`, `checkNewPassword()`, the in-memory pending password. |
| `api/client.ts` | `api.*`: one typed method per endpoint. Some light checks only to show a message sooner. |
| `api/types.ts` | Shared TypeScript types (`Me`, `Resource`, `Thread`, `RentalItem`, `AppNotification`...). |
| `api/rules.ts` | Copy of the XP and upload numbers for display. The server owns the real values. |
| `api/courses.ts` | Copy of the course catalogue for instant checks. |
| `auth/AuthContext.tsx` | Session state from `['auth']` and `['me']` queries, `login`, `adopt`, `logout`, `switchUser()`, XP toast, listens for `smuhub:signed-out`. |
| `components/Shell.tsx` | Layout: sidebar (nav, level card, sign out), top bar (search, theme, bell, New menu), mobile drawer, skip link, focus on route change. `NewMenu` keyboard menu. |
| `components/Palette.tsx` | Search palette (Cmd or Ctrl + K): pages, files and threads, arrow keys and Enter. |
| `components/Notifications.tsx` | Bell with unread badge, panel, optimistic mark-read and dismiss. |
| `components/Announcements.tsx` | `AnnouncementFeed` and `AnnouncementForm` (pin checkbox for admin and alumni only). |
| `components/CourseFollow.tsx` | `FollowButton`: adds or removes a course in `me.courses` via `PATCH /api/me`, max 12. |
| `components/Cards.tsx` | `ResourceCard`, `ThreadCard`, `FileBadge`. |
| `components/Banner.tsx` | Page header with section label, title, stats and actions. |
| `components/Calendar.tsx` | Month grid with event dots, day buttons with `aria-pressed` and labels. |
| `components/AuthLayout.tsx` | Layout of the sign-in screens, `PasswordInput`, `CodeInput`, `useCooldown()` (60 s resend timer). |
| `components/Flow.tsx` | Decorative wave lines (SVG). |
| `components/ui.tsx` | `ToastProvider`/`useToast`, `Avatar`, `AlumniBadge`, `Empty`, `Skeleton`, `Spinner`, `ErrorBox`, `VoteButton`, `Field`, `Segmented`, `CountUp`. |
| `lib/utils.ts` | Formatting (`timeAgo`, `formatSize`, `daysUntil`, `academicYear`), labels, `ALUMNI_BLOCKED` and `blockedFor()`, `levelOf()`. |
| `pages/Login.tsx` | Sign-in form. Sends unverified accounts to `/verify`. Refocuses the password after a failure. |
| `pages/Signup.tsx` | Sign-up form, client checks, then `/verify`. |
| `pages/Verify.tsx` | 6-digit code entry (auto-submits at 6 digits), resend with cooldown, asks for the password again after a refresh. |
| `pages/Forgot.tsx` | Request a reset code, then code plus new password. |
| `pages/Home.tsx` | Dashboard: level, recent files, questions, top Voice posts, upcoming events, news, weekly board. |
| `pages/Resources.tsx` | Library list with search, course, type, semester filters and sort (state in the URL). |
| `pages/ResourceDetail.tsx` | One file: download, rate, edit details (`EditDetails`), delete, more from the course. |
| `pages/Upload.tsx` | Drag and drop or keyboard file picker, client checks on type and size, metadata form. |
| `pages/Threads.tsx` | List of questions or Voice posts with filters. |
| `pages/ThreadDetail.tsx` | One thread: vote, reply (anonymous toggle on Voice), accept (asker only, not own answer), read-only for alumni on Voice. |
| `pages/Compose.tsx` | New question or Voice post, anonymous switch (`role="switch"`). |
| `pages/Events.tsx` | Calendar, event list grouped ("Next 7 days", "Later", "Already started"), add event, going toggle, announcements. |
| `pages/Rentals.tsx` | Items, request form, incoming requests, accept or decline, mark returned, contact shown after acceptance. |
| `pages/Leaderboard.tsx` | Week or all-time board, podium, empty state. |
| `pages/Profile.tsx` | Public profile: files, named threads, accepted answers. |
| `pages/Settings.tsx` | Edit major, year, bio; theme (light, dark, system); XP history. |
| `pages/Courses.tsx`, `pages/Course.tsx` | Catalogue with follow buttons; one course with its questions, files and events. |

---

## 5. Data model

All schemas are in `server/src/models/`. MongoDB creates the collections, and Mongoose builds the indexes when the models load.

| Model (collection) | Key fields | Indexes | Why |
| --- | --- | --- | --- |
| `User` (users) | `email`, `passwordHash` (`select: false`), `firstName`, `lastName`, `major`, `year` 1 to 6, `bio`, `courses` (max 12, must be known codes), `role` student/alumni/admin, `emailVerified` (no default), `tokenVersion` | `email` unique | One account per address. `select: false` keeps the hash out of every query unless asked for with `.select('+passwordHash')`. `emailVerified` has no default so older accounts count as verified. |
| `VerificationCode` (verificationcodes) | `email`, `purpose` signup/reset, `codeHash`, `expiresAt`, `attempts`, `sentAt` | `{email, purpose}` unique; TTL on `expiresAt` (0 s) | One active code per email and purpose. The unique index also makes the one-mail-per-minute throttle hold under parallel requests. The TTL sweep runs about once a minute, so the code also checks `expiresAt` itself. |
| `CodeBudget` (codebudgets) | `email`, `purpose`, `failures`, `since` | `{email, purpose}` unique; TTL 24 h on `since` | Wrong guesses across all codes in one day (max 15). |
| `Ledger` (ledgers) | `user`, `actor` (null = system), `kind`, `points` (can be negative), `refKey`, `label`, `createdAt` | `refKey` unique; `user`; `createdAt`; `{user, createdAt}`; `{actor, user, createdAt}` | `refKey` unique means one event pays once. The compound indexes serve the daily-cap sum and the pair-cap count. |
| `Resource` (resources) | `title`, `description`, `courseCode`, `kind`, `semester`, `academicYear`, `fileName`, `ext` (detected), `size`, `sha256`, `fileId` (GridFS), `uploader`, `downloads`, `helpful`, `verified` | `sha256` unique; `courseCode`; `{uploader, createdAt}`; `{createdAt}` | No duplicate files anywhere. Fast course filter, profile list and newest-first list. |
| `Download` (downloads) | `resource`, `user` | `{resource, user}` unique; `user` | One download record per student and file. Rating requires one. |
| `Rating` (ratings) | `resource`, `user`, `paid` | `{resource, user}` unique; `user` | One final rating per student and file. `paid` decides if it counts toward verification. |
| `UploadLog` (uploadlogs) | `user`, `createdAt` | `{user, createdAt}`; TTL 2 days on `createdAt` | Daily upload limit that a delete cannot undo. |
| GridFS bucket `resources` (resources.files, resources.chunks) | file bytes in chunks, `metadata.uploader`, `metadata.sha256` | GridFS default | Files live in the same database as their metadata, with no extra storage service. |
| `Thread` (threads) | `kind` question/voice, `title`, `body`, `courseCode` (questions), `category` (voice, required), `author`, `anonymous`, `voters`, `votes`, `replyCount`, `solved` | `kind`; `courseCode`; `author` | One collection for both kinds. `votes` mirrors `voters.length` so lists can sort on it. |
| `Reply` (replies) | `thread`, `body`, `author`, `anonymous`, `voters`, `votes`, `accepted` | `thread`; `author` | Load a thread's replies, count a student's recent replies. |
| `Event` (events) | `title`, `kind` event/deadline/club, `startsAt`, `location`, `courseCode`, `description`, `author`, `goers`, `going` | `startsAt`; `author` | Upcoming list sorted by date, per-author limit. |
| `Announcement` (announcements) | `title`, `body`, `courseCode`, `author`, `pinned`, `expiresAt` | `author`; `{pinned: -1, createdAt: -1}` | The feed sorts pinned first, then newest. |
| `RentalItem` (rentalitems) | `title`, `category`, `pricePerDay` 0 to 200, `deposit` 0 to 2000, `condition`, `description`, `owner`, `contact` (`select: false`), `available` | `owner` | The contact is never loaded unless asked for with `.select('+contact')`. |
| `RentalRequest` (rentalrequests) | `item`, `owner` (copied from the item), `renter`, `from`, `to`, `note`, `status` pending/accepted/declined/returned | `item`; `owner`; `renter`; partial unique `{item, renter}` where status is pending or accepted | One open request per student and item, even with parallel clicks. Declined or returned requests do not block a new one. |
| `Notification` (notifications) | `user` (recipient), `kind`, `title`, `body`, `link`, `actor` (null for anonymous and system), `readAt` | `{user, createdAt}`; TTL 60 days on `createdAt` | The list and the unread count are both "this user's rows". Old rows delete themselves. |

TTL indexes in one place: codes at `expiresAt`, code budget 24 h, upload log 2 days, notifications 60 days.

Fields with `select: false`: `User.passwordHash` and `RentalItem.contact`.

---

## 6. Security design

### Passwords

- bcrypt with 12 rounds: `hashPassword()` and `verifyPassword()` in `server/src/lib/password.ts`.
- Policy: 10 to 128 characters, not only digits (`checkPasswordPolicy()`). The client mirrors it in `checkNewPassword()` (`client/src/api/auth.ts`) for quick feedback.
- No account enumeration:
  - Login answers "Wrong email or password." (401) for both an unknown email and a wrong password (`routes/auth.ts`, `/login`).
  - For an unknown email, `burnPasswordCheck()` still runs a bcrypt compare, so both cases take the same time.
  - `email_not_verified` is only returned after the password matched.
  - `/register`, `/resend` and `/forgot` always answer 202, and `/register` hashes the password on every path.
- The hash never leaves the server: `select: false`, `toPublicUser()` does not include it, and `toJSON` deletes it as a safety net (`models/User.ts`).

### Session: JWT in an httpOnly cookie, with a token version

- `startSession()` in `server/src/lib/session.ts` signs `{ tv: tokenVersion }` with `sub = userId`, HS256, `JWT_SECRET`, and expiry `SESSION_DAYS` (default 7, max 30).
- Cookie `smuhub_session` options are in `baseCookie()`:
  - `httpOnly`, so page scripts cannot read it;
  - `sameSite: 'lax'`;
  - `secure` in production;
  - `path: '/'`.
- `readSession()` accepts only HS256 and returns null for missing, forged or expired tokens.
- `requireAuth` reloads the user on every request. A deleted user, a removed domain, a changed `tokenVersion` or an unverified email all give a 401 and clear the cookie.
- Password reset (`/reset` in `routes/auth.ts`) runs `$inc: { tokenVersion: 1 }`, so every older token stops working at once.
- Logout (`/logout`) only clears the cookie on that browser (section 11).

### Verification codes

All in `server/src/lib/codes.ts` and `server/src/models/VerificationCode.ts`.

- **Generated** with `crypto.randomInt` (`generateCode()`), 6 digits, valid 15 minutes (`CODE_TTL_MS`).
- **Stored** only as an HMAC-SHA256 keyed with `JWT_SECRET` over `purpose:email:code` (`hashCode()`). A database leak does not reveal codes, and a sign-up code cannot be used for a reset.
- **Compared** with `timingSafeEqual`.
- **One mail per minute**: `issueCode()` only replaces a code older than 60 seconds or expired. Otherwise the upsert collides with the unique index and nothing is sent.
- **5 attempts, claimed atomically**: `checkCode()` first runs `findOneAndUpdate({ ..., attempts: { $lt: 5 } }, { $inc: { attempts: 1 } })` and only then compares. Each parallel guess takes its own slot, so at most 5 comparisons can ever happen per code. After 5, even the right code gets `locked` (429) until a new one is sent.
- **Single use**: the matching code is removed with `findOneAndDelete`, so two correct parallel requests cannot both succeed.
- **Daily budget**: `CodeBudget` counts wrong guesses per email and purpose. At 15 in 24 hours (`MAX_DAILY_FAILURES`), every check answers `blocked` and `issueCode()` sends nothing until the window ends. Without it, someone could ask for a new code every minute and keep guessing all day.
- **Verify needs the password too**: `/verify` checks the password currently on the pending account. Re-registering an unconfirmed email replaces its password. Without this check, a stranger could re-register and then wait for the real owner to type the mailed code, ending up with an account that has the stranger's password.
- **Plus addresses refused**: `smuEmail()` refuses `name+tag@` addresses, so one inbox cannot open many accounts to vote for itself.

### Rate limits

| Limit | Where | Value |
| --- | --- | --- |
| Failed logins per IP + email | `routes/auth.ts` `loginPerAccount` | `LOGIN_RATE_LIMIT` (default 10) per 15 min, failures only |
| Failed logins per IP | `routes/auth.ts` `loginPerIp` | 10 times that (default 100) per 15 min, failures only |
| register, resend, forgot | `mailLimiter` | `AUTH_RATE_LIMIT` (default 50) per IP per 15 min, every request |
| verify, reset | `codeLimiter` | same number, failures only, separate counter |
| Questions + Voice posts | `lib/threads.ts` `LIMITS`, inside `serialize('post:<user>')` | 5 per hour, shared budget |
| Answers + Voice replies | same | 8 per 10 minutes |
| Uploads | `routes/resources.ts` `quota` and the check inside `serialize('upload:<user>')`, counted in `UploadLog` | 5 per 24 h |
| Uploads in flight | `uploadSlot` | 1 per student, 6 in total (`UPLOAD_SLOTS.global`), checked before the body is read |
| Upcoming events | `routes/events.ts` | 5 per student (counted from one day ago) |
| Announcements | `routes/announcements.ts` | 3 per 24 h |
| Rental listings | `routes/rentals.ts` `LIMITS` | 10 per student |
| Rental requests | `routes/rentals.ts` `LIMITS.requestsPerHour` | 10 per hour per renter |

The login key is IP plus email, so one student typing a wrong password on the campus network does not lock out everyone behind the same IP.

### File upload checks

All in `server/src/routes/resources.ts` (`POST /`) and `server/src/lib/files.ts`.

1. `uploadSlot`: one upload in flight per student (429 `upload_in_progress`) and 6 in total (503 `busy`), checked before multer reads the body. Bodies are held in memory, so this caps RAM use.
2. `quota`: refuses before reading the body if the student is already at 5 today.
3. `parseUpload`: multer memory storage with limits `fileSize` 25 MB, 1 file, 10 fields, 8 KB per field, 12 parts.
4. The metadata goes through the zod schema `meta`: title 6 to 120, description up to 600, known course, kind, semester, year like `2025/26`.
5. `checkFile()`:
   - size 10 KB to 25 MB;
   - extension in the allow list (pdf, docx, pptx, xlsx, png, jpg);
   - `sniff()` must detect the same type from the bytes: `%PDF-`, the PNG signature, `FF D8 FF` for JPEG.
   - Office files must be ZIPs whose central directory (`zipEntries()`) has `[Content_Types].xml` and the right folder (`word/`, `ppt/`, `xl/`). A file with `vbaProject.bin` (macros) is refused.
   - The browser's MIME type is never trusted. HTML, SVG and ZIP are never accepted.
6. `sha256()` of the bytes, computed on the server. Inside `serialize('upload:<user>')`, the daily count is checked again and `Resource.exists({ sha256 })` refuses duplicates with 409. The unique index on `sha256` catches two students uploading the same bytes at the same moment, and the orphan GridFS file is then deleted.
7. `safeFileName()` strips folders, control and bidi characters (which can disguise an extension) and characters Windows refuses, caps the length, and always ends with the detected extension.

Download (`GET /:id/file`):

- served through `requireAuth` on the same origin;
- headers: `Content-Disposition: attachment`, `Content-Type` from the detected type, `X-Content-Type-Options: nosniff`, `Content-Security-Policy: default-src 'none'; sandbox`, `Cache-Control: private, no-store`;
- a download is counted only when `Sec-Fetch-Site` is absent, `same-origin` or `none`. A link followed from another site still gets the file but does not count, and does not unlock rating.

### Anonymity of Campus Voice

- Only Voice posts and Voice replies can be anonymous. The Q&A reply schema has no `anonymous` field (`routes/questions.ts`, `newReply`).
- `threadJson()` and `replyJson()` (`server/src/lib/threads.ts`) send `author: null` when `anonymous` is true, to everyone including the author. The author only gets `mine: true`.
- `routes/voice.ts` loads profiles only for non-anonymous posts and replies (`loadPeople(... filter(!anonymous))`), so the name is never even loaded.
- Upvotes on an anonymous post pay no XP (`if (!thread.anonymous) await award(...)`). A visible XP jump right after an upvote would point at the author. Voice reply upvotes pay nothing at all.
- Notifications: an anonymous reply produces "Someone replied to your post". `notify()` stores `actor: null`, and the notifications API never sends `actor` for any row.
- Profiles (`routes/users.ts`) list only threads and accepted answers with `anonymous: { $ne: true }`.
- The real author stays in the database (`Thread.author`, `Reply.author`) for moderation. That is stated to the student in the anonymous switch on `Compose.tsx`.
- Tests: `voice.test.ts`, "hides the author of an anonymous post and reply everywhere...", "pays no XP for an anonymous post..."; `notifications.test.ts`, "never stores or reveals the author of an anonymous reply".

### Email privacy

- Other students see `toClientUser()` (`models/User.ts`): `{ id, name, major, year, alumni? }`. No email, and no part of it, because with three allowed domains the part before the @ is the whole address.
- Only your own `GET /api/auth/me` and the login, verify and reset responses carry your email (`toPublicUser()`).
- `alumni` is sent as a boolean; the raw role is only in your own `/api/me`.
- Tests: `privacy.test.ts`, plus "never exposes emails" checks in almost every test file.

### Rental contact

`contact` has `select: false`. `itemsJson()` in `routes/rentals.ts` loads contacts only for items where the caller's own latest request is accepted, and `requestJson()` only fills `contact` when the status is accepted. Notifications never include it.

### Alumni restrictions (both sides)

- Server, the real rule:
  - `app.ts` mounts `blockAlumni` on `/api/rentals` (403 for every request);
  - and `blockAlumniWrites` on `/api/voice` (403 for anything but GET and HEAD).
  - Both are in `server/src/middleware/blockAlumni.ts`.
  - The role cannot be set through `PATCH /api/me`, because the zod schema `updateMe` has no `role` field.
- Client, for a clear interface:
  - `ALUMNI_BLOCKED = ['/rentals', '/voice/new']` and `blockedFor()` in `client/src/lib/utils.ts`;
  - those entries are hidden from the sidebar, the New menu and the palette;
  - `StudentsOnly` in `App.tsx` shows an explanation on a direct visit;
  - `ThreadDetail.tsx` hides the reply form and disables votes on Voice (`readOnly`).
- Test: `alumni.test.ts`.

### Authorization checks (owner or admin)

| Action | Rule | Where |
| --- | --- | --- |
| Edit file details | uploader or admin | `routes/resources.ts` `PATCH /:id` |
| Delete file | uploader or admin | `routes/resources.ts` `DELETE /:id` |
| Delete announcement | author or admin | `routes/announcements.ts` `DELETE /:id` |
| Pin announcement | admin or alumni | `routes/announcements.ts` `POST /` |
| Accept an answer | the asker only, not their own answer, once | `routes/questions.ts` `/replies/:replyId/accept` |
| Respond to a rental request | the item owner only, pending only | `routes/rentals.ts` `/requests/:id/respond` |
| Mark returned | the item owner only | `routes/rentals.ts` `/:id/returned` |
| Read or delete a notification | your own only (query includes `user: me`) | `routes/notifications.ts` |
| Vote | never your own, once | `questions.ts`, `voice.ts` `/vote` routes |
| Rate | never your own, only after downloading, once | `resources.ts` `/:id/rate` |

### Other protections

- **Cross-site requests (CSRF)**: the check in `app.ts` described in section 3, step 4, on top of `SameSite=Lax`. Test: `web.test.ts`, "refuses state-changing requests from other sites".
- **Input validation**: every body is parsed with zod. Ids are checked with `isValidObjectId` before queries. Search terms go through `escapeRegex()` and are cut to 100 characters, so a user cannot inject a regex or a Mongo operator.
- **XSS**:
  - React escapes all text, and `client/src` has no `dangerouslySetInnerHTML`;
  - user text is shown as plain text with `whitespace-pre-line`;
  - in production, helmet's CSP allows only the hashed theme script and same-origin scripts.
- **Open redirect**: `FromLogin` in `App.tsx` only follows `from` paths that start with `/` and not `//`.
- **Configuration**: `loadConfig()` refuses to start with a short secret or missing values.

---

## 7. XP and anti-gaming rules

Constants are in `XP_RULES` in `server/src/lib/xp.ts`. The client copy in `client/src/api/rules.ts` is for display only.

| Event | Points | Paid by | refKey (unique) | Route |
| --- | --- | --- | --- | --- |
| Your file rated helpful | +5 | the rater | `helpful:<rater>:<resource>` | `resources.ts` `/:id/rate` |
| Your file verified (3rd paying rating) | +30 | system | `verify:<resource>` | `resources.ts` `/:id/rate` |
| Your answer accepted | +15 | the asker | `accept:<question>` | `questions.ts` `/replies/:replyId/accept` |
| Your answer upvoted | +2 | the voter | `rv:<voter>:<reply>` | `questions.ts` `/replies/:replyId/vote` |
| Your question upvoted | +1 | the voter | `tv:<voter>:<thread>` | `questions.ts` `/:id/vote` |
| Your named Voice post upvoted | +1 | the voter | `tv:<voter>:<thread>` | `voice.ts` `/:id/vote` |
| Your file removed | minus everything it earned | system | `remove:<resource>` | `resources.ts` `DELETE /:id` via `compensate()` |

Pays nothing:

- posting a question, answer, Voice post or reply;
- uploading a file;
- events, announcements, rentals;
- upvotes on anonymous Voice posts;
- upvotes on Voice replies.

Rules, all enforced in `awardNow()`:

1. **Points come from other people.** `actor.equals(user)` returns 0, so no self-awards. Self-votes and self-ratings are also refused earlier in the routes with 403.
2. **One event pays once**: `Ledger.exists({ refKey })` plus the unique index on `refKey`.
3. **Pair cap**: at most **3** paying interactions from one actor to one student in **7 days**. Two friends cannot farm each other.
4. **Daily cap**: at most **120** XP per student in a rolling **24 hours**. The last award is clamped.
5. **Votes are final**: the `$ne: me` conditional `$push` means a vote cannot be changed or repeated (409).
6. **Rating needs a download**, which needs a session and a same-site request.
7. **Verification counts only paying ratings** (`Rating.paid`). A rater whose pair cap is spent still adds to `helpful` but cannot help verify, so a few friends cannot verify file after file for the 30-point bonus. A rating blocked only by the uploader's daily cap still counts.
8. **Append-only ledger**: `models/Ledger.ts` registers pre-hooks that throw on every update, delete, replace and bulkWrite, and on saving an existing document. Corrections are new negative rows (`compensate()`).
9. **Removal takes points back**: `compensate()` sums every positive row whose refKey matches `^(helpful:<id>|verify):<resourceId>$` and writes one negative row. It runs in the same per-user queue as `award()`, together with the `onlyIf` exists check, so a rating racing a delete cannot keep its XP (test: "takes back a rating whose award lands after the removal").
10. **Uploads cannot be recycled**: the 5-per-day limit counts `UploadLog` rows, which a delete never touches.
11. **Duplicates earn nothing**: the same bytes (SHA-256) can only be uploaded once by anyone.
12. **Race safety**: all awards for one student run one after another through `serialize('xp:<user>')`.

How totals are computed:

- `xpOf()` sums the ledger rows.
- `standings()` groups by user for the leaderboard: all time, or the last 7 days for "week".
- `rankOf()` is all-time: 1 + the number of students with strictly more XP. The board gives tied students the same rank, the same way.
- The client turns XP into a level with `levelOf()` (`client/src/lib/utils.ts`): level n starts at 20 x n squared XP. This is display only.

---

## 8. Frontend architecture

### Routing and the auth gate

- `client/src/main.tsx` wraps the app in this order: `QueryClientProvider` > `ToastProvider` > `AuthProvider` > `BrowserRouter` > `App`.
- `AuthProvider` (`client/src/auth/AuthContext.tsx`) runs two queries:
  - `['auth']` calls `authApi.me` (`GET /api/auth/me`). A 401 becomes `null`. Stale after 5 minutes and re-checked on window focus.
  - `['me']` calls `api.me.get` (`GET /api/me`), only when signed in. It is polled every 20 seconds and on focus, so XP earned from others shows up.
- `App.tsx`:
  - while either query is pending, shows a skeleton, so the login page never flashes for a signed-in student;
  - if the session is valid but `/api/me` failed, shows a "Could not load your profile" retry screen;
  - if signed out, only `/login`, `/signup`, `/verify`, `/forgot` exist, and any other path goes to `ToLogin`, which remembers where you were going;
  - if signed in, shows the `Shell` with all pages. `/login` goes to `FromLogin`, which sends you back to a safe `from` path.
- Pages other than the four auth screens are loaded with `lazy()` and `Suspense`, so each page is its own JavaScript chunk.
- `StudentsOnly` wraps `/rentals` and `/voice/new` for alumni.

### Data fetching and cache invalidation (TanStack Query)

- Every server read is a `useQuery` with a key, for example `['resource', id]`, `['resources', filters]`, `['threads', kind, ...]`, `['events']`, `['rentals']`, `['incoming']`, `['notifications']`, `['leaderboard', period]`, `['me']`.
- Defaults in `main.tsx`: `staleTime: 15_000`, `retry: false`, `refetchOnWindowFocus: false`. Only auth, profile and notifications opt back into focus refetches.
- Every write is a `useMutation`. On success it invalidates the keys it affects:
  - `Upload.tsx` invalidates `['resources']` and `['me']`;
  - `Compose.tsx` invalidates `['threads']` and `['courses']`;
  - `ThreadDetail.tsx` `refresh()` invalidates `['thread', id]` and `['threads']`;
  - `Rentals.tsx` invalidates `['rentals']` and `['incoming']`;
  - `Events.tsx` invalidates `['events']`.
- Invalidating a prefix such as `['resources']` refreshes every list that starts with it, whatever the filters.
- Direct cache writes where the server already answered: `Settings.tsx` and `CourseFollow.tsx` put the new `Me` into `['me']` with `setQueryData`. After a download, `ResourceDetail.tsx` sets `iDownloaded: true` so the rate button unlocks at once, then refreshes 1.5 s later.
- Optimistic updates: `Notifications.tsx` changes the dot and the unread badge in `onMutate`, takes the server's count in `onSuccess`, and invalidates on error.
- Changing user:
  - `switchUser()` in `AuthContext.tsx` runs `qc.removeQueries` on every key except `['auth']`, then `setQueryData(['auth'], user)`. A new student on a shared lab PC never sees the previous student's cached data.
  - It runs on login, on `adopt()` (after verify or reset), on logout, and on the `smuhub:signed-out` event that `http.ts` fires on any 401 outside `/api/auth/`.
  - See section 10 for why it is not `qc.clear()`.

### The Shell

`client/src/components/Shell.tsx`:

- **Sidebar**: main nav (filtered by `blockedFor`), Profile and Settings, a level card linking to the leaderboard, and the user row with a sign-out button.
- **Top bar**: section title, search button (opens the palette, also Cmd or Ctrl + K), theme toggle, `NotificationBell`, and `NewMenu`.
- **Below 1024 px**: the sidebar becomes a drawer (`role="dialog"`, `aria-modal`).
- **`<main id="main">`**: keyed by pathname, with `tabIndex={-1}`.

### Accessibility work

- Focus management:
  - **Route change**: after a client-side navigation, the Shell moves focus to `#main`, so keyboard and screen reader users start at the new content.
  - **Skip link**: "Skip to content" is the first focusable element.
  - **Mobile drawer**: focus moves inside, Tab is trapped, Escape closes it, and focus goes back to the menu button.
  - **Palette**: the input is focused when it opens, and focus returns to whatever opened it.
  - **Notification panel**: the panel is focused on open, Escape returns focus to the bell, and tabbing out closes it.
  - **Login**: after a failed sign-in, focus goes back to the password field.
- Keyboard menus:
  - `NewMenu` uses `role="menu"` and `menuitem`, with arrow keys, Escape, Tab to close, and letter shortcuts (U, Q, V, N, E, R).
  - The palette uses arrow keys and Enter.
  - The upload drop zone has `role="button"`, `tabIndex=0`, and opens the file picker with Enter or Space.
- ARIA:
  - `aria-pressed` on filter chips, the theme buttons, `Segmented`, `VoteButton` and calendar days;
  - `role="switch"` with `aria-checked` on the anonymous toggle;
  - `aria-expanded` and `aria-haspopup` on the bell and the New button;
  - `aria-invalid` on fields with errors;
  - `role="alert"` on error messages, `role="status"` with `aria-live="polite"` on toasts;
  - `Field` links its hint with `aria-describedby`;
  - icons are `aria-hidden`, and icon buttons have `aria-label`.
- Motion: `prefers-reduced-motion` turns off smooth scrolling and animations in `index.css`, and `CountUp` jumps straight to the value.
- Focus ring: one rule in `index.css` (`:focus-visible { outline: 2px solid var(--accent) }`).

### Theming and design tokens

- `client/src/index.css` defines every color as a CSS variable on `:root` (light) and `.dark` (dark):
  - surfaces `--shell`, `--bg`, `--surface`, `--subtle`;
  - lines `--border`, `--border-strong`, `--border-input`;
  - text `--text`, `--heading`, `--muted`, `--faint`;
  - accent `--accent` (#007fa4, the SMU blue);
  - states `--success`, `--danger`;
  - shadows.
  The comments give the contrast ratios checked for WCAG AA.
- Tailwind v4's `@theme inline` maps them to utility classes (`bg-surface`, `text-muted`, `border-line`...). It also sets the type scale (12, 14, 16, 20, 28 px), radii and easing curves, and the fonts: IBM Plex Sans for the interface, Newsreader for titles, IBM Plex Mono for codes.
- Dark mode is the `.dark` class on `<html>`:
  - An inline script in `client/index.html` sets it before React loads (from `localStorage['smuhub.theme']` or the system setting), so there is no flash of the wrong theme. In production this is the script allowed by its CSP hash.
  - The Shell toggle and `Settings.tsx` (light, dark, system) update the class and `localStorage`.

---

## 9. Testing

### Server tests

- 218 tests in `server/test/`, written with `node:test` and `supertest`.
- Run from the repo root with `npm test`, which runs `npm --prefix server test`, which runs `tsx --test test/*.test.ts`.
- Needs MongoDB running on `127.0.0.1:27017`.
- Each file connects to its own throwaway database (`smuhub_test_*`, for example `smuhub_test_signup`). `dropTestDb()` in `server/test/db.ts` waits for index builds and then drops it.
- The app is built with `createApp(config)` and driven by supertest, with no real port.
- With `NODE_ENV=test` the mailer writes into the in-memory `outbox` (`server/src/lib/mailer.ts`), so tests read codes from there and nothing is sent.

| File | Tests | What it covers |
| --- | --- | --- |
| `resources.test.ts` | 40 | Upload type checks (magic bytes, mismatches, macros, sizes), duplicates, safe names, daily limit in parallel, uploads in flight, download headers and counting, cross-site downloads, rating rules, verification once in parallel, paid-only verification, removal and XP take-back, editing, ZIP parsing |
| `signup.test.ts` | 24 | Register, verify, resend, forgot, reset, plus addresses, password policy, burning codes after 5, parallel guesses, password needed to verify, 503 without SMTP, rate limits |
| `xp.test.ts` | 23 | `award()` self-award, refKey once in parallel, daily cap window, pair and daily caps in parallel, 7-day pair window, `compensate()`, append-only ledger, Q&A points, `/api/me`, `PATCH /api/me`, leaderboard ranks and ties, public profile |
| `voice.test.ts` | 19 | Posting, shared hourly limit, anonymity everywhere, no XP for anonymous posts, votes once and final, reply limits, question and voice ids not interchangeable |
| `auth.test.ts` | 18 | Login, generic errors, domain check, rate limits per account and per IP, Secure flag in production, forged and expired tokens, deleted user, domain re-check, logout |
| `notifications.test.ts` | 18 | Every trigger, no self-notifications, anonymous replies, rental notices without contact, announcement fan-out, the API scoped to the owner, a failed notification not failing the action |
| `rentals.test.ts` | 17 | Listing limit in parallel, self-request, dates, one open request in parallel, contact only for the accepted renter, one renter with parallel accepts, decline, return |
| `questions.test.ts` | 15 | Asking, hourly limit in parallel, filters, votes once and in parallel, answers, accept rules |
| `announcements.test.ts` | 11 | Posting, no XP, validation, daily limit in parallel, pin rules, feed order and expiry, delete rights |
| `events.test.ts` | 11 | Creation, validation, past-hour events counted, limit in parallel, list window, going toggle in parallel |
| `alumni.test.ts` | 8 | Badge, role not leaked or self-granted, rentals blocked, Voice read-only, Questions open, alumni can pin |
| `courses.test.ts` | 7 | Catalogue counts, counts past 50 items, unknown codes, 404 |
| `web.test.ts` | 6 | Serving the built client, CSP hash, asset caching, API 404s stay JSON, cross-site refusal, no web app outside production unless configured |
| `privacy.test.ts` | 1 | No response about another student contains their email |

Many tests fire the same request in parallel with `Promise.all` to prove a limit or a "once only" rule holds under races. The new test added in the bug hunt, "never compares more than 5 guesses, even when they arrive in parallel", fails on the old code.

Other checks before a pull request (README "Working together"): `npm run typecheck` in `server/`, and `pnpm build` in `client/` (it type-checks first).

### The Playwright two-account walkthrough

Before the demo we drove the real app in a browser with Playwright, signed in as two students at the same time, and clicked through 31 steps covering:

- sign in;
- upload a file, download it, rate it helpful;
- ask a question, answer it, accept the answer;
- write an anonymous Campus Voice post and reply to it;
- add an event and join it, post an announcement;
- list an item, send a rental request, accept it, check the contact appears;
- check the notifications of the other account;
- edit settings, switch the theme, search with the palette;
- delete the file, sign out.

That walkthrough is not committed to the repository (no Playwright config or script in it). The bugs it found, together with a server and client review, are the ones fixed in commit `b99e55e` (section 10). To repeat it by hand, open two browsers (or one normal and one private window), sign in as each student, and follow the demo script in section 13.

---

## 10. Bugs found and fixed in the final bug hunt

Commit `b99e55e`, "Fix login hang, code-guess race and other bugs found in the pre-demo bug hunt". Found with the two-account Playwright walkthrough plus a server and client review.

### Login hang caused by `qc.clear()`

**File**: `client/src/auth/AuthContext.tsx`.

**Symptom**: after a correct password, the Continue button kept spinning until the page was reloaded. The same happened on sign out.

**Cause**: on login the code called `qc.clear()` and then `qc.setQueryData(['auth'], user)`. The intent was to drop the previous student's cache. But `clear()` also removed the `['auth']` query that `useQuery` in `AuthProvider` was observing. `setQueryData` then created a new query object that no component was subscribed to. `App` never re-rendered with the new user, so the login page stayed mounted with `busy = true`.

**Fix**: `switchUser()` removes every query except `['auth']` (`qc.removeQueries({ predicate: (q) => q.queryKey[0] !== 'auth' })`) and then sets `['auth']`. The existing observer sees the change and the app switches screens. It is used for login, `adopt`, logout and the signed-out event.

### Verification code race

**File**: `server/src/lib/codes.ts`, `checkCode()`.

**Cause**: the old code read the code document, checked `attempts < 5`, compared, and only then incremented `attempts`. Forty guesses sent at the same moment all read `attempts = 0` and were all compared, so the 5-attempt limit did not hold under a burst.

**Fix**: one atomic `findOneAndUpdate` claims an attempt (`attempts < 5`, `$inc: 1`) before any comparison. Each parallel request gets its own slot, and the 6th and later find nothing to claim.

**Test**: `signup.test.ts`, "never compares more than 5 guesses, even when they arrive in parallel". It sends 39 wrong guesses plus the right code at once and expects no success. It fails on the old code.

### Other server fixes

- **Events** (`server/src/routes/events.ts`): the 5-upcoming limit counted only events after "now". An event created up to one hour in the past (allowed) was not counted, so the limit could be dodged. It now counts from one day ago, the same window the feed shows. Test in `events.test.ts`.
- **Rentals** (`server/src/routes/rentals.ts`): new limit of 10 requests per renter per hour (`LIMITS.requestsPerHour`). Asking again after a decline was allowed, so someone could flood an owner with notifications. Test in `rentals.test.ts`.

### Client fixes

| Fix | File |
| --- | --- |
| "Today / Tomorrow / In n days" counted in calendar days, not 24-hour blocks; "Yesterday" added | `client/src/lib/utils.ts` `daysUntil()` |
| Past events grouped as "Already started" instead of "Next 7 days" | `client/src/pages/Events.tsx` |
| Home shows only future events | `client/src/pages/Home.tsx` |
| Upload form uses the current academic year instead of a fixed "2025/26" | `client/src/lib/utils.ts` `academicYear()`, `client/src/pages/Upload.tsx` |
| 10 KB minimum checked before uploading | `client/src/pages/Upload.tsx` |
| Upload drop zone reachable and usable with the keyboard | `client/src/pages/Upload.tsx` |
| New menu closes when an item is clicked; "Lend something" opens the listing form (`/rentals?new=item`) | `client/src/components/Shell.tsx`, `client/src/pages/Rentals.tsx` |
| No Accept button on your own answer (the server already refused it) | `client/src/pages/ThreadDetail.tsx` |
| Retry screen when the profile fails to load, instead of falling back to the login page | `client/src/App.tsx`, `client/src/auth/AuthContext.tsx` (`profileFailed`, `retry`) |
| Leaderboard empty state | `client/src/pages/Leaderboard.tsx` |
| No ", year 1" text when a student has no major | `client/src/pages/Profile.tsx` |
| Major required in Settings | `client/src/pages/Settings.tsx` |
| Focus returns to the password field after a failed login | `client/src/pages/Login.tsx` |
| Palette input focused at once (`autoFocus`) | `client/src/components/Palette.tsx` |
| `aria-pressed` on filter chips, topic and type buttons, theme buttons and calendar days | `Resources.tsx`, `Threads.tsx`, `Compose.tsx`, `Events.tsx`, `Rentals.tsx`, `Settings.tsx`, `components/Calendar.tsx` |
| `blockedFor()` ignores the query string, so `/rentals?new=item` is still blocked for alumni | `client/src/lib/utils.ts` |

Repository clean-up: `client/tsconfig.tsbuildinfo` is no longer tracked, and `.DS_Store`, build caches and `.claude/` are ignored.

---

## 11. Known limits and deliberate trade-offs

### Asked about directly

- **Logout does not revoke the token.** `/api/auth/logout` clears the cookie on that browser. If someone copied the JWT before, it stays valid until it expires (`SESSION_DAYS`, default 7 days). The only server-side "log out everywhere" is a password reset, which increments `tokenVersion`. A real fix would be a per-session id in the database, or bumping `tokenVersion` on a "sign out everywhere" button.
- **The duplicate check is exact.** It compares SHA-256 of the bytes, so changing one byte (re-saving a PDF, adding a space) produces a new hash and the upload is accepted. Catching near-duplicates would need content fingerprinting, which we did not build.
- **Re-registering an unverified email replaces the pending password.** This is by design: someone who mistyped their password before confirming can simply sign up again. The risk (a stranger re-registering your address) is closed because `/verify` also requires the password now on the account. Covered by `signup.test.ts`, "re-registering an unverified email updates it and mails a new code" and "needs the password chosen at sign-up, so re-registering an unconfirmed email cannot take it over".
- **`TRUST_PROXY` must be set behind a reverse proxy.** With the default 0, Express sees the proxy's IP as `req.ip` for every request, so all users share one rate-limit bucket. A few failed logins could lock everyone out. On Render, Railway or Nginx set `TRUST_PROXY=1` (`server/src/config/env.ts`, used in `createApp()`).
- **Roles have no admin screen.** `alumni` and `admin` are set directly in the database (for example in MongoDB Compass: set `role` on the user document). `PATCH /api/me` cannot change the role.

### Other limits that are true in the code

- **Single process only.**
  - `serialize()` keeps its queues in memory, and so do the upload slots and `express-rate-limit`.
  - With two server instances, the caps could be passed by sending requests to both.
  - The README says this: to scale, move counters to the database or Redis.
  - The unique indexes (`refKey`, `sha256`, ratings, downloads, codes) still hold across instances.
- **Ledger "append-only" is enforced by the app, not the database.** The Mongoose pre-hooks in `models/Ledger.ts` stop our code from updating or deleting rows. Someone with direct database access could still edit them. BACKEND.md mentions a database trigger or permissions as the ideal; we did not set that up.
- **No delete or edit for most content.** There is no route to delete or edit a question, answer, Voice post, reply, event or rental listing. Only files (edit details, delete) and announcements (delete) can be changed. Moderation is done in the database.
- **Notification fan-out stops at 500 recipients** per announcement (`FANOUT_CAP` in `lib/notify.ts`).
- **The course list is hard-coded** in two places that must be kept in sync: `server/src/lib/courses.ts` and `client/src/api/courses.ts`. The XP numbers are also copied in `client/src/api/rules.ts`.
- **Rank is computed from the whole ledger** on every `GET /api/me`, which the client polls every 20 seconds. Fine for one campus; at a larger scale it should be cached.
- **Notifications and XP use polling** (15 s and 20 s), not WebSockets.
- **Downloads are served from the same origin**, behind the session, with attachment, nosniff, a sandbox CSP and no-store. BACKEND.md suggests a separate domain or signed URLs; we kept one origin for simplicity.
- **No email change** and no account deletion screen.

### Docs and copy fixed during the final review

- **Pinning**: README, BACKEND.md and the comment in `client/src/api/client.ts` used to say only admins can pin. They now match the code (`routes/announcements.ts`, `alumni.test.ts`): admins and alumni can pin.
- **Login limit**: README and BACKEND.md now say `LOGIN_RATE_LIMIT` counts per IP + email, with a second per-IP limit at 10 times the value.
- **Sidebar rank**: the sidebar used to say "#n on campus this term", but `rankOf()` is all-time. It now says "#n on campus".
- **Rental request limit**: the hourly count and the insert now run inside `serialize()` (`routes/rentals.ts`), so a burst of parallel requests cannot pass 10 per hour.

---

## 12. Likely examiner questions

### Stack and design choices

**1. Why MongoDB?**
Our data is mostly documents read whole: a thread with its voters, a resource with counters. MongoDB gives us what we needed:
- atomic conditional updates for votes and accepts;
- unique and partial unique indexes for "once only" rules;
- TTL indexes for codes, upload logs and notifications;
- GridFS to keep files in the same database.

Mongoose adds schemas and validation on top. See section 5.

**2. Why Express 5?**
It is small and well known, and Express 5 forwards errors thrown in async handlers to the error handler, so every route can just `throw new HttpError(...)` (`server/src/lib/errors.ts`) without try/catch wrappers.

**3. Why zod?**
One schema both validates and types each input. Every body and query is parsed with `safeParse` before use (for example `registerBody` in `routes/auth.ts`, `meta` in `routes/resources.ts`). Unknown fields are dropped, so a client cannot set `role` or `verified`. The same library validates the environment in `config/env.ts`.

**4. Why TanStack Query?**
It caches server data by key, deduplicates requests, and gives us loading and error states. Invalidating a key after a mutation refreshes every list that uses it. It also handles polling for notifications and XP. We do not need a separate global store: server state lives in the query cache and the session in `AuthContext`. See section 8.

**5. Why a REST API and not GraphQL?**
The screens map cleanly to resources (files, questions, events). REST is simpler to secure route by route with `requireAuth`, and simpler to test with supertest.

**6. Why GridFS and not the file system or S3?**
Files stay in the same database as their metadata, so there is one thing to back up and deploy, and no extra service or keys. Files are at most 25 MB, well within GridFS. `lib/files.ts` `saveFile()` and `deleteFile()`.

**7. Why one server for API and web app?**
- One deploy.
- One origin, so the session cookie is first-party and `SameSite=Lax` works.
- No CORS problems in production.
- The CSP can allow exactly our scripts.

See `loadWebApp()` in `app.ts`.

### Authentication and sessions

**8. Why a JWT in an httpOnly cookie and not in localStorage?**
JavaScript cannot read an httpOnly cookie, so an XSS bug cannot steal the session. A token in localStorage can be read by any script on the page. The browser sends the cookie by itself, `SameSite=Lax` blocks most cross-site use, and our Origin check blocks the rest. `lib/session.ts`.

**9. What is inside the JWT?**
Only the user id (`sub`) and the token version (`tv`), signed with HS256 and expiring after `SESSION_DAYS`. No email and no role. The role is read fresh from the database on every request, so a role change applies at once.

**10. Is the JWT checked on every request?**
Yes. `requireAuth` verifies the signature and expiry, loads the user, and checks the domain, the token version and `emailVerified`. `middleware/requireAuth.ts`.

**11. How does a password reset log out other devices?**
`/reset` increments `tokenVersion` in the same update that sets the new hash. Older tokens carry the old `tv`, so `requireAuth` refuses them. Test: `signup.test.ts`, "resets the password, signs in, and ends older sessions".

**12. What happens on logout?**
The server clears the cookie (`endSession()`), and the client drops every cached query except auth (`switchUser(null)`). The token is not blacklisted, so a copied token works until it expires (section 11).

**13. How do you store passwords?**
bcrypt with 12 rounds and a salt per hash (`lib/password.ts`). We never store or log the plain password. The hash is `select: false` and removed by `toJSON`.

**14. How do you stop people finding out which emails have accounts?**
- Same message and status for an unknown email and a wrong password.
- A dummy bcrypt compare for unknown emails, so the timing matches (`burnPasswordCheck()`).
- `email_not_verified` only after the password matched.
- Always 202 on register, resend and forgot.

**15. How are email codes protected?**
- 6 random digits from `crypto.randomInt`, stored only as an HMAC bound to purpose and email.
- Valid 15 minutes, single use.
- 5 attempts per code, claimed atomically.
- 15 wrong guesses per email per day.
- One mail per minute.

`lib/codes.ts`.

**16. Why does verify need the password as well as the code?**
Re-registering an unverified email replaces its password. Without the check, an attacker could re-register your address with their password and wait for you to enter the code from your inbox. `/verify` in `routes/auth.ts`.

**17. Why refuse `name+tag@smu.tn` addresses?**
Most mail servers deliver `name+anything@` to the same inbox, so one student could open many accounts and upvote themselves. `smuEmail()` in `routes/auth.ts`.

**18. How do you make sure only SMU students get in?**
Exact domain match against `ALLOWED_EMAIL_DOMAINS` at sign-up and login (`isAllowedDomain()` in `lib/email.ts`), proof of the inbox with the code, and a re-check of the domain on every request in `requireAuth`. Removing a domain locks its users out at once.

### Security

**19. How are uploaded files validated?**
- The type comes from the bytes, never from the browser:
  - magic numbers for PDF, PNG and JPEG;
  - the ZIP central directory for docx, pptx and xlsx, which must not contain `vbaProject.bin` (macros).
- The extension must match the detected type.
- Size must be 10 KB to 25 MB.
- SHA-256 duplicates are refused.
- File names are sanitized.

`lib/files.ts` `checkFile()`, `sniff()`, `safeFileName()`.

**20. Why check magic bytes and not the MIME type?**
The browser sends whatever MIME type the file name suggests, and an attacker can set it to anything. Checking the bytes means an HTML page renamed `.pdf` is refused (`type_mismatch`).

**21. How do you serve downloads safely?**
`Content-Disposition: attachment`, so the file is not opened in our page. Also `nosniff`, a `Content-Type` from the detected type, `CSP: default-src 'none'; sandbox`, and `no-store`. All behind the session. `GET /:id/file` in `routes/resources.ts`.

**22. Why count a download only for same-site requests?**
Rating needs a download. If a link posted on another site counted, people could inflate downloads or unlock ratings from outside. The file is still served; it just does not count.

**23. How do you protect against CSRF?**
- The cookie is `SameSite=Lax`, so browsers do not send it on cross-site POSTs.
- `app.ts` also refuses any non-GET `/api` request whose `Origin` is not SMUhub, or whose `Sec-Fetch-Site` is `cross-site` or `same-site`. This also covers a sibling site on the same parent domain.
- The vote routes have no body, so they would otherwise run whatever the Content-Type.

Test: `web.test.ts`, "refuses state-changing requests from other sites".

**24. How do you protect against XSS?**
- React escapes all text, and there is no `dangerouslySetInnerHTML` in `client/src`.
- User text is never rendered as HTML or Markdown.
- In production, helmet's CSP allows only same-origin scripts and the hashed theme script.
- The cookie is httpOnly anyway.

**25. How do you protect against NoSQL or regex injection?**
- zod forces types, so `{ "$gt": "" }` is not a valid string.
- Ids go through `isValidObjectId`.
- Search terms go through `escapeRegex()` and are cut to 100 characters before building a `RegExp`.

`lib/threads.ts`, `routes/resources.ts`.

**26. How is anonymity on Campus Voice guaranteed?**
- The API sends `author: null` for anonymous posts and replies to everyone, the author included (`threadJson()`, `replyJson()`).
- Names of anonymous authors are never loaded.
- Anonymous posts earn no XP from upvotes, so an XP change cannot reveal the author.
- Notifications store `actor: null` and the API never sends `actor`.
- Profiles skip anonymous content.

The author is kept in the database for moderators only. Section 6.

**27. Could another student guess the author of an anonymous post from XP?**
No. Upvotes on anonymous posts pay nothing (`routes/voice.ts`, `/:id/vote`), and Voice replies pay nothing at all. Test: `voice.test.ts`, "pays no XP for an anonymous post...".

**28. Where can a student's email be seen?**
Only by that student, in their own `/api/auth/me` and login response. Every other response uses `toClientUser()` without the email. Test: `privacy.test.ts`.

**29. How do you check that someone can edit or delete something?**
Each route compares the owner field with `req.user._id`, or checks `role === 'admin'`, before acting. For example `PATCH` and `DELETE /api/resources/:id`, `DELETE /api/announcements/:id`, and the rental respond and returned routes. Notifications are always queried with `user: me`. Table in section 6.

**30. How does the alumni block work on both sides?**
- Server, the real rule: `blockAlumni` on `/api/rentals` and `blockAlumniWrites` on `/api/voice`, mounted after `requireAuth` in `app.ts`.
- Client, for a clear interface: `blockedFor()` hides those links, `StudentsOnly` explains a direct visit, and `ThreadDetail` makes Voice read-only.

Even if someone calls the API directly, they get 403. Test: `alumni.test.ts`.

**31. Can a student make themselves admin or alumni?**
No. `PATCH /api/me` only accepts major, year, bio and courses (zod `updateMe` drops other keys). There is no role route. Test: `alumni.test.ts`, "cannot be granted through PATCH /api/me".

**32. What do the rate limits protect, and where are they?**
- Login and code guessing: `express-rate-limit` in `routes/auth.ts`.
- Spam and farming: count checks in each route, for posts, replies, uploads, events, announcements, listings and rental requests.

Full table in section 6.

**33. Why is the login limit per IP and email, not per IP?**
A whole campus can share one public IP. Per IP alone, one student typing a wrong password ten times would lock out everyone. A second per-IP limit at 10 times the value still stops one machine from trying many accounts.

### XP and races

**34. How do you stop XP farming?**
- Points only come from other students' actions.
- No self-votes or self-ratings.
- One payment per event (unique `refKey`).
- At most 3 paying interactions from one person to another per week.
- At most 120 XP per day.
- Votes are final; ratings need a download.
- Verification counts only paying ratings.
- Deleting a file takes its XP back, and deleting does not give an upload back.

`lib/xp.ts` `awardNow()`, section 7.

**35. What if two requests try to pay the same XP at the same time?**
- `award()` runs inside `serialize('xp:<user>')`, so one student's awards run one at a time.
- The unique index on `refKey` refuses a second insert anyway.

Test: `xp.test.ts`, "pays a refKey once, even with parallel requests".

**36. What happens if two people accept at once?**
- **Q&A**: only the asker can accept, so this is a double click or two tabs. `Thread.updateOne({ _id, solved: false }, { solved: true })` succeeds for one request; the other gets 409 `already_solved`. The `accept:<thread>` refKey also stops a double payment.
- **Rentals**: two parallel accepts on the same item run `RentalItem.updateOne({ available: true }, { available: false })` first. Only one wins. Then the request is claimed with `status: 'pending'`. If that claim fails, the item is set available again. The other gets 409.

Test: `rentals.test.ts`, "lends an item to one renter only with parallel accepts".

**37. What if one student double-clicks the vote button?**
The vote is a conditional `updateOne({ voters: { $ne: me } }, { $push, $inc })`, which is atomic in MongoDB. The second click matches nothing and gets 409. Test: "does not double count parallel votes".

**38. Why is the ledger append-only?**
- It is an audit trail: every point has a row saying who caused it and why, so totals can always be recomputed.
- Mongoose hooks block updates and deletes (`models/Ledger.ts`).
- Corrections are negative rows from `compensate()`.

**39. What does `serialize()` do, and what is its limit?**
It chains promises per key, so "count, then insert" for one student cannot interleave with another request for the same student. It only works inside one Node process (section 11).

### Frontend

**40. How does the app know if you are signed in?**
`AuthProvider` asks `GET /api/auth/me`. `App.tsx` shows a skeleton until it knows, then either the signed-out routes or the Shell. Any 401 from another API call fires `smuhub:signed-out`, and the app drops its cache and shows the login page.

**41. Is hiding a page in React a security check?**
No. The client guards (`ToLogin`, `StudentsOnly`, disabled buttons) are only for a good interface. Every rule is enforced again on the server, and the tests call the API directly to prove it.

**42. How do lists stay up to date after you post something?**
Each mutation's `onSuccess` invalidates the related query keys, and TanStack Query refetches the lists on screen. Notifications and XP are polled. Section 8.

**43. What accessibility work did you do?**
- Focus moves to the main content on navigation, plus a skip link.
- Keyboard menus with arrow keys and Escape; a focus trap in the mobile drawer.
- `aria-pressed`, `aria-expanded`, `role="switch"`, `role="alert"` and `aria-live` toasts.
- Labelled icon buttons.
- AA-contrast tokens and reduced-motion support.

Section 8.

**44. How does dark mode avoid a white flash?**
A small inline script in `client/index.html` adds the `dark` class before React loads, reading `localStorage` or the system preference. Its hash is allowed in the production CSP. All colors are CSS variables that change under `.dark` (`index.css`).

**45. Why split pages with `lazy()`?**
Each page is its own chunk, so the first load (the login page) downloads less JavaScript. The auth pages are loaded eagerly because they are the first screen. `App.tsx`.

### Testing and process

**46. How did you test?**
- 218 automated API tests (node:test + supertest) on a real MongoDB, one throwaway database per file, many with parallel requests to prove race safety.
- Type checks on both apps.
- A two-account Playwright walkthrough of the whole app before the demo.

Section 9.

**47. Why test against a real MongoDB instead of mocks?**
Most of our rules rely on MongoDB behavior: unique and partial indexes, atomic conditional updates, aggregation. A mock would not prove those work.

**48. What did the final bug hunt find?**
- A login hang caused by `qc.clear()` detaching the auth query.
- A race that let parallel code guesses pass the 5-attempt limit.
- An event-limit gap.
- A missing rental-request limit.
- About 15 client fixes (labels, keyboard access, ARIA).

Section 10.

### Limits and next steps

**49. What are the main weaknesses today?**
- Logout does not revoke the token.
- In-memory caps and rate limits only work with one process.
- Exact-hash duplicate detection.
- No delete or edit for questions, posts, events and listings.
- Roles are set in the database.
- Polling instead of push.

Section 11.

**50. What would you improve next?**
- Server-side sessions (or a "sign out everywhere" that bumps `tokenVersion`).
- Move counters and rate limits to MongoDB or Redis so we can run several instances.
- An admin and moderation screen: roles, removing posts, seeing anonymous authors with an audit log.
- Edit and delete for questions, posts and listings.
- Database-level permissions for the ledger.
- Near-duplicate detection.
- WebSocket push for notifications.
- Courses stored in the database instead of two hard-coded lists.
- Commit the Playwright walkthrough as an automated end-to-end test.

**51. How would you deploy it?**
`npm run build` and `npm start` on one Node host, with MongoDB Atlas, HTTPS, `NODE_ENV=production`, `TRUST_PROXY=1`, and SMTP settings. README "Deploying".

**52. What happens if the mail server is not configured?**
- Development prints codes in the API console.
- Production answers 503 `mail_unavailable` on register, resend and forgot instead of losing codes.

`lib/mailer.ts` `createMailer()`.

**53. What happens if a notification fails to save?**
The action still succeeds. `notify()` catches and logs the error and never throws (`lib/notify.ts`). Test: "a notification that cannot be saved does not fail the action".

---

## 13. Five-minute demo script

### Before you start

- **Use a fresh local database for the demo.** Point `MONGODB_URI` in `server/.env` at a new local name (for example `mongodb://localhost:27017/SMUhub_demo`) and run `npm run seed`. The password is `SEED_PASSWORD` from `server/.env`. Do not seed the shared team database without agreeing first (README "Database").
- **Why the fresh database matters**: the XP caps are real.
  - The seed already pays 2 interactions from Ahmed to Yasmine in the last 7 days (an upvote on her CS324 question and on her named Voice post), and 2 from Yasmine to Ahmed.
  - The pair cap is 3 per week, so each direction has exactly one paying interaction left. The script below uses each one once.
  - A rehearsal on the same database spends them for 7 days. Re-seeding does not remove ledger rows, and the rehearsal file becomes a duplicate. Rehearse on another database name, or seed a new one right before the demo.
- **Start the app**: the API (`npm run dev` in `server/`) and the client (`pnpm dev` in `client/`), or the production build (`npm run build`, then `npm start`).
- **Two windows**: open two browsers, or one normal and one private window. The session cookie is per browser, so you cannot be two students in two tabs of the same window.
  - Window A: Yasmine (`yasmine.trabelsi@medtech.tn`).
  - Window B: Ahmed (`ahmed.benali@msb.tn`).
- **At each hand-off, reload the other window** (or click its nav link). Only the profile, the session and the bell refresh by themselves when a window regains focus. Lists like the question page or the rental requests do not.
- **Have a new PDF over 10 KB on the desktop.** A seeded file would be refused as a duplicate (409).
- **Sign-up codes**: if you show sign-up, the code is printed in the API terminal in development.

### The script

**0:00 Sign in (A).**
- Show the login page and say only SMU domains are accepted.
- Optionally type a wrong password to show the generic error and the focus going back to the field.
- Sign in as Yasmine. Point out the Home dashboard, the level card in the sidebar, and the bell.

**0:30 Upload (A).**
- New, then Share a file. Drop the PDF, pick a course, publish.
- Say: the server checks the bytes, not the name; files are 10 KB to 25 MB; duplicates are refused by SHA-256; 5 a day.
- Optional: upload the same file again to show "This exact file was already shared".

**1:15 Download and rate (B).**
- In window B, as Ahmed, open the Library and the new file.
- Show "This helped me" is disabled. Click Download, and it unlocks. Click it.
- Say: the uploader is paid 5 XP through the ledger, at most 3 paying interactions per pair per week, 120 per day, and the file is verified after 3 ratings that paid.

**1:45 XP and notification arrive (A).**
- Switch to window A and click into the page so it regains focus. The "+5 XP" toast appears and the bell shows "A classmate found your file helpful".
- Open the bell, then open the leaderboard.

**2:15 Q&A (A, then B, then A).**
- A asks a question for CS324.
- B reloads Questions, opens it and answers.
- A reloads the question and accepts the answer. Point out there is no Accept button on your own answer.
- Show the "Accepted answer" highlight. In window B, focus brings the "+15 XP" toast for Ahmed.
- If you want to show the pair cap, have B upvote the question A just asked: the vote counts but Yasmine gets no XP, because Ahmed already gave her 3 paying interactions this week (Settings shows her XP history).

**3:00 Anonymous Campus Voice (A, then B).**
- A writes a post with "Post without my name" switched on, and reads the explanation (moderators can see; no points).
- B reloads Campus Voice: the post shows "Anonymous". B replies.
- In A, the bell shows that Ahmed replied.
- Say: the author is never sent to anyone, not even in the network response. Optionally open the browser's network tab to show `author: null`.

**3:40 Rentals (A, then B, then A, then B).**
- A: New, then Lend something. List an item with a private contact.
- B reloads Rentals and sends a request with dates.
- A reloads Rentals, sees the incoming request and accepts.
- B reloads Rentals and now sees "Accepted. Contact: ...".
- Say: the contact is never sent to anyone else, and two parallel accepts cannot lend the same item twice.

**4:20 Events and announcements (A, then B).**
- A adds an event. The author already counts as going (1).
- B reloads Calendar and clicks Going. The count goes to 2. Clicking again leaves.
- A posts an announcement for a course.

**4:40 Polish.**
- Press Cmd+K (Ctrl+K on Windows) and search a course code.
- Toggle dark mode.
- Tab through the New menu with the keyboard.

**4:55 Sign out.**
- Sign out and show you land on the login page with nothing cached.

If time is short, keep 0:30 to 3:40. The upload, rating, XP and anonymity parts show the most interesting code.
