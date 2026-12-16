# SMUhub frontend, the simple version

The **frontend** is the `client/` folder: the part of SMUhub that runs in the browser.
The **backend** is the `server/` folder: it keeps the data and checks every rule.

Every line in `client/` has a short comment above it. If someone asks about a line, read that comment.

---

## 1. Think of a restaurant

```mermaid
flowchart LR
    S["Student<br/>(the customer)"] --> P["Page<br/>(the table and menu)"]
    P --> W["api/ files<br/>(the waiter)"]
    W --> K["Server<br/>(the kitchen)"]
    K --> F[("MongoDB<br/>(the fridge)")]
    K -- "food comes back" --> W
    W --> P
```

| In the restaurant | In SMUhub | File |
| --- | --- | --- |
| The customer | The student | |
| The table and the menu | A page on screen | `pages/*.tsx` |
| The host who walks you to your table | Picks the page for the URL | `App.tsx` |
| The restaurant walls, signs and doors | Sidebar and top bar around every page | `components/Shell.tsx` |
| The door guard who knows your name | Knows who is signed in | `auth/AuthContext.tsx` |
| The waiter's order pad | One function for each thing you can ask for | `api/client.ts` |
| The waiter walking to the kitchen | Sends every request | `api/http.ts` |
| The wristband you got at the door | The login cookie (JavaScript cannot read it) | |
| Plates already on your table | The cache: data we already have | TanStack Query |
| "This plate is cold, bring a new one" | Invalidate: reload old data | |
| The kitchen | The backend | `server/` |
| The fridge | The database | MongoDB |

**The big rule:** a page never walks to the kitchen itself. It always asks the waiter (`api/`).

---

## 2. The tools (and why)

```mermaid
flowchart TB
    R["React<br/>builds the screen<br/>from small pieces"]
    T["TypeScript<br/>catches mistakes<br/>before the app runs"]
    V["Vite<br/>starts the app fast<br/>and builds it"]
    TW["Tailwind<br/>short style names<br/>like bg-surface"]
    Q["TanStack Query<br/>gets data, remembers it,<br/>refreshes it"]
    RR["React Router<br/>one URL = one page,<br/>no reload"]
```

| Tool | Why we picked it (say this) |
| --- | --- |
| **React** | Most used UI library. Lots of help online. |
| **TypeScript** | Wrong data shape = error before the student sees a bug. |
| **Vite** | Starts in one second, reloads on save, sends `/api` to the server. |
| **Tailwind** | Our colors live in one file, and we write short class names next to the HTML. |
| **TanStack Query** | Loading, errors, memory and refresh in one line, instead of writing them on every page. |
| **React Router** | Changing pages without reloading the browser. |

No Redux: we did not need it.

---

## 3. The folders

```mermaid
flowchart TB
    C["client/src"] --> PG["pages/<br/>one file per screen<br/>(18 screens)"]
    C --> CO["components/<br/>pieces used by many pages<br/>(Shell, search, bell, buttons)"]
    C --> AP["api/<br/>talks to the server"]
    C --> AU["auth/<br/>who is signed in"]
    C --> LI["lib/<br/>small helpers<br/>(dates, levels)"]
    C --> M["main.tsx + App.tsx<br/>start the app,<br/>pick the page"]
```

Remember it like this: **pages show, components are shared, api talks.**

---

## 4. Who talks to whom

```mermaid
flowchart TB
    MAIN["main.tsx<br/>starts everything"] --> APP["App.tsx<br/>which page for this URL?"]
    APP --> AUTH["AuthContext<br/>who is signed in?"]
    APP --> SHELL["Shell<br/>sidebar, top bar,<br/>search, bell"]
    SHELL --> PAGE["a page<br/>(Home, Library, Rentals...)"]
    PAGE --> CLIENT["api/client.ts<br/>api.resources.get(id)"]
    AUTH --> CLIENT
    CLIENT --> HTTP["api/http.ts<br/>the only file<br/>that calls fetch"]
    HTTP --> SERVER["server on port 4000"]
```

---

## 5. What happens when you click

Example: a student clicks **"This helped me"** on a file.

```mermaid
sequenceDiagram
    actor Student
    participant Page as Page (ResourceDetail.tsx)
    participant Api as api/client.ts + http.ts
    participant Server as Server

    Student->>Page: clicks "This helped me"
    Page->>Api: api.resources.rate(id)
    Api->>Server: POST /api/resources/id/rate (with the cookie)
    Server->>Server: checks: signed in? downloaded it? first time?
    Server-->>Api: OK
    Api-->>Page: OK
    Page->>Student: shows "Thanks" message
    Page->>Page: "this data is old" (invalidate)
    Page->>Api: reloads the file
    Api-->>Page: new count
    Page->>Student: helpful count goes up
```

**Every button in the app works like this.**

---

## 6. Every page has the same 4 moods

```mermaid
flowchart LR
    A["Asking for data"] --> B{"What came back?"}
    B -- "still waiting" --> L["grey boxes<br/>(skeleton)"]
    B -- "error" --> E["red error box"]
    B -- "nothing" --> N["'Nothing yet' message"]
    B -- "data" --> D["the real content"]
```

---

## 7. Signing in

```mermaid
flowchart LR
    U["Student opens a page"] --> Q{"Signed in?"}
    Q -- "no" --> LOG["go to /login<br/>(and remember the page)"]
    LOG --> OK["correct password"]
    OK --> BACK["go back to that page"]
    Q -- "yes" --> SHOW["show the page"]
```

- The server gives a **cookie**. The browser sends it with every request by itself. JavaScript cannot read it, so a bad script cannot steal it.
- **Log out** = the server cancels the cookie, and the app forgets everything it had (good for shared lab computers).
- If the server ever says "you are not signed in" (401), the app goes back to the login page.
- Hiding pages in React is only for a nice screen. **The server checks everything again.**

---

## 8. Staying fresh

```mermaid
flowchart LR
    T1["every 15 seconds"] --> N["check notifications<br/>(the bell)"]
    T2["every 20 seconds"] --> X["check my XP<br/>(shows +XP when it grows)"]
    C["after any change"] --> R["reload what changed"]
```

There is no live connection. The app just asks again, which is simple and fast enough for one campus.

---

## 9. Light and dark

```mermaid
flowchart LR
    H["index.html<br/>tiny script runs first"] --> D{"saved theme?"}
    D -- "dark" --> DK["add class 'dark' to the page"]
    D -- "light" --> LT["no class"]
    DK --> CSS["index.css swaps<br/>all colors at once"]
```

The script runs **before** React, so there is no white flash.

---

## 10. Run it in VS Code

Open the `SMUhub` folder in VS Code, then open two terminals (**Terminal > New Terminal**, then the **+** button).

```mermaid
flowchart LR
    T1["Terminal 1<br/>cd server<br/>npm run dev"] --> S["backend on<br/>localhost:4000"]
    T2["Terminal 2<br/>cd client<br/>npx pnpm dev"] --> F["frontend on<br/>localhost:5173"]
    F -- "Vite sends /api to" --> S
```

Then open `http://localhost:5173`. Ctrl + C stops a terminal.

**First time only:**
1. Install Node.js 20+ and MongoDB.
2. `cd server`, then `npm install`, then `cp .env.example .env` (Windows: `copy`).
3. In `server/.env`, fill in `MONGODB_URI` (like `mongodb://localhost:27017/SMUhub`), `JWT_SECRET` (any long text) and `SEED_PASSWORD`.
4. `npm run seed` to create test students (emails are in the README).
5. `cd client`, then `npx pnpm install`.

| Problem | Fix |
| --- | --- |
| "Cannot reach the server" | Terminal 1 is not running. |
| "could not start on port 4000" | The backend is already running somewhere. Stop the other one. |
| Cannot connect to MongoDB | Start MongoDB (Mac: `brew services start mongodb-community`). |

---

## 11. Quick answers

| They ask | You say |
| --- | --- |
| What did you use? | React + TypeScript, built with Vite, styled with Tailwind, TanStack Query for data, React Router for pages. |
| How is the code organised? | `pages/` show, `components/` are shared, `api/` talks to the server. |
| How does the frontend talk to the backend? | Pages call `api/client.ts`, which calls `http.ts`, which sends JSON to `/api/...` with the login cookie. |
| Where is the login token? | In a cookie JavaScript cannot read (`httpOnly`). Never in `localStorage`. |
| Is hiding pages your security? | No. The server checks every request. |
| Is checking forms in the browser enough? | No. It only gives a faster message. The server checks again. |
| How do lists stay up to date? | After a change we mark old data as stale and it reloads. Bell every 15 s, XP every 20 s. |
| Why not WebSockets? | Asking again on a timer is simpler and fast enough for one campus. |
| How does dark mode work? | One `dark` class on the page swaps all colors. A small script sets it before React loads. |
| Is it accessible? | Works with the keyboard, has a skip link, labels for screen readers, good contrast, less motion if asked. |
| Hardest bug? | Login kept spinning. Clearing all memory also erased "who is signed in". Now we keep that one and clear the rest. |
| How did you test it? | No automated frontend tests in the repo (the 219 tests are for the API). We drove a real browser with Playwright through every screen with two accounts, and checked light, dark, desktop and phone. |
| How do you add a page? | New file in `pages/`, a function in `api/client.ts`, a `<Route>` in `App.tsx`, a link in `Shell.tsx`. |

---

## 12. Remember these 6 things

1. **pages show, components are shared, api talks.**
2. Only `http.ts` talks to the server.
3. The login cookie is invisible to JavaScript.
4. After a change: mark old data stale, it reloads by itself.
5. The browser checks are for comfort, the server checks are for safety.
6. Frontend on port 5173, backend on port 4000.
