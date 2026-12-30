import { ROW_DIVIDER } from '@/components/summary/styles'
import { Checkbox } from '@/components/ui/checkbox'
import { t } from '@/i18n'
import { entryLine } from '@/lib/log'
import type { RecordItem } from '@/lib/proposals'
import { cn } from '@/lib/utils'

interface Props {
  item: RecordItem
  on: boolean
  onChange: (on: boolean) => void
}

/** One action an AI asks for, ticked or not: what it does, in the log's own words (from trying
 * it on a copy), and its reason. */
export function RecordItemRow({ item, on, onChange }: Props) {
  const label = `proposal-record-${item.id}`
  return (
    <li className={cn(ROW_DIVIDER, 'flex items-start gap-3 py-3')} data-testid="proposal-record">
      <Checkbox aria-labelledby={label} checked={on} onCheckedChange={(value) => onChange(value === true)} className="mt-1" />
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <div id={label} className="flex flex-col gap-1">
          {item.changes.length === 0 && (
            <span className="text-sm font-semibold break-words">{t('connector.proposals.recordNothing')}</span>
          )}
          {item.changes.map((change, index) => (
            <span key={index} className="text-sm font-semibold break-words">
              {change.undone ? t('connector.proposals.recordUndo', { line: entryLine(change) }) : entryLine(change)}
            </span>
          ))}
        </div>
        {item.reason && <p className="text-xs break-words text-ink-2">{item.reason}</p>}
        {item.status === 'failed' && item.message && <p className="text-xs text-destructive">{item.message}</p>}
      </div>
    </li>
  )
}
