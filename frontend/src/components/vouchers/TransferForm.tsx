import { ArrowDown } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router'
import { Action, Failure } from '@/components/transactions/linkParts'
import { Skeleton } from '@/components/ui/skeleton'
import { INPUT } from '@/components/ui/surfaces'
import { t } from '@/i18n'
import { ApiError, type Category, type Tx, type VoucherAccount, type VoucherCurrency, type VoucherMode } from '@/lib/api'
import { choosable } from '@/lib/categories'
import { formatMoney } from '@/lib/links'
import { useCategories, useTransaction } from '@/lib/queries'
import { useContacts } from '@/lib/sharedQueries'
import { useIsMobile } from '@/lib/useMobile'
import { cn } from '@/lib/utils'
import {
  bodyOf,
  currenciesOf,
  draftOfTx,
  emptyDraft,
  footerLine,
  patchOf,
  targetsFor,
  type VoucherDraft,
} from '@/lib/vouchers'
import {
  useCreateVoucher,
  useGroupHint,
  useUpdateVoucher,
  useVoucherAccounts,
} from '@/lib/voucherQueries'

const LABEL = 'flex min-w-0 flex-col gap-1.5 text-[13px] font-semibold text-ink-2'
const MODES: readonly VoucherMode[] = ['out', 'in', 'own']
const MODE_LABELS = {
  out: t('vouchers.mode.out'),
  in: t('vouchers.mode.in'),
  own: t('vouchers.mode.own'),
} as const satisfies Record<VoucherMode, string>
const CURRENCY_LABELS: Record<VoucherCurrency, string> = { DOP: 'RD$', USD: 'US$' }
/** How far back and ahead a voucher's day may be (the server's `OLDEST_DAYS`, `FUTURE_DAYS`). */
const OLDEST_DAYS = 120
const FUTURE_DAYS = 1
const DAY_MS = 86_400_000
/** The server's typed limits (`REFERENCE_TYPED_MAX`, `NOTE_MAX`). */
const REFERENCE_MAX = 80
const NOTE_MAX = 500
const CONFLICT = 409

interface TransferFormProps {
  /** Today ("YYYY-MM-DD", local time): the default date. */
  today: string
  /** The voucher row being edited (its mode, person and group stay as they are). */
  editing?: Tx
  onDone: () => void
}

/** Record (or edit) a transfer voucher: sent, received or between the user's own accounts. It
 * stays provisional until the account's statement brings it. */
export function TransferForm({ today, editing, onDone }: TransferFormProps) {
  const accounts = useVoucherAccounts()
  if (accounts.isError) return <Failure error={accounts.error} />
  if (!accounts.data) return <Skeleton className="h-80 rounded-card" />
  if (accounts.data.length === 0) {
    return <p className="text-[13px] text-ink-soft">{t('vouchers.form.noAccounts')}</p>
  }
  return <TransferFields today={today} editing={editing} accounts={accounts.data} onDone={onDone} />
}

interface TransferFieldsProps extends TransferFormProps {
  accounts: VoucherAccount[]
}

function TransferFields({ today, editing, accounts, onDone }: TransferFieldsProps) {
  const [draft, setDraft] = useState<VoucherDraft>(() =>
    editing ? draftOfTx(editing, accounts) : emptyDraft('out', today, accounts),
  )
  const [inGroup, setInGroup] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const create = useCreateVoucher()
  const update = useUpdateVoucher()
  const contacts = useContacts(!editing)
  const categories = useCategories()
  const hint = useGroupHint(editing ? null : draft.contactId, draft.mode, draft.currency)
  const saving = create.isPending || update.isPending
  const failure = create.error ?? update.error
  const group = draft.contactId !== null && hint.data ? hint.data : null
  const own = draft.mode === 'own'
  const account = accounts.find((a) => a.key === draft.account)
  const currencies = currenciesOf(account)
  const targets = targetsFor(accounts, draft.account, draft.currency)
  const footer = footerLine(draft, accounts)
  const people = (contacts.data?.contacts ?? []).filter((c) => !c.is_me)

  function patch(next: Partial<VoucherDraft>) {
    setDraft((now) => retarget({ ...now, ...next }, accounts))
    setError(null)
    create.reset()
    update.reset()
  }

  function save() {
    if (editing) {
      const checked = patchOf(draft, accounts)
      if ('error' in checked) return setError(t(checked.error))
      update.mutate({ fingerprint: editing.fingerprint, patch: checked.patch }, { onSuccess: onDone })
      return
    }
    const groupId = group && inGroup ? group.group_id : null
    const counterparty = people.find((person) => person.id === draft.contactId)?.name ?? ''
    const checked = bodyOf({ ...draft, groupId, counterparty }, accounts)
    if ('error' in checked) return setError(t(checked.error))
    create.mutate(checked.body, { onSuccess: onDone })
  }

  const amountField = (
    <div className="grid grid-cols-1 gap-3 min-[420px]:grid-cols-2">
      <label className={cn(LABEL, currencies.length < 2 && 'min-[420px]:col-span-2')}>
        {t('vouchers.form.amount')}
        <input
          className={cn(INPUT, 'text-base font-bold')}
          inputMode="decimal"
          autoComplete="off"
          placeholder="0.00"
          value={draft.amount}
          onChange={(event) => patch({ amount: event.target.value })}
        />
      </label>
      {currencies.length > 1 && (
        <label className={LABEL}>
          {t('vouchers.form.currency')}
          <select
            className={INPUT}
            value={draft.currency}
            onChange={(event) => patch({ currency: event.target.value as VoucherCurrency })}
          >
            {currencies.map((currency) => (
              <option key={currency} value={currency}>
                {CURRENCY_LABELS[currency]}
              </option>
            ))}
          </select>
        </label>
      )}
    </div>
  )
  const dayField = (
    <label className={LABEL}>
      {t('vouchers.form.day')}
      <input
        type="date"
        className={INPUT}
        min={shiftDay(today, -OLDEST_DAYS)}
        max={shiftDay(today, FUTURE_DAYS)}
        value={draft.day}
        onChange={(event) => patch({ day: event.target.value })}
      />
    </label>
  )
  const referenceField = (
    <label className={LABEL}>
      {t('vouchers.form.reference')}
      <input
        className={INPUT}
        autoComplete="off"
        maxLength={REFERENCE_MAX}
        value={draft.reference}
        onChange={(event) => patch({ reference: event.target.value })}
      />
    </label>
  )

  return (
    <section
      aria-label={editing ? t('vouchers.form.editTitle') : t('vouchers.add.transfer')}
      className="flex flex-col gap-3 rounded-tile bg-ground px-3.5 py-3"
    >
      {!editing && (
        <ModeSwitch
          value={draft.mode}
          onChange={(mode) =>
            patch({
              ...emptyDraft(mode, today, accounts),
              ...keep(draft),
              // Between the user's own accounts there is no note field (mockup 3).
              note: mode === 'own' ? '' : draft.note,
            })
          }
        />
      )}
      {amountField}
      {own ? (
        <>
          <div className="flex flex-col gap-1">
            <AccountSelect
              label={t('vouchers.form.from')}
              value={draft.account}
              options={accounts}
              onChange={(key) => patch({ account: key })}
            />
            <ArrowDown size={18} aria-hidden="true" className="self-center text-ink-soft" />
            <AccountSelect
              label={t('vouchers.form.to')}
              value={draft.toAccount}
              options={targets}
              onChange={(key) => patch({ toAccount: key })}
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            {dayField}
            {referenceField}
          </div>
        </>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3">
            <AccountSelect
              label={draft.mode === 'in' ? t('vouchers.form.accountIn') : t('vouchers.form.accountOut')}
              value={draft.account}
              options={accounts}
              onChange={(key) => patch({ account: key })}
            />
            {dayField}
          </div>
          {!editing && (
            <label className={LABEL}>
              {draft.mode === 'in' ? t('vouchers.form.personIn') : t('vouchers.form.personOut')}
              <select
                className={INPUT}
                value={draft.contactId ?? ''}
                onChange={(event) => {
                  setInGroup(true)
                  patch({ contactId: event.target.value ? Number(event.target.value) : null })
                }}
              >
                <option value="">{t('vouchers.form.nobody')}</option>
                {people.map((person) => (
                  <option key={person.id} value={person.id}>
                    {person.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          {!editing && group && (
            <label className="flex min-h-11 items-center gap-2 text-sm font-semibold">
              <input
                type="checkbox"
                className="size-5 shrink-0 accent-[var(--color-primary)]"
                checked={inGroup}
                onChange={(event) => setInGroup(event.target.checked)}
              />
              {t(draft.mode === 'in' ? 'vouchers.form.groupIn' : 'vouchers.form.groupOut', {
                group: group.name,
                amount: formatMoney(Math.abs(group.owed_cents), group.currency),
              })}
            </label>
          )}
          {!editing && !(group && inGroup) && (
            <label className={LABEL}>
              {t('vouchers.form.category')}
              <select
                className={INPUT}
                value={draft.categoryId ?? ''}
                onChange={(event) =>
                  patch({ categoryId: event.target.value ? Number(event.target.value) : null })
                }
              >
                <option value="">{t('vouchers.form.categoryAuto')}</option>
                {categoryOptions(categories.data ?? [], draft.mode).map((category) => (
                  <option key={category.id} value={category.id}>
                    {category.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          {referenceField}
          {!editing && (
            <label className={LABEL}>
              {t('vouchers.form.note')}
              <input
                className={INPUT}
                maxLength={NOTE_MAX}
                placeholder={t('vouchers.form.notePlaceholder')}
                value={draft.note}
                onChange={(event) => patch({ note: event.target.value })}
              />
            </label>
          )}
        </>
      )}
      {footer && <p className="text-[13px] leading-snug text-ink-soft">{footer}</p>}
      {error && (
        <p role="alert" className="text-[13px] text-over-ink">
          {error}
        </p>
      )}
      <SaveFailure error={failure} month={draft.day.slice(0, 7)} onLeave={onDone} />
      <div className="flex flex-wrap gap-2">
        <Action primary disabled={saving} onClick={save}>
          {saving ? t('vouchers.form.saving') : t('vouchers.form.save')}
        </Action>
        <Action onClick={onDone}>{t('vouchers.form.cancel')}</Action>
      </div>
    </section>
  )
}

/** What survives a change of mode: what was typed that every mode has. */
function keep(draft: VoucherDraft): Partial<VoucherDraft> {
  return {
    amount: draft.amount,
    account: draft.account,
    currency: draft.currency,
    day: draft.day,
    reference: draft.reference,
    note: draft.note,
  }
}

/** The draft with a currency its account has and (own) a target that takes it. */
function retarget(draft: VoucherDraft, accounts: readonly VoucherAccount[]): VoucherDraft {
  const currencies = currenciesOf(accounts.find((a) => a.key === draft.account))
  const currency = currencies.includes(draft.currency) ? draft.currency : currencies[0]
  if (draft.mode !== 'own') return { ...draft, currency }
  const targets = targetsFor(accounts, draft.account, currency)
  const toAccount = targets.some((a) => a.key === draft.toAccount)
    ? draft.toAccount
    : (targets[0]?.key ?? '')
  return { ...draft, currency, toAccount }
}

function shiftDay(day: string, days: number): string {
  return new Date(Date.parse(`${day}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10)
}

function categoryOptions(categories: readonly Category[], mode: VoucherMode): Category[] {
  const wanted = mode === 'in' ? 'income' : 'expense'
  return choosable(categories).filter((c) => !c.hidden && (c.kind === wanted || c.kind === 'transfer'))
}

interface AccountSelectProps {
  label: string
  value: string
  options: readonly VoucherAccount[]
  onChange: (key: string) => void
}

function AccountSelect({ label, value, options, onChange }: AccountSelectProps) {
  return (
    <label className={LABEL}>
      {label}
      <select className={INPUT} value={value} onChange={(event) => onChange(event.target.value)}>
        {options.map((account) => (
          <option key={account.key} value={account.key}>
            {account.label}
          </option>
        ))}
      </select>
    </label>
  )
}

/** The mode switch: sent, received, between the user's own accounts. */
function ModeSwitch({ value, onChange }: { value: VoucherMode; onChange: (mode: VoucherMode) => void }) {
  return (
    <div
      role="radiogroup"
      aria-label={t('vouchers.form.mode')}
      className="grid grid-cols-3 gap-1 rounded-tile bg-card p-1"
    >
      {MODES.map((mode) => (
        <button
          key={mode}
          type="button"
          role="radio"
          aria-checked={value === mode}
          onClick={() => onChange(mode)}
          className={cn(
            'min-h-11 rounded-full px-2 text-sm font-semibold leading-tight',
            value === mode ? 'bg-teal text-on-teal shadow-control' : 'text-ink-2',
          )}
        >
          {MODE_LABELS[mode]}
        </button>
      ))}
    </div>
  )
}

interface SaveFailureProps {
  error: Error | null
  /** The month to look in while the existing row has not loaded (or cannot be found). */
  month: string
  onLeave: () => void
}

/** A conflict says what it clashes with and offers «Ver»; any other failure, as every form. */
function SaveFailure({ error, month, onLeave }: SaveFailureProps) {
  const conflict = error instanceof ApiError && error.status === CONFLICT ? error : null
  if (conflict === null) return <Failure error={error} />
  return (
    <p role="alert" className="text-[13px] text-over-ink">
      {conflict.message}{' '}
      {conflict.existing && <SeeExisting fingerprint={conflict.existing} month={month} onLeave={onLeave} />}
    </p>
  )
}

/** «Ver»: Transactions on the existing row's own month, with the row chosen. */
function SeeExisting({ fingerprint, month, onLeave }: { fingerprint: string; month: string; onLeave: () => void }) {
  const existing = useTransaction(fingerprint)
  // On a phone the form is a bottom sheet that owns a history entry: replace it, so Back goes
  // to the page the sheet was opened from. A desktop modal owns none, so it pushes.
  const mobile = useIsMobile()
  const params = new URLSearchParams({ month: existing.data?.day.slice(0, 7) ?? month, tx: fingerprint })
  return (
    <Link
      to={`/transactions?${params.toString()}`}
      replace={mobile}
      onClick={onLeave}
      className="font-semibold text-teal underline underline-offset-2"
    >
      {t('vouchers.form.see')}
    </Link>
  )
}
