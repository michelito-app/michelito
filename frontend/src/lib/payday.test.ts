import { describe, expect, it } from 'vitest'
import type { SalaryState } from './api'
import { paydayLine, salaryText } from './payday'
import type { Segment } from './summaryHeadline'
import type { Payday, Room } from './today'

const NBSP = ' '
const PREVIOUS = '2026-01'

function pay(over: Partial<Payday> = {}): Payday {
  return {
    next_day: '2026-02-25',
    days_until: 15,
    last_day: '2026-01-27',
    days: [25],
    amount_cents: 7_800_000,
    in_month: true,
    per_day_cents: 123_000,
    ...over,
  }
}

function room(over: Partial<Room> = {}): Room {
  return {
    basis: 'budget',
    reference_cents: 5_000_000,
    spent_cents: 3_155_000,
    left_cents: 1_845_000,
    days_left: 18,
    per_day_cents: 102_500,
    set_aside_cents: 0,
    ...over,
  }
}

function salary(over: Partial<SalaryState> = {}): SalaryState {
  return {
    fingerprint: 'fp',
    eligible: true,
    is_salary: true,
    counted: true,
    mark: null,
    days: [25],
    amount_cents: 7_800_000,
    ...over,
  }
}

const plain = (parts: Segment[] | null) => parts?.map((part) => part.text).join('').replaceAll(NBSP, ' ')
const bold = (parts: Segment[] | null) => parts?.filter((part) => part.strong).map((part) => part.text.replaceAll(NBSP, ' '))

describe('paydayLine', () => {
  it('says when the next pay comes, how far it is and what is left per day until then', () => {
    // Arrange: today the 10th, the pay on Wednesday the 25th, the last one on 27 January

    // Act
    const line = paydayLine(pay(), room(), '2026-02-10', PREVIOUS)

    // Assert
    expect(line?.title).toBe('Te pagan el miércoles 25') // spanish-ui
    expect(line?.side).toBe('en 15 días') // spanish-ui
    expect(plain(line!.detail)).toBe('RD$ 1,230 por día hasta el pago · quedan RD$ 18,450') // spanish-ui
    expect(bold(line!.detail)).toEqual(['RD$ 1,230', 'RD$ 18,450'])
    expect(line?.late).toBe(false)
  })

  it('fills the bar with the days gone from the last pay to the next', () => {
    // 14 of the 29 days from 27 January to 25 February
    expect(paydayLine(pay(), room(), '2026-02-10', PREVIOUS)?.progress).toBeCloseTo((14 / 29) * 100)
  })

  it('has no bar before any pay has arrived', () => {
    expect(paydayLine(pay({ last_day: null }), room(), '2026-02-10', PREVIOUS)?.progress).toBeNull()
  })

  it('says plainly that a late pay has not arrived, with no per-day figure', () => {
    // Arrange: the pay of the 15th, five days late
    const late = pay({ next_day: '2026-02-15', days_until: -5, per_day_cents: null })

    // Act
    const line = paydayLine(late, room(), '2026-02-20', PREVIOUS)

    // Assert
    expect(line?.title).toBe('Tu pago del 15 no ha llegado') // spanish-ui
    expect(line?.side).toBe('hace 5 días') // spanish-ui
    expect(line?.late).toBe(true)
    expect(line?.progress).toBe(100)
    expect(plain(line!.detail)).toBe('quedan RD$ 18,450') // spanish-ui
  })

  it('never shows a per-day figure for a late pay, even if one came', () => {
    const line = paydayLine(pay({ days_until: -1 }), room(), '2026-02-26', PREVIOUS)
    expect(plain(line!.detail)).toBe('quedan RD$ 18,450') // spanish-ui
  })

  it('reads «today» on the day itself, without a side note', () => {
    const line = paydayLine(pay({ next_day: '2026-02-10', days_until: 0, per_day_cents: null }), room(), '2026-02-10', PREVIOUS)
    expect(line?.title).toBe('Te pagan hoy')
    expect(line?.side).toBeNull()
    expect(plain(line!.detail)).toBe('quedan RD$ 18,450') // spanish-ui
  })

  it('says «tomorrow» the day before', () => {
    expect(paydayLine(pay({ next_day: '2026-02-11', days_until: 1 }), room(), '2026-02-10', PREVIOUS)?.side).toBe('mañana') // spanish-ui
  })

  it('says how far past the reference the month is when nothing is left, as the month-end line does', () => {
    const over = { left_cents: -30_000 }
    const budget = paydayLine(pay({ per_day_cents: null }), room(over), '2026-02-10', PREVIOUS)
    const lastMonth = paydayLine(pay({ per_day_cents: null }), room({ ...over, basis: 'last_month' }), '2026-02-10', PREVIOUS)
    expect(plain(budget!.detail)).toBe('RD$ 300 por encima del presupuesto') // spanish-ui
    expect(plain(lastMonth!.detail)).toBe('RD$ 300 por encima de enero') // spanish-ui
  })

  it('has no detail when there is nothing to measure the month against', () => {
    expect(paydayLine(pay(), null, '2026-02-10', PREVIOUS)?.detail).toBeNull()
  })

  it('leaves the month-end line alone when the pay falls next month, or none was detected', () => {
    expect(paydayLine(pay({ in_month: false, per_day_cents: null }), room(), '2026-02-27', PREVIOUS)).toBeNull()
    expect(paydayLine(null, room(), '2026-02-10', PREVIOUS)).toBeNull()
  })
})

describe('salaryText', () => {
  it('explains a detected pay with its day and usual amount', () => {
    expect(salaryText(salary()).replaceAll(NBSP, ' ')).toBe(
      'Michelito lo tomó como salario: llega cerca del 25 cada mes, por unos RD$ 78,000. Con esto calcula tu próximo pago.', // spanish-ui
    )
  })

  it('names both days of a pay twice a month, in order', () => {
    expect(salaryText(salary({ days: [30, 15] }))).toContain('llega cerca del 15 y del 30 cada mes') // spanish-ui
  })

  it('says it was turned on by hand when the person marked it', () => {
    expect(salaryText(salary({ mark: true }))).toMatch(/^Lo marcaste como salario: llega cerca del 25/) // spanish-ui
  })

  it('says it takes two deposits when one turned on alone does not make a pay day', () => {
    expect(salaryText(salary({ mark: true, counted: false, days: [], amount_cents: null }))).toBe(
      'Lo marcaste como salario. Hacen falta al menos dos depósitos así para saber tu día de pago.', // spanish-ui
    )
  })

  it('explains an irregular income, and one the person turned off', () => {
    expect(salaryText(salary({ is_salary: false, counted: false }))).toBe(
      'No llega en una fecha fija, así que no cuenta para tu día de pago. Actívalo si sí lo es.', // spanish-ui
    )
    expect(salaryText(salary({ is_salary: false, counted: false, mark: false }))).toMatch(/^Lo apagaste/)
  })
})
