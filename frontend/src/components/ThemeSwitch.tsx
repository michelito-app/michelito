import { Moon, Sun, SunMoon } from 'lucide-react'
import { useId, useSyncExternalStore, type ReactNode } from 'react'
import { t } from '@/i18n'
import { cn } from '@/lib/utils'
import { THEME_CHOICES, chooseTheme, readChoice, subscribeChoice, type ThemeChoice } from '@/lib/theme'

const ICON: Record<ThemeChoice, ReactNode> = {
  system: <SunMoon size={15} strokeWidth={2} aria-hidden="true" />,
  light: <Sun size={15} strokeWidth={2} aria-hidden="true" />,
  dark: <Moon size={15} strokeWidth={2} aria-hidden="true" />,
}

/** Day or night on this device: the automatic choice follows the phone or computer. Native radios, so the
 * arrow keys and screen readers work as with any choice of one. */
export function ThemeSwitch({ className }: { className?: string }) {
  // One choice for the whole page: the sidebar's switch (hidden on a phone, still there) and the
  // «More» sheet's show the same, and follow another tab.
  const choice = useSyncExternalStore(subscribeChoice, () => readChoice())
  const name = useId()
  return (
    <fieldset className={cn('flex min-w-0 flex-col gap-1.5', className)}>
      <legend className="mb-1.5 font-heading text-[13px] font-bold tracking-[0.08em] text-muted-foreground uppercase">
        {t('shell.theme.label')}
      </legend>
      <div className="grid grid-cols-3 gap-1 rounded-md border border-border p-1">
        {THEME_CHOICES.map((option) => (
          <label
            key={option}
            className={cn(
              'flex min-h-10 min-w-0 cursor-pointer items-center justify-center gap-1.5 rounded-[5px] px-1 text-sm',
              'has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring',
              choice === option ? 'bg-secondary font-semibold text-foreground' : 'font-medium text-ink-2',
            )}
          >
            <input
              type="radio"
              name={name}
              value={option}
              checked={choice === option}
              onChange={() => chooseTheme(option)}
              className="sr-only"
            />
            {ICON[option]}
            <span className="truncate">{t(`shell.theme.${option}`)}</span>
          </label>
        ))}
      </div>
    </fieldset>
  )
}
