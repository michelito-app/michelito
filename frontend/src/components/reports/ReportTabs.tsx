import { TabsList, TabsTrigger } from '@/components/ui/tabs'
import { t } from '@/i18n'
import { TAB_LABELS, TABS } from '@/lib/reportTabs'

/** The four tabs as a round segmented control: the track colour, the active one a card. */
export function ReportTabs() {
  return (
    <TabsList
      aria-label={t('reports.tabs.label')}
      className="h-auto w-full gap-0.5 rounded-full bg-track p-[3px] group-data-horizontal/tabs:h-auto sm:w-fit"
    >
      {TABS.map((value) => (
        <TabsTrigger
          key={value}
          value={value}
          className="h-11 min-w-0 rounded-full border-0 px-1.5 text-[13.5px] font-bold text-ink-soft transition-colors hover:text-ink data-active:bg-card data-active:text-ink data-active:shadow-control sm:px-4 dark:data-active:border-0 dark:data-active:bg-card dark:text-ink-soft"
        >
          {TAB_LABELS[value]}
        </TabsTrigger>
      ))}
    </TabsList>
  )
}
