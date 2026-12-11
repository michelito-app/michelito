import { ChevronRight } from 'lucide-react'
import { useId } from 'react'
import { Link } from 'react-router'
import { Headline } from '@/components/calm/Headline'
import { StatusPill } from '@/components/calm/StatusPill'
import { BUTTON_QUIET, CARD, CARD_BODY, FIGURE, FOCUS, NOTE } from '@/components/calm/styles'
import { t } from '@/i18n'
import { amountText, isCreditCard } from '@/lib/accounts'
import {
  changePill,
  duePill,
  headlineSub,
  headlineTitle,
  missingPill,
  rowCaption,
  worthPill,
} from '@/lib/accountsOverview'
import type { Account, CashBox, Loan, NetWorth, NetWorthGroup } from '@/lib/api'
import { CASH_BOX_KEY } from '@/lib/cashBox'
import { displayName } from '@/lib/displayName'
import { formatMoney } from '@/lib/links'
import { balanceText as loanBalance, loanAccountKey, remainingLine } from '@/lib/loans'
import { formatDop } from '@/lib/money'
import { holdingChange, loanNotice } from '@/lib/netWorth'
import { reportsHref } from '@/lib/reportTabs'
import type { CardDue } from '@/lib/today'
import { cn } from '@/lib/utils'
import { AccountGroupCard, AccountRow } from './AccountGroupCard'
import { useMarkCardPaid } from './useMarkCardPaid'
import { OwedCard } from './OwedCard'

interface AccountsOverviewProps {
  accounts: readonly Account[]
  loans: readonly Loan[]
  cash: CashBox | null
  worth: NetWorth
  cardsDue: readonly CardDue[]
  /** The server's today when known (captions compare due dates with it). */
  today: string
  month: string
}

/** The Accounts screen without an account chosen: the sentence with what the user has and owes,
 * net worth in one compact card, every account grouped in cards, and a link to Reports → Net
 * worth for its chart and breakdown. */
export function AccountsOverview({ accounts, loans, cash, worth, cardsDue, today, month }: AccountsOverviewProps) {
  const total = (...groups: NetWorthGroup[]) =>
    worth.groups.filter((g) => groups.includes(g.group)).reduce((sum, g) => sum + g.total_cents, 0)
  const change = (key: string) => holdingChange(worth.holdings, key)
  const paid = useMarkCardPaid()
  const cards = accounts.filter(isCreditCard)
  const banks = accounts.filter((a) => !isCreditCard(a))
  // A closed investment (nothing left to recover) has no row.
  const investments = worth.holdings.filter((h) => h.group === 'investments' && (h.value_cents ?? 0) > 0)
  const owed = worth.holdings.filter((h) => h.group === 'owed' || h.group === 'owing')
  const accountHref = (key: string) => `?account=${encodeURIComponent(key)}`

  return (
    <div className="mx-auto flex w-full max-w-2xl min-w-0 flex-col gap-3.5">
      <Headline
        title={headlineTitle(worth)}
        sub={headlineSub(cardsDue, accounts)}
        className="mb-2"
        intro="accounts"
      />
      <WorthCard worth={worth} />
      <div data-testid="account-groups" className="flex min-w-0 flex-col gap-3.5">
        {cards.length > 0 && (
          <AccountGroupCard title={t('accounts.group.cards')} total={total('cards')}>
            {cards.map((account) => {
              const due = cardsDue.find((card) => card.key === account.key)
              return (
                <AccountRow
                  key={account.key}
                  to={accountHref(account.key)}
                  name={displayName(account.label)}
                  caption={rowCaption(account, today, due !== undefined)}
                  balances={statementBalances(account)}
                  pills={[due === undefined ? null : duePill(due), missingPill(account)]}
                  action={
                    due !== undefined && (
                      <button
                        type="button"
                        aria-label={t('accounts.calm.alreadyPaidNamed', { name: displayName(account.label) })}
                        disabled={paid.isPending(due)}
                        onClick={() => paid.markPaid(due)}
                        className={BUTTON_QUIET}
                      >
                        {t('accounts.calm.alreadyPaid')}
                      </button>
                    )
                  }
                />
              )
            })}
          </AccountGroupCard>
        )}
        {loans.length > 0 && (
          <AccountGroupCard title={t('accounts.group.loans')} total={total('loans')}>
            {loans.map((loan) => {
              const notice = loanNotice(loan, today)
              return (
                <AccountRow
                  key={loan.id}
                  testId="loan-account"
                  to={accountHref(loanAccountKey(loan.id))}
                  name={loan.name}
                  caption={remainingLine(loan)}
                  balances={[loanBalance(loan)]}
                  pills={[notice === null ? null : { tone: 'watch', text: notice }]}
                />
              )
            })}
          </AccountGroupCard>
        )}
        {(banks.length > 0 || cash !== null) && (
          <AccountGroupCard title={t('accounts.list.others')} total={total('banks', 'cash')}>
            {banks.map((account) => (
              <AccountRow
                key={account.key}
                to={accountHref(account.key)}
                name={displayName(account.label)}
                caption={rowCaption(account, today, false)}
                balances={statementBalances(account)}
                pills={[changePill(change(account.key), 'asset'), missingPill(account)]}
              />
            ))}
            {cash !== null && (
              <AccountRow
                testId="cash-account"
                to={accountHref(CASH_BOX_KEY)}
                name={t('cashBox.title')}
                caption={t('accounts.list.cashHint')}
                balances={cashBalances(cash)}
                pills={[changePill(change(CASH_BOX_KEY), 'asset')]}
              />
            )}
          </AccountGroupCard>
        )}
        {investments.length > 0 && (
          <AccountGroupCard title={t('accounts.group.investments')} total={total('investments')}>
            {investments.map((h) => (
              <AccountRow
                key={`${h.key}-${h.currency}`}
                to="/investments"
                name={h.label}
                caption={t('accounts.row.investmentHint')}
                balances={[h.value_cents === null ? '—' : formatMoney(h.value_cents, h.currency)]}
                pills={[changePill(h.change_dop_cents, 'asset')]}
              />
            ))}
          </AccountGroupCard>
        )}
        {owed.length > 0 && <OwedCard holdings={owed} />}
      </div>
      <Link
        to={reportsHref('worth', month, null)}
        className={cn(
          'mx-auto inline-flex min-h-11 items-center gap-1 rounded-full px-3 text-[14px] font-bold text-teal no-underline transition-colors hover:bg-chip',
          FOCUS,
        )}
      >
        {t('accounts.calm.seeWorth')}
        <ChevronRight size={16} strokeWidth={2.4} aria-hidden="true" />
      </Link>
      {paid.toast}
    </div>
  )
}

/** Net worth in one line: the label, the amount in Figure type and the change as a pill. */
function WorthCard({ worth }: { worth: NetWorth }) {
  const titleId = useId()
  const pill = worthPill(worth)
  return (
    <section
      aria-labelledby={titleId}
      data-testid="net-worth"
      className={cn(CARD, CARD_BODY, 'flex flex-wrap items-center justify-between gap-x-3 gap-y-2')}
    >
      <div className="flex min-w-0 flex-col gap-0.5">
        <h2 id={titleId} className={NOTE}>
          {t('accounts.netWorth.title')}
        </h2>
        <span data-testid="net-worth-total" className={FIGURE}>
          {formatDop(worth.net_cents)}
        </span>
      </div>
      {pill !== null && <StatusPill tone={pill.tone}>{pill.text}</StatusPill>}
      {worth.unconverted && <p className={cn(NOTE, 'w-full')}>{t('accounts.netWorth.unconverted')}</p>}
    </section>
  )
}

/** A statement account's latest balance per currency (a card's is what it owes). */
function statementBalances(account: Account): string[] {
  return account.latest.map((line) => amountText(line.balance_cents, line.currency))
}

/** The cash box's balance per currency (RD$ 0 when it is empty). */
function cashBalances(cash: CashBox): string[] {
  const shown = cash.balances.filter((b) => b.amount_cents !== 0)
  if (shown.length === 0) return [formatDop(0)]
  return shown.map((b) => formatMoney(b.amount_cents, b.currency))
}
