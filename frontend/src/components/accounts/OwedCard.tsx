import { Link } from 'react-router'
import { SectionCard } from '@/components/calm/SectionCard'
import { CARD_LINK } from '@/components/calm/styles'
import { t } from '@/i18n'
import { balanceLines, owesMe } from '@/lib/accountsOverview'
import type { NetWorthHolding } from '@/lib/api'
import { formatMoney } from '@/lib/links'
import { useSharedHome } from '@/lib/sharedQueries'
import { AccountRow } from './AccountGroupCard'

/** "Owed to you": one row per person with a balance (from Shared), a "See Shared" link; while
 * Shared has not answered (or failed), the totals net worth already has. */
export function OwedCard({ holdings }: { holdings: readonly NetWorthHolding[] }) {
  const shared = useSharedHome()
  const people = (shared.data?.people ?? []).filter((person) => balanceLines(person.balance).length > 0)
  const hasOwed = holdings.some((h) => h.group === 'owed')
  return (
    <SectionCard
      title={hasOwed ? t('accounts.group.owed') : t('accounts.group.owing')}
      aside={
        <Link to="/shared" className={CARD_LINK}>
          {t('accounts.calm.seeShared')}
        </Link>
      }
    >
      <ul className="mt-2.5 flex flex-col">
        {people.length > 0
          ? people.map((person) => (
              <AccountRow
                key={person.id}
                to={`/shared/people/${person.id}`}
                name={person.name}
                caption={
                  owesMe(person.balance)
                    ? t('accounts.calm.sharedGroups', { count: person.group_count })
                    : t('accounts.calm.youOwe')
                }
                balances={balanceLines(person.balance)}
              />
            ))
          : holdings.map((h) => (
              <AccountRow
                key={`${h.key}-${h.currency}`}
                to="/shared"
                name={h.group === 'owed' ? t('accounts.group.owed') : t('accounts.group.owing')}
                caption={t('accounts.row.owedHint')}
                balances={[h.value_cents === null ? '—' : formatMoney(h.value_cents, h.currency)]}
              />
            ))}
      </ul>
    </SectionCard>
  )
}
