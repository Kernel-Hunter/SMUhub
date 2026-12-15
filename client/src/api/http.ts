/**
 * Thin fetch wrapper for the real SMUhub API (server/).
 * Requests go to VITE_API_URL when set, otherwise to the same origin (/api), which the Vite dev
 * server proxies to the backend. The session lives in an HttpOnly cookie, hence credentials: 'include'.
 *
 * Where it fits: main.tsx -> providers -> App routes -> Shell -> pages -> api client (client.ts, auth.ts)
 * -> http.ts (this file) -> server. Every network request of the app goes through http() below, so
 * error handling and the "session ended" signal live in one place. Pages never call fetch themselves.
 */
// Backend origin without a trailing slash, so `${BASE}/api/...` never has "//". Empty string = same origin.
const BASE = (import.meta.env.VITE_API_URL ?? '').replace(/\/$/, '')

/** Error with a stable code the UI can branch on (e.g. 'email_not_verified'). */
export class ApiError extends Error {
  /** Machine-readable reason, e.g. 'bad_title' or 'email_not_verified'. The message is for people, the code is for code. */
  code: string
  // super(message) fills the normal Error.message, then we add our code.
  constructor(code: string, message: string) { super(message); this.code = code }
}

/** An ApiError that came back from the server, so it also has the HTTP status (401, 404, 429...). 0 means no answer at all. */
export class HttpError extends ApiError {
  /** HTTP status code of the response. */
  status: number
  constructor(status: number, code: string, message: string) { super(code, message); this.status = status }
}

/** Full URL of an API path, for links the browser follows itself (file downloads). */
export const apiUrl = (path: string) => `${BASE}${path}`

/** JSON by default. A FormData body is sent as multipart, untouched: the browser sets the Content-Type and boundary. */
// <T> is the shape of the JSON we expect back. The caller chooses it, e.g. http<{ me: Me }>('/api/me').
export async function http<T>(path: string, init: { method?: string; body?: unknown } = {}): Promise<T> {
  // True for file uploads. Those must not be turned into JSON.
  const form = init.body instanceof FormData
  // Declared outside try so we can use it after the try/catch.
  let res: Response
  // The request options below:
  // - method: GET unless the caller says otherwise.
  // - credentials 'include': send the session cookie, also when the API is on another origin.
  // - headers: say "this is JSON" only when we really send a JSON body (not for GET, not for uploads).
  // - body: nothing, the FormData as is, or the object turned into a JSON string.
  try {
    res = await fetch(apiUrl(path), {
      method: init.method ?? 'GET',
      credentials: 'include',
      headers: init.body !== undefined && !form ? { 'Content-Type': 'application/json' } : undefined,
      body: init.body === undefined ? undefined : form ? (init.body as FormData) : JSON.stringify(init.body),
    })
  } catch {
    // fetch only throws when there is no answer at all (server down, no Wi-Fi). Status 0 marks that case.
    throw new HttpError(0, 'network', 'Cannot reach the server. Check that the backend is running.')
  }
  // 204 No Content (e.g. logout, delete): there is no JSON to read.
  if (res.status === 204) return undefined as T
  // Read the JSON body. If the body is not JSON (a proxy error page), use null instead of crashing.
  const data = await res.json().catch(() => null)
  // Any status outside 200-299 is an error.
  if (!res.ok) {
    // The session ended (expired, password reset elsewhere): let the app drop everything it cached for this student.
    // Auth routes answer 401 for a wrong password, which is not a lost session.
    if (res.status === 401 && !path.startsWith('/api/auth/')) window.dispatchEvent(new Event('smuhub:signed-out'))
    // The server sends errors as { error: { code, message } }. Fall back to generic values if it did not.
    const err = data?.error
    throw new HttpError(res.status, err?.code ?? 'http_error', err?.message ?? `Error ${res.status}. Try again.`)
  }
  // Success: hand back the parsed JSON with the type the caller asked for.
  return data as T
}
