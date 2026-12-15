/**
 * Type declarations for Vite environment variables (import.meta.env).
 *
 * Where it fits: Vite reads VITE_* values from .env files at build time and puts them on import.meta.env.
 * This file only tells TypeScript which variables exist and their types, so a typo is a compile error.
 * Used by api/http.ts (VITE_API_URL) and api/auth.ts (VITE_ALLOWED_EMAIL_DOMAINS). It produces no code.
 */
// Pulls in Vite's own types (import.meta.env.DEV, asset imports like *.svg, and so on).
/// <reference types="vite/client" />

// The custom variables of this project. Only names that start with VITE_ are exposed to the browser.
interface ImportMetaEnv {
  /** Backend origin, e.g. http://localhost:4000. Leave empty in dev to use the Vite proxy. */
  readonly VITE_API_URL?: string
  /** Comma-separated SMU email domains, mirrors ALLOWED_EMAIL_DOMAINS on the server. */
  readonly VITE_ALLOWED_EMAIL_DOMAINS?: string
}

// Attaches the variables above to import.meta.env so TypeScript knows its shape.
interface ImportMeta {
  readonly env: ImportMetaEnv
}
