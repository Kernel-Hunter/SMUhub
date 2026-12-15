/**
 * app.ts: builds the Express application (the HTTP server logic) for SMUhub.
 *
 * Where it fits: every HTTP request goes through this file first.
 *   request -> app.ts global middleware (helmet, cors, JSON body, cookies, CSRF check)
 *           -> requireAuth (only on protected paths) -> a router in routes/ -> lib/ helpers and models/ -> MongoDB
 *           -> errorHandler (turns any thrown error into a JSON answer)
 *
 * Who uses it: index.ts calls createApp() to start the real server, and the tests call it to send fake
 * requests with supertest without opening a network port.
 */
// createHash computes SHA-256 hashes; we use it to build Content Security Policy hashes of inline scripts.
import { createHash } from 'node:crypto'
// existsSync checks if the built web app is there; readFileSync reads its index.html once at start-up.
import { existsSync, readFileSync } from 'node:fs'
// path joins folder and file names in a way that works on every operating system.
import path from 'node:path'
// fileURLToPath turns an ES module URL (import.meta.url) into a normal file path.
import { fileURLToPath } from 'node:url'
// Express is the web framework: it receives HTTP requests and routes them to our handlers.
import express from 'express'
// cookie-parser reads the Cookie header and fills req.cookies, which requireAuth needs for the session cookie.
import cookieParser from 'cookie-parser'
// cors controls which other websites (origins) the browser lets call this API.
import cors from 'cors'
// helmet sets many security HTTP headers at once (CSP, no sniffing, frame protection, HSTS...).
import helmet from 'helmet'
// The validated configuration type built by config/env.ts.
import type { Config } from './config/env.js'
// HttpError is our error with a status code; notFound and errorHandler are the last two middleware.
import { HttpError, errorHandler, notFound } from './lib/errors.js'
// requireAuth checks the session cookie and loads the signed-in user into req.user.
import { requireAuth } from './middleware/requireAuth.js'
// Middleware that limit what alumni accounts can do (see middleware/blockAlumni.ts).
import { blockAlumni, blockAlumniWrites } from './middleware/blockAlumni.js'
// One router per feature. Each one is a mini Express app that handles the paths below its prefix.
import { authRouter } from './routes/auth.js'
import { questionsRouter } from './routes/questions.js'
import { eventsRouter } from './routes/events.js'
import { announcementsRouter } from './routes/announcements.js'
import { rentalsRouter } from './routes/rentals.js'
import { meRouter } from './routes/me.js'
import { leaderboardRouter } from './routes/leaderboard.js'
import { usersRouter } from './routes/users.js'
import { voiceRouter } from './routes/voice.js'
import { resourcesRouter } from './routes/resources.js'
import { coursesRouter } from './routes/courses.js'
import { notificationsRouter } from './routes/notifications.js'

/** Builds the Express app without starting it, so tests can drive it with supertest. */
export function createApp(config: Config) {
  // Create an empty Express application.
  const app = express()
  // Store the config on the app so any middleware can read it with req.app.locals.config (requireAuth does).
  app.locals.config = config
  // Hide the "X-Powered-By: Express" header so attackers do not learn which framework we run.
  app.disable('x-powered-by')
  // Behind a reverse proxy (Render, Nginx...) the real client IP is in X-Forwarded-For. Trusting the right number
  // of proxies makes req.ip correct for rate limits and req.secure correct for HTTPS-only cookies.
  if (config.trustProxy) app.set('trust proxy', config.trustProxy)

  // In production the API also serves the built web app, so both share one origin and the session cookie stays first-party.
  const web = loadWebApp(config)
  // helmet adds security headers. When we serve the web app, the Content Security Policy only allows scripts from
  // our own origin plus the exact inline scripts we hashed, so an injected <script> tag will not run (XSS defence).
  app.use(helmet(web ? { contentSecurityPolicy: { directives: { scriptSrc: ["'self'", ...web.scriptHashes] } } } : undefined))
  // CORS: only the SMUhub front end (CLIENT_URL) may call the API from a browser, and it may send cookies (credentials).
  app.use(cors({ origin: config.clientUrl, credentials: true }))
  // Parse JSON request bodies into req.body. The 10 kB limit stops someone from sending huge bodies to waste memory.
  app.use(express.json({ limit: '10kb' }))
  // Parse cookies into req.cookies so requireAuth can read the session cookie.
  app.use(cookieParser())

  // Cross-site request forgery: the SameSite=Lax cookie already stops other websites, but not another site on the
  // same parent domain (another *.smu.tn app), and body-less POSTs such as votes ran whatever their Content-Type.
  // A browser always says where a state-changing request comes from, so refuse anything not sent by SMUhub itself.
  app.use('/api', (req, _res, next) => {
    // Reading methods change nothing on the server, so they cannot be used for CSRF: let them through.
    if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') return next()
    // Origin is the site that sent the request; Sec-Fetch-Site is the browser's own label (same-origin, same-site, cross-site).
    const origin = req.get('origin'), site = req.get('sec-fetch-site')
    // Sent by our front end (for example the Vite dev server on another port): accept.
    if (origin && origin === config.clientUrl) return next()
    // Foreign if the browser says another site sent it, or if the Origin is neither our front end nor this server itself.
    const foreign = site === 'cross-site' || site === 'same-site' || (!!origin && origin !== `${req.protocol}://${req.get('host')}`)
    // next(error) jumps to errorHandler with a 403; next(undefined) continues normally.
    next(foreign ? new HttpError(403, 'cross_site', 'This request did not come from SMUhub.') : undefined)
  })

  // Public health check used by hosting platforms to see that the server is alive. No login needed.
  app.get('/api/health', (_req, res) => { res.json({ ok: true }) })
  // Sign-up, login, logout, password reset. Public on purpose: you cannot be signed in before you log in.
  app.use('/api/auth', authRouter(config))
  // Every router below is protected: requireAuth runs first and answers 401 if there is no valid session.
  app.use('/api/questions', requireAuth, questionsRouter())
  app.use('/api/events', requireAuth, eventsRouter())
  app.use('/api/announcements', requireAuth, announcementsRouter())
  // Rentals are for current students only: blockAlumni refuses every alumni request with 403.
  app.use('/api/rentals', requireAuth, blockAlumni, rentalsRouter())
  app.use('/api/me', requireAuth, meRouter())
  app.use('/api/leaderboard', requireAuth, leaderboardRouter())
  app.use('/api/users', requireAuth, usersRouter())
  // Campus Voice: alumni may read (GET) but blockAlumniWrites refuses their posts, replies and votes.
  app.use('/api/voice', requireAuth, blockAlumniWrites, voiceRouter())
  app.use('/api/courses', requireAuth, coursesRouter())
  app.use('/api/notifications', requireAuth, notificationsRouter())
  // Multipart uploads are parsed inside this router (multer), after requireAuth: express.json's 10 kB limit does not apply to them.
  app.use('/api/resources', requireAuth, resourcesRouter())

  // Only when a built web app was found (production): serve the React files from the same server.
  if (web) {
    // Vite fingerprints everything in /assets, so those files can be cached for a year.
    app.use('/assets', express.static(path.join(web.dir, 'assets'), { index: false, immutable: true, maxAge: '1y' }))
    // Other static files (icons, manifest) change between releases, so they are cached for one hour only.
    app.use(express.static(web.dir, { index: false, maxAge: '1h' }))
    // Every other non-API path is a client-side route: answer with the app shell.
    // The regex matches any path that does not start with /api. "no-cache" makes the browser check for a new release.
    app.get(/^\/(?!api(\/|$)).*/, (_req, res) => { res.set('Cache-Control', 'no-cache').type('html').send(web.html) })
  }

  // Nothing matched: answer 404 in our JSON error format.
  app.use(notFound)
  // Must be registered last: Express sends every error passed to next(err) or thrown in a handler here.
  app.use(errorHandler)
  return app
}

/**
 * The built web app (client/dist), when there is one to serve: CLIENT_DIST, or ../client/dist in production.
 * Returns the index.html text and the CSP hashes of its inline scripts (the theme script runs before React).
 */
function loadWebApp(config: Config) {
  // Use CLIENT_DIST if it is set; otherwise, in production only, look for client/dist next to the server folder.
  const dir = config.clientDist ?? (config.env === 'production' ? fileURLToPath(new URL('../../client/dist', import.meta.url)) : undefined)
  // No folder or no index.html: run as an API-only server (normal in development, where Vite serves the front end).
  if (!dir || !existsSync(path.join(dir, 'index.html'))) {
    // In production this is probably a deployment mistake, so warn about it.
    if (config.env === 'production') console.warn(`No built web app at ${dir}: serving the API only. Run the root build first.`)
    return undefined
  }
  // Read index.html once at start-up and keep it in memory, so each page load does not touch the disk.
  const html = readFileSync(path.join(dir, 'index.html'), 'utf8')
  // Find every inline <script> (one without a src attribute) and compute the SHA-256 of its content.
  // The CSP then allows exactly these scripts and nothing else that is inline.
  const scriptHashes = [...html.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/g)]
    .map((m) => `'sha256-${createHash('sha256').update(m[1]).digest('base64')}'`)
  return { dir, html, scriptHashes }
}
