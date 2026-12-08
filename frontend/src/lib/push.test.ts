import { afterEach, describe, expect, it, vi } from 'vitest'
import { isAppleMobile, keyBytes, madeWith, pushSupport, settleWithin, type Environment } from './push'

const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile/15E148 Safari/604.1'
const IPAD = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/18.0 Safari/605.1.15'
const ANDROID = 'Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 Chrome/131.0 Mobile Safari/537.36'

function env(overrides: Partial<Environment>): Environment {
  return { userAgent: ANDROID, maxTouchPoints: 5, standalone: false, hasPush: true, ...overrides }
}

describe('push support', () => {
  it('asks an iPhone or iPad in Safari to install the app first', () => {
    expect(pushSupport(env({ userAgent: IPHONE, hasPush: false }))).toBe('needsInstall')
    expect(pushSupport(env({ userAgent: IPAD, maxTouchPoints: 5, hasPush: false }))).toBe('needsInstall')
  })

  it('lets the installed iPhone app, Android and desktops subscribe', () => {
    expect(pushSupport(env({ userAgent: IPHONE, standalone: true }))).toBe('supported')
    expect(pushSupport(env({}))).toBe('supported')
  })

  it('a Mac with no touch screen is not an iPad, and a browser without push says so', () => {
    expect(isAppleMobile({ userAgent: IPAD, maxTouchPoints: 0 })).toBe(false)
    expect(pushSupport(env({ userAgent: IPAD, maxTouchPoints: 0, hasPush: false }))).toBe('unsupported')
  })
})

describe('keyBytes', () => {
  it('decodes the server key from base64url, padding or not', () => {
    expect([...keyBytes('AQID_-8')]).toEqual([1, 2, 3, 255, 239])
    expect(keyBytes('A'.repeat(87)).length).toBe(65)
  })
})

describe('madeWith', () => {
  it('tells a subscription made with another server key apart', () => {
    const key = 'AQID_-8'
    expect(madeWith({ options: { applicationServerKey: keyBytes(key).buffer, userVisibleOnly: true } }, key)).toBe(true)
    expect(madeWith({ options: { applicationServerKey: keyBytes('BAUG').buffer, userVisibleOnly: true } }, key)).toBe(false)
    expect(madeWith({ options: { applicationServerKey: null, userVisibleOnly: true } }, key)).toBe(true)
  })
})


describe('settleWithin', () => {
  afterEach(() => vi.useRealTimers())

  it('gives the fallback when the browser never answers', async () => {
    vi.useFakeTimers()
    const answer = settleWithin(new Promise<boolean>(() => {}), 3000, false)
    await vi.advanceTimersByTimeAsync(3000)
    await expect(answer).resolves.toBe(false)
  })

  it('gives the answer when it comes in time', async () => {
    await expect(settleWithin(Promise.resolve(true), 3000, false)).resolves.toBe(true)
  })
})
