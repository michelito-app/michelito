import { describe, expect, test } from 'vitest'
import { ApiError } from './api'
import { MAX_RETRIES, RETURN_STALE_MS, isStaleOnReturn, shouldRetry } from './queryPolicy'

describe('shouldRetry', () => {
  test('retries a request that never reached the server', () => {
    expect(shouldRetry(0, new TypeError('Failed to fetch'))).toBe(true)
  })

  test('retries while the server is restarting behind the proxy', () => {
    for (const status of [502, 503, 504]) {
      expect(shouldRetry(0, new ApiError(status, 'unavailable'))).toBe(true)
    }
  })

  test('does not retry an answer the server gave on purpose', () => {
    for (const status of [400, 401, 403, 404, 409, 422, 500]) {
      expect(shouldRetry(0, new ApiError(status, 'no'))).toBe(false)
    }
  })

  test('does not insist while the phone says it has no signal', () => {
    expect(shouldRetry(0, new TypeError('Failed to fetch'), false)).toBe(false)
  })

  test('gives up after the allowed retries', () => {
    const lost = new TypeError('Failed to fetch')
    expect(shouldRetry(MAX_RETRIES - 1, lost)).toBe(true)
    expect(shouldRetry(MAX_RETRIES, lost)).toBe(false)
  })
})

describe('isStaleOnReturn', () => {
  const NOW = 1_800_000_000_000

  test('data just loaded is not asked for again', () => {
    expect(isStaleOnReturn(NOW - 1_000, NOW)).toBe(false)
    expect(isStaleOnReturn(NOW - RETURN_STALE_MS + 1, NOW)).toBe(false)
  })

  test('data older than the limit is asked for again', () => {
    expect(isStaleOnReturn(NOW - RETURN_STALE_MS, NOW)).toBe(true)
  })

  test('a query that never loaded is asked for again', () => {
    expect(isStaleOnReturn(0, NOW)).toBe(true)
  })
})
