// When a Summary card that draws on several sources may show: only once every source has
// answered, so the page does not show a card with part of its content and then grow (or a card
// appear late and push the others down).

/** What a card needs to know of each query it reads. */
export interface SourceState {
  isPending: boolean
  isError: boolean
}

/** True (the card), false (its invitation) or undefined (hold its place until every source answered). */
export type Applies = boolean | undefined

function settled(...sources: readonly SourceState[]): boolean {
  return sources.every((source) => !source.isPending)
}

export interface UpcomingSources {
  recurring: SourceState
  cash: SourceState
  recurringCount: number
  scheduleCount: number
}

/** «Upcoming»: the recurring charges and the scheduled cash. A recurring failure shows the card
 * (it says why); a cash failure counts as no schedules. */
export function upcomingApplies({ recurring, cash, recurringCount, scheduleCount }: UpcomingSources): Applies {
  if (!settled(recurring, cash)) return undefined
  return recurring.isError || recurringCount > 0 || scheduleCount > 0
}

export interface SharedSources {
  shared: SourceState
  /** The pending totals the card shows under the balances. */
  pending: SourceState
  /** Whether there are groups or people to share with. */
  hasShared: boolean
}

/** «Shared»: the groups and the pending totals. A failure of the groups shows the card (it says why). */
export function sharedApplies({ shared, pending, hasShared }: SharedSources): Applies {
  if (!settled(shared, pending)) return undefined
  return shared.isError || hasShared
}
