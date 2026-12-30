import { useState } from 'react'
import { HostedEmpty } from '@/components/onboarding/HostedEmpty'
import { isHosted, useMode } from '@/lib/demo'
import { LoadError } from '@/components/LoadError'
import { LogEntryRow } from '@/components/log/LogEntryRow'
import { FOCUS, PANEL } from '@/components/summary/styles'
import { t } from '@/i18n'
import { Skeleton } from '@/components/ui/skeleton'
import {
  type Author,
  groupBySession,
  KIND_LABELS,
  kindLabel,
  type LogFilters,
  NO_FILTERS,
  PAGE_SIZE,
} from '@/lib/log'
import { useLog } from '@/lib/logQueries'
import { cn } from '@/lib/utils'
import { TitleWithIntro } from '@/components/discovery/SectionIntro'
import { PAGE_TITLE } from '@/components/ui/surfaces'

const FIELD =
  'h-11 min-w-0 rounded-tile border border-border bg-card px-3 text-sm text-foreground outline-none focus-visible:border-teal focus-visible:ring-3 focus-visible:ring-ring/50'

/** Change log: what was changed from the board, by editing session, with reason and undo. */
export function LogPage() {
  const [filters, setFilters] = useState<LogFilters>(NO_FILTERS)
  const [limit, setLimit] = useState(PAGE_SIZE)
  const log = useLog(filters, limit)
  const update = (patch: Partial<LogFilters>) => {
    setFilters((current) => ({ ...current, ...patch }))
    setLimit(PAGE_SIZE)
  }
  const filtered = filters.kind !== null || filters.author !== null || filters.q.trim() !== ''
  const kinds = [...new Set([...Object.keys(KIND_LABELS), ...(log.data?.kinds ?? [])])]

  return (
    <>
      <header className="flex flex-col gap-1.5">
        <TitleWithIntro section="log" className={PAGE_TITLE} sub={t('log.subtitle')}>
          {t('log.title')}
        </TitleWithIntro>
      </header>
      <div className="flex max-w-[960px] min-w-0 flex-col gap-4">
        <div className="flex flex-wrap gap-2">
          <select
            aria-label={t('log.filter.kind')}
            value={filters.kind ?? ''}
            onChange={(event) => update({ kind: event.target.value || null })}
            className={cn(FIELD, 'flex-[1_1_160px] cursor-pointer')}
          >
            <option value="">{t('log.filter.allKinds')}</option>
            {kinds.map((kind) => (
              <option key={kind} value={kind}>
                {kindLabel(kind)}
              </option>
            ))}
          </select>
          <select
            aria-label={t('log.filter.author')}
            value={filters.author ?? ''}
            onChange={(event) => update({ author: (event.target.value || null) as Author | null })}
            className={cn(FIELD, 'flex-[1_1_120px] cursor-pointer')}
          >
            <option value="">{t('log.filter.anyAuthor')}</option>
            <option value="user">{t('log.filter.you')}</option>
            <option value="claude">{t('log.filter.claude')}</option>
            <option value="gemini">{t('log.filter.gemini')}</option>
          </select>
          <input
            type="search"
            aria-label={t('log.filter.search')}
            placeholder={t('log.filter.searchPlaceholder')}
            value={filters.q}
            onChange={(event) => update({ q: event.target.value })}
            className={cn(FIELD, 'flex-[2_1_200px]')}
          />
        </div>
        {log.isPending ? (
          <Skeleton className="h-48 rounded-card" />
        ) : log.isError ? (
          <LoadError what={t('log.loadWhat')} error={log.error} onRetry={() => void log.refetch()} />
        ) : log.data.total === 0 ? (
          <Empty filtered={filtered} />
        ) : (
          <Sessions
            data={log.data}
            onMore={() => setLimit((current) => current + PAGE_SIZE)}
            loading={log.isFetching}
          />
        )}
      </div>
    </>
  )
}

function Empty({ filtered }: { filtered: boolean }) {
  const hosted = isHosted(useMode())
  if (hosted && !filtered) return <HostedEmpty view="log" />
  return (
    <section className={cn(PANEL, 'flex flex-col gap-2 px-5 py-5 text-[13px] text-ink-2 sm:px-6')}>
      {filtered ? (
        <p>{t('log.empty.filtered')}</p>
      ) : (
        <>
          <p className="text-sm font-semibold text-foreground">{t('log.empty.title')}</p>
          <p>{t('log.empty.what')}</p>
          <p>{t('log.empty.notLogged')}</p>
        </>
      )}
    </section>
  )
}

interface SessionsProps {
  data: NonNullable<ReturnType<typeof useLog>['data']>
  onMore: () => void
  loading: boolean
}

function Sessions({ data, onMore, loading }: SessionsProps) {
  const groups = groupBySession(data.items)
  const left = data.total - data.items.length
  return (
    <div className="flex flex-col gap-4">
      {groups.map((group) => (
        <section
          key={group.key}
          aria-label={group.label}
          className={cn(PANEL, 'flex min-w-0 flex-col px-4 pt-4 pb-1 sm:px-6')}
        >
          <h2 className="text-[15px] font-extrabold text-ink">{group.label}</h2>
          <ul className="flex flex-col">
            {group.entries.map((entry) => (
              <LogEntryRow key={entry.id} entry={entry} />
            ))}
          </ul>
        </section>
      ))}
      {left > 0 && (
        <button
          type="button"
          disabled={loading}
          onClick={onMore}
          className={cn(
            '-mx-2 flex min-h-11 items-center self-start rounded-full px-2 text-[13px] font-semibold text-primary hover:bg-chip',
            FOCUS,
          )}
        >
          {t('log.more', { count: left })}
        </button>
      )}
    </div>
  )
}
