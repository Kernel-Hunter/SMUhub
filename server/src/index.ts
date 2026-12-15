/**
 * index.ts: the entry point of the API server (what "npm run dev" or "npm start" runs).
 *
 * Order of start-up: load server/.env -> validate the config (config/env.ts) -> connect to MongoDB (db.ts)
 * -> build the Express app (app.ts) -> listen on the port. Each request then follows
 * app.ts middleware -> requireAuth -> route -> lib/model -> MongoDB.
 *
 * If any step fails, the server prints the reason and exits instead of running half-configured.
 */
// Side-effect import: copies the variables from server/.env into process.env before anything reads them.
import 'dotenv/config'
// Reads and validates the environment variables.
import { loadConfig } from './config/env.js'
// Opens the MongoDB connection.
import { connectDb } from './db.js'
// Builds the Express application with all middleware and routes.
import { createApp } from './app.js'

/** Starts the server: config, then database, then HTTP. */
async function main() {
  // Throws at once if a variable is missing or invalid.
  const config = loadConfig()
  // Wait for the database before accepting requests, so no request arrives while MongoDB is not ready.
  await connectDb(config.mongoUri)
  const app = createApp(config)
  // Start listening for HTTP requests on the configured port.
  // Express 5 passes a start-up error (for example "port already in use") to this callback instead of throwing,
  // so we check it: otherwise a second API would print "listening" while the old one keeps answering.
  app.listen(config.port, (err?: Error) => {
    if (err) {
      console.error(`SMUhub API could not start on port ${config.port}: ${err.message}`)
      process.exit(1)
    }
    console.log(`SMUhub API listening on http://localhost:${config.port} (${config.env})`)
  })
}

// If start-up fails (bad config, database unreachable), print only the readable message and exit with code 1
// so the hosting platform knows the start failed.
main().catch((err) => {
  console.error(err instanceof Error ? err.message : err)
  process.exit(1)
})
