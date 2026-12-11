// Feature discovery's state (`GET`/`PUT /api/discovery`): one query for the Summary's card and
// every section's intro, and the write that moves a card or intro forward.
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect } from 'react'
import { type Discovery, type DiscoveryId, type DiscoveryState, request } from './api'
import { isNetworkError, useOnline } from './connection'
import { withState } from './discovery'
import { SILENT } from './silentMutation'

export const discoveryKeys = { all: ['discovery'] as const }

/** The queue and the states; `enabled` false keeps it from loading (a screen that hides it). */
export function useDiscovery(enabled = true) {
  return useQuery({
    queryKey: discoveryKeys.all,
    queryFn: () => request<Discovery>('/api/discovery'),
    enabled,
  })
}

export interface DiscoveryInput {
  id: DiscoveryId
  state: DiscoveryState
}

/** The write behind every state change. */
function putState({ id, state }: DiscoveryInput) {
  return request<{ id: string; state: DiscoveryState }>(`/api/discovery/${encodeURIComponent(id)}`, {
    method: 'PUT',
    body: JSON.stringify({ state }),
  })
}

/** Moves a card or intro forward on the person's action (opened, dismissed). The cache takes the
 * new state at once (the card makes way for the next one, the intro folds into its «?»); the
 * queue is fetched again afterwards (an opened card leaves it, and after a failure the server's
 * state comes back: no snapshot rollback, which could undo a newer write made meanwhile). Its
 * failures show like any other change's (the card's line, the global note). */
export function useSetDiscovery() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: putState,
    onMutate: async ({ id, state }) => {
      await client.cancelQueries({ queryKey: discoveryKeys.all })
      client.setQueryData<Discovery>(discoveryKeys.all, (data) => data && withState(data, id, state))
    },
    onSettled: () => client.invalidateQueries({ queryKey: discoveryKeys.all }),
  })
}

// Ids whose «seen» went out (or is on its way) in this session. A server's refusal counts (it is
// not sent again on every remount); a send that never left (no signal) does not, so it goes out
// again once the signal is back.
const seenSent = new Set<DiscoveryId>()

/** Records a card or intro as seen the first time it shows (`isNew`), once per session. Nobody
 * asked for it, so it never says when it fails (the mutation is `silent`: no global note, no
 * «retry»), and it waits while there is no signal. */
export function useMarkSeen(id: DiscoveryId, isNew: boolean): void {
  const client = useQueryClient()
  const isOnline = useOnline()
  const { mutate } = useMutation({
    mutationFn: putState,
    meta: { [SILENT]: true },
    onSuccess: (_data, input) => {
      client.setQueryData<Discovery>(discoveryKeys.all, (data) => data && withState(data, input.id, input.state))
    },
    onError: (error, input) => {
      if (isNetworkError(error)) seenSent.delete(input.id)
    },
  })
  useEffect(() => {
    if (!isNew || !isOnline || seenSent.has(id)) return
    seenSent.add(id)
    mutate({ id, state: 'seen' })
  }, [id, isNew, isOnline, mutate])
}
