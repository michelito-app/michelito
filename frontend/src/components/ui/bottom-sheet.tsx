import { X } from 'lucide-react'
import { useEffect, useId, useRef, type ReactNode } from 'react'
import { FOCUS } from '@/components/summary/styles'
import { t } from '@/i18n'
import { currentOpener } from '@/lib/opener'
import { useBackCloses } from '@/lib/sheetHistory'
import { lockScroll } from '@/lib/scrollLock'
import { cn } from '@/lib/utils'
import { SHEET_SHADOW, TITLE } from './surfaces'

interface BottomSheetProps {
  title: string
  onClose: () => void
  children: ReactNode
  /** Extra classes for the content area. */
  className?: string
  /** On a phone it takes the whole screen (a long form). */
  full?: boolean
}

/** Modal sheet that rises from the bottom (native `<dialog>`, like `Modal`): focus is trapped
 * and returned to the opener, Escape and a tap outside close it, the background is inert. It
 * opens when mounted; the caller unmounts it to close it. The page behind does not scroll while it
 * is open. The browser's Back closes it (it owns one history entry while open, taken out again
 * when it closes another way); a link inside it should `replace`, so the entry does not stay
 * behind the new page. No drag gestures. */
export function BottomSheet({ title, onClose, children, className, full }: BottomSheetProps) {
  const ref = useRef<HTMLDialogElement>(null)
  const titleId = useId()
  useBackCloses(onClose)

  useEffect(() => {
    const dialog = ref.current
    const opener = currentOpener()
    if (dialog && !dialog.open) dialog.showModal()
    const unlock = lockScroll()
    return () => {
      unlock()
      dialog?.close()
      if (opener?.isConnected) opener.focus({ preventScroll: true })
    }
  }, [])

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      aria-modal="true"
      data-bottom-sheet=""
      onCancel={(event) => {
        // A sheet opened from inside this one (nested in its tree) handles its own Escape.
        if (event.target !== event.currentTarget) return
        event.preventDefault()
        onClose()
      }}
      // The dialog itself only receives the click on its backdrop (the content fills it).
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose()
      }}
      className={cn(
        'mx-0 mt-auto mb-0 flex max-h-[90dvh] w-full max-w-none flex-col overflow-hidden rounded-t-card border-0 bg-card p-0 text-ink backdrop:bg-black/30 not-open:hidden md:mx-auto md:max-w-[560px]',
        SHEET_SHADOW,
        full && 'max-md:h-dvh max-md:max-h-dvh max-md:rounded-none',
      )}
    >
      <div className="flex shrink-0 items-center justify-between gap-3 border-b border-line px-4 py-1.5">
        <h2 id={titleId} className={cn('min-w-0', TITLE)}>
          {title}
        </h2>
        <button
          type="button"
          aria-label={t('common.close')}
          onClick={onClose}
          className={cn(
            '-mr-2 flex size-11 shrink-0 items-center justify-center rounded-full text-ink-soft hover:bg-chip',
            FOCUS,
          )}
        >
          <X size={18} aria-hidden="true" />
        </button>
      </div>
      <div
        className={cn(
          'flex min-h-0 flex-col gap-4 overflow-y-auto overscroll-contain px-4 pt-4 pb-[max(16px,env(safe-area-inset-bottom))]',
          className,
        )}
      >
        {children}
      </div>
    </dialog>
  )
}
