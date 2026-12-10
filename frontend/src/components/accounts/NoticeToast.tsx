import { UndoToast } from '@/components/calm/UndoToast'
import { t } from '@/i18n'
import { displayName } from '@/lib/displayName'
import type { CardDue } from '@/lib/today'

export type Notice = { kind: 'paid'; card: CardDue } | { kind: 'failed'; card: CardDue; message: string }

interface NoticeToastProps {
  notice: Notice
  undoing: boolean
  onUndo: (card: CardDue, isPaid: boolean) => void
  onClose: () => void
}

/** The note after "Already paid": it offers to undo it, or says why it failed. */
export function NoticeToast({ notice, undoing, onUndo, onClose }: NoticeToastProps) {
  const name = displayName(notice.card.label)
  if (notice.kind === 'failed') {
    return (
      <UndoToast isError message={t('accounts.calm.paidFailed', { name, message: notice.message })} onClose={onClose} />
    )
  }
  return (
    <UndoToast
      message={t('accounts.calm.paidToast', { name })}
      undoing={undoing}
      onUndo={() => onUndo(notice.card, false)}
      onClose={onClose}
    />
  )
}
