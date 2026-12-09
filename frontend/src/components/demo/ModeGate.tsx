import { useQueryClient } from '@tanstack/react-query'
import { type ReactNode, useCallback, useEffect, useState } from 'react'
import { BootSplash } from '@/components/BootSplash'
import { SignedOut } from '@/components/hosted/SignedOut'
import { NoticePage } from '@/components/notifications/NoticePage'
import { OfflineScreen } from '@/components/OfflineScreen'
import { Button } from '@/components/ui/button'
import { t } from '@/i18n'
import { SIGNED_OUT_EVENT } from '@/lib/api'
import { isNetworkError } from '@/lib/connection'
import { type ModeInfo, ModeContext, fetchMode, isDemo, isHosted, startSession } from '@/lib/demo'
import { takeInviteToken, takeLinkToken } from '@/lib/hosted'
import { takeNoticeToken } from '@/lib/notifications'

type Boot =
  | { state: 'loading' }
  | { state: 'ready'; mode: ModeInfo }
  | { state: 'failed'; message: string }
  /** No answer at all: the app opened without signal. `retrying`: asking again right now. */
  | { state: 'offline'; retrying: boolean; tries: number }

/** Asks for the mode before showing the app. In the demo, when the visitor has no copy yet, it
 * asks for one (`POST /api/demo/session`) before any screen asks for data. When the server knows
 * nothing about modes (404: an old one) it goes on as local; another error shows a retry. In
 * hosted mode without a session it shows the signed-out page and the sign-in instead of the app;
 * when a session ends (any 401) it forgets every cached answer and asks again. */
// The desktop link is taken out of the address once per page load, whatever the mode or session
// (a StrictMode double render must not lose it).
let taken: { token: string | null } | null = null
function initialLink(): string | null {
  taken ??= { token: takeLinkToken() }
  return taken.token
}
// The same for an invitation link (`#invite=…`): signed in, it is simply dropped.
let takenInvite: { token: string | null } | null = null
function initialInvite(): string | null {
  takenInvite ??= { token: takeInviteToken() }
  return takenInvite.token
}
// The same for a notification email's link (`#notice=…`).
let takenNotice: { token: string | null } | null = null
function initialNotice(): string | null {
  takenNotice ??= { token: takeNoticeToken() }
  return takenNotice.token
}

export function ModeGate({ children }: { children: ReactNode }) {
  const [link] = useState(initialLink)
  const [invite] = useState(initialInvite)
  const [notice, setNotice] = useState(initialNotice)
  const [boot, setBoot] = useState<Boot>({ state: 'loading' })
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    let alive = true
    async function load() {
      const mode = await fetchMode()
      if (isDemo(mode) && !mode.session) await startSession()
      const session = isHosted(mode) ? mode.session : true
      if (alive) setBoot({ state: 'ready', mode: { ...mode, session } })
    }
    load().catch((error: Error) => {
      if (!alive) return
      if (isNetworkError(error)) {
        setBoot((current) => ({
          state: 'offline',
          retrying: false,
          tries: current.state === 'offline' ? current.tries + 1 : 0,
        }))
      } else setBoot({ state: 'failed', message: error.message })
    })
    return () => {
      alive = false
    }
  }, [attempt])

  const queryClient = useQueryClient()
  // Hosted: another account's (or no) data must never stay on screen after a session changes.
  const reload = useCallback(() => {
    queryClient.clear()
    setAttempt((n) => n + 1)
  }, [queryClient])
  // Without signal: the screen stays while it asks again (no flash of the start-up one).
  const retryOffline = useCallback(() => {
    setBoot((current) => (current.state === 'offline' ? { ...current, retrying: true } : current))
    setAttempt((n) => n + 1)
  }, [])
  const signedIn = boot.state === 'ready' && isHosted(boot.mode) && boot.mode.session

  useEffect(() => {
    if (!signedIn) return
    window.addEventListener(SIGNED_OUT_EVENT, reload)
    return () => window.removeEventListener(SIGNED_OUT_EVENT, reload)
  }, [signedIn, reload])

  useEffect(() => {
    if (boot.state === 'ready' && isDemo(boot.mode) && boot.mode.name) {
      document.title = t('demo.titleSuffix', { name: boot.mode.name })
    }
  }, [boot])

  if (boot.state === 'loading') return <BootSplash />
  if (boot.state === 'offline') {
    return (
      <OfflineScreen retrying={boot.retrying} failedAgain={boot.tries > 0} onRetry={retryOffline} />
    )
  }
  if (boot.state === 'failed') {
    return (
      <div role="alert" className="mx-auto flex max-w-md flex-col gap-4 p-10">
        <p className="text-base font-semibold">{t('demo.gate.failed')}</p>
        <p className="text-sm text-muted-foreground">{boot.message}</p>
        <Button className="h-11 self-start px-4" onClick={() => setAttempt((n) => n + 1)}>
          {t('demo.gate.retry')}
        </Button>
      </div>
    )
  }
  // A notification email's link works with or without a session: its token is the proof.
  if (isHosted(boot.mode) && notice) {
    return <NoticePage token={notice} onClose={() => setNotice(null)} />
  }
  if (isHosted(boot.mode) && !boot.mode.session) {
    return <SignedOut mode={boot.mode} link={link} invite={invite} onSignedIn={reload} />
  }
  return <ModeContext.Provider value={boot.mode}>{children}</ModeContext.Provider>
}
