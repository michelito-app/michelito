import { describe, expect, it } from 'vitest'
import { t } from '@/i18n'
import type { Coverage } from '@/lib/api'
import { coverageLine } from './coverageLine'

function coverage(key: string, complete: boolean): Coverage {
  return { key, label: key, through: complete ? null : '2026-12-03', complete }
}

describe('coverage line', () => {
  it('says how many statements are still missing, in plain words', () => {
    expect(coverageLine([coverage('a', true), coverage('b', false)])).toBe(
      t('summary.coverage.missing', { count: 1 }),
    )
    expect(coverageLine([coverage('a', false), coverage('b', false)])).toBe(
      t('summary.coverage.missing', { count: 2 }),
    )
  })

  it('says the statements are up to date when every account has its own', () => {
    expect(coverageLine([coverage('a', true), coverage('b', true)])).toBe(
      t('summary.coverage.upToDate'),
    )
  })

  it('has nothing to say without accounts', () => {
    expect(coverageLine([])).toBeNull()
  })
})
