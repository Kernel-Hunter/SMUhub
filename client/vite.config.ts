/**
 * Settings for Vite, the tool that runs the development server and builds the app for production.
 * This file runs in Node.js when you start Vite (pnpm dev / pnpm build). It never reaches the browser.
 */
// Vite helpers: defineConfig gives type checking for the settings, loadEnv reads the .env files.
import { defineConfig, loadEnv } from 'vite'
// Plugin that lets Vite compile React JSX and reload components instantly while you edit.
import react from '@vitejs/plugin-react'
// Plugin that runs Tailwind CSS 4 and creates the CSS for the classes used in the code.
import tailwindcss from '@tailwindcss/vite'
// Turns a file:// URL into a normal file path, used for the "@" alias below.
import { fileURLToPath } from 'node:url'

// Vite calls this function with the current mode ('development' or 'production').
export default defineConfig(({ mode }) => {
  // Read the .env files of this folder for that mode. The '' prefix means "load every variable",
  // not only the VITE_ ones, which is why API_PROXY_TARGET below can be read.
  const env = loadEnv(mode, process.cwd(), '')
  return {
    // Turn on the React and Tailwind plugins.
    plugins: [react(), tailwindcss()],
    // "@" is a shortcut for the src folder, so code can write '@/auth/AuthContext' instead of '../../auth/AuthContext'.
    resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
    // Settings of the development server only.
    server: {
      // The app is opened at http://localhost:5173.
      port: 5173,
      // Proxy: every request to /api/* is forwarded to the Express backend (API_PROXY_TARGET, or
      // http://localhost:4000 by default). The browser only talks to localhost:5173, so the session
      // cookie stays first-party (it belongs to the same site as the page).
      proxy: { '/api': { target: env.API_PROXY_TARGET || 'http://localhost:4000' } },
    },
  }
})
