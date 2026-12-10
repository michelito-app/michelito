import { ChevronRight } from 'lucide-react'
import { useEffect, useRef } from 'react'
import { FOCUS } from '@/components/calm/styles'
import { INPUT } from '@/components/ui/surfaces'
import { t } from '@/i18n'
import { cn } from '@/lib/utils'

interface InvestmentSearchProps {
  query: string
  onChange: (query: string) => void
  /** True when the user just opened it: it takes focus (not when it shows from the URL). */
  focus: boolean
}

/** The search over the list (name, with whom, merchant or amount), as it was before the calm
 * layout; it opens from «Find an investment». */
export function InvestmentSearch({ query, onChange, focus }: InvestmentSearchProps) {
  const input = useRef<HTMLInputElement>(null)
  useEffect(() => {
    if (focus) input.current?.focus()
  }, [focus])
  return (
    <input
      ref={input}
      type="search"
      aria-label={t('investments.searchLabel')}
      placeholder={t('investments.searchPlaceholder')}
      value={query}
      onChange={(event) => onChange(event.target.value)}
      className={cn(INPUT, 'rounded-full bg-card px-4')}
    />
  )
}

/** «Find an investment ›»: the last row of the screen. */
export function FindRow({ onOpen }: { onOpen: () => void }) {
  return (
    <button
      type="button"
      onClick={onOpen}
      className={cn(
        'inline-flex min-h-11 items-center gap-1 self-start rounded-full px-2 text-[14.5px] font-bold text-teal transition-colors hover:bg-chip',
        FOCUS,
      )}
    >
      {t('investments.calm.find')}
      <ChevronRight size={16} strokeWidth={2.4} aria-hidden="true" />
    </button>
  )
}
