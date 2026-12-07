// The «Shared» card's link to Pending: only when it adds something the card does not show
// (critique F16: no sentence repeating the card's own figures).
import type { Pending } from './api'
import type { Total } from './sharedApi'

/** Whether Pending's RD$ figures (exchanges and converted US$ included) differ from the card's
 * own RD$ balances, so a link there tells something new. */
export function pendingAddsMore(totals: readonly Total[], pending: Pending | undefined): boolean {
  if (!pending || (pending.owed_to_me_dop_cents <= 0 && pending.i_owe_dop_cents <= 0)) return false
  const dop = totals.find((total) => total.currency === 'DOP')
  return (
    pending.owed_to_me_dop_cents !== (dop?.owed_to_me_cents ?? 0) ||
    pending.i_owe_dop_cents !== (dop?.i_owe_cents ?? 0)
  )
}
