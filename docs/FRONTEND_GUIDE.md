# SMUhub frontend guide

A short guide to the frontend (`client/`): what we used, why, how the code is organised, and how to answer questions about it. Read it once from top to bottom. Every file in `client/` starts with a header comment that explains it, and every line has a short comment above it saying what it does and why. When someone asks about a line, read the comment just above it. The server side is in [CODE_GUIDE.md](CODE_GUIDE.md).

---

## 1. The frontend in five sentences

1. It is a **React** app written in **TypeScript** and built with **Vite**.
2. It is a **single-page app**: the browser loads one HTML page once, and React draws every screen after that without reloading.
3. All talk with the server goes through **one file**, `api/http.ts`. The login session is a cookie that JavaScript cannot read.
4. **TanStack Query** keeps a cache of server data, refreshes it after every change, and checks for new XP and notifications on a timer.
5. It has dark mode, works with the keyboard, and **every rule it shows is checked again by the server**.

---

## 2. What we used and why

| Tool | What it does for us | Why this one |
| --- | --- | --- |
| **React 19** | Builds the screen from small reusable pieces called components. | The most used UI library: lots of help online, and React Router and TanStack Query cover everything we needed. |
| **TypeScript 7** | JavaScript with types. | A typo or a wrong data shape is caught before the app runs. The build stops on any type error. |
| **Vite 8** | Dev server and production build. | Starts in under a second, reloads instantly on save, and forwards `/api` calls to our server. Create React App is no longer maintained. |
| **Tailwind CSS 4** | Short style classes like `bg-surface` or `text-muted`. | Our colors live once in `index.css`; Tailwind turns them into classes. Only used classes ship. We wanted our own look, not Bootstrap's. |
| **TanStack Query 5** | Loads server data, caches it, shows loading and error states, refreshes it. | Without it every page would need hand-written loading flags, error flags, caching and polling. |
| **React Router 7** | Matches each URL to a page. | Changing pages does not reload the browser, and Back and Forward work. |
| **lucide-react** | Icons. | Clean, consistent SVG icons; only the ones we import are bundled. |
| **@fontsource** fonts | IBM Plex Sans (text), Newsreader (titles), Plex Mono (codes). | Fonts are served by us, so no request goes to Google and no third party sees our visitors. |
| **pnpm** | Installs the client packages. | Fast, and the version is pinned so every laptop installs exactly the same thing. |

There is no Redux or other state library. Server data lives in TanStack Query, the signed-in user lives in one React context, and everything else is local `useState`. The app did not need more.

---

## 3. Code structure

```text
client/
├── index.html          the one HTML page; a tiny script sets dark mode before React loads
├── vite.config.ts      port 5173, forwards /api to the server on port 4000
└── src/
    ├── main.tsx        starts the app and wraps it in providers
    ├── App.tsx         every URL and which page it shows, plus the login guards
    ├── index.css       Tailwind, fonts, colors for light and dark
    ├── api/            everything that talks to the server
    │   ├── http.ts       the ONLY place that calls fetch
    │   ├── client.ts     one function per server endpoint: api.resources.get(id), ...
    │   ├── auth.ts       login, signup, verify, reset, plus email and password checks
    │   ├── types.ts      shapes of the server data (Resource, Thread, Me, ...)
    │   ├── courses.ts    the course list
    │   └── rules.ts      upload and XP numbers, only to display them
    ├── auth/
    │   └── AuthContext.tsx   who is signed in, login and logout, the "+XP" message
    ├── components/     pieces used by many pages
    │   ├── Shell.tsx         sidebar + top bar around every signed-in page
    │   ├── Palette.tsx       the Ctrl+K search box
    │   ├── Notifications.tsx the bell and its panel
    │   ├── ui.tsx            small shared pieces: buttons, toasts, avatar, skeleton, errors
    │   └── ...               Cards, Calendar, Banner, Announcements, CourseFollow, AuthLayout
    ├── lib/utils.ts    small helpers: dates ("2 days ago"), levels, class names
    └── pages/          one file per screen (18 pages)
```

The rule to remember: **pages show things, `api/` talks to the server, `components/` are shared pieces.** A page never calls `fetch` itself.

### The pages

| URL | Page | What the student does there |
| --- | --- | --- |
| `/login`, `/signup`, `/verify`, `/forgot` | Login, Signup, Verify, Forgot | Sign in, create an account, type the 6-digit email code, reset a password |
| `/` | Home | Level, XP, rank, their courses, latest files, open questions, events, news |
| `/resources`, `/resources/:id`, `/resources/new` | Resources, ResourceDetail, Upload | Browse files, open one to download and rate it, share a new file |
| `/qa`, `/qa/:id`, `/qa/new` | Threads, ThreadDetail, Compose | Questions: list, read and answer, ask |
| `/voice`, `/voice/:id`, `/voice/new` | same three files | Campus Voice: same screens, with an anonymous option |
| `/courses`, `/courses/:code` | Courses, Course | All courses, and one course's questions, files and dates |
| `/events` | Events | Calendar, deadlines, club events, announcements |
| `/rentals` | Rentals | Lend and borrow items, accept or decline requests |
| `/leaderboard` | Leaderboard | XP ranking, this week or all time |
| `/u/:id` | Profile | A student's public page |
| `/settings` | Settings | Edit profile, choose theme, see XP history |

Questions and Campus Voice use **the same three components**, with a `kind="question"` or `kind="voice"` prop. That is how we avoided writing those screens twice.

---

## 3b. How the files work together

**Who talks to whom** (arrows mean "uses" or "calls"):

```text
                 main.tsx  (starts everything)
                    |
                 App.tsx  (which page for which URL?)
          /         |          \
   AuthContext    Shell       pages/*.tsx  (one per screen)
   (who is        (frame:          |
   signed in)     sidebar,         |   use shared pieces from components/ (ui, Cards, Calendar...)
       \          bell, search)    |
        \             |            |
         +------------+------------+
                      |
            api/client.ts and api/auth.ts   (one function per server address)
                      |
                 api/http.ts   (the only file that sends requests)
                      |
          server on port 4000   (backend, server/ folder)
```

**The main files, one by one**

| File | What it does | What it uses | Who it talks to |
| --- | --- | --- | --- |
| `main.tsx` | Starts the app and wraps it in providers: the cache, the toasts (small pop-up messages), the signed-in user and the router. | React, TanStack Query, React Router | Draws `App` |
| `App.tsx` | Lists every URL and the page it shows. Shows only the login pages when you are signed out. Sends you to `/login` and back. | React Router (`Routes`, `Route`, `Navigate`), `lazy` to load pages on demand | Reads the user from `AuthContext`, puts signed-in pages inside `Shell` |
| `auth/AuthContext.tsx` | Knows who is signed in, with their XP. Has `login`, `logout`, and shows a "+XP" message when XP goes up. | React context (shares one value with the whole app), TanStack Query | Calls `api/auth.ts` (`/api/auth/...`) and `api/client.ts` (`/api/me`); listens for the "signed out" event from `http.ts` |
| `components/Shell.tsx` | The frame around every signed-in page: sidebar links, top bar, theme button, "New" menu, phone menu. | React Router links, lucide icons | Reads the user from `AuthContext`; contains `Palette` (search) and `Notifications` (bell) |
| `components/Palette.tsx` | The Ctrl+K search box. | TanStack Query | Calls `api/client.ts` to search files and questions |
| `components/Notifications.tsx` | The bell: unread count, list, mark as read. Checks for new ones every 15 seconds. | TanStack Query | Calls `api/client.ts` (`/api/notifications`) |
| `pages/*.tsx` | One screen each: shows data and handles clicks. | `useQuery` to read, `useMutation` to change, shared pieces from `components/` | Calls `api/client.ts`; never calls `fetch` directly |
| `components/ui.tsx` | Small shared pieces: toasts, avatars, loading skeletons, error boxes, vote button, form fields. | React | Used by almost every page |
| `api/client.ts` | One function per server address, for example `api.resources.get(id)` calls `GET /api/resources/:id`. Checks text lengths before sending. | `types.ts` for data shapes | Calls `http.ts` |
| `api/auth.ts` | Login, signup, verify code, forgot and reset password, plus email and password checks. | | Calls `http.ts` (`/api/auth/...`) |
| `api/http.ts` | Sends every request with the login cookie, turns server errors into readable messages, and fires "signed out" on a 401. | The browser's `fetch` | The server |
| `api/types.ts` | Describes the shape of the server's data (`Resource`, `Thread`, `Me`...). No code runs from it. | TypeScript only | Used by the api files and pages |
| `lib/utils.ts` | Small helpers: "2 days ago", XP level, class names, who may open which page. | | Used everywhere |
| `index.css` | Colors for light and dark mode, fonts, focus ring. | Tailwind | Styles every page |

**How one page works (the same pattern everywhere)**

```text
1. The page asks for data:      useQuery(['resources', filters], api.resources.list)
2. While waiting it shows:      a grey skeleton
3. When data arrives it shows:  the list (or an error box, or "nothing yet")
4. The student clicks a button: useMutation(api.resources.rate)
5. After success:               a toast, then invalidate the cache so the list reloads by itself
```

**Communication with the server, in short**
- The frontend sends HTTP requests with JSON to `/api/...`. The server answers with JSON.
- The login cookie goes with every request on its own (`credentials: 'include'`). JavaScript never sees it.
- Errors come back as `{ error: { code, message } }`. `http.ts` turns them into a message the page shows.
- In development, Vite forwards `/api` from port 5173 to the server on port 4000.
- There is no live connection: the app asks again every 15 seconds (notifications) and 20 seconds (XP).

---

## 4. How the app starts

```text
index.html  ->  main.tsx  ->  providers  ->  App.tsx  ->  Shell  ->  the page
```

`main.tsx` wraps the app in **providers**. A provider shares one thing with every component inside it:

1. `QueryClientProvider`: the cache for all server data.
2. `ToastProvider`: the small messages at the bottom of the screen.
3. `AuthProvider`: who is signed in.
4. `BrowserRouter`: keeps the URL and the screen in sync.

Then `App.tsx` decides what to show:
- still checking the session: a grey loading skeleton;
- signed out: only the four login pages; any other URL sends you to `/login`;
- signed in: the `Shell` (sidebar and top bar) with the page for the URL.

Signed-in pages are loaded **lazily**: each page's code is downloaded the first time you open it, so the login screen loads faster.

---

## 5. One click from start to end

This is the best way to explain how the frontend works. Example: a student clicks **"This helped me"** on a file.

1. **The page** (`pages/ResourceDetail.tsx`) runs a mutation, which is TanStack Query's name for a request that changes data:
   ```tsx
   const rate = useMutation({ mutationFn: () => api.resources.rate(id), onSuccess: () => { toast('Thanks. The uploader gets points for this.'); refresh() } })
   ```
2. **The API function** (`api/client.ts`) knows the address: `POST /api/resources/<id>/rate`.
3. **`http()`** (`api/http.ts`) sends it with `credentials: 'include'`, so the browser attaches the session cookie.
4. **The server** checks the student is signed in, has downloaded the file and has not rated it before. Then it saves the rating and gives the uploader XP.
5. **Back in the browser**: a "Thanks" toast, then `refresh()` tells the cache that this file and the file lists are out of date. TanStack Query reloads them, and the helpful count goes up on screen.
6. **The uploader** sees "+5 XP" within 20 seconds, because the app checks their profile every 20 seconds.

Every feature in the app follows this same path: **page, then `api/client.ts`, then `http.ts`, then server, then the cache refreshes.**

---

## 6. The ideas you need to know

**Component and props.** A component is a function that returns a piece of screen. Props are its inputs, like function arguments. Example: `<Threads kind="voice" />`.

**State (`useState`).** A value the component remembers, like "is the menu open". When it changes, React draws the component again.

**Effect (`useEffect`).** Code that runs after drawing, for things outside React: timers, keyboard shortcuts, moving focus. It returns a cleanup function so nothing is left running. Example: the Ctrl+K listener in `Shell.tsx`.

**Reading data (`useQuery`).** Every piece of server data has a name in the cache, called a query key:
```tsx
useQuery({ queryKey: ['resource', id], queryFn: () => api.resources.get(id) })
```
The page gets `data`, `isLoading` and `error`, and shows the content, a skeleton or an error box.

**Changing data (`useMutation` + invalidate).** After a change, we **invalidate** the keys it affects ("this is old, fetch it again"). Invalidating `['threads']` refreshes every list whose key starts with `threads`, so all lists stay correct.

**Polling.** We ask the server again on a timer: notifications every 15 s, profile and XP every 20 s. We have no WebSocket; for one campus this is simple and fast enough.

**Default cache settings** (`main.tsx`): data younger than 15 s is reused, a failed request shows its error at once (no silent retries).

**Login session.** The server sets a cookie called `smuhub_session`. It is `httpOnly`, so JavaScript cannot read it, and an injected script cannot steal it. We never put a token in `localStorage`.

**Signing in and out** (`auth/AuthContext.tsx`). Login, logout, verify and reset all call `switchUser()`, which empties the cache except the "who is signed in" entry. So on a shared lab computer, the next student never sees the last student's data. Logout also cancels the session on the server, so a copied cookie stops working.

**Lost session.** If any request answers 401 ("not signed in"), `http.ts` fires a `smuhub:signed-out` event, the app empties the cache and shows the login page.

**Route guards** (`App.tsx`).
- `ToLogin`: signed out, any page sends you to `/login` and remembers where you were going.
- `FromLogin`: after login, sends you back, but only to a path on our own site (no `//other-site.com` tricks).
- `StudentsOnly`: alumni cannot open Rentals or post on Campus Voice.

These guards only make the interface nicer. **The server checks every rule again.**

**Form checks.** The client checks emails, passwords, file size and text length to show a message quickly. The server checks everything again, because anyone can call the API without our interface.

**Dark mode.** The class `dark` on `<html>` switches every color at once, because all colors are CSS variables in `index.css` with a light set and a dark set. A small script in `index.html` applies the saved theme before React loads, so there is no white flash. The choice is saved in `localStorage` as `smuhub.theme`.

**Accessibility.** "Skip to content" link, focus moves to the new page after navigation, every menu works with the keyboard and Escape, icon buttons have labels for screen readers, text contrast meets WCAG AA, and animations turn off for people who ask for reduced motion.

---

## 7. Running it from VS Code

The frontend is the `client/` folder. The backend (the API) is the `server/` folder. You run both at the same time, each in its own terminal.

**Once, before the first run**
1. Install [Node.js](https://nodejs.org) 20 or newer, and MongoDB Community Server (it runs the database on `localhost:27017`).
2. In VS Code: **File > Open Folder** and pick the `SMUhub` folder (the one that holds `client/` and `server/`).
3. Open a terminal: **Terminal > New Terminal** (or Ctrl + \`).
4. Set up the backend:
   ```bash
   cd server
   npm install
   cp .env.example .env
   ```
   (On Windows PowerShell, use `copy .env.example .env` instead of `cp`.)
   Open `server/.env` and fill in `MONGODB_URI` (for example `mongodb://localhost:27017/SMUhub`), `JWT_SECRET` (any long random text) and `SEED_PASSWORD` (the password of the test students). Then create the test data:
   ```bash
   npm run seed
   ```
5. Set up the frontend. Open a second terminal with the **+** button in the terminal panel:
   ```bash
   cd client
   npx pnpm install
   ```

**Every time**
1. Terminal 1, the backend:
   ```bash
   cd server
   npm run dev
   ```
   Wait for `SMUhub API listening on http://localhost:4000`.
2. Terminal 2, the frontend:
   ```bash
   cd client
   npx pnpm dev
   ```
   Then open `http://localhost:5173` in the browser (Ctrl + click the link in the terminal).
3. Sign in with a test student from the README, using your `SEED_PASSWORD`.
4. To stop either one, click its terminal and press Ctrl + C.

Tip: the **split terminal** button (two rectangles) in the terminal panel shows both terminals side by side.

**If something goes wrong**

| Problem | Fix |
| --- | --- |
| `Cannot reach the server` on the login page | The backend is not running. Start terminal 1. |
| `could not start on port 4000` | Another backend is already running. Close the other terminal, or stop it with Ctrl + C. |
| Backend says it cannot connect to MongoDB | Start MongoDB (on Mac: `brew services start mongodb-community`; on Windows it runs as a service) and check `MONGODB_URI`. |
| `pnpm: command not found` | Use `npx pnpm ...` as written above, or install it once with `npm install -g pnpm`. |
| Port 5173 is busy | Vite picks the next free port and prints it. Open that address instead. |

**Other commands** (inside `client/`): `npx pnpm typecheck` checks the types. From the repository root, `npm run build:client` makes the production build.

In development, Vite forwards every `/api` call from port 5173 to the backend on port 4000, so the browser sees one site and the login cookie works normally. In production, the Express server serves the built files from `client/dist` itself, so the app and the API share one address.

---

## 8. Questions you may be asked

**What did you use for the frontend?**
React with TypeScript, built with Vite, styled with Tailwind. TanStack Query for server data and React Router for pages.

**Why React?**
It is the most widely used UI library, so documentation and libraries are easy to find, and it fits a component-based UI like ours. Vue or Angular could also work; we did not need anything they add.

**Why TypeScript and not plain JavaScript?**
The shapes of the server data are written down in `api/types.ts`. If one changes, TypeScript shows every place that must change, and the build fails on a type error instead of the user seeing a bug.

**Why TanStack Query instead of `useEffect` + `fetch`?**
It gives caching, loading and error states, refresh after a change and polling in one line per query. By hand we would repeat that code on every page.

**Why Tailwind?**
Our design (colors, fonts, spacing) is defined once in `index.css`, and Tailwind gives short classes for it. Styles sit next to the markup, and only the classes we use end up in the final CSS.

**Why Vite?**
Instant start and reload, simple config, a built-in proxy to our API, and an optimised production build.

**How is the code organised?**
`pages/` for screens, `components/` for shared pieces, `api/` for server calls (only `http.ts` uses `fetch`), `auth/` for the signed-in user, `lib/` for helpers. See section 3.

**How does the frontend talk to the backend?**
Pages call typed functions in `api/client.ts`, which call `http()` in `api/http.ts`. It sends JSON with the session cookie and turns server errors into readable messages.

**Where is the login token? Can JavaScript read it?**
In an `httpOnly` cookie set by the server. JavaScript cannot read it, so a malicious script cannot steal it.

**If you hide pages in React, is that your security?**
No. The guards only improve the interface. The server checks the session and the role on every request.

**Is checking forms in the browser enough?**
No. It only gives a faster message. The server checks again, including the real file type of uploads.

**How do lists stay up to date?**
Every change invalidates the cache keys it touches, so the affected lists reload. Notifications refresh every 15 s and XP every 20 s.

**Why polling and not WebSockets?**
It is simpler and works everywhere. For one campus, 15 to 20 seconds is fast enough. WebSockets would be the next step if we grew.

**How does dark mode work without a flash?**
A small script in `index.html` sets the `dark` class before React starts. All colors are CSS variables that change with that class.

**What happens when two students use the same computer?**
Logging in or out clears all cached data, so nobody sees the previous student's files or notifications.

**How did you make it accessible?**
Keyboard navigation everywhere, skip link, focus management, labels for screen readers, AA color contrast, and reduced motion support.

**Does the browser decide XP?**
No. The server gives XP and keeps the history. The browser only displays it.

**How would you add a new page?**
Create `pages/NewPage.tsx`, add its server call in `api/client.ts`, add a `<Route>` in `App.tsx`, and a link in the sidebar list in `Shell.tsx`.

**What was the hardest frontend bug?**
A login hang: after a correct password the button kept spinning. Clearing the whole cache also removed the "who is signed in" entry the app was watching, so it never noticed the new user. `switchUser()` now keeps that entry and clears the rest.

**How did you test the frontend?**
Honest answer: there are no automated frontend tests in the repo; the 219 automated tests cover the API. We tested the UI by driving a real browser with Playwright through a 31-step walkthrough with two accounts, plus accessibility checks in light, dark, desktop and phone. The type check also runs on every build.

---

## 9. Cheat sheet

1. React 19 + TypeScript + Vite + Tailwind 4 + TanStack Query + React Router 7, installed with pnpm.
2. Pages show, `api/` talks to the server, `components/` are shared. Only `http.ts` calls `fetch`.
3. Providers in `main.tsx`: cache, toasts, auth, router, then `App`.
4. Session = `httpOnly` cookie `smuhub_session`. No token in JavaScript.
5. After every change: invalidate the cache keys, the screen refreshes itself.
6. Polling: notifications 15 s, profile and XP 20 s.
7. Guards in `App.tsx` are for the interface; the server checks everything.
8. Dark mode = `dark` class on `<html>`, set before React loads.
9. Questions and Campus Voice share the same three components.
10. Dev: app on port 5173, API on port 4000, `/api` forwarded by Vite.
