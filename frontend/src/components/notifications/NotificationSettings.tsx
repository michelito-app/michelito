import { useQueryClient } from '@tanstack/react-query'
import { useId, useState } from 'react'
import { LoadError } from '@/components/LoadError'
import { ChannelSettings } from '@/components/notifications/ChannelSettings'
import { FOCUS, PANEL } from '@/components/summary/styles'
import { t } from '@/i18n'
import {
  type NotificationKind,
  type Preference,
  kindHint,
  kindTitle,
  notificationsKey,
  ordered,
  setPreference,
  usePreferences,
} from '@/lib/notifications'
import { cn } from '@/lib/utils'
import { SECTION_TITLE } from '@/components/ui/surfaces'

const SECTION_ID = 'notifications'

/** Settings → Avisos (hosted): where notifications go (email, this device) and which kinds are on,
 * for both. Only the card reminder is on until the person turns the others on. */
export function NotificationSettings() {
  const preferences = usePreferences()
  const client = useQueryClient()
  const [busy, setBusy] = useState<NotificationKind | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [saved, setSaved] = useState(false)

  async function change(kind: NotificationKind, enabled: boolean) {
    setBusy(kind)
    setError(null)
    setSaved(false)
    // The switch moves at once; the server's answer (or a reload after a failure) settles it.
    client.setQueryData<Preference[]>(notificationsKey, (found) =>
      (found ?? []).map((p) => (p.kind === kind ? { ...p, enabled } : p)),
    )
    try {
      client.setQueryData(notificationsKey, await setPreference(kind, enabled))
      setSaved(true)
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure))
      await client.invalidateQueries({ queryKey: notificationsKey })
    } finally {
      setBusy(null)
    }
  }

  return (
    <section id={SECTION_ID} aria-labelledby="settings-notifications" className="flex scroll-mt-20 flex-col gap-4">
      <div className="flex flex-col gap-1">
        <h2 id="settings-notifications" className={SECTION_TITLE}>
          {t('notifications.title')}
        </h2>
        <p className="text-sm text-muted-foreground">{t('notifications.lead')}</p>
      </div>
      <ChannelSettings />
      <h3 id="notification-kinds" className="-mb-2 text-sm font-semibold">
        {t('notifications.kinds.title')}
      </h3>
      {preferences.error ? (
        <LoadError
          what={t('notifications.what')}
          error={preferences.error}
          onRetry={() => void preferences.refetch()}
        />
      ) : (
        preferences.data && (
          <ul aria-labelledby="notification-kinds" className={cn(PANEL, 'flex flex-col divide-y divide-line')}>
            {ordered(preferences.data).map((preference) => (
              <KindRow
                key={preference.kind}
                preference={preference}
                disabled={busy !== null}
                onChange={(enabled) => void change(preference.kind, enabled)}
              />
            ))}
          </ul>
        )
      )}
      <p role="status" className="min-h-5 text-sm text-ink-2">
        {saved ? t('notifications.saved') : ''}
      </p>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
    </section>
  )
}

interface KindRowProps {
  preference: Preference
  disabled: boolean
  onChange: (enabled: boolean) => void
}

function KindRow({ preference, disabled, onChange }: KindRowProps) {
  const id = useId()
  const { kind, enabled } = preference
  return (
    <li className="flex min-h-11 items-start gap-3 px-5 py-4">
      <input
        id={id}
        type="checkbox"
        role="switch"
        aria-checked={enabled}
        aria-describedby={`${id}-hint`}
        data-testid={`notification-${kind}`}
        checked={enabled}
        disabled={disabled}
        onChange={(event) => onChange(event.target.checked)}
        className={cn('mt-0.5 size-5 shrink-0 accent-primary', FOCUS)}
      />
      <div className="flex min-w-0 flex-col gap-0.5">
        <label htmlFor={id} className="text-sm font-medium">
          {kindTitle(kind)}
        </label>
        <p id={`${id}-hint`} className="text-sm text-muted-foreground">
          {kindHint(kind)}
        </p>
      </div>
    </li>
  )
}
