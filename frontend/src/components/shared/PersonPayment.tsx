import { useState } from 'react'
import { BottomSheet } from '@/components/ui/bottom-sheet'
import { t } from '@/i18n'
import { balanceTone, groupBalanceText } from '@/lib/ledger'
import type { Person } from '@/lib/sharedApi'
import { useGroup } from '@/lib/sharedQueries'
import { PaymentSheet } from './PaymentSheet'
import { LIST_CARD, ROW_BUTTON } from './styles'

/** "Record payment" from a person (the person page, and "Paid me" / "I paid" on the home): in
 * their only group with a balance, or after choosing one. The sheet comes filled in with the whole
 * balance, the person and today's date; it records nothing until the user confirms. */
export function PersonPayment({ person, onClose }: { person: Person; onClose: () => void }) {
  const owing = person.groups.filter((g) => !g.archived && balanceTone(g.balance) !== 'settled')
  const [chosen, setChosen] = useState<number | null>(
    owing.length === 1 ? owing[0].group_id : person.groups.length === 1 ? person.groups[0].group_id : null,
  )
  const group = useGroup(chosen)
  if (chosen === null) {
    return (
      <BottomSheet title={t('shared.person.chooseGroup')} onClose={onClose}>
        <ul className={LIST_CARD}>
          {person.groups.map((row) => (
            <li key={row.group_id}>
              <button type="button" onClick={() => setChosen(row.group_id)} className={ROW_BUTTON}>
                <span className="min-w-0 flex-1 truncate text-[15px] font-bold">{row.group_name}</span>
                <span className="shrink-0 text-[13px] text-ink-soft tabular-nums">{groupBalanceText(row.balance)}</span>
              </button>
            </li>
          ))}
        </ul>
      </BottomSheet>
    )
  }
  if (!group.data) return null
  return <PaymentSheet group={group.data} personId={person.id} onClose={onClose} />
}
