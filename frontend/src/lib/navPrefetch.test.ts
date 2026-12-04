import { QueryClient } from '@tanstack/react-query'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { navPrefetches } from './navPrefetch'
import { accountsOptions } from './queries'

function keys(pathname: string, stored = false): string[] {
  return navPrefetches(pathname, stored).map((wanted) => wanted.queryKey.join('/'))
}

afterEach(() => vi.unstubAllGlobals())

describe('navPrefetches', () => {
  it('a month screen needs the accounts and, with every account chosen, the month list', () => {
    expect(keys('/transactions')).toEqual(['accounts', 'months/all'])
    expect(keys('/')).toEqual(['accounts', 'months/all'])
  })

  it('with remembered accounts the month list waits for them', () => {
    expect(keys('/transactions', true)).toEqual(['accounts'])
  })

  it('a list screen needs its list', () => {
    expect(keys('/shared')).toHaveLength(1)
    expect(keys('/tags')).toHaveLength(1)
    expect(keys('/accounts')).toHaveLength(3)
  })

  it('asks for nothing on a screen it does not know', () => {
    expect(keys('/log')).toEqual([])
    expect(keys('/transactions/abc')).toEqual([])
  })
})

describe('fetching ahead', () => {
  it('fetches what is missing and leaves alone what is already in memory', async () => {
    const fetched: string[] = []
    vi.stubGlobal('fetch', async (path: string) => {
      fetched.push(path)
      return new Response('[]', { status: 200 })
    })
    const client = new QueryClient()
    const [accounts] = navPrefetches('/accounts', false)
    await accounts.run(client)
    expect(fetched).toEqual(['/api/accounts'])
    expect(client.getQueryData(accountsOptions().queryKey)).toEqual([])
    await accounts.run(client)
    expect(fetched).toHaveLength(1)
  })

  it('does not ask again for what already failed: the screen does, and shows it', async () => {
    let calls = 0
    vi.stubGlobal('fetch', async () => {
      calls += 1
      return new Response('{"detail":"no"}', { status: 500 })
    })
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const [accounts] = navPrefetches('/accounts', false)
    await accounts.run(client)
    await accounts.run(client)
    expect(calls).toBe(1)
  })
})
