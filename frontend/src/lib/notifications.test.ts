import { describe, expect, it } from 'vitest'
import {
  KINDS,
  kindHint,
  kindTitle,
  noticeConfirm,
  noticeDone,
  noticeQuestion,
  noticeToken,
  ordered,
} from '@/lib/notifications'

const TOKEN = 'v1.eyJhIjo3LCJlIjoxfQ.abcdefghijklmnopqrstuvwxyz_-0123'

describe('notification email links', () => {
  it('reads the token only from a well-formed fragment', () => {
    expect(noticeToken(`#notice=${TOKEN}`)).toBe(TOKEN)
    expect(noticeToken('#notice=short')).toBeNull()
    expect(noticeToken(`#link=${TOKEN}`)).toBeNull()
    expect(noticeToken(`#notice=${TOKEN}&x=<script>`)).toBeNull()
    expect(noticeToken(`#notice=${'a'.repeat(401)}`)).toBeNull()
  })

  it('asks before marking a card as paid', () => {
    const action = { purpose: 'paid', kind: 'card_due' } as const
    expect(noticeQuestion(action)).toContain('¿Ya pagaste') // spanish-ui
    expect(noticeConfirm(action)).toBe('Sí, ya pagué') // spanish-ui
    expect(noticeDone(action)).toContain('próximo corte') // spanish-ui
  })

  it('names the kind it stops, or all of them', () => {
    expect(noticeQuestion({ purpose: 'off', kind: 'review' })).toBe(
      '¿Dejar de recibir avisos de «Cosas por revisar»?', // spanish-ui
    )
    expect(noticeQuestion({ purpose: 'off', kind: 'all' })).toContain('todos los avisos') // spanish-ui
    expect(noticeDone({ purpose: 'off', kind: 'all' })).toContain('ya no recibirás') // spanish-ui
    expect(noticeDone({ purpose: 'off', kind: 'upcoming' })).toContain('Próximos pagos') // spanish-ui
  })
})

describe('notification preferences', () => {
  it('shows every kind in a fixed order, off when the server did not send it', () => {
    const found = ordered([
      { kind: 'review', enabled: true },
      { kind: 'card_due', enabled: true },
    ])
    expect(found.map((p) => p.kind)).toEqual([...KINDS])
    expect(found.map((p) => p.enabled)).toEqual([true, false, true, false])
  })

  it('has a title and a hint for every kind', () => {
    for (const kind of KINDS) {
      expect(kindTitle(kind)).not.toBe('')
      expect(kindHint(kind)).not.toBe('')
    }
    expect(kindTitle('card_due')).toBe('Pago de tarjeta') // spanish-ui
  })
})
