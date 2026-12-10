// The «Cuotas» screen (pure logic): loans and installment plans together, what is owed and paid a
// month, the next installments and the texts. The server computes each loan and plan
// (src/michelito/web/loans.py and installments.py); this only adds them up and words them.
import { LOCALE, t } from '@/i18n'
import type { CurrencyCents, InstallmentPlan, Loan, RecurringItem } from './api'
import { formatMoney, moneyList } from './links'
import { formatDop, NBSP, unbreakableDop } from './money'
import { joinPhrases } from './summary'
import { monthName, monthPhrase, monthShortName } from './months'
import { tileDate } from './calm'
import { rateText } from './loans'

/** A plan with this many installments left or fewer gets the "2 installments left" pill, and
 * counts as ending soon in the headline. */
export const FEW_LEFT = 2
/** How many tiles "Coming up" shows. */
export const COMING_UP = 3

const DOP = 'DOP'
const USD = 'USD'

export function isPlanFinished(plan: Pick<InstallmentPlan, 'paid' | 'count'>): boolean {
  return plan.paid >= plan.count
}

/** Paid off: the same rule as the loan's own card (`loans.finishLine`). */
export function isLoanFinished(loan: Pick<Loan, 'installments_left' | 'end_date'>): boolean {
  return loan.installments_left === 0 || loan.end_date === null
}

export function activePlans(plans: readonly InstallmentPlan[]): InstallmentPlan[] {
  return plans.filter((plan) => !isPlanFinished(plan))
}

export function activeLoans(loans: readonly Loan[]): Loan[] {
  return loans.filter((loan) => !isLoanFinished(loan))
}

export function installmentsLeft(plan: Pick<InstallmentPlan, 'paid' | 'count'>): number {
  return Math.max(0, plan.count - plan.paid)
}

/** One or two installments left (not none): the plan is about to end. */
export function isFewLeft(plan: Pick<InstallmentPlan, 'paid' | 'count'>): boolean {
  const left = installmentsLeft(plan)
  return left > 0 && left <= FEW_LEFT
}

/** What a loan pays a month: its next payment, else the bank's installment in force. */
export function loanMonthly(loan: Pick<Loan, 'next_payment_cents' | 'installment_cents'>): number {
  return loan.next_payment_cents ?? loan.installment_cents ?? 0
}

/** Amounts added up per currency, RD$ first; currencies with nothing are left out. */
function byCurrency(amounts: readonly CurrencyCents[]): CurrencyCents[] {
  const sums = new Map<string, number>()
  for (const { currency, cents } of amounts) sums.set(currency, (sums.get(currency) ?? 0) + cents)
  return [...sums.entries()]
    .filter(([, cents]) => cents !== 0)
    .map(([currency, cents]) => ({ currency, cents }))
    .sort((a, b) => Number(b.currency === DOP) - Number(a.currency === DOP))
}

/** What is owed: the active loans' balance and the active plans' remaining, per currency. */
export function owedParts(loans: readonly Loan[], plans: readonly InstallmentPlan[]): CurrencyCents[] {
  return byCurrency([
    ...activeLoans(loans).map((loan) => ({ currency: loan.currency, cents: loan.balance_cents })),
    ...activePlans(plans).map((plan) => ({ currency: plan.currency, cents: plan.remaining_cents })),
  ])
}

/** What is paid a month: each active loan's payment and each active plan's installment. */
export function monthlyParts(loans: readonly Loan[], plans: readonly InstallmentPlan[]): CurrencyCents[] {
  return byCurrency([
    ...activeLoans(loans).map((loan) => ({ currency: loan.currency, cents: loanMonthly(loan) })),
    ...activePlans(plans).map((plan) => ({ currency: plan.currency, cents: plan.amount_cents })),
  ])
}

/** The rate as a number of RD$ per US$, or null when there is none (or it is not a number). */
function parseRate(rate: string | null): number | null {
  if (rate === null) return null
  const value = Number(rate)
  return Number.isFinite(value) && value > 0 ? value : null
}

/** A total in RD$: US$ go through `rate` with "≈" in front (kept on the amount's line). Without a rate the US$ stay as they
 * are ("RD$ 1,000 + US$ 150.00"): never an RD$ figure that was not converted. */
export function totalText(parts: readonly CurrencyCents[], rate: string | null): string {
  const usd = parts.filter((part) => part.currency === USD)
  if (usd.length === 0) return moneyList(parts.length > 0 ? parts : [{ currency: DOP, cents: 0 }])
  const value = parseRate(rate)
  if (value === null) return moneyList(parts)
  const cents = parts.reduce(
    (sum, part) => sum + (part.currency === USD ? Math.round(part.cents * value) : part.cents),
    0,
  )
  return `≈${NBSP}${formatDop(cents)}`
}

/** Whether `item` could be made of `plan`'s own charges. Recurring leaves out every charge linked
 * to a plan, so the plan's series there holds only charges it has not linked yet: none before
 * its first month and none in a month it has paid. The Installments group (`group_key` '') is
 * not only plans: any series with installments left marked by hand lands there unless it is in
 * Loans, so a loan payment filed under another category, of the same amount, would too; its
 * charges in the plan's paid months (or before the plan) give it away. */
function isPlansOwn(plan: InstallmentPlan, item: RecurringItem): boolean {
  const first = item.first_day.slice(0, 7)
  const last = item.last_day.slice(0, 7)
  if (first < plan.first_month) return false
  return !plan.installments.some(
    (one) => one.state === 'paid' && one.month >= first && one.month <= last,
  )
}

/** The recurring items that could be `plan`'s installments: active ones in the Installments
 * group (`group_key` ''), in its currency, for exactly its installment, whose next day falls in a
 * month the plan still has to pay, and that are not another series (`isPlansOwn`). */
function candidates(plan: InstallmentPlan, items: readonly RecurringItem[]): RecurringItem[] {
  if (isPlanFinished(plan)) return []
  const pending = new Set(
    plan.installments.filter((one) => one.state === 'pending').map((one) => one.month),
  )
  return items.filter(
    (item) =>
      item.status === 'active' &&
      item.next_day !== null &&
      item.group_key === '' &&
      item.currency === plan.currency &&
      item.typical_cents === plan.amount_cents &&
      pending.has(item.next_day.slice(0, 7)) &&
      isPlansOwn(plan, item),
  )
}

/** A plan only knows the month of each installment. Its day comes from the one recurring item
 * that matches it (`candidates`) and matches no other plan; a plan with none, or with more than
 * one, has no day: it is never guessed. Plan id → ISO day. */
export function planDays(
  plans: readonly InstallmentPlan[],
  items: readonly RecurringItem[],
): Map<number, string> {
  const found = plans.map((plan) => ({ plan, matches: candidates(plan, items) }))
  const claims = new Map<RecurringItem, number>()
  for (const { matches } of found) {
    for (const item of matches) claims.set(item, (claims.get(item) ?? 0) + 1)
  }
  const days = new Map<number, string>()
  for (const { plan, matches } of found) {
    const [only] = matches
    if (matches.length === 1 && claims.get(only) === 1 && only.next_day !== null) {
      days.set(plan.id, only.next_day)
    }
  }
  return days
}

export interface Upcoming {
  key: string
  day: string // ISO
  name: string
  cents: number
  currency: string
}

/** The next installments: each active loan's `next_due` and each plan with a matched day, from
 * `today` (the server's) on, nearest first. A day already past is not coming up: an overdue
 * loan stays out. Without `today` there is nothing: the browser's clock is never used. */
export function upcoming(
  loans: readonly Loan[],
  plans: readonly InstallmentPlan[],
  items: readonly RecurringItem[],
  today: string | null,
  count = COMING_UP,
): Upcoming[] {
  if (today === null) return []
  const fromLoans = activeLoans(loans).flatMap((loan) =>
    loan.next_due === null
      ? []
      : [{ key: `loan-${loan.id}`, day: loan.next_due, name: loan.name, cents: loanMonthly(loan), currency: loan.currency }],
  )
  const days = planDays(plans, items)
  const fromPlans = activePlans(plans).flatMap((plan) => {
    const day = days.get(plan.id)
    return day === undefined
      ? []
      : [{ key: `plan-${plan.id}`, day, name: plan.name, cents: plan.amount_cents, currency: plan.currency }]
  })
  return [...fromLoans, ...fromPlans]
    .filter((one) => one.day.slice(0, 10) >= today.slice(0, 10))
    .sort((a, b) => a.day.localeCompare(b.day) || a.name.localeCompare(b.name, LOCALE))
    .slice(0, count)
}

/** "You owe RD$ 412,300 and pay RD$ 21,450 a month." (nothing owed: a sentence that says so). */
export function headlineTitle(
  loans: readonly Loan[],
  plans: readonly InstallmentPlan[],
  rate: string | null,
): string {
  if (activeLoans(loans).length + activePlans(plans).length === 0) return t('installments.headline.none')
  return unbreakableDop(
    t('installments.headline', {
      owed: totalText(owedParts(loans, plans), rate),
      monthly: totalText(monthlyParts(loans, plans), rate),
    }),
  )
}

/** The plans with one or two installments left: how many, and the month the first one ends. */
export function endsSoon(plans: readonly InstallmentPlan[]): { count: number; month: string } | null {
  const soon = plans.filter(isFewLeft).sort((a, b) => a.last_month.localeCompare(b.last_month))
  return soon.length === 0 ? null : { count: soon.length, month: soon[0].last_month }
}

const WEEKDAY = new Intl.DateTimeFormat(LOCALE, { weekday: 'long', timeZone: 'UTC' })

/** Months from `from` to `to` ("2026-02" to "2027-01": 11). */
function monthsBetween(from: string, to: string): number {
  const months = (month: string) => Number(month.slice(0, 4)) * 12 + Number(month.slice(5, 7))
  return months(to.slice(0, 7)) - months(from.slice(0, 7))
}

/** A year: past this many months away a tile's day needs its year too. */
const MONTHS_A_YEAR = 12

/** A "Coming up" tile's label, never ambiguous since only days from `today` on are shown: the
 * weekday and the day in today's month ("JUE 26"), the day and the month later ("3 MAR"), and
 * the year too a year or more away ("5 FEB 2027"). */
export function upcomingLabel(iso: string, today: string): string {
  const apart = monthsBetween(today, iso)
  if (apart === 0) return tileDate(iso)
  const label = `${Number(iso.slice(8, 10))} ${monthShortName(iso.slice(0, 7))}`
  const withYear = apart >= MONTHS_A_YEAR ? `${label} ${iso.slice(0, 4)}` : label
  return withYear.toLocaleUpperCase(LOCALE)
}

/** "2026-02-26" → the weekday, the day and the month ("Thursday 26 February"), and the year
 * when it is not `today`'s. */
export function nextDayText(iso: string, today: string): string {
  const parts = {
    weekday: WEEKDAY.format(new Date(`${iso.slice(0, 10)}T00:00:00Z`)),
    day: Number(iso.slice(8, 10)),
    month: monthName(iso.slice(0, 7)),
  }
  const year = iso.slice(0, 4)
  return year === today.slice(0, 4)
    ? t('installments.sub.nextDay', parts)
    : t('installments.sub.nextDayYear', { ...parts, year })
}

function countsText(loans: number, plans: number): string {
  if (loans > 0 && plans > 0) {
    return t('installments.sub.both', {
      loans: t('installments.sub.loans', { count: loans }),
      plans: t('installments.sub.plans', { count: plans }),
    })
  }
  if (loans > 0) return t('installments.sub.loansOnly', { count: loans })
  return t('installments.sub.plansOnly', { count: plans })
}

function whenText(
  next: string | null,
  today: string | null,
  soon: { count: number; month: string } | null,
): string | null {
  const ends = soon && { count: soon.count, month: monthName(soon.month) }
  if (next === null || today === null) return ends && t('installments.sub.endsAlone', ends)
  const nextText = t('installments.sub.next', { day: nextDayText(next, today) })
  return ends ? `${nextText}; ${t('installments.sub.ends', ends)}.` : `${nextText}.`
}

/** The line under the headline: how many loans and plans, the next installment (`next`, the
 * nearest "Coming up" day, with its year when it is not `today`'s) and whether a plan ends
 * soon. */
export function headlineSub(
  loans: readonly Loan[],
  plans: readonly InstallmentPlan[],
  next: string | null,
  today: string | null,
): string {
  const openLoans = activeLoans(loans)
  const openPlans = activePlans(plans)
  if (openLoans.length + openPlans.length === 0) return t('installments.sub.none')
  const when = whenText(next, today, endsSoon(openPlans))
  const counts = countsText(openLoans.length, openPlans.length)
  return when ? `${counts} ${when}` : counts
}

/** The short month and the year ("Mar 2028"). */
function shortMonth(month: string): string {
  return `${monthShortName(month)} ${month.slice(0, 4)}`
}

/** "12.5 % · installment of RD$ 14,200 · ends in Mar 2028" (each part only when known). */
export function loanCaption(loan: Loan): string {
  const payment = loanMonthly(loan)
  return [
    rateText(loan.rate_bp),
    payment > 0 ? t('installments.loan.installment', { amount: formatMoney(payment, loan.currency) }) : null,
    loan.end_date ? t('installments.loan.ends', { month: shortMonth(loan.end_date.slice(0, 7)) }) : null,
  ]
    .filter((part): part is string => part !== null)
    .join(' · ')
}

/** "ends in Oct 2026", or "ended in Jan 2026" once every installment is paid. */
export function planEnds(plan: InstallmentPlan): string {
  const month = shortMonth(plan.last_month)
  return isPlanFinished(plan)
    ? t('installments.plan.ended', { month })
    : t('installments.plan.ends', { month })
}

/** The warning on a plan with installments whose charge never came, naming their months
 * ("The charge of the December 2025 installment is missing."); null when none is missing. */
export function missingText(plan: Pick<InstallmentPlan, 'missing' | 'installments'>): string | null {
  if (plan.missing.length === 0) return null
  const months = plan.missing.map((number) => {
    const found = plan.installments.find((one) => one.number === number)
    return found ? monthPhrase(found.month) : String(number)
  })
  return t('installments.plan.missing', { count: months.length, months: joinPhrases(months) })
}
