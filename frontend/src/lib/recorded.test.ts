import { describe, expect, it } from 'vitest'
import { t } from '@/i18n'
import { recordedBy } from './recorded'

describe('recordedBy', () => {
  it('names the only AI that recorded', () => {
    expect(recordedBy([{ author: 'claude' }, { author: 'claude' }])).toBe('Claude')
    expect(recordedBy([{ author: 'gemini' }])).toBe('Gemini')
  })

  it('does not name one of several', () => {
    expect(recordedBy([{ author: 'claude' }, { author: 'gemini' }])).toBe(t('connector.recorded.several'))
  })
})
