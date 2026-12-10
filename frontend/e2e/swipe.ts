import type { Locator } from '@playwright/test'

/** A finger from `fromX` to `toX` across `where`, moving on the way. WebKit has no `Touch`
 * constructor, so the events are plain events carrying the touch points the month swipe reads
 * (`touches`, `changedTouches`): the same gesture on Chromium and on WebKit. */
export async function swipe(where: Locator, fromX: number, toX: number): Promise<void> {
  const box = (await where.boundingBox())!
  const y = box.y + Math.min(box.height / 2, 40)
  await where.evaluate(
    (el, { fromX, toX, y }) => {
      const point = (x: number) => ({ identifier: 1, target: el, clientX: x, clientY: y })
      const send = (type: string, x: number, down: boolean) => {
        const event = new Event(type, { bubbles: true })
        Object.defineProperty(event, 'touches', { value: down ? [point(x)] : [] })
        Object.defineProperty(event, 'changedTouches', { value: [point(x)] })
        el.dispatchEvent(event)
      }
      send('touchstart', fromX, true)
      send('touchmove', (fromX + toX) / 2, true)
      send('touchmove', toX, true)
      send('touchend', toX, false)
    },
    { fromX, toX, y },
  )
}
