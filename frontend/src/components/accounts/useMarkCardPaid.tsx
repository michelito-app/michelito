import { useCallback, useState } from 'react'
import type { CardDue } from '@/lib/today'
import { useCardPaid } from '@/lib/todayQueries'
import { type Notice, NoticeToast } from './NoticeToast'

/** "Already paid" for the cards due, with the note that offers to undo it or says why it failed. */
export function useMarkCardPaid() {
  const paid = useCardPaid()
  const [notice, setNotice] = useState<Notice | null>(null)
  const dismiss = useCallback(() => setNotice(null), [])

  const send = (card: CardDue, isPaid: boolean) =>
    paid.mutate(
      { key: card.key, dueDate: card.due_date, paid: isPaid },
      {
        onSuccess: () => setNotice(isPaid ? { kind: 'paid', card } : null),
        onError: (error) => setNotice({ kind: 'failed', card, message: error.message }),
      },
    )

  return {
    markPaid: (card: CardDue) => send(card, true),
    isPending: (card: CardDue) => paid.isPending && paid.variables?.key === card.key,
    toast: notice && <NoticeToast notice={notice} undoing={paid.isPending} onUndo={send} onClose={dismiss} />,
  }
}
