import '@fontsource/inter/400.css'
import '@fontsource/inter/500.css'
import '@fontsource/inter/600.css'
import '@fontsource/inter/700.css'
import './index.css'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router'
import { App } from './App'
import { CrashScreen } from './components/CrashScreen'
import { ErrorBoundary } from './components/ErrorBoundary'
import { ModeGate } from './components/demo/ModeGate'
import { registerServiceWorker } from './lib/serviceWorker'

const queryClient = new QueryClient({
  defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false } },
})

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

registerServiceWorker()
