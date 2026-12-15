/**
 * db.ts: opens and closes the connection to MongoDB through Mongoose.
 *
 * Where it fits: index.ts calls connectDb() once at start-up, before the HTTP server starts listening. After that,
 * every model in models/ uses this shared connection. The seed script and the tests also connect and disconnect here.
 *
 * It also turns the driver's cryptic connection errors into a message that tells the developer what to fix,
 * without ever printing the database password.
 */
// Mongoose is the library that maps MongoDB documents to JavaScript objects with schemas (see models/).
import mongoose from 'mongoose'

/** Host part of a MongoDB URI, without the credentials, safe to print in logs. */
export function describeUri(uri: string): string {
  // Skip "mongodb://" or "mongodb+srv://", skip an optional "user:password@", then capture the host up to "/" or "?".
  const m = /^mongodb(?:\+srv)?:\/\/(?:[^@/]*@)?([^/?]+)/.exec(uri)
  // If the URI does not match, use a neutral description rather than risk printing it.
  return m ? m[1] : 'the configured MongoDB server'
}

/** Turns a driver error into a message that says what to fix. Never includes the password. */
export function explainConnectionError(err: unknown, uri: string): string {
  // The original error text from the MongoDB driver.
  const raw = err instanceof Error ? err.message : String(err)
  // MongoDB errors often carry a numeric code (18 and 8000 mean authentication failed).
  const code = (err as { code?: unknown } | null)?.code
  const host = describeUri(uri)
  // Builds the final message: what went wrong, what to do, and the driver text with any "user:pass@" replaced by "<credentials>@".
  const fix = (why: string, hint: string) => `Cannot connect to MongoDB at ${host}: ${why}\n  -> ${hint}\n  (driver: ${raw.replace(/\/\/[^@\s]*@/g, '//<credentials>@')})`

  // mongodb+srv URLs need a DNS SRV lookup to find the servers; some networks block it.
  if (/querySrv|_mongodb\._tcp/i.test(raw)) {
    return fix(
      'the DNS SRV lookup failed.',
      'Check the cluster host in MONGODB_URI. Some networks or DNS servers block SRV records: try another network, or set your DNS to 8.8.8.8 / 1.1.1.1.',
    )
  }
  // Wrong username or password.
  if (code === 18 || code === 8000 || /auth(entication)? failed|bad auth/i.test(raw)) {
    return fix(
      'authentication failed.',
      'Check the username and password in MONGODB_URI (Atlas > Database Access). Special characters in the password must be URL-encoded (e.g. @ -> %40).',
    )
  }
  // No server answered: on Atlas this is usually the IP access list, locally MongoDB is not running.
  if (/whitelist|IP.*access list|Could not connect to any servers/i.test(raw) || (err instanceof Error && err.name === 'MongooseServerSelectionError')) {
    return fix(
      'no server answered in time.',
      host.endsWith('.mongodb.net')
        ? 'Most likely your IP address is not allowed: add it in Atlas > Network Access, then retry.'
        : 'Make sure MongoDB is running and reachable at this address.',
    )
  }
  // Anything else: generic advice.
  return fix('unexpected error.', 'Check MONGODB_URI in server/.env.')
}

/** Connects Mongoose to the database. Throws a readable error if it cannot. Returns the open connection. */
export async function connectDb(uri: string) {
  // strictQuery: filters on fields that are not in the schema are ignored, so a typo in a query cannot match unexpected data.
  mongoose.set('strictQuery', true)
  try {
    // Give up after 10 seconds instead of the 30-second default, so a wrong setting is reported quickly.
    await mongoose.connect(uri, { serverSelectionTimeoutMS: 10000 })
  } catch (err) {
    // Replace the driver error with our explanation, but keep the original as "cause" for debugging.
    throw new Error(explainConnectionError(err, uri), { cause: err })
  }
  return mongoose.connection
}

/** Closes the connection, so scripts and tests can exit cleanly. */
export async function disconnectDb() {
  await mongoose.disconnect()
}
