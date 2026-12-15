/**
 * Entry point of the SMUhub web app. Vite loads this file first (index.html points at it).
 *
 * Where it fits: main.tsx -> providers (React Query, toasts, auth, router) -> App routes -> Shell -> pages
 * -> api client -> server. This file only builds the provider stack and mounts the app into the page.
 * Nobody imports it: it runs once when the browser opens the site.
 */
// StrictMode runs extra checks in development (double renders, double effects) to catch bugs early.
import { StrictMode } from 'react'
// createRoot is the React 18+ way to attach a React tree to a real DOM node.
import { createRoot } from 'react-dom/client'
// BrowserRouter keeps the URL in the address bar in sync with the page React shows.
import { BrowserRouter } from 'react-router-dom'
// TanStack Query caches server data so pages do not fetch the same thing again and again.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
// Global styles: Tailwind, fonts and our design tokens. Imported once here so every page gets them.
import './index.css'
// The root component that picks which screen to show (sign-in pages or the signed-in app).
import App from './App'
// Lets any component show a small toast message at the bottom of the screen.
import { ToastProvider } from '@/components/ui'
// Knows who is signed in and shares it with the whole app.
import { AuthProvider } from '@/auth/AuthContext'

// One shared cache for all server data.
// staleTime 15 s: data younger than 15 seconds is reused without a new request.
// retry false: a failed request shows its error at once instead of retrying 3 times in silence.
// refetchOnWindowFocus false: switching tabs does not refetch every page (auth and profile turn it back on themselves).
const qc = new QueryClient({ defaultOptions: { queries: { staleTime: 15_000, retry: false, refetchOnWindowFocus: false } } })

// Find the <div id="root"> from index.html and render the app inside it. The "!" tells TypeScript it always exists.
// The order of providers below matters: a component can only use the providers wrapped around it.
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {/* Outermost: the query cache, because AuthProvider and every page read from it. */}
    <QueryClientProvider client={qc}>
      {/* Toasts sit above auth so AuthProvider can show "+XP" and sign-out messages. */}
      <ToastProvider>
        {/* Auth sits above the router so App can choose routes based on who is signed in. */}
        <AuthProvider>
          {/* The router wraps App so App and every page can read and change the URL. */}
          <BrowserRouter><App /></BrowserRouter>
        </AuthProvider>
      </ToastProvider>
    </QueryClientProvider>
  </StrictMode>,
)
