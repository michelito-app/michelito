import { afterEach, describe, expect, it, vi } from 'vitest'
import { ApiError, request } from './api'
import { NetworkError, browserOnline, isNetworkError } from './connection'

afterEach(() => vi.unstubAllGlobals())

describe('isNetworkError', () => {
  it('tells a request that never got an answer from one the server refused', () => {
    expect(isNetworkError(new NetworkError('no signal'))).toBe(true)
    expect(isNetworkError(new ApiError(500, 'broken'))).toBe(false)
    expect(isNetworkError(new TypeError('Failed to fetch'))).toBe(false)
  })
})

describe('browserOnline', () => {
  it('follows the browser, and assumes a connection where it says nothing', () => {
    vi.stubGlobal('navigator', { onLine: false })
    expect(browserOnline()).toBe(false)
    vi.stubGlobal('navigator', {})
    expect(browserOnline()).toBe(true)
  })
})

describe('request without a connection', () => {
  it('fails with a NetworkError that keeps the browser’s error as its cause', async () => {
    const cause = new TypeError('Failed to fetch')
    vi.stubGlobal('fetch', () => Promise.reject(cause))
    const failure = await request('/api/months').catch((error: unknown) => error)
    expect(isNetworkError(failure)).toBe(true)
    expect((failure as NetworkError).cause).toBe(cause)
    expect((failure as NetworkError).message).not.toMatch(/fetch/i)
  })

  it('lets a cancelled request through as it is', async () => {
    const aborted = new DOMException('cancelled', 'AbortError')
    vi.stubGlobal('fetch', () => Promise.reject(aborted))
    await expect(request('/api/months')).rejects.toBe(aborted)
  })
})
