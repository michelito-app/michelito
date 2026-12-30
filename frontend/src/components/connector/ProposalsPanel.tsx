import { useQueryClient } from '@tanstack/react-query'
import { Sparkles } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { LoadError } from '@/components/LoadError'
import { PANEL } from '@/components/summary/styles'
import { Button } from '@/components/ui/button'
import { t } from '@/i18n'
import {
  type AnsweredProposals,
  type Proposal,
  applyProposal,
  dismissProposal,
  initialTicks,
  kindLine,
  openProposals,
  outcomeLine,
  proposalsKey,
  selectableIds,
  useAnsweredProposals,
  useProposals,
  withChosenFirst,
} from '@/lib/proposals'
import { cn } from '@/lib/utils'
import { ImportRowView, ItemRow, StatementView } from './ProposalRows'
import { RecordItemRow } from './RecordItemRow'
import { SharedItemRow } from './SharedItemRow'
import { VoucherItemRow } from './VoucherItemRow'
import { SECTION_TITLE } from '@/components/ui/surfaces'

/** Review → the AI's proposals: each open batch with its changes or imported rows (ticked,
 * except possible duplicates) or its statement, to apply or dismiss. Nothing shows when there is none. `chosen`: the one the AI's link
 * named (`/review?proposal=12`): first and scrolled to. */
export function ProposalsPanel({ chosen, answers }: { chosen: number | null; answers?: AnsweredProposals }) {
  const found = useProposals()
  const own = useAnsweredProposals()
  const [answered, setAnswered] = answers ?? own
  if (found.error && !found.data) {
    return <LoadError what={t('connector.proposals.what')} error={found.error} onRetry={() => void found.refetch()} />
  }
  if (!found.data) return null
  const open = withChosenFirst(openProposals(found.data), chosen)
  if (open.length === 0 && answered.length === 0) return null
  return (
    <section aria-labelledby="proposals-title" className="flex flex-col gap-3" data-testid="proposals">
      <h2 id="proposals-title" className={cn(SECTION_TITLE, 'flex items-center gap-2')}>
        <Sparkles size={18} aria-hidden="true" className="text-primary" />
        {t('connector.proposals.title')}
      </h2>
      {answered.map((p) => (
        <p key={p.id} role="status" className="rounded-tile bg-ground px-4 py-3 text-sm text-ink-2">
          <span className="font-semibold">{p.title}</span>: {outcomeLine(p)}.{' '}
          {p.status === 'applied' && t('connector.proposals.undoHint')}
        </p>
      ))}
      {open.map((p) => (
        <ProposalCard
          key={p.id}
          proposal={p}
          focused={p.id === chosen}
          onAnswered={(done) => setAnswered((list) => [done, ...list.filter((x) => x.id !== done.id)])}
        />
      ))}
    </section>
  )
}

interface CardProps {
  proposal: Proposal
  focused: boolean
  onAnswered: (done: Proposal) => void
}

function ProposalCard({ proposal, focused, onAnswered }: CardProps) {
  const client = useQueryClient()
  const ref = useRef<HTMLElement>(null)
  const [ticked, setTicked] = useState<ReadonlySet<number>>(() => new Set(initialTicks(proposal)))
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState<string | null>(null)

  useEffect(() => {
    if (focused) ref.current?.scrollIntoView({ block: 'start' })
  }, [focused])

  function toggle(id: number, on: boolean) {
    setTicked((current) => {
      const next = new Set(current)
      if (on) next.add(id)
      else next.delete(id)
      return next
    })
  }

  async function act(run: () => Promise<Proposal>) {
    setBusy(true)
    setFailure(null)
    try {
      const done = await run()
      onAnswered(done)
      await client.invalidateQueries()
    } catch (error) {
      setFailure(error instanceof Error ? error.message : String(error))
      await client.invalidateQueries({ queryKey: proposalsKey }) // what it would do may have changed
    } finally {
      setBusy(false)
    }
  }

  const count = ticked.size
  const whole = proposal.kind === 'statement' // stored whole: nothing to tick
  return (
    <article
      ref={ref}
      aria-labelledby={`proposal-${proposal.id}`}
      data-testid="proposal"
      className={cn(PANEL, 'flex scroll-mt-20 flex-col gap-3 px-5 py-4', focused && 'ring-2 ring-primary/40')}
    >
      <header className="flex flex-col gap-1">
        <h3 id={`proposal-${proposal.id}`} className="text-[15px] font-semibold text-foreground">
          {proposal.title}
        </h3>
        <p className="text-xs text-muted-foreground">
          {t('connector.proposals.from', { source: proposal.source, count: kindLine(proposal) })}
        </p>
        {proposal.explanation && (
          <>
            <p className="text-sm whitespace-pre-line text-ink-2">{proposal.explanation}</p>
            <p className="text-xs text-muted-foreground">{t('connector.proposals.dataNote', { source: proposal.source })}</p>
          </>
        )}
      </header>
      {whole ? (
        proposal.statement && <StatementView statement={proposal.statement} />
      ) : (
        <>
          <div className="flex gap-1 text-[13px]">
            <Button variant="ghost" size="sm" className="h-9 px-2" onClick={() => setTicked(new Set(selectableIds(proposal)))}>
              {t('connector.proposals.selectAll')}
            </Button>
            <Button variant="ghost" size="sm" className="h-9 px-2" onClick={() => setTicked(new Set())}>
              {t('connector.proposals.selectNone')}
            </Button>
          </div>
          <ul className="flex flex-col">
            {proposal.items.map((item) => (
              <ItemRow key={item.id} item={item} on={ticked.has(item.id)} onChange={(on) => toggle(item.id, on)} />
            ))}
            {proposal.rows.map((row) => (
              <ImportRowView key={row.id} row={row} on={ticked.has(row.id)} onChange={(on) => toggle(row.id, on)} />
            ))}
            {proposal.shared.map((item) => (
              <SharedItemRow key={item.id} item={item} on={ticked.has(item.id)} onChange={(on) => toggle(item.id, on)} />
            ))}
            {(proposal.records ?? []).map((item) => (
              <RecordItemRow key={item.id} item={item} on={ticked.has(item.id)} onChange={(on) => toggle(item.id, on)} />
            ))}
            {(proposal.vouchers ?? []).map((item) => (
              <VoucherItemRow
                key={item.id}
                item={item}
                source={proposal.source}
                on={ticked.has(item.id)}
                onChange={(on) => toggle(item.id, on)}
              />
            ))}
          </ul>
        </>
      )}
      {failure && (
        <p role="alert" className="rounded-tile bg-over-soft px-4 py-3 text-sm text-destructive">
          {failure}
        </p>
      )}
      <div className="flex flex-col gap-2 sm:flex-row">
        <Button
          className="h-11 px-5"
          disabled={busy || (!whole && count === 0)}
          onClick={() => void act(() => applyProposal(proposal.id, whole ? [] : [...ticked]))}
        >
          {whole
            ? t('connector.proposals.saveStatement')
            : count === 0
              ? t('connector.proposals.applyNone')
              : proposal.kind === 'category' || proposal.kind === 'record'
                ? t('connector.proposals.apply', { count })
                : proposal.kind === 'shared'
                  ? t('connector.proposals.applyShared', { count })
                  : proposal.kind === 'voucher'
                    ? t('vouchers.proposal.apply', { count })
                    : t('connector.proposals.importRows', { count })}
        </Button>
        <Button variant="ghost" className="h-11 px-4" disabled={busy} onClick={() => void act(() => dismissProposal(proposal.id))}>
          {t('connector.proposals.dismiss')}
        </Button>
      </div>
    </article>
  )
}
