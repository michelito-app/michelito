import { Plus } from 'lucide-react'
import { useState } from 'react'
import { useLocation, useNavigate, useSearchParams } from 'react-router'
import { AddButton } from '@/components/calm/AddButton'
import { FoldLine } from '@/components/calm/FoldLine'
import { HeaderControls } from '@/components/calm/HeaderControls'
import { Headline } from '@/components/calm/Headline'
import { BUTTON_QUIET, FOCUS, NOTE } from '@/components/calm/styles'
import { LoadError } from '@/components/LoadError'
import { AddExpenseSheet } from '@/components/shared/AddExpenseSheet'
import { GroupRowItem, HOME_LIST, PersonRow } from '@/components/shared/HomeRows'
import { NewGroupSheet } from '@/components/shared/NewGroupSheet'
import { PersonPayment } from '@/components/shared/PersonPayment'
import { ReviewPeopleSheet } from '@/components/shared/ReviewPeopleSheet'
import { ToConfirm } from '@/components/shared/ToConfirm'
import { EmptyState, SharedIllustration } from '@/components/ui/empty-state'
import { Skeleton } from '@/components/ui/skeleton'
import { t } from '@/i18n'
import type { LinkedTx } from '@/lib/api'
import { splitSettled } from '@/lib/ledger'
import { groupPath } from '@/lib/links'
import { localToday } from '@/lib/months'
import type { GroupRow, Person, SharedHome } from '@/lib/sharedApi'
import { headlineText, oldestText } from '@/lib/sharedHome'
import { useSharedHome } from '@/lib/sharedQueries'
import { cn } from '@/lib/utils'

type View = 'people' | 'groups'
type From = { from: string }

/** `?view=`: People (default) or Groups; kept in the URL so Back restores it. */
function viewOf(params: URLSearchParams): View {
  return params.get('view') === 'groups' ? 'groups' : 'people'
}

/** Shared (calm): one sentence with both sides, People | Groups, "To confirm" and the settled
 * people folded at the end. The header's add button opens "Add expense"; no month. */
export function SharedPage() {
  const home = useSharedHome()
  const [params] = useSearchParams()
  const navigate = useNavigate()
  const location = useLocation()
  const [adding, setAdding] = useState<{ tx: LinkedTx | null } | null>(null)
  const [creating, setCreating] = useState(false)
  const [reviewing, setReviewing] = useState(false)
  const [reviewDone, setReviewDone] = useState(false)
  const [paying, setPaying] = useState<Person | null>(null)
  const from = { from: `${location.pathname}${location.search}` }

  function openGroup(id: number) {
    navigate(groupPath(id), { state: from })
  }

  const header = (
    <HeaderControls>
      <AddButton label={t('shared.addExpense')} onClick={() => setAdding({ tx: null })} />
    </HeaderControls>
  )

  if (home.isPending) {
    return (
      <div aria-busy="true" aria-label={t('shared.loading')} className="flex flex-col gap-5">
        {header}
        <Skeleton className="h-24 rounded-card" />
        <Skeleton className="h-64 rounded-card" />
      </div>
    )
  }
  if (home.isError) {
    return (
      <div className="flex flex-col gap-5">
        {header}
        <LoadError what={t('shared.load')} error={home.error} onRetry={() => home.refetch()} />
      </div>
    )
  }

  const data = home.data
  const hasGroups = data.groups.length > 0
  const review = data.review_people && !reviewDone
  return (
    <div className="flex min-w-0 flex-col gap-3.5">
      {header}
      <Headline
        intro="shared"
        introHidden={!hasGroups && data.suggestions.length === 0}
        title={headlineText(data.totals)}
        sub={oldestText(data.people, localToday())}
        className="mb-1.5"
      />
      {hasGroups && (
        <Lists data={data} from={from} onOpen={openGroup} onNew={() => setCreating(true)} onPay={setPaying} />
      )}
      <ToConfirm
        payments={data.payments}
        suggestions={data.suggestions}
        review={review}
        onSplit={(tx) => setAdding({ tx })}
        onReview={() => setReviewing(true)}
      />
      {!hasGroups && data.suggestions.length === 0 && (
        <EmptyState
          icon={<SharedIllustration />}
          title={t('shared.empty.title')}
          text={t('shared.empty.text')}
          action={{ label: t('shared.empty.action'), onClick: () => setCreating(true) }}
        />
      )}
      {hasGroups && viewOf(params) === 'people' && <Settled data={data} from={from} />}

      {adding && (
        <AddExpenseSheet
          tx={adding.tx}
          onClose={() => setAdding(null)}
          onSaved={(group) => {
            setAdding(null)
            openGroup(group.id)
          }}
        />
      )}
      {creating && (
        <NewGroupSheet
          onClose={() => setCreating(false)}
          onCreated={(group) => {
            setCreating(false)
            openGroup(group.id)
          }}
        />
      )}
      {paying && <PersonPayment person={paying} onClose={() => setPaying(null)} />}
      {review && reviewing && (
        <ReviewPeopleSheet
          people={data.people}
          onClose={() => {
            setReviewing(false)
            setReviewDone(true)
          }}
        />
      )}
    </div>
  )
}

interface ListsProps {
  data: SharedHome
  from: From
  onOpen: (id: number) => void
  onNew: () => void
  onPay: (person: Person) => void
}

/** People | Groups as a round segmented control, and the chosen list. */
function Lists({ data, from, onOpen, onNew, onPay }: ListsProps) {
  const [params, setParams] = useSearchParams()
  const view = viewOf(params)
  function choose(option: View) {
    setParams(
      (current) => {
        const next = new URLSearchParams(current)
        if (option === 'people') next.delete('view')
        else next.set('view', option)
        return next
      },
      { replace: true },
    )
  }
  return (
    <>
      <div role="group" aria-label={t('shared.view.label')} className="grid grid-cols-2 rounded-full bg-track p-[3px]">
        {(['people', 'groups'] as const).map((option) => (
          <button
            key={option}
            type="button"
            aria-pressed={view === option}
            onClick={() => choose(option)}
            className={cn(
              'min-h-11 rounded-full text-[13.5px] font-bold transition-colors',
              FOCUS,
              view === option ? 'bg-card text-ink shadow-card' : 'text-ink-soft hover:text-ink',
            )}
          >
            {option === 'people' ? t('shared.view.people') : t('shared.view.groups')}
          </button>
        ))}
      </div>
      {view === 'people' ? (
        <PeopleList data={data} from={from} onPay={onPay} />
      ) : (
        <GroupList groups={data.groups} onOpen={onOpen} onNew={onNew} />
      )}
    </>
  )
}

function PeopleList({ data, from, onPay }: { data: SharedHome; from: From; onPay: (person: Person) => void }) {
  const { open } = splitSettled(data.people)
  if (open.length === 0) return <p className={cn(NOTE, 'px-1')}>{t('shared.people.none')}</p>
  const today = localToday()
  return (
    <ul aria-label={t('shared.people.label')} className={HOME_LIST}>
      {open.map((person, index) => (
        <PersonRow
          key={person.id}
          person={person}
          today={today}
          from={from}
          primary={index === 0}
          onPay={onPay}
        />
      ))}
    </ul>
  )
}

/** "Settled (2)", folded at the end of the People view. */
function Settled({ data, from }: { data: SharedHome; from: From }) {
  const { settled } = splitSettled(data.people)
  if (settled.length === 0) return null
  const today = localToday()
  return (
    <FoldLine label={t('shared.people.settled', { count: settled.length })} className="mt-1">
      <ul aria-label={t('shared.people.settledLabel')} className={HOME_LIST}>
        {settled.map((person) => (
          <PersonRow key={person.id} person={person} today={today} from={from} primary={false} />
        ))}
      </ul>
    </FoldLine>
  )
}

function GroupList({ groups, onOpen, onNew }: { groups: GroupRow[]; onOpen: (id: number) => void; onNew: () => void }) {
  return (
    <>
      <ul aria-label={t('shared.groups.label')} className={HOME_LIST}>
        {groups.map((group) => (
          <GroupRowItem key={group.id} group={group} onOpen={onOpen} />
        ))}
      </ul>
      <button type="button" onClick={onNew} className={cn(BUTTON_QUIET, 'self-start')}>
        <Plus size={16} aria-hidden="true" />
        {t('shared.groups.new')}
      </button>
    </>
  )
}
