import { X } from 'lucide-react'
import { useEffect, useId, useRef, type ReactNode } from 'react'
import { FOCUS } from '@/components/summary/styles'
import { t } from '@/i18n'
import { currentOpener } from '@/lib/opener'
import { cn } from '@/lib/utils'
import { POPOVER_SHADOW, TITLE } from './surfaces'

interface ModalProps {
  title: string
  onClose: () => void
  children: ReactNode
}

/** Native modal dialog (`<dialog>`): traps focus, Escape closes it and the background is inert.
 * It opens when mounted; the caller unmounts it to close it, and focus returns to what was
 * focused when it opened (if still on the page). */
export function Modal({ title, onClose, children }: ModalProps) {
  const ref = useRef<HTMLDialogElement>(null)
  const titleId = useId()

  useEffect(() => {
    const dialog = ref.current
    // On close, focus returns to what opened it (on unmount `close()` no longer returns it: the
    // dialog has left the document).
    const opener = currentOpener()
    if (dialog && !dialog.open) dialog.showModal()
    return () => {
      dialog?.close()
      if (opener?.isConnected) opener.focus()
    }
  }, [])

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      onCancel={(event) => {
        event.preventDefault()
        onClose()
      }}
      className={cn(
        'm-auto w-[min(440px,calc(100vw-32px))] max-w-none rounded-card border-0 bg-card p-0 text-ink backdrop:bg-black/30',
        POPOVER_SHADOW,
      )}
    >
      <div className="flex flex-col gap-4 p-5">
        <div className="flex items-start justify-between gap-3">
          <h2 id={titleId} className={TITLE}>
            {title}
          </h2>
          <button
            type="button"
            aria-label={t('common.close')}
            onClick={onClose}
            className={cn(
              '-mt-2 -mr-2 flex size-11 shrink-0 items-center justify-center rounded-full text-ink-soft hover:bg-chip',
              FOCUS,
            )}
          >
            <X size={18} aria-hidden="true" />
          </button>
        </div>
        {children}
      </div>
    </dialog>
  )
}
