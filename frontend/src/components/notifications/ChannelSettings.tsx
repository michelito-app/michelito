import { useQueryClient } from '@tanstack/react-query'
import { useEffect, useId, useState } from 'react'
import { LoadError } from '@/components/LoadError'
import { FOCUS, PANEL } from '@/components/summary/styles'
import { Button } from '@/components/ui/button'
import { t } from '@/i18n'
import { install, installedHere, installView, isAndroid, useInstallPrompt } from '@/lib/install'
import {
  CHECK_WAIT_MS,
  currentSubscription,
  disablePush,
  enablePush,
  environment,
  PushDenied,
  type PushInfo,
  pushKey,
  pushSupport,
  refreshSubscription,
  sendTest,
  setEmailChannel,
  settleWithin,
  usePushInfo,
} from '@/lib/push'
import { cn } from '@/lib/utils'

/** This device: unknown until the browser answers, then on, off or blocked by the person. */
type DeviceState = 'checking' | 'on' | 'off' | 'blocked'

function errorText(failure: unknown): string {
  return failure instanceof Error ? failure.message : String(failure)
}

/** Settings → notifications, where they go: the daily email (account-wide) and push on this device. */
export function ChannelSettings() {
  const info = usePushInfo()
  return (
    <section aria-labelledby="notification-channels" className="flex flex-col gap-2">
      <h3 id="notification-channels" className="text-sm font-semibold">
        {t('notifications.channels.title')}
      </h3>
      {info.error ? (
        <LoadError what={t('notifications.what')} error={info.error} onRetry={() => void info.refetch()} />
      ) : (
        info.data && (
          <ul className={cn(PANEL, 'flex flex-col divide-y divide-line')}>
            <EmailRow info={info.data} />
            <DeviceRow publicKey={info.data.public_key} />
            <InstallRow />
          </ul>
        )
      )}
    </section>
  )
}

function EmailRow({ info }: { info: PushInfo }) {
  const client = useQueryClient()
  const id = useId()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // The switch moves in the same click (the cache's update lands a moment later); the server's
  // answer, or a reload after a failure, settles it.
  const [pending, setPending] = useState<boolean | null>(null)
  const checked = pending ?? info.email

  async function change(enabled: boolean) {
    setBusy(true)
    setError(null)
    setPending(enabled)
    try {
      const saved = await setEmailChannel(enabled)
      client.setQueryData(pushKey, saved)
      setPending(saved.email)
    } catch (failure) {
      setError(errorText(failure))
      setPending(null)
      await client.invalidateQueries({ queryKey: pushKey })
    } finally {
      setBusy(false)
    }
  }

  return (
    <li className="flex min-h-11 items-start gap-3 px-5 py-4">
      <input
        id={id}
        type="checkbox"
        role="switch"
        aria-checked={checked}
        aria-describedby={`${id}-hint`}
        data-testid="notification-channel-email"
        checked={checked}
        disabled={busy}
        onChange={(event) => void change(event.target.checked)}
        className={cn('mt-0.5 size-5 shrink-0 accent-primary', FOCUS)}
      />
      <div className="flex min-w-0 flex-col gap-0.5">
        <label htmlFor={id} className="text-sm font-medium">
          {t('notifications.channels.email.title')}
        </label>
        <p id={`${id}-hint`} className="text-sm text-muted-foreground">
          {t('notifications.channels.email.hint')}
        </p>
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
      </div>
    </li>
  )
}

function DeviceRow({ publicKey }: { publicKey: string }) {
  const support = pushSupport(environment())
  const [state, setState] = useState<DeviceState>('checking')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (support !== 'supported') return
    let alive = true
    settleWithin(refreshSubscription(publicKey), CHECK_WAIT_MS, false)
      .then((on) => {
        if (!alive) return
        if (on) setState('on')
        else setState(Notification.permission === 'denied' ? 'blocked' : 'off')
      })
      .catch(() => alive && setState('off'))
    return () => {
      alive = false
    }
  }, [support, publicKey])

  async function act(work: () => Promise<DeviceState | void>, done?: string) {
    setBusy(true)
    setError(null)
    setMessage(null)
    try {
      const next = await work()
      if (next) setState(next)
      if (done) setMessage(done)
    } catch (failure) {
      if (failure instanceof PushDenied) setState('blocked')
      else setError(errorText(failure))
    } finally {
      setBusy(false)
    }
  }

  return (
    <li data-testid="notification-device" className="flex flex-col gap-2 px-5 py-4">
      <div className="flex flex-col gap-0.5">
        <p className="text-sm font-medium">{t('notifications.channels.device.title')}</p>
        <p className="text-sm text-muted-foreground">{deviceHint(support, state)}</p>
      </div>
      {support === 'supported' && state !== 'checking' && state !== 'blocked' && (
        <div className="flex flex-wrap gap-2">
          {state === 'off' ? (
            <Button
              type="button"
              disabled={busy}
              onClick={() =>
                void act(async () => {
                  await enablePush(publicKey)
                  return 'on'
                }, t('notifications.channels.device.enabled'))
              }
              className="h-11 rounded-full px-4"
            >
              {t('notifications.channels.device.enable')}
            </Button>
          ) : (
            <>
              <Button
                type="button"
                disabled={busy}
                onClick={() =>
                  void act(async () => {
                    const found = await currentSubscription()
                    if (!found) return 'off'
                    await sendTest(found.endpoint)
                  }, t('notifications.channels.device.testSent'))
                }
                className="h-11 rounded-full px-4"
              >
                {t('notifications.channels.device.test')}
              </Button>
              <Button
                type="button"
                variant="secondary"
                disabled={busy}
                onClick={() =>
                  void act(async () => {
                    await disablePush()
                    return 'off'
                  }, t('notifications.channels.device.disabled'))
                }
                className="h-11 rounded-full px-4"
              >
                {t('notifications.channels.device.disable')}
              </Button>
            </>
          )}
        </div>
      )}
      <p role="status" className="min-h-5 text-sm text-ink-2">
        {message ?? ''}
      </p>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
    </li>
  )
}

/** Chrome and Edge (Android, desktops) offer installing the app; the offer, while there is one,
 * becomes a button here, since the browser's own menu entry is easy to miss. */
function InstallRow() {
  const offer = useInstallPrompt()
  const [accepted, setAccepted] = useState(false)
  const [installed, setInstalled] = useState(false)
  useEffect(() => {
    let live = true
    void installedHere().then((value) => live && setInstalled(value))
    return () => {
      live = false
    }
  }, [])
  const env = environment()
  const view = installView({
    standalone: env.standalone,
    offered: offer !== null,
    accepted,
    installed,
    android: isAndroid(env.userAgent),
  })
  if (view === 'none') return null
  const hint = {
    offer: t('notifications.channels.install.hint'),
    done: t('notifications.channels.install.done'),
    installed: t('notifications.channels.install.installed'),
    manual: t('notifications.channels.install.manual'),
  }[view]
  return (
    <li data-testid="notification-install" className="flex flex-col gap-2 px-5 py-4">
      <div className="flex flex-col gap-0.5">
        <p className="text-sm font-medium">{t('notifications.channels.install.title')}</p>
        <p className="text-sm text-muted-foreground">{hint}</p>
      </div>
      {view === 'offer' && (
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            variant="secondary"
            onClick={() => void install().then(setAccepted)}
            className="h-11 rounded-full px-4"
          >
            {t('notifications.channels.install.action')}
          </Button>
        </div>
      )}
    </li>
  )
}

function deviceHint(support: ReturnType<typeof pushSupport>, state: DeviceState): string {
  if (support === 'needsInstall') return t('notifications.channels.device.install')
  if (support === 'unsupported') return t('notifications.channels.device.unsupported')
  if (state === 'blocked') return t('notifications.channels.device.blocked')
  if (state === 'on') return t('notifications.channels.device.on')
  return t('notifications.channels.device.hint')
}
