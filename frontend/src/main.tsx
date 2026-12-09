import '@fontsource/barlow/400.css'
import '@fontsource/barlow/500.css'
import '@fontsource/barlow/600.css'
import '@fontsource/barlow/700.css'
import '@fontsource/barlow-condensed/600.css'
import '@fontsource/barlow-condensed/700.css'
import '@fontsource/barlow-condensed/800.css'
import './index.css'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router'
import { App } from './App'
import { CrashScreen } from './components/CrashScreen'
import { ErrorBoundary } from './components/ErrorBoundary'
import { ModeGate } from './components/demo/ModeGate'
import { browserOnline } from './lib/connection'
import { captureInstallPrompt } from './lib/install'
import { requestFonts } from './lib/fonts'
import { MEMORY_MS, shouldRetry } from './lib/queryPolicy'
import { refreshOnReturn } from './lib/refreshOnReturn'
import { registerServiceWorker } from './lib/serviceWorker'
import { startTheme } from './lib/theme'

// A dropped request is tried again by itself (lib/queryPolicy). Coming back to the app is handled
// by refreshOnReturn, not by the library's own focus refetch, which would also fire with no network.
// Answers stay in memory (never on the device) for a while after their screen is left, so going
// back shows them at once. Without signal a query waits for it by itself; a change does not: it
// fails there and then and says so (SaveFailedToast), instead of being sent behind the person's
// back whenever the signal returns.
const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: (failures, error) => shouldRetry(failures, error, browserOnline()),
      refetchOnWindowFocus: false,
      gcTime: MEMORY_MS,
    },
    mutations: { networkMode: 'always' },
  },
})
startTheme() // theme.js already painted it; this keeps it right from here on
refreshOnReturn(queryClient)
captureInstallPrompt() // before the browser's offer, which comes right after start-up
requestFonts()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary fallback={(error) => <CrashScreen error={error} standalone />}>
      <QueryClientProvider client={queryClient}>
        <ModeGate>
          <BrowserRouter>
            <App />
          </BrowserRouter>
        </ModeGate>
      </QueryClientProvider>
    </ErrorBoundary>
  </StrictMode>,
)

registerServiceWorker(() => queryClient.isMutating() > 0)
