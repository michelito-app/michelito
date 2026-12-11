import { describe, expect, it } from 'vitest'
import { t } from '@/i18n'
import { FLOW_HEX, TONE_HEX } from './colors'
import { monthName } from './months'
import {
  BUILTIN,
  builtinName,
  canonicalCategory,
  CATEGORY_PALETTE,
  categoryBars,
  categoryColor,
  categoryGroups,
  choosable,
  colorFor,
  conflictText,
  countText,
  customColors,
  isLinkOnly,
  isNewCategoryOption,
  NEW_CATEGORY,
  NEW_CATEGORY_ACTION,
  NO_COLOR,
  parseKeywords,
  previewText,
  referenceLabel,
  THIRD_PARTY,
} from './categories'

describe('categoryColor', () => {
  it('gives the design colours by spending rank and repeats when they run out', () => {
    expect(categoryColor(0)).toBe(CATEGORY_PALETTE[0])
    expect(categoryColor(10)).toBe(CATEGORY_PALETTE[0])
  })
})

describe('colorFor', () => {
  const colors = { Groceries: CATEGORY_PALETTE[0], Restaurants: CATEGORY_PALETTE[1] }

  it('keeps the same colour whatever the rank in the month (F11)', () => {
    const january = ['Groceries', 'Restaurants']
    const february = ['Restaurants', 'Travel', 'Groceries']
    expect(colorFor(january, 'Restaurants', colors)).toBe(colorFor(february, 'Restaurants', colors))
    expect(colorFor(january, 'Groceries', colors)).toBe(CATEGORY_PALETTE[0])
  })

  it('is grey while the categories load: never a guessed colour that changes once they arrive', () => {
    expect(colorFor(['Groceries'], 'Groceries')).toBe(NO_COLOR)
    expect(colorFor(['Groceries'], 'Groceries', {})).toBe(NO_COLOR)
  })

  it('is grey for a name that is not a coloured category', () => {
    expect(colorFor(['Salary'], 'Salary', colors)).toBe(NO_COLOR)
  })
})

describe('customColors', () => {
  // `auto_color`: what the server handed out on the first use (null: unused so far).
  const list = [
    { name: 'Restaurants', color: null, auto_color: CATEGORY_PALETTE[1] },
    { name: 'Groceries', color: null, auto_color: CATEGORY_PALETTE[0] },
    { name: 'Salary', color: null, auto_color: null },
    { name: 'Travel', color: '#C2702E', auto_color: CATEGORY_PALETTE[2] },
    { name: 'Health', color: null, auto_color: CATEGORY_PALETTE[3] },
    { name: 'Pets', color: null, auto_color: null },
  ] as const

  it("uses the server's automatic colour", () => {
    const colors = customColors(list)
    expect(colors.Groceries).toBe(CATEGORY_PALETTE[0])
    expect(colors.Restaurants).toBe(CATEGORY_PALETTE[1])
    expect(colors.Health).toBe(CATEGORY_PALETTE[3])
  })

  it('lets the picked colour win', () => {
    expect(customColors(list).Travel).toBe('#C2702E')
  })

  it('gives none to a category with neither (unused so far, income, transfers)', () => {
    const colors = customColors(list)
    expect(colors).not.toHaveProperty('Salary')
    expect(colors).not.toHaveProperty('Pets')
    expect(colorFor(['Pets'], 'Pets', colors)).toBe(NO_COLOR)
  })

  it('the colour shown before and after the categories load is the same or grey, never another hue', () => {
    const loaded = customColors(list)
    for (const name of ['Groceries', 'Restaurants', 'Health']) {
      expect([NO_COLOR, loaded[name]]).toContain(colorFor([name], name))
      expect(colorFor([name], name, loaded)).toBe(loaded[name])
    }
  })

  it('colorFor uses that colour on every screen, before the ranking', () => {
    const colors = customColors(list)
    expect(colorFor(['Health', 'Groceries'], 'Groceries', colors)).toBe(CATEGORY_PALETTE[0])
    expect(colorFor(['Groceries', 'Health'], 'Groceries', colors)).toBe(CATEGORY_PALETTE[0])
  })
})

describe('categoryGroups', () => {
  const all = [
    { name: 'Groceries', kind: 'expense' },
    { name: 'Salary', kind: 'income' },
    { name: 'Restaurants', kind: 'expense' },
    { name: 'Between my accounts', kind: 'transfer' },
  ] as const
  const EXPENSES = t('categories.group.expense')
  const INCOME = t('categories.group.income')
  const TRANSFERS = t('categories.group.transfer')

  it('groups by kind in the order expenses, income, transfers', () => {
    expect([EXPENSES, INCOME, TRANSFERS]).toEqual(['Gastos', 'Ingresos', 'Transferencias']) // spanish-ui
    expect(categoryGroups(all)).toEqual([
      { label: EXPENSES, names: ['Groceries', 'Restaurants'] },
      { label: INCOME, names: ['Salary'] },
      { label: TRANSFERS, names: ['Between my accounts'] },
    ])
  })

  it('leaves out empty groups', () => {
    expect(categoryGroups(all.slice(0, 1))).toEqual([{ label: EXPENSES, names: ['Groceries'] }])
  })
})

describe('THIRD_PARTY', () => {
  it("is the server category's name and falls in the transfers group", () => {
    expect(THIRD_PARTY).toBe('Transferencias a terceros') // spanish-data: the server's seed name
    const groups = categoryGroups([
      { name: 'Loans', kind: 'expense' },
      { name: THIRD_PARTY, kind: 'transfer' },
    ])
    expect(groups).toEqual([
      { label: t('categories.group.expense'), names: ['Loans'] },
      { label: t('categories.group.transfer'), names: [THIRD_PARTY] },
    ])
  })
})

describe('canonicalCategory', () => {
  it('gives the current name of a renamed category, like `categories.canonical`', () => {
    expect(canonicalCategory('Efectivo y transferencias')).toBe('Efectivo') // spanish-data
    expect(canonicalCategory('Health')).toBe('Health')
  })
})

describe('editable categories', () => {
  it('categoryGroups leaves out hidden ones, except the one asked to keep', () => {
    const list = [
      { name: 'Groceries', kind: 'expense', hidden: false },
      { name: 'Old', kind: 'expense', hidden: true },
    ] as const
    const expenses = t('categories.group.expense')
    expect(categoryGroups(list)).toEqual([{ label: expenses, names: ['Groceries'] }])
    expect(categoryGroups(list, 'Old')).toEqual([{ label: expenses, names: ['Groceries', 'Old'] }])
  })

  it("builtinName gives today's name by the stable identity", () => {
    const list = [{ name: 'Remittances', builtin_key: 'THIRD_PARTY' }]
    expect(builtinName(list, BUILTIN.thirdParty, THIRD_PARTY)).toBe('Remittances')
    expect(builtinName([], BUILTIN.thirdParty, THIRD_PARTY)).toBe(THIRD_PARTY)
  })

  it('colorFor uses the picked colour before the automatic one', () => {
    const custom = customColors([
      { name: 'Travel', color: '#C2702E', auto_color: CATEGORY_PALETTE[0] },
      { name: 'Health', color: null, auto_color: null },
    ])
    expect(custom).toEqual({ Travel: '#C2702E' })
    expect(colorFor(['Health'], 'Travel', custom)).toBe('#C2702E')
    // Without an automatic colour from the server: grey, not a guess.
    expect(colorFor(['Health'], 'Health', custom)).toBe(NO_COLOR)
  })

  it('the "new category" option cannot be the name of a category', () => {
    // The server strips spaces at the ends and collapses the inner ones: this value never comes
    // out of it.
    expect(NEW_CATEGORY).not.toBe(NEW_CATEGORY.trim().split(/\s+/).join(' '))
    expect(isNewCategoryOption({ dataset: { action: NEW_CATEGORY_ACTION } })).toBe(true)
    expect(isNewCategoryOption({ dataset: {} })).toBe(false)
    expect(isNewCategoryOption(undefined)).toBe(false)
  })

  it('parseKeywords splits on commas or lines and drops empty ones', () => {
    expect(parseKeywords(' garage, ,LAVADO DE AUTO\nGOMERA ')).toEqual([
      'garage',
      'LAVADO DE AUTO',
      'GOMERA',
    ])
  })

  it("texts of the preview and of the year's count", () => {
    expect(previewText(3, 'RD$ 1,250', null)).toBe(
      t('categories.preview.moves', { count: 3, money: 'RD$ 1,250' }),
    )
    expect(previewText(3, 'RD$ 1,250', null)).toBe('Esto moverá 3 transacciones (RD$ 1,250)') // spanish-ui
    expect(previewText(1, 'RD$ 0', 'US$ 25.00')).toBe(
      'Esto moverá 1 transacción (RD$ 0 y US$ 25.00 sin tasa)', // spanish-ui
    )
    expect(previewText(0, 'RD$ 0', null)).toBe(t('categories.preview.none'))
    expect(conflictText(0)).toBeNull()
    expect(conflictText(2)).toBe(t('categories.conflicts', { count: 2 }))
    expect(conflictText(2)).toMatch(/^2 transacciones coinciden también/) // spanish-ui
    expect(countText(1)).toBe('1 transacción este año') // spanish-ui
    expect(countText(12)).toBe(t('categories.countYear', { count: 12 }))
    expect(countText(0)).toBe('Sin transacciones este año') // spanish-ui
  })
})

describe('category palette', () => {
  // No category may be confused with the flow colours or with the former blue.
  const RESERVED = [
    ...Object.values(FLOW_HEX).flatMap((c) => [c.strong, c.light]),
    ...Object.values(TONE_HEX),
    '#5B7DB8', // the former income blue
    '#2F5FA8', // the former "less spending" blue
  ]

  function distance(a: string, b: string): number {
    const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16))
    const [x, y] = [rgb(a), rgb(b)]
    return Math.hypot(...x.map((value, i) => value - y[i]))
  }

  it('avoids the income green, the expense slate, the third-party grey, the up red and the former blues', () => {
    for (const color of CATEGORY_PALETTE) {
      for (const reserved of RESERVED) {
        expect(distance(color.toUpperCase(), reserved.toUpperCase())).toBeGreaterThan(48)
      }
    }
  })

  // CIELAB distance (CIE76). 18 is the closest pair that still reads apart at swatch size (the
  // pink and the plum); the former teal pair (#0596A8 / #2E9E9E) was 11.
  const MIN_DELTA_E = 18

  function lab(hex: string): number[] {
    const linear = [1, 3, 5].map((i) => {
      const c = parseInt(hex.slice(i, i + 2), 16) / 255
      return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
    })
    const [r, g, b] = linear
    const xyz = [
      (0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.95047,
      0.2126 * r + 0.7152 * g + 0.0722 * b,
      (0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.08883,
    ].map((v) => (v > 0.008856 ? Math.cbrt(v) : 7.787 * v + 16 / 116))
    const [x, y, z] = xyz
    return [116 * y - 16, 500 * (x - y), 200 * (y - z)]
  }

  it('has no near-duplicates: every pair is at least MIN_DELTA_E apart', () => {
    for (const [i, a] of CATEGORY_PALETTE.entries()) {
      for (const b of CATEGORY_PALETTE.slice(i + 1)) {
        const [p, q] = [lab(a), lab(b)]
        expect(Math.hypot(...p.map((v, k) => v - q[k])), `${a} / ${b}`).toBeGreaterThanOrEqual(MIN_DELTA_E)
      }
    }
  })

  it('no longer has the sky and the teal that read as the blue and the cyan', () => {
    expect(CATEGORY_PALETTE).not.toContain('#3A8DDE')
    expect(CATEGORY_PALETTE).not.toContain('#2E9E9E')
  })

  it('has distinct colours', () => {
    expect(new Set(CATEGORY_PALETTE.map((c) => c.toUpperCase())).size).toBe(CATEGORY_PALETTE.length)
  })
})

describe('categories set only by their link', () => {
  it('are not picked by hand; investment returns are', () => {
    const items = [
      { name: 'Cash box', builtin_key: 'CASH_BOX' },
      { name: 'Investments', builtin_key: 'INVESTMENT' },
      { name: 'Capital returned', builtin_key: 'INVESTMENT_CAPITAL' },
      { name: 'Returns', builtin_key: 'INVESTMENT_RETURN' },
      { name: 'Mine', builtin_key: null },
    ]
    expect(choosable(items).map((c) => c.name)).toEqual(['Returns', 'Mine'])
    expect(isLinkOnly({ builtin_key: 'CASH_BOX' })).toBe(true)
    expect(isLinkOnly({ builtin_key: null })).toBe(false)
  })
})

describe('categoryBars', () => {
  function line(category: string, amount: number, habitual: number | null = null, same = false) {
    return {
      category,
      amount_cents: amount,
      habitual_cents: habitual,
      diff_cents: habitual === null ? null : amount - habitual,
      same,
      share: 0,
      one_offs_cents: 0,
      purchases: 1,
      habitual_purchases: null,
    }
  }
  const pace = (finished: boolean) => ({
    finished,
    categories: [
      { category: 'Groceries', current_cents: 900_000, previous_same_day_cents: 600_000, usual_same_day_cents: null },
      { category: 'Health', current_cents: 100_000, previous_same_day_cents: 400_000, usual_same_day_cents: null },
    ],
  })

  it('keeps the top five by spending, largest first, without the empty ones', () => {
    const lines = [
      line('A', 100),
      line('B', 600),
      line('C', 0),
      line('D', 300),
      line('E', 500),
      line('F', 400),
      line('G', 200),
    ]
    const { bars } = categoryBars(lines, undefined)
    expect(bars.map((bar) => bar.category)).toEqual(['B', 'E', 'F', 'D', 'G'])
  })

  it('compares a closed month with the habitual of each category, as the server judged it', () => {
    const { basis, bars } = categoryBars(
      [line('Groceries', 1_200_000, 1_000_000), line('Health', 300_000, 290_000, true)],
      pace(true),
    )
    expect(basis).toBe('habitual')
    expect(bars[0]).toMatchObject({ usual: 1_000_000, delta: { direction: 'up', cents: 200_000, percent: 20 } })
    expect(bars[1].delta?.direction).toBe('same')
  })

  it('without a habitual, compares with last month to the same day, like the movers', () => {
    const { basis, bars } = categoryBars(
      [line('Groceries', 950_000), line('Health', 100_000), line('Travel', 50_000)],
      pace(false),
    )
    expect(basis).toBe('toDate')
    expect(bars[0]).toMatchObject({ usual: 600_000, delta: { direction: 'up', cents: 300_000 } })
    expect(bars[1]).toMatchObject({ usual: 400_000, delta: { direction: 'down', cents: -300_000 } })
    // Only one-offs this month and nothing last month: no regular change.
    expect(bars[2]).toMatchObject({ usual: 0, delta: { direction: 'same' } })
  })

  it('a finished month without a habitual compares with the whole of last month', () => {
    expect(categoryBars([line('Groceries', 950_000)], pace(true)).basis).toBe('lastMonth')
  })

  it('without anything to compare with, shows only the spending', () => {
    const { basis, bars } = categoryBars([line('Groceries', 950_000)], undefined)
    expect(basis).toBeNull()
    expect(bars[0]).toMatchObject({ usual: null, delta: null })
  })
})

describe('referenceLabel', () => {
  it('names what the month is compared with', () => {
    expect(referenceLabel('habitual', '2026-11')).toBe(t('compare.reference.habitual'))
    expect(referenceLabel('toDate', '2026-11')).toBe(t('compare.reference.toDate', { month: monthName('2026-11') }))
    expect(referenceLabel('lastMonth', '2026-11')).toBe(t('compare.reference.month', { month: monthName('2026-11') }))
  })
})
