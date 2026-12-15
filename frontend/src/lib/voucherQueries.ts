// Transfer vouchers against the server (`/api/vouchers`). Every write refreshes every query, like
// the cash-box writes: a voucher moves balances, lists, Review and shared groups at once.
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  type GroupHint,
  request,
  type VoucherAccount,
  type VoucherBody,
  type VoucherCurrency,
  type VoucherPatch,
  type VoucherSaved,
} from './api'
import { queryKeys } from './queries'

export const voucherKeys = {
  accounts: [...queryKeys.transactions, 'vouchers', 'accounts'] as const,
  groupHint: (contactId: number, mode: 'in' | 'out', currency: VoucherCurrency) =>
    [...queryKeys.transactions, 'vouchers', 'group-hint', contactId, mode, currency] as const,
}

const BASE = '/api/vouchers'

function voucherPath(fingerprint: string): string {
  return `${BASE}/${encodeURIComponent(fingerprint)}`
}

/** The savings and checking accounts a voucher can be recorded on, with their currencies. */
export function useVoucherAccounts() {
  return useQuery({
    queryKey: voucherKeys.accounts,
    queryFn: () => request<VoucherAccount[]>(`${BASE}/accounts`),
  })
}

/** The group a transfer with that person most likely settles (null: none). Asked only with a
 * person and a direction (not for an own transfer). */
export function useGroupHint(
  contactId: number | null,
  mode: 'in' | 'out' | 'own',
  currency: VoucherCurrency,
) {
  const direction = mode === 'own' ? 'out' : mode
  const params = new URLSearchParams({
    contact_id: String(contactId ?? 0),
    mode: direction,
    currency,
  })
  return useQuery({
    queryKey: voucherKeys.groupHint(contactId ?? 0, direction, currency),
    queryFn: () => request<GroupHint | null>(`${BASE}/group-hint?${params.toString()}`),
    enabled: contactId !== null && mode !== 'own',
  })
}

function useVoucherWrite<V>(write: (variables: V) => Promise<unknown>) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: write,
    onSuccess: () => client.invalidateQueries(),
  })
}

export function useCreateVoucher() {
  return useVoucherWrite((body: VoucherBody) =>
    request<VoucherSaved>(BASE, { method: 'POST', body: JSON.stringify(body) }),
  )
}

export function useUpdateVoucher() {
  return useVoucherWrite(({ fingerprint, patch }: { fingerprint: string; patch: VoucherPatch }) =>
    request<VoucherSaved>(voucherPath(fingerprint), { method: 'PUT', body: JSON.stringify(patch) }),
  )
}

export function useDeleteVoucher() {
  return useVoucherWrite((fingerprint: string) =>
    request<void>(voucherPath(fingerprint), { method: 'DELETE' }),
  )
}

export function useUnconfirmVoucher() {
  return useVoucherWrite((fingerprint: string) =>
    request<VoucherSaved>(`${voucherPath(fingerprint)}/unconfirm`, { method: 'POST' }),
  )
}
