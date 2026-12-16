/**
 * A small helper around fetch() that every request of the app goes through.
 * fetch() is the browser's built-in function to call a server over HTTP.
 *
 * Where requests go: to VITE_API_URL when it is set, otherwise to the same origin as the page (/api).
 * An "origin" is the protocol + host + port, e.g. http://localhost:5173. In development the Vite dev server
 * forwards (proxies) /api to the backend, see vite.config.ts.
 *
 * The login session lives in a cookie (a small value the browser stores and sends back to the server by itself).
 * It is HttpOnly, which means JavaScript cannot read it. That is why every request sets credentials: 'include'.
 *
 * Where it fits: main.tsx -> providers -> App routes -> Shell -> pages -> api client (client.ts, auth.ts)
 * -> http.ts (this file) -> server. Pages never call fetch themselves. Because all requests pass through
 * http() below, error handling and the "session ended" signal live in one single place.
 */
// Backend origin without a trailing slash, so `${BASE}/api/...` never contains "//".
// ?? '' means: if the variable is not set, use an empty string, which means "same origin as the page".
const BASE = (import.meta.env.VITE_API_URL ?? '').replace(/\/$/, '')

/** An error with a stable code that the UI can check (for example 'email_not_verified'). */
export class ApiError extends Error {
  /**
   * Machine-readable reason, e.g. 'bad_title' or 'email_not_verified'.
   * The message is for people to read, the code is for the program to compare.
   */
  code: string
  // super(message) fills the normal Error.message, then we store our code next to it.
  constructor(code: string, message: string) { super(message); this.code = code }
}

/**
 * An ApiError that came back from the server, so it also carries the HTTP status (401, 404, 429...).
 * Status 0 means the server did not answer at all.
 */
export class HttpError extends ApiError {
  /** HTTP status code of the response. */
  status: number
  // Pass code and message to ApiError, then store the status.
  constructor(status: number, code: string, message: string) { super(code, message); this.status = status }
}

/** Full URL of an API path. Used for links the browser opens by itself (file downloads). */
export const apiUrl = (path: string) => `${BASE}${path}`

/**
 * Sends one request and returns the parsed JSON answer.
 * The body is sent as JSON by default. A FormData body (a file upload) is sent as multipart form data,
 * untouched: the browser then sets the Content-Type header and the boundary between the parts itself.
 */
// <T> is a generic type: the shape of the JSON we expect back. The caller picks it, e.g. http<{ me: Me }>('/api/me').
// init is optional ({} by default): method defaults to GET and body to nothing.
export async function http<T>(path: string, init: { method?: string; body?: unknown } = {}): Promise<T> {
  // True for file uploads. Those must not be turned into JSON.
  const form = init.body instanceof FormData
  // Declared outside the try block so we can still use it after the try/catch.
  let res: Response
  // The request options below:
  // - method: GET unless the caller says otherwise.
  // - credentials 'include': send the session cookie, also when the API is on another origin.
  // - headers: say "this is JSON" only when we really send a JSON body (not for GET, not for uploads).
  // - body: nothing when there is no body, the FormData as it is for uploads, otherwise the object
  //   turned into a JSON string with JSON.stringify.
  try {
    res = await fetch(apiUrl(path), {
      method: init.method ?? 'GET',
      credentials: 'include',
      headers: init.body !== undefined && !form ? { 'Content-Type': 'application/json' } : undefined,
      body: init.body === undefined ? undefined : form ? (init.body as FormData) : JSON.stringify(init.body),
    })
  } catch {
    // fetch only throws when there is no answer at all (server down, no Wi-Fi). We use status 0 for that case.
    throw new HttpError(0, 'network', 'Cannot reach the server. Check that the backend is running.')
  }
  // 204 means "No Content" (e.g. logout, delete): there is no JSON to read, so return nothing.
  if (res.status === 204) return undefined as T
  // Read the JSON body. If the body is not JSON (for example a proxy error page), use null instead of crashing.
  const data = await res.json().catch(() => null)
  // res.ok is false for any status outside 200-299, which means the request failed.
  if (!res.ok) {
    // 401 means "not signed in": the session ended (expired, or password reset on another device).
    // We fire a browser event named 'smuhub:signed-out'. AuthContext listens to it and drops everything
    // it had saved for this student. Auth routes (/api/auth/...) are skipped, because there a 401 only
    // means "wrong password", not a lost session.
    if (res.status === 401 && !path.startsWith('/api/auth/')) window.dispatchEvent(new Event('smuhub:signed-out'))
    // The server sends errors as { error: { code, message } }. The ?. reads safely even when data is null.
    const err = data?.error
    // Throw with the server's code and message, or generic ones if the server did not send them.
    throw new HttpError(res.status, err?.code ?? 'http_error', err?.message ?? `Error ${res.status}. Try again.`)
  }
  // Success: hand back the parsed JSON with the type the caller asked for.
  return data as T
}
