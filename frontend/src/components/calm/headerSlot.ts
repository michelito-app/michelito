import { createContext } from 'react'

/** The element at the right of the shell's header row where a screen puts its controls (the
 * month chip, the add button, Reports' account filter). Null until the shell has mounted it. */
export const HeaderSlotContext = createContext<HTMLElement | null>(null)
