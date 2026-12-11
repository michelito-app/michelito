// A change nobody asked for (a background mark): its mutation carries this in `meta`, and the
// global «not saved» note leaves it out.
import type { Mutation } from '@tanstack/react-query'

export const SILENT = 'silent'

/** Whether the mutation is a background one whose failure is not the person's to handle. */
export function isSilent(mutation: Pick<Mutation, 'options'>): boolean {
  return mutation.options.meta?.[SILENT] === true
}
