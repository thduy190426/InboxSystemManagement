import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { PersistQueryClientProvider } from '@tanstack/react-query-persist-client'
import { GoogleOAuthProvider } from '@react-oauth/google'
import './i18n'
import './style.css'
import './styles/tour.css'
import './styles/story.css'
import { App } from './App'
import { ErrorBoundary } from './components/ui/ErrorBoundary'
import { ThemeProvider } from './components/providers/ThemeProvider'
import { Toaster } from 'sonner'
import { queryClient, queryClientPersister } from './services/core/queryClient'

window.addEventListener('vite:preloadError', () => {
  const isReloading = sessionStorage.getItem('vite-preload-error-reload')
  if (!isReloading) {
    sessionStorage.setItem('vite-preload-error-reload', 'true')
    window.location.reload()
  }
})

if ('serviceWorker' in navigator) {
  navigator.serviceWorker.addEventListener('message', (event) => {
    if (event.data && event.data.type === 'MESSAGES_SYNCED') {
      queryClient.invalidateQueries({ queryKey: ['messages'] })
      queryClient.invalidateQueries({ queryKey: ['conversations'] })
    }
  })
}

const GOOGLE_CLIENT_ID = import.meta.env.VITE_GOOGLE_CLIENT_ID || ''

const appTree = (
  <ErrorBoundary sectionName="Root">
    <PersistQueryClientProvider client={queryClient} persistOptions={{ persister: queryClientPersister }}>
      <ThemeProvider>
        <App />
        <Toaster richColors position="top-right" expand={true} visibleToasts={5} />
      </ThemeProvider>
    </PersistQueryClientProvider>
  </ErrorBoundary>
)

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {GOOGLE_CLIENT_ID ? (
      <GoogleOAuthProvider clientId={GOOGLE_CLIENT_ID}>{appTree}</GoogleOAuthProvider>
    ) : (
      <GoogleOAuthProvider clientId="unconfigured.apps.googleusercontent.com">{appTree}</GoogleOAuthProvider>
    )}
  </StrictMode>,
)
