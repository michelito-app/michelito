import { type ReactNode, useContext } from 'react'
import { createPortal } from 'react-dom'
import { HeaderSlotContext } from './headerSlot'

/** Puts a screen's controls in the shell's header row, at the right of the logo. Outside the
 * shell (a test rendering the page alone) they render in place. */
export function HeaderControls({ children }: { children: ReactNode }) {
  const slot = useContext(HeaderSlotContext)
  if (slot === null) return <div className="flex items-center justify-end gap-2">{children}</div>
  return createPortal(children, slot)
}
