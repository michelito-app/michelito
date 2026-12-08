import { describe, expect, it, vi } from 'vitest'
import { captureInstallPrompt, currentInstallPrompt, install } from './install'

function offer(outcome: 'accepted' | 'dismissed') {
  const event = new Event('beforeinstallprompt', { cancelable: true }) as Event & {
    prompt: () => Promise<void>
    userChoice: Promise<{ outcome: typeof outcome }>
  }
  event.prompt = vi.fn(() => Promise.resolve())
  event.userChoice = Promise.resolve({ outcome })
  return event
}

describe('install prompt', () => {
  it('keeps the browser offer for the button, uses it once and forgets it once installed', async () => {
    const target = new EventTarget()
    captureInstallPrompt(target as unknown as Window)
    expect(currentInstallPrompt()).toBeNull()

    const first = offer('accepted')
    target.dispatchEvent(first)
    expect(first.defaultPrevented).toBe(true) // no browser banner: the button offers it
    expect(currentInstallPrompt()).toBe(first)

    expect(await install()).toBe(true)
    expect(first.prompt).toHaveBeenCalledOnce()
    expect(currentInstallPrompt()).toBeNull()
    expect(await install()).toBe(false)

    target.dispatchEvent(offer('dismissed'))
    expect(currentInstallPrompt()).not.toBeNull()
    target.dispatchEvent(new Event('appinstalled'))
    expect(currentInstallPrompt()).toBeNull()
  })
})
