/**
 * lib/errors.ts: one error format for the whole API.
 *
 * Where it fits: routes, middleware and lib helpers throw (or pass to next()) an HttpError when something is
 * wrong for the client (400 bad input, 401 not signed in, 403 forbidden, 404 not found, 409 conflict, 429 too many).
 * app.ts registers notFound and errorHandler last, so every error ends here and the client always receives
 * { error: { code, message } }. The front end shows message to the student and checks code in its logic.
 */
// Express types for a normal middleware and for an error-handling middleware (the one with 4 arguments).
import type { ErrorRequestHandler, RequestHandler } from 'express'

/** An error the API can show to the client as-is. Shape: { error: { code, message } }. */
export class HttpError extends Error {
  // status: HTTP status code. code: short machine-readable name (e.g. "not_found"). message: text for the student.
  // "public" in the constructor creates and fills the status and code properties automatically.
  constructor(public status: number, public code: string, message: string) {
    super(message)
  }
}

/** Last normal middleware in app.ts: reached only when no route matched, so it answers 404. */
export const notFound: RequestHandler = (_req, _res, next) => next(new HttpError(404, 'not_found', 'Route not found.'))

/**
 * Error-handling middleware. Express recognises it by its four arguments (err, req, res, next) and sends every
 * error here. Only errors we created on purpose are shown in detail; anything else becomes a generic 500.
 */
export const errorHandler: ErrorRequestHandler = (err, _req, res, _next) => {
  // Our own errors are safe to show: use their status, code and message.
  if (err instanceof HttpError) {
    res.status(err.status).json({ error: { code: err.code, message: err.message } })
    return
  }
  // Malformed JSON body from express.json()
  // (or a body above the 10 kB limit): the client's fault, so 400, with no internal details.
  if (err?.type === 'entity.parse.failed' || err?.type === 'entity.too.large') {
    res.status(400).json({ error: { code: 'bad_request', message: 'Invalid request.' } })
    return
  }
  // An unexpected bug: log the full error on the server for the developers...
  console.error(err)
  // ...but send only a generic message, so stack traces and database details never leak to the client.
  res.status(500).json({ error: { code: 'server_error', message: 'Server error. Try again later.' } })
}
