// «Es mi salario» (`GET`/`PUT /api/transactions/{fp}/salary`). The key lives under
// `transactions`: whatever refreshes the transactions refreshes the switch too.
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { request, type SalaryState } from './api'
import { logKeys } from './logQueries'

export const salaryKeys = {
  all: ['transactions', 'salary'] as const,
  one: (fingerprint: string) => ['transactions', 'salary', fingerprint] as const,
}

function salaryPath(fingerprint: string): string {
  return `/api/transactions/${encodeURIComponent(fingerprint)}/salary`
}

/** The switch's state; `enabled` false for a movement that cannot be the salary (an expense). */
export function useSalary(fingerprint: string, enabled = true) {
  return useQuery({
    queryKey: salaryKeys.one(fingerprint),
    queryFn: () => request<SalaryState>(salaryPath(fingerprint)),
    enabled,
  })
}

export interface SalaryInput {
  fingerprint: string
  /** null: back to what Michelito detects. */
  isSalary: boolean | null
}

/** Turns the switch; the Summary's pay and every deposit's switch may change with it (one
 * switch can make or break the pay of the others), and the change lands in the log. */
export function useSetSalary() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: ({ fingerprint, isSalary }: SalaryInput) =>
      request<SalaryState>(salaryPath(fingerprint), {
        method: 'PUT',
        body: JSON.stringify({ is_salary: isSalary }),
      }),
    onSuccess: (state) => client.setQueryData(salaryKeys.one(state.fingerprint), state),
    onSettled: () =>
      Promise.all([
        client.invalidateQueries({ queryKey: ['summary', 'today'] }),
        client.invalidateQueries({ queryKey: salaryKeys.all }),
        client.invalidateQueries({ queryKey: logKeys.all }),
        client.invalidateQueries({ queryKey: ['transactions', 'history'] }),
      ]),
  })
}
