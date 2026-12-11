import { useEffect } from 'react'
import { useLocation, useNavigationType } from 'react-router'
import { DEFAULT_KEY } from './scrollMemory'

/** Brings the element with this id into view when a link's URL names it in its hash (the router
 * does not scroll to a hash on its own), once it is on screen, and on a fresh load of such an
 * address. Back and Forward are left to the scroll memory, which returns to where the page was. */
export function useScrollToHash(id: string): void {
  const { hash, key } = useLocation()
  const type = useNavigationType()
  useEffect(() => {
    if (hash !== `#${id}` || (type === 'POP' && key !== DEFAULT_KEY)) return
    document.getElementById(id)?.scrollIntoView({ block: 'start' })
    // Once per visit (its key): a later render of the same visit does not pull the page back.
  }, [hash, id, key, type])
}
