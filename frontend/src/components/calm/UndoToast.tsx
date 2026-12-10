import { X } from 'lucide-react'
import { useEffect } from 'react'
import { t } from '@/i18n'
import { cn } from '@/lib/utils'
import { FOCUS } from './styles'

/** How long a note that went well stays before it goes by itself. */
export const TOAST_MS = 8000

interface UndoToastProps {
  message: string
  /** Absent: nothing to undo (a failure, for example). The caller decides when the note goes. */
  onUndo?: () => void
  /** The undo is on its way: the button waits. */
  undoing?: boolean
  /** A failure: announced as an alert, and it stays until it is closed. */
  isError?: boolean
  onClose: () => void
}

/** The short note above the bottom bar after a one-tap action, with «Undo» and a close button.
 * Pass a stable `onClose`: the timer restarts whenever it or the message changes. */
export function UndoToast({ message, onUndo, undoing = false, isError = false, onClose }: UndoToastProps) {
  useEffect(() => {
    if (isError) return
    const timer = window.setTimeout(onClose, TOAST_MS)
    return () => window.clearTimeout(timer)
  }, [onClose, message, isError])

  return (
    <div
      role={isError ? 'alert' : 'status'}
      data-testid="undo-toast"
      className="fixed inset-x-3 bottom-[calc(var(--bottom-bar)+env(safe-area-inset-bottom)+0.75rem)] z-40 mx-auto flex max-w-md items-center gap-2 rounded-card bg-ink py-1.5 pr-1.5 pl-4 text-ground shadow-card md:bottom-6"
    >
      <p className="min-w-0 flex-1 py-2 text-[14px] font-bold leading-[1.35]">{message}</p>
      {onUndo && (
        <button
          type="button"
          disabled={undoing}
          onClick={onUndo}
          className={cn(
            'inline-flex min-h-11 shrink-0 items-center rounded-full px-3.5 text-[14px] font-extrabold text-teal-light transition-opacity disabled:opacity-50',
            FOCUS,
          )}
        >
          {t('common.toast.undo')}
        </button>
      )}
      <button
        type="button"
        aria-label={t('common.toast.dismiss')}
        onClick={onClose}
        className={cn('flex size-11 shrink-0 items-center justify-center rounded-full', FOCUS)}
      >
        <X size={18} aria-hidden="true" />
      </button>
    </div>
  )
}
