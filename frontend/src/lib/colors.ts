// Money-flow colors, the same in charts, legends, KPIs and Reports: income in the good green (the
// same as "+RD$" and a positive "Left over"), expenses in ink (not an alarm) and transfers to
// third parties in soft ink. Months not selected or in progress use the light version. Components get
// CSS variables, so the night theme swaps them; the *_HEX tables hold the day-theme values that
// index.css repeats, and the tests check their contrast.
import type { MonthTotal } from './api'

export interface SeriesColor {
  /** Bar of the selected month, legend and accents. */
  strong: string
  /** Months not selected or in progress. */
  light: string
}

/** Day-theme values of the flow colors (index.css `:root`). */
export const FLOW_HEX = {
  income: { strong: '#0C5A2A', light: '#DCF3E6' },
  expense: { strong: '#12302D', light: '#DFE7E5' },
  transfer: { strong: '#5B6F6C', light: '#EDF1F0' },
} as const satisfies Record<string, SeriesColor>

/** Flow colors as CSS variables (they follow the day or night theme). */
export const FLOW_COLORS = {
  income: { strong: 'var(--income)', light: 'var(--income-light)' },
  expense: { strong: 'var(--expense)', light: 'var(--expense-light)' },
  transfer: { strong: 'var(--transfer)', light: 'var(--transfer-light)' },
} as const satisfies Record<keyof typeof FLOW_HEX, SeriesColor>

/** Day-theme text for "more spending" (`text-up`) and for "less spending" or income (`text-down`). */
export const TONE_HEX = { up: '#8F1D0F', down: '#0C5A2A' } as const

/** The same tones as CSS variables. */
export const TONE_COLORS = { up: 'var(--up)', down: 'var(--down)' } as const

/** Day-theme backgrounds the colors sit on. */
export const SURFACES = { card: '#FFFFFF', background: '#F4F7F6' } as const

function channel(value: number): number {
  const c = value / 255
  return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
}

/** Relative luminance (WCAG 2) of a "#RRGGBB" color. */
export function luminance(hex: string): number {
  const match = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex)
  if (!match) throw new Error(`invalid color: ${hex}`)
  const [r, g, b] = match.slice(1).map((part) => channel(parseInt(part, 16)))
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

/** WCAG contrast between two colors (1 to 21). */
export function contrastRatio(a: string, b: string): number {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (light + 0.05) / (dark + 0.05)
}

export interface BarStyle {
  fill: string
  stroke: string | undefined
  strokeWidth: number
}

/** Fill and border of a monthly bar: the selected month in the strong color; the others and the
 * months in progress in the light one. A selected month in progress also gets the strong border,
 * so it is still clear which one it is. */
export function barStyle(series: SeriesColor, point: Pick<MonthTotal, 'month' | 'partial'>, month: string): BarStyle {
  const selected = point.month === month
  const outlined = selected && point.partial
  return {
    fill: selected && !point.partial ? series.strong : series.light,
    stroke: outlined ? series.strong : undefined,
    strokeWidth: outlined ? 1.5 : 0,
  }
}
