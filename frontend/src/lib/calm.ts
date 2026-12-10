// Pure helpers of the calm design system's shared pieces (`components/calm`).
import { LOCALE } from '@/i18n'

/** The share of `value` in `max` as a percentage, clamped to 0–100 (0 without a positive max). */
export function fillShare(value: number, max: number): number {
  if (!(max > 0) || !(value > 0)) return 0
  return Math.min(100, (value / max) * 100)
}

const WEEKDAY = new Intl.DateTimeFormat(LOCALE, { weekday: 'short', timeZone: 'UTC' })

/** A date tile's label: the short weekday and the day in capitals ("2026-02-22" → "DOM 22"). */
export function tileDate(iso: string): string {
  const day = new Date(`${iso.slice(0, 10)}T00:00:00Z`)
  const weekday = WEEKDAY.format(day).replace('.', '').slice(0, 3).toLocaleUpperCase(LOCALE)
  return `${weekday} ${day.getUTCDate()}`
}
