/**
 * Type declarations for the Vite environment variables (import.meta.env).
 *
 * Where it fits: Vite reads VITE_* values from .env files at build time and puts them on import.meta.env.
 * This file only tells TypeScript which variables exist and what type they have, so a typo in a name is a
 * compile error. Used by api/http.ts (VITE_API_URL) and api/auth.ts (VITE_ALLOWED_EMAIL_DOMAINS).
 * A ".d.ts" file holds only types: it produces no JavaScript.
 */
// Pulls in Vite's own types (import.meta.env.DEV, imports of files like *.svg, and so on).
// This "triple-slash" line must stay above all code to work.
/// <reference types="vite/client" />

// The custom variables of this project. Only names that start with VITE_ are given to the browser code.
// "readonly" means the code cannot change them, and "?" means they may be missing.
interface ImportMetaEnv {
  /** Backend origin, e.g. http://localhost:4000. Leave it empty in development to use the Vite proxy. */
  readonly VITE_API_URL?: string
  /** Comma-separated SMU email domains. Same list as ALLOWED_EMAIL_DOMAINS on the server. */
  readonly VITE_ALLOWED_EMAIL_DOMAINS?: string
}

// Adds the variables above to import.meta.env, so TypeScript knows its shape.
// (TypeScript merges this interface with the built-in ImportMeta of the same name.)
interface ImportMeta {
  readonly env: ImportMetaEnv
}
