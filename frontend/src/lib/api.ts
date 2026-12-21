// Types of the local API (src/michelito/web/schemas.py): money in whole cents, ISO dates and
// the rate as text with 4 decimals.
import { t } from '../i18n'
import { NetworkError } from './connection'
import type { LedgerRef } from './sharedApi'

export interface MonthOption {
  month: string
  label: string
  partial: boolean
}

export interface Rate {
  value: string
  month_used: string
  source: string
}

export interface SavedRate extends Rate {
  month: string
}

export interface Coverage {
  key: string
  label: string
  through: string | null
  complete: boolean
}

export interface CategoryLine {
  category: string
  amount_cents: number
  habitual_cents: number | null
  diff_cents: number | null
  same: boolean
  share: number
  one_offs_cents: number
  purchases: number
  habitual_purchases: number | null
}

export interface Change {
  category: string
  diff_cents: number
  one_offs_cents: number
  purchases: number
  habitual_purchases: number | null
}

/** Kind of a category: only expenses count as spending; transfers count as nothing. */
export type Kind = 'income' | 'expense' | 'transfer'

/** GET /api/categories: hidden ones too (the pickers leave them out). */
export interface Category {
  id: number
  name: string
  kind: Kind
  color: string | null // the user's pick; null: the automatic one (`auto_color`)
  auto_color: string | null // handed out by the server on the first use; null: unused so far
  hidden: boolean
  builtin: boolean // system category: cannot be deleted nor change kind
  builtin_key: string | null // stable identity of a system category ("THIRD_PARTY")
  keywords: string[]
  count_year: number
}

export interface CategoryBody {
  name: string
  kind: Kind
  color?: string | null
  keywords?: string[]
}

/** What is absent does not change; `color: null` goes back to the automatic color. */
export interface CategoryPatch {
  name?: string
  kind?: Kind
  color?: string | null
  hidden?: boolean
  keywords?: string[]
}

/** POST /api/categories/{id}/preview: what saving those keywords would move. */
export interface KeywordPreview {
  count: number
  total_cents: number // in RD$, without the US$ that have no rate
  unconverted_usd_cents: number
  conflicts: number
}

export interface MonthTotal {
  month: string
  label: string
  total_cents: number // expenses
  income_cents: number
  partial: boolean // month in progress for the selected accounts: drawn in the light color
  // Unusual month against the usual (> max(30 %, RD$ 10,000) against the median of the 6
  // previous complete months); null if it is not or is not compared.
  spent_flag: Direction | null
  spent_habitual_cents: number | null // null with fewer than three reference months
  income_flag: Direction | null
  income_habitual_cents: number | null
  top_one_off: TopOneOff | null // the month's biggest one-off expense, in RD$
}

/** A month's biggest one-off expense (what may explain a tight month in Trends). */
export interface TopOneOff {
  merchant: string
  amount_cents: number // RD$
  fingerprint: string
}

export type Direction = 'up' | 'down'

/** A merchant that explains an unusual month ("What happened"). */
export interface Contribution {
  side: 'expense' | 'income'
  merchant: string
  category: string
  amount_cents: number // the merchant's amount in the month, RD$
  habitual_cents: number // its median in the reference months
  diff_cents: number
  count: number
  fingerprint: string // its largest transaction of the month; "" if it did not appear
  day: string | null
  description: string
}

export interface AccountTotal {
  key: string
  label: string
  total_cents: number
  usd_cents: number
}

export interface Summary {
  option: MonthOption
  coverage: Coverage[]
  total_cents: number // expenses
  income_cents: number
  third_party_cents: number // transfers to third parties in the month: not spending, but money going out
  net_cents: number | null // income − expenses − third parties; null: only cards selected
  savings_rate: number | null // null if the income is negligible or incomplete
  income_through: string | null // ISO: a bank account that ends before the end of the month
  regular_total_cents: number
  one_offs_cents: number
  habitual_cents: number | null
  usd_cents: number
  usd_in_dop_cents: number | null
  rate: Rate | null
  categories: CategoryLine[]
  changes: Change[]
  trend: MonthTotal[]
  by_account: AccountTotal[]
  needs_income: boolean // no bank account selected (cards only): no flow to show
  to_cards_cents: number // card payments from the selected accounts if some card is missing (approx.)
  to_own_cents: number // "Between my accounts" leaving the selected ones if some is missing (approx.)
  owed_cents: number // owed to you: pending from the month's shared expenses (RD$)
  exchanges_pending_cents: number // open currency exchanges of the month: pending in RD$
  what_happened: Contribution[] // "What happened": empty if the month is not unusual
  invested_cents: number // contributions to investments in the month (RD$): they do not reduce what was left over
  cash_box_cents: number // withdrawals of the month stored in the cash box (RD$): they do not reduce it either
  incomes: IncomeLine[] // income of the month per category (crypto apart), largest first
  provisional_cents: number // of the month's spending, what is still without a statement (RD$)
}

/** A category's income of the month, in RD$ (positive). */
export interface IncomeLine {
  category: string
  amount_cents: number
  count: number
}

/** Another transaction mentioned in the detail (a reimbursement, a leg, a suggestion). */
export interface LinkedTx {
  fingerprint: string
  day: string
  merchant: string
  account_label: string
  amount_cents: number // the statement's; a credit is negative
  currency: string
  // A credit in the expense's other currency: what it is worth in the expense's (null if the rate
  // is missing).
  converted_cents?: number | null
  converted_currency?: string | null
  description?: string // as it appears on the statement
}

/** An option of a link picker, in the server's order; `primary`: shown in view (the interface
 * shows the first ones and leaves the rest behind "See more"). */
export interface Candidate extends LinkedTx {
  primary: boolean
}

export interface ExchangeInfo {
  id: number
  rate: string // RD$ per US$ in use, 4 decimals
  implied_rate: string
  agreed_rate: string | null
  closed: boolean
  base: 'DOP' | 'USD'
  totals: CurrencyCents[]
  pending_cents: number
  pending_currency: 'DOP' | 'USD'
  pending_dop_cents: number
  needs_agreed_rate: boolean // no agreed rate and only the first pair: the pending amount says nothing
  legs: LinkedTx[]
}

export type LinkKind =
  | ''
  | 'shared'
  | 'reimbursement'
  | 'group'
  | 'exchange'
  | 'investment'
  | 'cash_box'
  | 'reserve'

export type InvestmentStatus = 'active' | 'closed' | 'written_off'
export type InvestmentRole = 'contribution' | 'return' | 'capital' | 'mixed'
export type CreditRole = Exclude<InvestmentRole, 'contribution'>

/** An investment in a list: title (name, "With whom" or merchant) and capital still to return. */
export interface InvestmentRef {
  id: number
  title: string
  name: string
  with_whom: string
  status: InvestmentStatus
  currency: string // that of the first contribution
  first_fingerprint: string // the first contribution: opens the investment's screen
  pending_cents: number // capital still to return, in `currency`
}

/** "Is it another contribution to…?" or "Is it a payment from…?" of a row. */
export interface InvestmentHint extends InvestmentRef {
  kind: 'possible_contribution' | 'possible_return'
}

/** An entry of an investment, in its currency. */
export interface InvestmentEntry {
  fingerprint: string
  day: string
  merchant: string
  description: string
  account_label: string
  role: InvestmentRole
  amount_cents: number // positive
  currency: string
  capital_cents: number // capital part of a credit (contribution: 0)
  return_cents: number // return part of a credit (contribution: 0)
  excess_cents: number // capital returned beyond what was contributed: it is in return_cents
  counted: boolean // false: in another currency without any rate, it does not add up
}

/** An investment with its figures (in its currency) and its entries. */
export interface Investment extends InvestmentRef {
  written_off: boolean
  first_day: string
  last_activity: string
  last_credit: string | null
  contributed_cents: number
  capital_returned_cents: number
  returns_cents: number // includes what was returned in excess (excess_cents)
  excess_cents: number // capital returned beyond what was contributed: counts as return
  annual_rate: number | null // fraction (0.12 = 12 %); null without invested time
  pending_dop_cents: number | null // capital still to return ≈ RD$; null: US$ without a rate
  unconverted_count: number
  entries: InvestmentEntry[] // by date
}

/** Every investment (`GET /api/investments`) and its totals in ≈ RD$. */
export interface InvestmentList {
  pending_dop_cents: number
  returns_year_dop_cents: number
  year: number
  active_count: number
  unconverted: { pending_usd_cents: number; returns_usd_cents: number } // US$ without a rate
  rate: Rate | null
  investments: Investment[] // latest activity first
}

export interface InvestmentPatch {
  name?: string | null
  with_whom?: string | null
  written_off?: boolean
}

/** The role of a credit; `capital_cents` only in a mixed one (0 < capital < credit). */
export interface RoleBody {
  role: CreditRole
  capital_cents?: number
}

/** What a merchant's email says about a purchase (only fields read from the email). */
export interface Receipt {
  id: number
  merchant: string
  kind: 'order' | 'shipment'
  orders: string[]
  amount_cents: number
  currency: string
  day: string // when the email arrived
  summary: string // the merchant's own summary of the items
  item_count: number | null
  order_link: string // the order's page at the merchant
  email_link: string // the email in the person's Gmail
  origin: 'automatic' | 'confirmed'
  items?: ReceiptItem[] // its orders' item names, when the browser extension sent them
}

/** An item name the browser extension read from the order's page (quantity and unit price
 * only when the page showed them). */
export interface ReceiptItem {
  title: string
  quantity: number | null
  price_cents: number | null
}

/** "It is this one" / "it is not" about a receipt and a transaction (/api/receipts). */
export interface ReceiptLink {
  receipt_id: number
  fingerprint: string
  linked: boolean
}

/** A tag a transaction is in (`derived`: from its group, loan or plan; untag it there). */
export interface TagChip {
  id: number
  name: string
  color: string | null
  derived: boolean
}

export interface Tx {
  fingerprint: string
  day: string
  merchant: string
  description: string
  category: string
  category_id: number | null
  kind: Kind
  original_category: string
  account: string
  account_label: string
  amount_cents: number
  currency: string
  amount_dop_cents: number | null
  one_off: boolean
  corrected: boolean
  merchant_year_count: number
  suggested_one_off: boolean // looks like a one-off expense (local rules); see one_off_reasons
  one_off_reasons: string[]
  one_off_dismissed: boolean // the user said "Not one-off"; it can be suggested again
  note: string
  // Links: "shared" (a group entry: amount_cents is your share; gross_cents, the statement
  // amount), "reimbursement" (a group payment), "group" (your share of an expense someone else
  // paid: no bank), "exchange", "investment", "cash_box", "reserve" or "".
  link: LinkKind // also when the link is dormant (its expense or a leg no longer appears)
  link_id: number | null
  can_share: boolean // server rules: it can be added to a group ("I paid it")
  can_reimburse: boolean // a credit that can be a payment received in a group
  can_pay: boolean // a bank debit that can be a payment the user made in a group
  can_exchange: boolean // it can be a leg of a currency exchange
  gross_cents: number | null
  pending_cents: number // owed to you from this expense
  ledger: LedgerRef | null // the row's place in a shared group
  exchange: ExchangeInfo | null
  suggested_exchange_with: LinkedTx | null
  can_invest: boolean // a bank debit that can be a contribution ("It is an investment…")
  can_invest_credit: boolean // a bank credit that can come from an investment
  investment: InvestmentRef | null // the row's investment
  investment_role: InvestmentRole | '' // its role in it
  investment_capital_cents: number | null // in a mixed credit, the capital part
  suggested_investment: InvestmentHint | null
  can_store: boolean // a withdrawal (a cash debit) that can be stored in the cash box
  can_deposit: boolean // a bank credit that can come from the cash box
  cash_box_role: CashBoxRole | ''
  // In a cash-box deposit: the currency in which it left the box and how much (null: no rate).
  cash_box_currency: string | null
  cash_box_amount_cents: number | null
  cash_entry_id: number | null // recorded by hand in the box (it can be edited and deleted)
  cash_state?: CashState // an unanswered scheduled cash occurrence
  provisional: boolean // from a bank alert: its statement has not arrived yet (badge)
  approved?: boolean // hosted: it entered because the person approved an unverified email
  receipts?: Receipt[] // the merchant receipts linked to it (order confirmations, shipments)
  installment?: TxInstallment | null // the installment plan it is part of ("cuota 3/6")
  loan?: TxLoan | null // the loan it pays
  tags?: TagChip[] // the tags it is in
  voucher?: VoucherTag | null // the transfer voucher behind it (recorded by hand)
  // A statement row that may be an unconfirmed alert with another amount: the alert it stands in
  // for (hidden and not counted until the user decides); null otherwise.
  near_alert?: NearAlert | null
  // A provisional the user (or a bank reversal alert) marked reversed: listed in Transactions
  // (`reversed=true`) but never counted. "confirmed" once a statement covered its window without
  // the charge; absent or null for every other row.
  reversal?: Reversal | null
  // A bank debit given back by a "DEV ..." credit, or that credit: the other half of the pair
  // (the two cancel out); null or absent for every other row.
  bank_reversal?: BankReversal | null
  // Set by the list, never by the server: an own transfer's out leg shown as the one row of its
  // pair, named "from → to" (`foldOwnPairs`).
  own_pair?: string
}

/** The other half of a paired bank reversal (`Tx.bank_reversal`): on the debit, the credit that
 * gave it back (`returned`); on that credit, the debit it gives back (`return_of`).
 * `amount_cents` is as on the statement (the credit is negative). */
export interface BankReversal {
  role: 'returned' | 'return_of'
  fingerprint: string
  day: string
  merchant: string
  account_label: string
  amount_cents: number
  currency: string
}

/** A reversed provisional's state (`Tx.reversal`). */
export type Reversal = 'pending' | 'confirmed'

/** The unconfirmed alert a near statement row stands in for (`Tx.near_alert`); `merchant` is the
 * alert's own text and `amount_cents` is positive. */
export interface NearAlert {
  fingerprint: string
  day: string
  merchant: string
  amount_cents: number
  currency: string
}

/** A statement row near an unconfirmed alert (`ReviewItem.near`), best first;
 * `difference_cents` is the row's amount minus the alert's (signed). */
export interface NearRow {
  fingerprint: string
  day: string
  description: string
  amount_cents: number
  currency: string
  difference_cents: number
}

/** How a transfer voucher moved money: sent, received or between the user's own accounts. */
export type VoucherMode = 'out' | 'in' | 'own'
export type VoucherCurrency = 'DOP' | 'USD'

/** The transfer voucher behind a row: "open" until its statement confirms it; `pair` is the other
 * leg of an own transfer; `counterparty` is "" when unnamed. */
export interface VoucherTag {
  mode: VoucherMode
  state: 'open' | 'confirmed'
  pair: string | null
  reference: string | null
  counterparty: string
  account_label: string
  other_account_label: string | null // the other leg's account (own transfer)
}

/** A new transfer voucher (`POST /api/vouchers`); an own transfer goes from `account` to
 * `to_account`. */
export interface VoucherBody {
  mode: VoucherMode
  account: string
  to_account?: string
  day: string
  amount_cents: number
  currency: VoucherCurrency
  counterparty?: string
  reference?: string
  note?: string
  category_id?: number
  contact_id?: number
  group_id?: number
}

/** An edit (`PUT /api/vouchers/{fp}`): absent is unchanged, `reference: ""` clears it. `account`
 * is always the out leg's account and `to_account` the in leg's, whichever leg is edited. */
export interface VoucherPatch {
  account?: string
  to_account?: string
  day?: string
  amount_cents?: number
  currency?: VoucherCurrency
  counterparty?: string
  reference?: string
}

/** What a voucher write answers: its fingerprints (an own transfer: out leg, in leg). */
export interface VoucherSaved {
  fingerprints: string[]
}

/** A bank account a voucher can be recorded on (`GET /api/vouchers/accounts`). */
export interface VoucherAccount {
  key: string
  label: string
  kind: string
  currencies: VoucherCurrency[]
}

/** The group a person's transfer most likely settles (`GET /api/vouchers/group-hint`). */
export interface GroupHint {
  group_id: number
  name: string
  owed_cents: number
  currency: VoucherCurrency
}

/** «Es mi salario» in a transaction's sheet (`GET`/`PUT /api/transactions/{fp}/salary`). */
/** A card id of feature discovery (`GET /api/discovery`), in the queue's priority order. */
export const DISCOVERY_CARDS = [
  'installments',
  'recurring',
  'shared',
  'one_off',
  'investments',
  'reserves',
  'budget',
] as const
export type DiscoveryCardId = (typeof DISCOVERY_CARDS)[number]

/** The 13 sections with an intro (every section but Settings and Import). */
export const INTRO_SECTIONS = [
  'summary',
  'transactions',
  'accounts',
  'budget',
  'categories',
  'installments',
  'investments',
  'log',
  'pending',
  'recurring',
  'reports',
  'shared',
  'tags',
] as const
export type IntroSection = (typeof INTRO_SECTIONS)[number]
export type DiscoveryId = DiscoveryCardId | `intro:${IntroSection}`

/** How far a card or intro got; it only moves forward. */
export type DiscoveryState = 'seen' | 'opened' | 'dismissed'

export interface DiscoveryCard {
  id: DiscoveryCardId
  count: number
  amount_dop_cents: number | null
  /** Where «See» lands: a fingerprint, a recurring merchant, or null. */
  target: string | null
}

export interface Discovery {
  /** The cards the person's data fires, in priority order: the Summary shows the first. */
  cards: DiscoveryCard[]
  states: Partial<Record<DiscoveryId, DiscoveryState>>
}

export interface SalaryState {
  fingerprint: string
  eligible: boolean // income in «Salario»: only those show the switch
  is_salary: boolean // what the switch shows: in the detected pay, or turned on by hand
  counted: boolean // part of the pay Michelito uses; turned on alone it is not (it takes two)
  mark: boolean | null // what the person said; null: the detection decides
  days: number[] // the pay's usual day(s) of the month; empty without a pay
  amount_cents: number | null // the usual pay, RD$; null without a pay
}

export type LoanCurrency = 'DOP' | 'USD'

/** The loan a row pays. */
export interface TxLoan {
  loan_id: number
  name: string
}

/** A loan's card (GET /api/loans). Rates are in hundredths of a percent (1250 = 12.50 %). */
export interface Loan {
  id: number
  name: string
  has_payout?: boolean // its money reached the account: a tag counts the purchase, not the payments
  charge_cents?: number // fixed, on every installment: neither principal nor interest
  number: string
  currency: LoanCurrency
  principal_cents: number
  term: number
  start_date: string
  rate_bp: number // in force today
  rates: LoanRate[]
  installment_cents: number | null // the bank's, in force today
  installments: LoanInstallment[] // what the bank charges, from a day on
  balances: LoanBalance[] // real balances the user entered
  balance_cents: number // today
  paid_cents: number // the linked payments and the estimated ones
  estimated_cents: number // estimated where none is linked (never spending)
  estimates: LoanEstimate[]
  interest_statements_cents: number
  interest_estimated_cents: number
  installments_left: number
  next_due: string | null
  next_payment_cents: number | null
  end_date: string | null
  statement_months: number
  payments: LoanPayment[] // newest first
  differences: LoanDifference[]
  schedule: LoanRow[]
}

export interface LoanRate {
  effective: string
  rate_bp: number
}

export interface LoanInstallment {
  effective: string
  installment_cents: number
}

/** A payment the loan estimates: an installment due with none linked, or extra principal that
 * squares the payments with the latest real balance. It only counts inside the loan. */
export interface LoanEstimate {
  kind: 'installment' | 'extra'
  day: string
  amount_cents: number
}

export interface LoanBalance {
  day: string
  balance_cents: number
}

export interface LoanPayment {
  fingerprint: string
  day: string
  description: string
  account_label: string
  amount_cents: number
  origin: 'automatic' | 'confirmed'
}

export interface LoanDifference {
  kind: 'payments' | 'contract'
  month: string
  expected_cents: number
  found_cents: number
  fingerprints: string[]
}

export interface LoanRow {
  number: number
  due: string
  payment_cents: number
  interest_cents: number
  principal_cents: number
  other_cents: number
  balance_cents: number
  rate_bp: number
  source: 'contract' | 'statement'
}

export interface LoanBody {
  name: string
  number: string
  currency: LoanCurrency
  principal_cents: number
  rate_bp: number
  term: number
  start_date: string
  installment_cents?: number // the bank's, from the start
  charge_cents?: number // fixed, on every installment (the bank's includes it); 0: none
}

export type LoanEdit = Partial<
  Omit<LoanBody, 'currency' | 'rate_bp' | 'installment_cents'> & {
    installment_cents: number | null // the bank's from the start; null: none
    has_payout: boolean // its money reached the account (debt, not spending)
  }
>

/** A recent charge a loan can link by hand (GET /api/loans/{id}/candidates). */
export interface LoanCandidate {
  fingerprint: string
  day: string
  description: string
  account_label: string
  amount_cents: number
}

/** A row's place in an installment plan: installment `number` of `count`. */
export interface TxInstallment {
  plan_id: number
  name: string
  number: number
  count: number
}

export type InstallmentState = 'paid' | 'missing' | 'pending'

export interface PlanInstallment {
  number: number
  month: string // YYYY-MM
  state: InstallmentState
  fingerprint: string | null
}

/** An installment plan's card (GET /api/installments). A member's plan has `group_id` and
 * `contact_id`: each installment is recorded as their shared expense in that group. */
export interface InstallmentPlan {
  id: number
  name: string
  account_label: string
  amount_cents: number // per installment, in `currency`
  currency: string
  count: number
  paid: number
  remaining_cents: number
  first_month: string
  last_month: string
  group_id: number | null
  contact_id: number | null
  group_name: string | null
  contact_name: string | null
  receipt_id: number | null
  missing: number[]
  installments: PlanInstallment[]
  /** The estimated day (YYYY-MM-DD) of the first pending installment from the server's today on,
   * on the day of the month its charges come; null when none has come yet or none is pending. */
  next_day: string | null
}

/** An earlier identical charge on the same card (oldest first), as installment `number`. */
export interface InstallmentEarlier {
  fingerprint: string
  day: string // YYYY-MM-DD
  description: string
  amount_cents: number
  number: number
}

/** "It is an installment…" prefilled from a charge (GET …/installment-draft). */
export interface InstallmentDraft {
  fingerprint: string
  name: string
  account_label: string
  amount_cents: number
  currency: string
  month: string
  number: number // which installment the charge seems to be (earlier.length + 1)
  paid_before: number // the earlier installments found in a row
  earlier: InstallmentEarlier[]
  number_known: boolean // false: the card's data starts at this charge
  suggested_contact_id: number | null // the person the charge is already shared with
}

/** Whose a plan is: a known person (`contact_id`), a new one by name, or neither (the user's). */
export interface InstallmentOwner {
  contact_id?: number
  new_person?: string
}

/** POST /api/installments. `earlier`: the earlier charges checked (absent: all of them);
 * `number`: only when the user typed it (absent: deduced from the earliest checked charge). */
export interface InstallmentBody extends InstallmentOwner {
  fingerprint: string
  name: string
  count: number
  number?: number
  earlier?: string[]
}

/** PATCH /api/installments/{id}: only what changed; `owner: {}` makes it the user's. */
export interface InstallmentEdit {
  name?: string
  count?: number
  owner?: InstallmentOwner
}

/** A person from the user's groups (GET /api/installments/people). */
export interface InstallmentPerson {
  id: number
  name: string
}

/** A card charge a plan can start from or link (GET /api/installments/charges); with a plan,
 * `number` is the installment it would be. */
export interface InstallmentCharge {
  fingerprint: string
  day: string
  description: string
  merchant: string
  account_label: string
  amount_cents: number
  currency: string
  number: number | null
}

export type CashBoxRole = 'stored' | 'deposit'
export type CashEntryKind = 'initial' | 'income' | 'expense'
export type CashLineKind = CashEntryKind | CashBoxRole
export type CashCurrency = 'DOP' | 'USD'

export interface CurrencyAmount {
  currency: string
  amount_cents: number
}

/** An entry into or out of the cash box; `amount_cents` signed in the box's currency (+ in,
 * − out; null: a deposit in another currency without a rate, it does not lower the balance). */
export interface CashLine {
  kind: CashLineKind
  day: string
  fingerprint: string
  entry_id: number | null // recorded by hand: it can be edited and deleted
  currency: string
  amount_cents: number | null
  dop_cents: number | null // ≈ RD$ at its month's rate
  source_amount_cents: number // the transaction as it appears, positive
  source_currency: string
  merchant: string
  account_label: string
  category: string
  category_id: number | null
  note: string
  in_flow: boolean // appears in Transactions (everything but the opening balance)
  group: string | null // the shared group it is in: deleting it removes it from the group
  concept: string | null // what a hand-written income or expense was (null: written before concepts)
  schedule_id: number | null // the schedule that created it
  state: CashState // an unanswered scheduled occurrence
}

/** An unanswered scheduled occurrence: "pending" (in To review), "unconfirmed" (a payment kept
 * as paid after a week) or "lapsed" (a collection not received after a week: it does not count). */
export type CashState = '' | 'pending' | 'unconfirmed' | 'lapsed'
export type ScheduleKind = 'payment' | 'collection'
export type Frequency = 'weekly' | 'biweekly' | 'semimonthly' | 'monthly'

export interface CashSchedule {
  id: number
  kind: ScheduleKind
  concept: string
  amount_cents: number
  currency: CashCurrency
  category: string
  category_id: number | null
  frequency: Frequency
  start_day: string
  end_day: string | null
  max_count: number | null
  paused: boolean
  next_due: string | null
  finished: boolean
}

/** A scheduled occurrence waiting for an answer. */
export interface CashOccurrence {
  entry_id: number
  fingerprint: string
  schedule_id: number | null
  kind: 'income' | 'expense'
  concept: string
  day: string
  amount_cents: number
  currency: CashCurrency
  category: string
  category_id: number | null
  state: 'pending' | 'lapsed'
}

export interface CashUpcoming {
  schedule_id: number
  kind: ScheduleKind
  concept: string
  day: string
  amount_cents: number
  currency: CashCurrency
}

/** GET /api/cash-box/concepts: what was written before (autocomplete). */
export interface CashConcept {
  concept: string
  kind: 'income' | 'expense'
  currency: CashCurrency
  category_id: number | null
  last_day: string
}

export interface RepeatBody {
  frequency: Frequency
  end_day?: string | null
  max_count?: number | null
}

export interface ScheduleBody {
  kind: ScheduleKind
  concept: string
  amount_cents: number
  currency: CashCurrency
  category_id: number | null
  frequency: Frequency
  start_day: string
  end_day?: string | null
  max_count?: number | null
}

export type AnswerAction = 'confirm' | 'amount' | 'skip'

export interface CashCount {
  currency: CashCurrency
  amount_cents: number
}

/** GET /api/cash-box: balance per currency, ≈ RD$ and its entries. */
export interface CashBox {
  account_key: string
  label: string
  exists: boolean
  balances: CurrencyAmount[] // RD$ first
  balances_today: CurrencyAmount[] // only what is dated up to today: what a reconcile compares
  total_dop_cents: number
  unconverted: CurrencyAmount[] // without a rate
  negative: CurrencyAmount[] // currencies below zero: a notice is shown
  uncounted: string[] // deposits without a rate
  lines: CashLine[] // the most recent first
  schedules: CashSchedule[]
  occurrences: CashOccurrence[] // waiting for an answer, oldest first
  upcoming: CashUpcoming | null // the next one due within a week
  activated_on: string | null // from then on, ATM withdrawals move into cash by themselves
  reconcile_due: boolean // the monthly "count your cash" prompt
  last_reconciled: string | null
}

export interface CashEntryBody {
  kind: CashEntryKind
  day: string
  amount_cents: number
  currency: CashCurrency
  category_id?: number | null
  note?: string | null
  concept?: string | null
  repeat?: RepeatBody | null
}

export interface DepositBody {
  currency?: CashCurrency | null
  amount_cents?: number | null
}

/** A purchase of the month that looks like a one-off expense (GET /api/one-off-suggestions). */
export interface OneOffSuggestion {
  fingerprint: string
  day: string
  merchant: string
  description: string
  account_label: string
  amount_cents: number // in the original currency
  currency: string
  amount_dop_cents: number
  reasons: string[]
}

/** Saved analysis of a month (GET /api/insights). */
export interface Insight {
  month: string
  label: string
  text: string // Markdown, up to 4000 characters
  accounts: string[] | null // accounts analyzed; null: all
  created_at: string
  updated_at: string
  stale: boolean // the data changed since this analysis
}

/** A cell of "Compare months" (GET /api/reports/compare). */
export interface CompareCell {
  amount_cents: number
  habitual_cents: number | null // null: the month is not compared
  flag: Direction | null // it departs from its row's usual
  level: number // 1 to 3 for a rise; 0 otherwise
}

export interface CompareRow {
  key: string // "income", "expenses", "third_party", "net" or the category name
  label: string
  cells: CompareCell[]
}

export interface Comparison {
  months: MonthOption[] // oldest to newest
  totals: CompareRow[]
  categories: CompareRow[]
  incomes: CompareRow[] // income per category (key `income:<name>`)
}

/** What the user decides about a provisional (PUT /api/provisional): "reverse" (it was reversed,
 * it stops counting), "keep" (it stays, even without its statement) or null (forget it). */
export type ProvisionalDecision = 'reverse' | 'keep' | null

/** "To review" kinds (src/michelito/analysis/review.py). */
export type ReviewKind =
  | 'one_off'
  | 'unusual_income'
  | 'large_third_party'
  | 'duplicate'
  | 'price_up'
  | 'possible_contribution'
  | 'possible_return'
  | 'possible_rule'
  | 'possible_reserve'
  | 'possible_payment'
  | 'possible_cover'
  | 'unconfirmed'
  | 'reversal'
  | 'possible_receipt'
  | 'installment_off_script'
  | 'loan_difference'
  | 'possible_reversal'

/** A transaction to review (GET /api/review and /api/review/history). */
export interface ReviewItem {
  kind: ReviewKind
  fingerprint: string
  day: string
  month: string
  merchant: string
  description: string
  account_label: string
  amount_cents: number // in the original currency, positive
  currency: string
  amount_dop_cents: number | null // null: US$ without a rate
  reason: string
  reviewed: boolean
  investment_id?: number | null // possible contribution or payment: the proposed investment
  category_id?: number | null // possible rule: the proposed category
  reserve_id?: number | null // possible reserve: the proposed reserve
  group_id?: number | null // possible payment: the group
  contact_id?: number | null // possible payment: who pays (null: unattributed)
  payment_id?: number | null // possible payment: the unlinked payment it reconciles
  payment_ids?: number[] // possible cover: every payment of the suggestion
  provisional?: boolean // still provisional (from a bank alert): it can be reversed
  voucher_mode?: VoucherMode | null // unconfirmed: the transfer voucher's direction (null: a card alert)
  receipt_id?: number | null // possible receipt: the merchant receipt proposed for it
  plan_id?: number | null // installment off script: the plan the charge looks like
  loan_id?: number | null // loan difference: the loan whose statement disagrees
  installment_number?: number | null // ... and the installment it would be (null: none)
  // Unusual income: the outgoing transaction in the other currency that makes it look like a
  // currency exchange, and the RD$ per US$ the two imply ("63.7000"); null when there is none.
  exchange_with?: LinkedTx | null
  exchange_rate?: string | null
  near?: NearRow[] // unconfirmed: statement rows that may be it with another amount (best first)
  other_fingerprint?: string | null // possible reversal: the later charge with another amount
}

/** "It is a currency exchange" (POST /api/review/unusual_income/{fp}/exchange): the exchange
 * made with the other leg (null when it was marked alone) and the change-log entry that undoes
 * it (POST /api/log/{id}/undo). */
export interface ExchangeAnswer {
  fingerprint: string
  exchange_id: number | null
  log_id: number | null
}

export interface ReviewMark {
  kind: ReviewKind
  fingerprint: string
  reviewed: boolean
}

export interface DismissBody {
  dismissed: boolean
}

export interface DismissResult {
  fingerprint: string
  dismissed: boolean
}

export interface Transactions {
  items: Tx[]
  count: number
  total_cents: number // expenses of the list, only rows converted to RD$
  income_cents: number // income of the list in RD$, positive
  unconverted_usd_cents: number // US$ without the month's rate
  searched?: SearchedMonths | null // the months it looked in (both included)
  next_offset?: number | null // the next page's offset when `limit` cut the list; null: the last
  provisional_count?: number // rows still provisional (not confirmed by a statement) in the list
}

/** The months a transactions list looked in. */
export interface SearchedMonths {
  from: string
  to: string
}

export interface StatementLine {
  period_start: string | null
  period_end: string
  currency: string
  charges_cents: number | null
  payments_cents: number | null
  balance_cents: number | null
  due_date: string | null
  minimum_payment_cents: number | null
  paid_full: boolean | null // null: no verdict (last cutoff or no balance)
  left_over_cents: number | null // what was left unpaid when paid_full is false
  paid_late: boolean // the balance was covered, but after the due date
  next_interest_cents: number // interest charged on the next statement
  printout: boolean // a print of the portal's Transactions, not a bank statement
}

export interface CurrencyCents {
  currency: string
  cents: number
}

/** What to pay before the due date to avoid interest. `text` is the server's sentence; the
 * interface builds its own and uses it only as a fallback. */
export interface DuePayment {
  due_date: string
  amounts: CurrencyCents[]
  minimums: CurrencyCents[]
  text: string
}

export interface Account {
  key: string
  kind: string
  label: string
  cut_day: number | null
  currencies: string[]
  latest: StatementLine[]
  missing_statement: boolean
  statements: StatementLine[]
  to_pay: DuePayment | null
}

export interface InterestLine {
  key: string
  label: string
  currency: string
  total_cents: number
}

export interface NextDue extends DuePayment {
  key: string
  label: string
}

export interface Interest {
  year: number
  lines: InterestLine[]
  total_dop_cents: number // does not include the US$ without a rate
  unconverted_usd_cents: number
  next_due: NextDue | null // the next payment with a due date from today on
}

/** Something pending (`GET /api/pending`): a shared expense or a currency exchange. */
export interface PendingItem {
  kind: 'shared' | 'exchange'
  fingerprint: string // that of the group's first expense or of the first leg: opens its screen
  day: string
  merchant: string
  account_label: string
  who: string // the group's "With whom" or the note (trimmed); may be empty
  pending_cents: number
  currency: 'DOP' | 'USD'
  pending_dop_cents: number | null // null: in US$ without any rate
  age_days: number
  rate: string | null // RD$ per US$ of `pending_dop_cents`: the exchange's or the most recent one
  expense_count: number // expenses of the group (1 for an exchange)
  parts: CurrencyCents[] // what is pending per currency
  link_id?: number | null // a group: its id (opens /shared/<id>)
}

/** Who owes you and whom you owe, across all months. In RD$, each exchange at its own rate and
 * the shared ones in US$ at the most recent one (`rate`). */
export interface Pending {
  owed_to_me_dop_cents: number
  i_owe_dop_cents: number
  net_dop_cents: number
  unconverted_usd_cents: { owed_to_me: number; i_owe: number } // US$ without any rate
  rate_month: string | null
  rate: Rate | null
  owed_to_me: PendingItem[]
  i_owe: PendingItem[]
}

export interface EditBody {
  category?: string | null
  category_id?: number
  one_off?: boolean | null
  scope?: 'transaction' | 'merchant'
  note?: string
}

/** PATCH /api/transactions: the category ("only this one") of several at once, with a reason. */
export interface BatchBody {
  fingerprints: string[]
  category_id: number
  reason?: string
}

export type SkipReason = 'linked' | 'cash_box' | 'direction' | 'unchanged' | 'unknown'

export interface BatchResult {
  applied: string[]
  skipped: { fingerprint: string; reason: SkipReason; message: string }[]
  entry_id: number | null // the log entry (null if nothing changed)
}

export interface RateBody {
  value: string | number
}

export interface PriceChange {
  before_cents: number
  after_cents: number
  day: string
}

export type RecurringStatus = 'active' | 'inactive' | 'cancelled' | 'ended'
export type MarkStatus = 'confirmed' | 'dismissed' | 'cancelled'
export type AlertKind = 'new' | 'price_up' | 'charged_after_cancel'

export interface RecurringItem {
  merchant: string
  currency: string
  category: string
  group: string
  cadence: 'monthly' | 'yearly'
  status: RecurringStatus
  typical_cents: number // in the charge's original currency
  variable: boolean
  monthly_cents: number | null // RD$; null without a rate for the US$
  yearly_cents: number | null
  first_day: string
  last_day: string
  charges: number
  price_change: PriceChange | null
  installments_left: number | null
  mark: MarkStatus | null
  charged_after_cancel: boolean
  name: string // visible name (the provider's); `merchant` is the key it is marked with
  members: string[] // the merchants of the series (more than one: it can be "Separated")
  provider: boolean // a provider from the list
  extras_year_cents: number // loans: extra payments of the year, in the charge's currency
  group_key: string // stable key of the group ('' for installments)
  // The next charge (ISO), an estimate: the last one plus its period on its usual day, never
  // before today; null unless the series is active.
  next_day: string | null
}

export interface GroupTotal {
  group: string
  monthly_cents: number
  yearly_cents: number
  count: number
}

export interface RecurringAlert {
  kind: AlertKind
  merchant: string
  currency: string
  detail: string
  name: string
}

export interface Provider {
  key: string
  name: string
}

export interface Recurring {
  as_of: string | null
  first_month: string | null // month of the first transaction
  monthly_cents: number
  groups: GroupTotal[]
  items: RecurringItem[]
  dismissed: RecurringItem[]
  alerts: RecurringAlert[]
  providers: Provider[] // the fixed list (targets of "Join with…")
}

export type RecurringGroupKey =
  | 'housing'
  | 'loans'
  | 'utilities'
  | 'insurance'
  | 'subscriptions'
  | 'fees'
  | 'other'

/** "It is recurring…" from a transaction (POST /api/transactions/{fingerprint}/recurring). */
export interface TxRecurringBody {
  cadence: 'monthly' | 'yearly'
  group?: RecurringGroupKey | null
  installments_left?: number | null
}

/** What the transaction is for Recurring (GET /api/transactions/{fingerprint}/recurring). */
export interface TxRecurring {
  eligible: boolean
  reason: string // why it cannot be marked ('' if it can)
  key: string
  name: string
  currency: string
  recurring: boolean // already appears in Recurring
  mark: MarkStatus | null
  group: string
  loan: boolean // Loans category: installments are offered
}

/** "Join with…": the merchants of series `merchant` move to series `target`. */
export interface JoinBody {
  merchant: string
  target: string
}

/** `installments_left` absent = do not touch the installments; null = remove them. */
export interface MarkBody {
  merchant: string
  currency: string
  status: MarkStatus | null
  installments_left?: number | null
  /** "Group in Recurring": absent leaves it; null goes back to the category's. */
  group?: RecurringGroupKey | null
}

export class ApiError extends Error {
  readonly status: number
  /** The server's machine-readable reason (`X-Michelito-Error`), when it gives one. */
  readonly code: string | null
  /** The fingerprint of what a conflict clashes with (`X-Michelito-Existing`), when there is one. */
  readonly existing: string | null

  constructor(status: number, message: string, code: string | null = null, existing: string | null = null) {
    super(message)
    this.status = status
    this.code = code
    this.existing = existing
  }
}

const ERROR_HEADER = 'X-Michelito-Error'
const EXISTING_HEADER = 'X-Michelito-Existing'

const WRITE_METHODS = new Set(['PATCH', 'PUT', 'POST', 'DELETE'])
const NO_CONTENT = 204

/** Requests `path` from the API; writes carry `X-Michelito: 1` and a JSON body. A 204 (no body)
 * returns `undefined`. */
/** Dispatched on every 401: in hosted mode the session ended (expired or signed out elsewhere)
 * and the mode gate goes back to the sign-in screen. */
export const SIGNED_OUT_EVENT = 'michelito:signed-out'
const UNAUTHORIZED = 401

/** `fetch`, with "no answer at all" (no signal, server out of reach) as a `NetworkError` that
 * says so in the interface's words. A cancelled request stays what it is. */
async function send(path: string, init: RequestInit): Promise<Response> {
  try {
    return await fetch(path, init)
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') throw error
    throw new NetworkError(t('common.offline.requestFailed'), { cause: error })
  }
}

export async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const method = (init.method ?? 'GET').toUpperCase()
  const headers = new Headers(init.headers)
  headers.set('X-Michelito', '1')
  if (WRITE_METHODS.has(method)) headers.set('Content-Type', 'application/json')
  const response = await send(path, { ...init, method, headers })
  if (response.status === UNAUTHORIZED) window.dispatchEvent(new Event(SIGNED_OUT_EVENT))
  if (!response.ok) {
    const code = response.headers.get(ERROR_HEADER)
    const existing = response.headers.get(EXISTING_HEADER)
    throw new ApiError(response.status, await errorDetail(response), code, existing)
  }
  if (response.status === NO_CONTENT) return undefined as T
  return (await response.json()) as T
}

/** Like `request`, but the response is text (e.g. the Markdown dossier), with its headers. */
export async function requestText(path: string): Promise<{ text: string; headers: Headers }> {
  const response = await send(path, { headers: { 'X-Michelito': '1' } })
  if (!response.ok) throw new ApiError(response.status, await errorDetail(response))
  return { text: await response.text(), headers: response.headers }
}

/** FastAPI error message: a text `detail`, or pydantic's validation list (its `msg` values are
 * joined). If nothing usable is there, the status text. */
export async function errorDetail(response: Response): Promise<string> {
  try {
    const body = (await response.json()) as { detail?: unknown }
    const message = detailMessage(body.detail)
    if (message) return message
  } catch {
    // The response was not JSON: the status text is used.
  }
  return response.statusText || `error ${response.status}`
}

function detailMessage(detail: unknown): string | null {
  if (typeof detail === 'string') return detail
  if (!Array.isArray(detail)) return null
  const messages = detail
    .map((item: unknown) =>
      typeof item === 'object' && item !== null && 'msg' in item ? item.msg : null,
    )
    .filter((msg): msg is string => typeof msg === 'string' && msg !== '')
  return messages.length ? messages.join('; ') : null
}

/** Kinds of holding in net worth (GET /api/net-worth). */
export type NetWorthGroup = 'cards' | 'loans' | 'banks' | 'cash' | 'investments' | 'owed' | 'owing'

/** One balance in one currency: an account's side, a loan, the cash box, an investment... */
export interface NetWorthHolding {
  key: string // the account key, `loan-<id>`, `investment-<id>`, "owed", "owing"
  label: string
  group: NetWorthGroup
  currency: string
  value_cents: number | null // in its own currency; null: unknown today
  value_dop_cents: number | null // null: US$ without a rate
  change_dop_cents: number | null // since the end of last month; null: unknown then
}

/** Net worth at a month's end (the current month: today). */
export interface NetWorthPoint {
  month: string
  day: string
  net_cents: number
  assets_cents: number
  debts_cents: number
  estimated: boolean // some account counts with its first statement's balance
}

/** Net worth in RD$ cents: today, per group and holding, and its monthly history. */
export interface NetWorth {
  net_cents: number
  assets_cents: number
  debts_cents: number
  unconverted: boolean // some US$ value has no rate and does not add up
  groups: { group: NetWorthGroup; side: 'asset' | 'debt'; total_cents: number }[]
  holdings: NetWorthHolding[]
  history: NetWorthPoint[] // oldest first, from the first statement (at most a year estimated)
}
