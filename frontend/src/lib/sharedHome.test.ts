import { describe, expect, it } from 'vitest'
import { t } from '@/i18n'
import type { GroupRow, Person } from './sharedApi'
import { ageText, daysSince, debtOf, headlineText, oldestText, personCaption } from './sharedHome'

const TODAY = '2026-02-20'

function group(id: number, name: string, lastDay: string | null): GroupRow {
  return {
    id,
    name,
    archived: false,
    balance: [],
    owed_to_me: [],
    i_owe: [],
    people: [],
    last_day: lastDay,
    unattributed: 0,
    total: null,
  }
}

function person(
  id: number,
  name: string,
  parts: { group: GroupRow; cents: number }[],
  since: string | null = null,
): Person {
  const balance = parts.reduce((sum, part) => sum + part.cents, 0)
  return {
    id,
    name,
    aliases: [],
    balance: [{ currency: 'DOP', cents: balance }],
    group_count: parts.length,
    groups: parts.map((part) => ({
      group_id: part.group.id,
      group_name: part.group.name,
      archived: false,
      balance: [{ currency: 'DOP', cents: part.cents }],
      written_off: false,
      leftover: [],
    })),
    total: null,
    debt_since: since,
    debt_group_id: since === null ? null : (parts[0]?.group.id ?? null),
    debt_group: since === null ? null : (parts[0]?.group.name ?? null),
  }
}

const BEACH = group(1, 'Viaje a la playa', '2026-02-18') // spanish-data
const DINNER = group(2, 'Cena del viernes', '2026-02-19') // spanish-data

describe('headlineText', () => {
  it('names both sides, RD$ first and other currencies joined with +', () => {
    expect(
      headlineText([
        { currency: 'USD', owed_to_me_cents: 1_000, i_owe_cents: 0 },
        { currency: 'DOP', owed_to_me_cents: 400_000, i_owe_cents: 120_000 },
      ]),
    ).toBe(t('shared.headline.both', { owed: 'RD$ 4,000 + US$ 10.00', owe: 'RD$ 1,200' }))
  })

  it('says so when only one side is open', () => {
    expect(headlineText([{ currency: 'DOP', owed_to_me_cents: 50_000, i_owe_cents: 0 }])).toBe(
      t('shared.headline.owedOnly', { owed: 'RD$ 500' }),
    )
    expect(headlineText([{ currency: 'DOP', owed_to_me_cents: 0, i_owe_cents: 50_000 }])).toBe(
      t('shared.headline.oweOnly', { owe: 'RD$ 500' }),
    )
  })

  it('reads as settled when nothing is open', () => {
    expect(headlineText([])).toBe(t('shared.headline.none'))
    expect(headlineText([{ currency: 'DOP', owed_to_me_cents: 0, i_owe_cents: 0 }])).toBe(
      t('shared.headline.none'),
    )
  })
})

describe('ages', () => {
  it('counts whole days and never goes negative', () => {
    expect(daysSince('2026-02-08', TODAY)).toBe(12)
    expect(daysSince('2026-02-25', TODAY)).toBe(0)
  })

  it('reads today, days, then months', () => {
    expect(ageText(0)).toBe(t('shared.age.today'))
    expect(ageText(12)).toBe(t('shared.age.days', { count: 12 }))
    expect(ageText(95)).toBe(t('shared.age.months', { count: 3 }))
  })
})

describe('a person', () => {
  it('in one group: the group and how old the oldest unsettled part is (not the last activity)', () => {
    const luis = person(1, 'Luis', [{ group: BEACH, cents: 220_000 }], '2026-02-08')
    const debt = debtOf(luis)
    expect(debt).toEqual({ tone: 'owed', groups: ['Viaje a la playa'], since: '2026-02-08' }) // spanish-data
    expect(personCaption(luis, debt, TODAY)).toBe(
      `Viaje a la playa · ${t('shared.age.days', { count: 12 })}`, // spanish-data
    )
  })

  it('in several groups: "in 2 groups" and the age the API gives', () => {
    const rosa = person(
      2,
      'Rosa',
      [
        { group: BEACH, cents: 10_000 },
        { group: DINNER, cents: 20_000 },
      ],
      '2026-02-08',
    )
    const debt = debtOf(rosa)
    expect(debt.since).toBe('2026-02-08')
    expect(personCaption(rosa, debt, TODAY)).toBe(
      `${t('shared.people.inGroups', { count: 2 })} · ${t('shared.age.days', { count: 12 })}`,
    )
  })

  it('settled: only where they are', () => {
    const marta = person(3, 'Marta', [{ group: DINNER, cents: 0 }], '2026-01-01')
    const debt = debtOf(marta)
    expect(debt).toEqual({ tone: 'settled', groups: [], since: null })
    expect(personCaption(marta, debt, TODAY)).toBe(t('shared.people.inGroups', { count: 1 }))
  })
})

describe('oldestText', () => {
  it('names whoever has had an open balance the longest, in their direction', () => {
    const people = [
      person(1, 'Rosa', [{ group: DINNER, cents: 180_000 }], '2026-02-17'),
      person(2, 'Carmen', [{ group: BEACH, cents: -120_000 }], '2026-02-08'),
    ]
    expect(oldestText(people, TODAY)).toBe(
      t('shared.headline.oldestOwe', { name: 'Carmen', age: t('shared.age.days', { count: 12 }) }),
    )
    expect(oldestText(people.slice(0, 1), TODAY)).toBe(
      t('shared.headline.oldestOwed', { name: 'Rosa', age: t('shared.age.days', { count: 3 }) }),
    )
  })

  it('says nothing when everyone is settled or it started today', () => {
    expect(oldestText([person(1, 'Marta', [{ group: DINNER, cents: 0 }])], TODAY)).toBeNull()
    expect(oldestText([person(1, 'Luis', [{ group: DINNER, cents: 5 }], '2026-02-17')], '2026-02-17')).toBeNull()
  })
})
