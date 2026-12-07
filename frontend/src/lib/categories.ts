// Category colours (one per category, the same on every screen and month) and their grouping
// by kind for the pickers.
import { t } from '@/i18n'
import type { Category, CategoryLine, Kind } from './api'
import { type Delta, spendingDelta } from './delta'
import type { Pace } from './homeQueries'
import { monthName } from './months'

/** Category palette (route-sign colours): the server hands them out to the used expense categories
 * on their first use (`auto_color`; same list and order as the server's
 * `analysis.category_colors.PALETTE`, a server test keeps them equal), and the colour picker
 * offers them. It avoids the flow colours (income green, expense slate, third-party grey; see
 * lib/colors), the route red of "more spending" and the former blues: a category must not read as
 * income or as an alert. No two are near-duplicates (the tests keep every pair apart in CIELAB);
 * neighbouring slots differ in hue. */
export const CATEGORY_PALETTE = [
  '#1F4FD8',
  '#0596A8',
  '#E0A100',
  '#7A3FC2',
  '#B5651D',
  '#D9488F',
  '#7C8A1E',
  '#A3267A',
  '#E8590C',
  '#9CCC1F',
] as const

/** Bank debits to other people: not spending, but they reduce what you kept. The seed name of
 * the server's `categories.THIRD_PARTY` (the user may rename it: today's name comes from
 * `builtinName`; the server also understands this one). */
export const THIRD_PARTY = t('categories.builtin.thirdParty')

/** Stable identity (`builtin_key`) of the system categories the board names. */
export const BUILTIN = { thirdParty: 'THIRD_PARTY' } as const

/** The ones only their link sets (marking an investment or the cash box): they are not picked
 * by hand and have no keywords. The investment-returns category can be picked: any income can
 * be one. */
export const LINK_ONLY_KEYS: readonly string[] = ['INVESTMENT', 'INVESTMENT_CAPITAL', 'CASH_BOX']

/** Is it set only by its link? */
export function isLinkOnly(category: Pick<Category, 'builtin_key'>): boolean {
  return category.builtin_key !== null && LINK_ONLY_KEYS.includes(category.builtin_key)
}

/** The ones that can be picked by hand (without the link-only ones). */
export function choosable<T extends Pick<Category, 'builtin_key'>>(categories: readonly T[]): T[] {
  return categories.filter((c) => !isLinkOnly(c))
}

/** Today's name of a system category, by its stable identity. */
export function builtinName(
  categories: readonly Pick<Category, 'name' | 'builtin_key'>[],
  key: string,
  fallback: string,
): string {
  return categories.find((c) => c.builtin_key === key)?.name ?? fallback
}

/** What `customColors` reads of a category. */
export type ColorSource = Pick<Category, 'name' | 'color' | 'auto_color'>

/** Colour of every category that has one, by name: the one the user picked or, if none, the one
 * the server handed out on its first use (`auto_color`). A category keeps it on every screen and
 * month, and the used ones do not share a hue while the palette lasts. One with neither (unused so
 * far, income, transfers) gets none: `colorFor` greys it. */
export function customColors(categories: readonly ColorSource[]): Readonly<Record<string, string>> {
  return Object.fromEntries(
    categories.flatMap((c) => {
      const color = c.color ?? c.auto_color
      return color === null ? [] : [[c.name, color] as const]
    }),
  )
}

/** Former names of renamed categories (same as the server's `categories._LEGACY_NAMES`). */
const LEGACY_NAMES: Readonly<Record<string, string>> = {
  [t('categories.legacy.cashAndTransfers')]: t('categories.builtin.cash'),
}

/** Current name of a category that may come with a former name (an old link). */
export function canonicalCategory(name: string): string {
  return LEGACY_NAMES[name] ?? name
}

/** Grey for categories without a rank (no purchases in the month, or the summary loading). */
export const NO_COLOR = 'var(--placeholder)'

/** Colour of rank `index` (0 = the category with the most spending). Deprecated: a rank changes
 * between months; use `colorFor` with `customColors`. */
export function categoryColor(index: number): string {
  return CATEGORY_PALETTE[index % CATEGORY_PALETTE.length]
}

/** Colour of `category`: the one `custom` gives it (`customColors`: picked or automatic). Grey
 * while the categories load and for names without one (income, transfers): never a guessed
 * colour that would change once the list arrives. `ranking` (the month's categories) no longer
 * changes the colour; it stays for the callers. */
export function colorFor(
  _ranking: readonly string[],
  category: string,
  custom: Readonly<Record<string, string>> = {},
): string {
  return custom[category] ?? NO_COLOR
}

/** What a category's spending is compared with: its habitual (closed month), last month up to the
 * same day (month in progress) or the whole of last month (closed month without a habitual). */
export type UsualBasis = 'habitual' | 'toDate' | 'lastMonth'

/** One bar of the categories card: this month and what it is compared with, in cents. */
export interface CategoryBar {
  category: string
  cents: number
  /** null: nothing to compare with. */
  usual: number | null
  delta: Delta | null
}

/** The top `count` categories by spending, each against its usual (see `UsualBasis`). With last
 * month as the reference the difference is the movers' one (regular spending, without one-offs),
 * so a category reads the same in both places. */
export function categoryBars(
  lines: readonly CategoryLine[],
  pace: Pick<Pace, 'finished' | 'categories'> | undefined,
  count = 5,
): { basis: UsualBasis | null; bars: CategoryBar[] } {
  const top = lines
    .filter((line) => line.amount_cents > 0)
    .toSorted((a, b) => b.amount_cents - a.amount_cents || a.category.localeCompare(b.category))
    .slice(0, count)
  if (lines.some((line) => line.habitual_cents !== null)) {
    return { basis: 'habitual', bars: top.map(againstHabitual) }
  }
  if (!pace) {
    return { basis: null, bars: top.map((line) => bar(line, null, null)) }
  }
  const byName = new Map(pace.categories.map((c) => [c.category, c]))
  return {
    basis: pace.finished ? 'lastMonth' : 'toDate',
    bars: top.map((line) => {
      const found = byName.get(line.category)
      const previous = found?.previous_same_day_cents ?? 0
      return bar(line, previous, spendingDelta(found?.current_cents ?? 0, previous, 0))
    }),
  }
}

function bar(line: CategoryLine, usual: number | null, delta: Delta | null): CategoryBar {
  return { category: line.category, cents: line.amount_cents, usual, delta }
}

/** Against the habitual, as the server judged it (its `same`, like the Summary table). */
function againstHabitual(line: CategoryLine): CategoryBar {
  const habitual = line.habitual_cents
  const diff = line.diff_cents
  if (habitual === null || diff === null) return bar(line, null, null)
  const direction = line.same ? 'same' : diff < 0 ? 'down' : 'up'
  const percent = habitual > 0 ? Math.round((Math.abs(diff) / habitual) * 100) : null
  return bar(line, habitual, { direction, cents: diff, percent })
}

/** The words for what the month is compared with (its habitual, or last month to date or whole). */
export function referenceLabel(basis: UsualBasis, previousMonth: string): string {
  if (basis === 'habitual') return t('compare.reference.habitual')
  const month = monthName(previousMonth)
  return basis === 'toDate'
    ? t('compare.reference.toDate', { month })
    : t('compare.reference.month', { month })
}

export interface CategoryGroup {
  label: string
  names: string[]
}

/** Picker groups, in this order: the group label (plural) and the kind's name (singular). */
export const GROUPS: readonly { kind: Kind; label: string; singular: string }[] = [
  { kind: 'expense', label: t('categories.group.expense'), singular: t('categories.kind.expense') },
  { kind: 'income', label: t('categories.group.income'), singular: t('categories.kind.income') },
  {
    kind: 'transfer',
    label: t('categories.group.transfer'),
    singular: t('categories.kind.transfer'),
  },
]

type Listed = Pick<Category, 'name' | 'kind'> & { hidden?: boolean }

/** Categories grouped by kind (for `<optgroup>`), without hidden ones or empty groups.
 * `keep`: a hidden one that is listed anyway (the row's or the filter's). */
export function categoryGroups(
  categories: readonly Listed[],
  keep: string | null = null,
): CategoryGroup[] {
  const shown = categories.filter((c) => !c.hidden || c.name === keep)
  return GROUPS.map(({ kind, label }) => ({
    label,
    names: shown.filter((c) => c.kind === kind).map((c) => c.name),
  })).filter((group) => group.names.length > 0)
}

/** Value of the "new category" option of the detail's picker. With spaces at the ends: the
 * server strips them from names, so no category can be called this. */
export const NEW_CATEGORY = ' + new category '

/** `data-action` of that option: it is recognised by this, not by the value. */
export const NEW_CATEGORY_ACTION = 'new-category'

/** Is the chosen option the "new category" one? */
export function isNewCategoryOption(
  option: { dataset: Record<string, string | undefined> } | undefined,
): boolean {
  return option?.dataset.action === NEW_CATEGORY_ACTION
}

/** Colours to pick from when creating or editing a category (the design palette). */
export const COLOR_CHOICES: readonly string[] = CATEGORY_PALETTE

/** How many transactions the category has this year (its own text for none). */
export function countText(count: number): string {
  return t('categories.countYear', { count })
}

/** What saving the keywords would move: the count and the RD$ total, plus the US$ without a
 * rate. */
export function previewText(count: number, dop: string, usd: string | null): string {
  if (count === 0) return t('categories.preview.none')
  const money = usd ? t('categories.preview.withUnconverted', { dop, usd }) : dop
  return t('categories.preview.moves', { count, money })
}

/** Conflict note: transactions that also have words of another category. */
export function conflictText(conflicts: number): string | null {
  if (conflicts === 0) return null
  return t('categories.conflicts', { count: conflicts })
}

/** Keywords typed separated by commas or line breaks, without empty ones. */
export function parseKeywords(text: string): string[] {
  return text
    .split(/[,\n]/)
    .map((word) => word.trim())
    .filter((word) => word !== '')
}
