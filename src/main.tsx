import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { RouterProvider, createRouter } from '@tanstack/react-router'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { ThemeProvider } from 'next-themes'
import { routeTree } from './routeTree.gen'
import './index.css'
import { registerSW } from 'virtual:pwa-register'

// Auto-recover once when a freshly deployed Vercel build invalidates old lazy-loaded chunks
const reloadForChunkError = () => {
  const key = 'contahogar_chunk_reload_at'
  const lastReload = Number(sessionStorage.getItem(key) || '0')
  if (Date.now() - lastReload < 15_000) return
  sessionStorage.setItem(key, String(Date.now()))
  window.location.reload()
}

window.addEventListener('vite:preloadError', (event) => {
  event.preventDefault()
  reloadForChunkError()
})

window.addEventListener('unhandledrejection', (event) => {
  const msg = String((event.reason as any)?.message || event.reason || '')
  if (
    msg.includes('Failed to fetch dynamically imported module') ||
    msg.includes('Importing a module script failed')
  ) {
    event.preventDefault()
    reloadForChunkError()
  }
})

if ('serviceWorker' in navigator) {
  const hadController = Boolean(navigator.serviceWorker.controller)
  let isRefreshing = false

  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadController || isRefreshing) return
    isRefreshing = true
    window.location.reload()
  })

  registerSW({
    immediate: true,
    onRegisteredSW(_swUrl, registration) {
      if (!registration) return
      registration.update().catch(() => {})

      const checkForUpdate = () => {
        if (document.visibilityState === 'visible') {
          registration.update().catch(() => {})
        }
      }

      document.addEventListener('visibilitychange', checkForUpdate)
      window.addEventListener('focus', checkForUpdate)
      window.addEventListener('online', checkForUpdate)
      setInterval(() => {
        registration.update().catch(() => {})
      }, 5 * 60 * 1000)
    },
  })
}

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 1000 * 60 * 5,
      retry: 2,
    },
  },
})

const router = createRouter({
  routeTree,
  context: {
    queryClient,
  },
  defaultPreload: 'intent',
})

declare module '@tanstack/react-router' {
  interface Register {
    router: typeof router
  }
}


createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <ThemeProvider attribute="class" defaultTheme="system" enableSystem>
        <RouterProvider router={router} />
      </ThemeProvider>
    </QueryClientProvider>
  </StrictMode>,
)

