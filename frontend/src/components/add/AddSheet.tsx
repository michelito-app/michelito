import { ArrowLeftRight, Banknote, ChevronRight } from 'lucide-react'
import { type ReactNode, useState } from 'react'
import { CashEntryForm } from '@/components/cashBox/CashEntryForm'
import { FOCUS } from '@/components/summary/styles'
import { BottomSheet } from '@/components/ui/bottom-sheet'
import { Modal } from '@/components/ui/modal'
import { Skeleton } from '@/components/ui/skeleton'
import { TransferForm } from '@/components/vouchers/TransferForm'
import { t } from '@/i18n'
import type { Tx } from '@/lib/api'
import { localToday } from '@/lib/cashBox'
import { useCashBox } from '@/lib/queries'
import { useIsMobile } from '@/lib/useMobile'
import { cn } from '@/lib/utils'

export type AddStep = 'choose' | 'transfer' | 'cash'

interface AddSheetProps {
  onClose: () => void
  /** Where it opens: the «What do you want to record?» choice (default) or straight on a form. */
  start?: AddStep
  /** A transfer voucher to edit (opens its form). */
  editing?: Tx
}

/** What the header's «+» opens: it asks «Transfer or cash?» and then shows that form, in one
 * dialog whose title follows the step (a `Modal` on desktop, a full `BottomSheet` on a phone). */
export function AddSheet({ onClose, start = 'choose', editing }: AddSheetProps) {
  const mobile = useIsMobile()
  const [step, setStep] = useState<AddStep>(editing ? 'transfer' : start)
  const title = stepTitle(step, editing)
  const body =
    step === 'choose' ? (
      <Chooser onChoose={setStep} />
    ) : step === 'transfer' ? (
      <TransferForm today={localToday()} editing={editing} onDone={onClose} />
    ) : (
      <CashForm onDone={onClose} />
    )
  if (mobile) {
    return (
      <BottomSheet title={title} onClose={onClose} full>
        {body}
      </BottomSheet>
    )
  }
  return (
    <Modal title={title} onClose={onClose}>
      {body}
    </Modal>
  )
}

function stepTitle(step: AddStep, editing: Tx | undefined): string {
  if (step === 'cash') return t('cashBox.quick.title')
  if (step === 'transfer') return editing ? t('vouchers.form.editTitle') : t('vouchers.add.transfer')
  return t('vouchers.add.title')
}

/** «Transferencia» or «Efectivo», and how to send a voucher's image instead. */
function Chooser({ onChoose }: { onChoose: (step: AddStep) => void }) {
  return (
    <div className="flex flex-col gap-2">
      <Option
        icon={<ArrowLeftRight size={20} aria-hidden="true" />}
        title={t('vouchers.add.transfer')}
        hint={t('vouchers.add.transferHint')}
        onClick={() => onChoose('transfer')}
      />
      <Option
        icon={<Banknote size={20} aria-hidden="true" />}
        title={t('vouchers.add.cash')}
        hint={t('vouchers.add.cashHint')}
        onClick={() => onChoose('cash')}
      />
      <p className="mt-1 rounded-tile bg-ground px-3 py-2.5 text-[13px] leading-snug text-ink-soft">
        {t('vouchers.add.imageHint')}
      </p>
    </div>
  )
}

interface OptionProps {
  icon: ReactNode
  title: string
  hint: string
  onClick: () => void
}

function Option({ icon, title, hint, onClick }: OptionProps) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        'flex min-h-16 w-full items-center gap-3 rounded-tile bg-ground px-3.5 py-3 text-left transition-colors hover:bg-chip',
        FOCUS,
      )}
    >
      <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-teal text-on-teal">
        {icon}
      </span>
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="text-[15px] font-bold text-ink">{title}</span>
        <span className="text-[13px] leading-snug text-ink-soft">{hint}</span>
      </span>
      <ChevronRight size={18} className="shrink-0 text-ink-soft" aria-hidden="true" />
    </button>
  )
}

/** "I spent cash / I received cash" (amount, concept, date, "Repeat"). */
function CashForm({ onDone }: { onDone: () => void }) {
  const box = useCashBox()
  if (!box.data) return <Skeleton className="h-64 rounded-card" />
  return (
    <CashEntryForm kind="expense" box={box.data} today={localToday()} switchable untitled onDone={onDone} />
  )
}
