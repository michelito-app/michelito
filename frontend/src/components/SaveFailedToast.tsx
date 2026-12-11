import { type Mutation, useQueryClient } from '@tanstack/react-query'
import { X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { FOCUS } from '@/components/summary/styles'
import { Button } from '@/components/ui/button'
import { t } from '@/i18n'
import { browserOnline, isNetworkError } from '@/lib/connection'
import { isSilent } from '@/lib/silentMutation'
import { cn } from '@/lib/utils'

interface Failure {
  mutation: Mutation
  /** The phone had no signal when it failed: the change never left, so sending it again cannot
   * apply it twice. With signal the request may have arrived and only its answer got lost. */
  unsent: boolean
}

/** A change that got no answer from the server: says so wherever it happened, even where the
 * control that sent it shows no error of its own. When it never left the phone it offers to send
 * it again; when it may have arrived, it says to check first instead. Not over an open dialog:
 * there the form itself shows the failure and its button is the retry. */
export function SaveFailedToast() {
  const client = useQueryClient()
  const [failed, setFailed] = useState<Failure | null>(null)

  useEffect(() => {
    return client.getMutationCache().subscribe((event) => {
      if (event.type !== 'updated') return
      const { mutation } = event
      // A background mark (discovery's «seen»): the person changed nothing, so nothing to say.
      if (isSilent(mutation)) return
      if (mutation.state.status === 'error' && isNetworkError(mutation.state.error)) {
        if (document.querySelector('dialog[open]') === null) {
          setFailed({ mutation, unsent: !browserOnline() })
        }
        return
      }
      // Sent again (from here or from its own control): the note has nothing left to say.
      setFailed((current) => (current?.mutation === mutation ? null : current))
    })
  }, [client])

  if (failed === null) return null
  const retry = () => {
    // The outcome shows through the cache: this note again, or gone.
    failed.mutation.execute(failed.mutation.state.variables).catch(() => {})
  }
  return (
    <div
      role="alert"
      data-testid="save-failed"
      // Keeps the page from reloading for a new build while this is waiting (lib/serviceWorker).
      data-unsaved=""
      className="fixed inset-x-3 bottom-[calc(var(--bottom-bar)+env(safe-area-inset-bottom)+0.75rem)] z-40 mx-auto flex max-w-md items-center gap-3 rounded-card bg-ink py-2.5 pr-2 pl-4 text-ground shadow-[0_24px_64px_-16px_rgba(6,18,16,0.4)] md:bottom-6"
    >
      <div className="flex min-w-0 flex-1 flex-col">
        <p className="text-sm font-semibold">
          {failed.unsent ? t('common.offline.notSaved') : t('common.offline.maybeSaved')}
        </p>
        <p className="text-xs opacity-80">
          {failed.unsent ? t('common.offline.notSavedHint') : t('common.offline.maybeSavedHint')}
        </p>
      </div>
      {failed.unsent && (
        <Button
          variant="secondary"
          className="h-11 shrink-0 rounded-full px-4 text-sm font-semibold"
          onClick={retry}
        >
          {t('common.retry')}
        </Button>
      )}
      <button
        type="button"
        aria-label={t('common.offline.dismiss')}
        className={cn('flex size-11 shrink-0 items-center justify-center rounded-full', FOCUS)}
        onClick={() => setFailed(null)}
      >
        <X size={18} aria-hidden="true" />
      </button>
    </div>
  )
}
