/**
 * lib/serial.ts: a tiny "one at a time per key" lock, used against race conditions.
 *
 * The problem: two requests from the same student arrive at the same moment. Both read "you earned 95 XP today,
 * the cap is 100", both decide they may add 10, and both write. The cap is broken. This is a race condition.
 * The fix: run such check-then-write code through serialize() with a key like `xp:<userId>`. Calls with the same
 * key wait in a queue and run one after the other; calls with different keys still run in parallel.
 *
 * Where it fits: lib/xp.ts and some routes wrap their "check a limit, then write" steps in serialize().
 */

/**
 * Runs `fn` after every earlier call with the same key has settled, so parallel requests cannot all pass a check
 * (a cap, a count) before any of them writes. Keys are namespaced by the caller, e.g. `xp:<user>`, `post:<user>`.
 * Holds for a single server process only: several instances would need a transaction or a counter document.
 * Never nest two calls with the same key: the inner one would wait for the outer one forever.
 */
// key -> the promise of the last queued job for that key (the tail of the queue). Kept in memory.
const queues = new Map<string, Promise<unknown>>()

export function serialize<T>(key: string, fn: () => Promise<T>): Promise<T> {
  // Start fn after the previous job for this key finishes, whether it succeeded or failed (fn is both handlers),
  // so one failed request does not block the next. If the queue is empty, start right away.
  const run = (queues.get(key) ?? Promise.resolve()).then(fn, fn)
  // A version of run that never rejects, so the next job in the queue always waits for completion, not for an error.
  const tail = run.then(() => {}, () => {})
  // This job is now the end of the queue.
  queues.set(key, tail)
  // When it finishes and nobody queued after it, remove the key so the Map does not grow forever (no memory leak).
  void tail.then(() => { if (queues.get(key) === tail) queues.delete(key) })
  // The caller gets fn's own result or error.
  return run
}
