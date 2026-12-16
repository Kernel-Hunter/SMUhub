/**
 * Entry point of the SMUhub web app. Vite loads this file first (index.html points at it).
 *
 * Where it fits: main.tsx -> providers (React Query, toasts, auth, router) -> App routes -> Shell -> pages
 * -> api client -> server. A "provider" is a component that wraps the app and shares something (data,
 * functions) with every component inside it. This file only builds that stack of providers and puts the
 * app into the page. Nobody imports it: it runs once, when the browser opens the site.
 */
// StrictMode runs extra checks in development only (it renders and runs effects twice) to catch bugs early.
import { StrictMode } from 'react'
// createRoot is the React 18+ way to attach a React tree to a real element of the page (a DOM node).
import { createRoot } from 'react-dom/client'
// BrowserRouter keeps the URL in the address bar in sync with the screen React shows.
import { BrowserRouter } from 'react-router-dom'
// TanStack Query (React Query) keeps server data in a cache (a saved copy in memory),
// so pages do not fetch the same thing again and again.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
// Global styles: Tailwind, fonts and our design tokens (named colours and sizes).
// Imported once here so every page gets them.
import './index.css'
// The root component that picks which screen to show (sign-in pages or the signed-in app).
import App from './App'
// Lets any component show a small toast (a short pop-up message) at the bottom of the screen.
import { ToastProvider } from '@/components/ui'
// Knows who is signed in and shares it with the whole app.
import { AuthProvider } from '@/auth/AuthContext'

// One shared cache for all server data. Default options for every query (every read request):
// - staleTime 15 s: data younger than 15 seconds is reused without a new request.
// - retry false: a failed request shows its error at once, instead of silently trying 3 more times.
// - refetchOnWindowFocus false: coming back to the browser tab does not reload every page's data
//   (auth and profile turn it back on for themselves).
const qc = new QueryClient({ defaultOptions: { queries: { staleTime: 15_000, retry: false, refetchOnWindowFocus: false } } })

// Find <div id="root"> from index.html and draw the app inside it. The "!" tells TypeScript the element always exists.
// The order of the providers below matters: a component can only use the providers wrapped around it.
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {/* Outermost: the query cache, because AuthProvider and every page read from it. */}
    <QueryClientProvider client={qc}>
      {/* Toasts sit above auth so AuthProvider can show "+XP" and sign-out messages. */}
      <ToastProvider>
        {/* Auth sits above the router so App can choose its routes based on who is signed in. */}
        <AuthProvider>
          {/* The router wraps App, so App and every page can read and change the URL. */}
          <BrowserRouter><App /></BrowserRouter>
        </AuthProvider>
      </ToastProvider>
    </QueryClientProvider>
  </StrictMode>,
)
