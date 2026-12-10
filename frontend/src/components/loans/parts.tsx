import type { ReactNode } from 'react'

/** The title of a part of the loan card. */
export function SectionTitle({ children }: { children: ReactNode }) {
  return <h3 className="text-[13px] font-bold text-ink-soft">{children}</h3>
}
