import { Popover } from '@base-ui/react/popover'
import { useId } from 'react'
import { ChevronDown } from 'lucide-react'
import {
  type AccountRef,
  buttonLabel,
  hasShortcut,
  isSelected,
  isShortcut,
  LAST_ACCOUNT_HINT,
  type Selection,
  SHORTCUTS,
  shortcutSelection,
  toggle,
} from '@/lib/accountFilter'
import { t } from '@/i18n'
import { cn } from '@/lib/utils'
import { FOCUS } from '@/components/calm/styles'

interface AccountPickerProps {
  selection: Selection
  accounts: readonly AccountRef[]
  onChange: (next: Selection) => void
  className?: string
}

/** "Accounts: All" button that opens the account list with shortcuts (all, cards only, bank
 * accounts only). At least one account always stays selected. */
export function AccountPicker({ selection, accounts, onChange, className }: AccountPickerProps) {
  const label = buttonLabel(selection, accounts)
  const hintId = useId()
  return (
    <Popover.Root>
      <Popover.Trigger
        aria-label={t('shell.accounts.pick', { label })}
        className={cn(
          'flex h-11 max-w-full min-w-0 items-center gap-2 rounded-full bg-card px-3.5 text-[14px] font-bold text-ink shadow-control transition-colors hover:bg-chip data-[popup-open]:bg-chip',
          FOCUS,
          className,
        )}
      >
        <span className="min-w-0 truncate">{label}</span>
        <ChevronDown size={16} aria-hidden="true" className="shrink-0 text-ink-soft" />
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner
          side="bottom"
          sideOffset={6}
          align="start"
          collisionPadding={16}
          className="z-50"
        >
          <Popover.Popup className="flex max-h-(--available-height) w-[min(340px,calc(100vw-32px))] flex-col gap-3 overflow-y-auto rounded-card bg-card p-3 text-ink shadow-[0_8px_32px_rgba(18,48,45,0.18)] outline-none">
            <Popover.Title className="px-1 text-[13px] font-bold text-ink-soft">
              {t('shell.accounts.title')}
            </Popover.Title>
            <div role="group" aria-label={t('shell.accounts.shortcuts')} className="flex flex-wrap gap-1.5">
              {SHORTCUTS.filter((s) => hasShortcut(s.shortcut, accounts)).map((s) => {
                const active = isShortcut(s.shortcut, selection, accounts)
                return (
                  <button
                    key={s.shortcut}
                    type="button"
                    aria-pressed={active}
                    onClick={() => onChange(shortcutSelection(s.shortcut, accounts))}
                    className={cn(
                      'min-h-11 rounded-full px-3.5 text-[13.5px] font-bold transition-colors',
                      active ? 'bg-teal text-on-teal' : 'bg-chip text-chip-ink hover:bg-[color-mix(in_oklch,var(--chip),var(--ink)_6%)]',
                      FOCUS,
                    )}
                  >
                    {s.label}
                  </button>
                )
              })}
            </div>
            <ul className="flex flex-col">
              {accounts.map((account) => {
                const checked = isSelected(account.key, selection)
                const last = checked && selection !== null && selection.length === 1
                return (
                  <li key={account.key}>
                    <label
                      title={last ? LAST_ACCOUNT_HINT : undefined}
                      className={cn(
                        'flex min-h-11 cursor-pointer items-center gap-3 rounded-tile px-2 py-1.5 text-[15px] hover:bg-ground',
                        last && 'cursor-default',
                      )}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        disabled={last}
                        aria-describedby={last ? hintId : undefined}
                        onChange={() => onChange(toggle(account.key, selection, accounts))}
                        className="size-4 shrink-0 accent-[var(--teal)]"
                      />
                      <span className="min-w-0 [overflow-wrap:anywhere]">{account.label}</span>
                    </label>
                  </li>
                )
              })}
            </ul>
            {selection !== null && selection.length === 1 && (
              <p id={hintId} className="px-1 text-[13px] text-ink-soft">
                {LAST_ACCOUNT_HINT}
              </p>
            )}
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  )
}
