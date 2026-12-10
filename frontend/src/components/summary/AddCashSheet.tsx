import { CashEntryForm } from '@/components/cashBox/CashEntryForm'
import { BottomSheet } from '@/components/ui/bottom-sheet'
import { Modal } from '@/components/ui/modal'
import { Skeleton } from '@/components/ui/skeleton'
import { t } from '@/i18n'
import { localToday } from '@/lib/cashBox'
import { useCashBox } from '@/lib/queries'
import { useIsMobile } from '@/lib/useMobile'

/** What the header's «+» opens: "I spent cash / I received cash" (amount, concept, date,
 * "Repeat"), the same form the floating «+ Cash» button used to open. A copy of `QuickCash`'s
 * dialog, which that file does not export. */
export function AddCashSheet({ onClose }: { onClose: () => void }) {
  const mobile = useIsMobile()
  const box = useCashBox()
  const body = box.data ? (
    <CashEntryForm kind="expense" box={box.data} today={localToday()} switchable untitled onDone={onClose} />
  ) : (
    <Skeleton className="h-64 rounded-xl" />
  )
  if (mobile) {
    return (
      <BottomSheet title={t('cashBox.quick.title')} onClose={onClose} full>
        {body}
      </BottomSheet>
    )
  }
  return (
    <Modal title={t('cashBox.quick.title')} onClose={onClose}>
      {body}
    </Modal>
  )
}
