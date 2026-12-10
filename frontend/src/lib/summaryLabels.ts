// Small words of the calm Summary's frame: the month chip and the freshness line.
import type { Coverage, MonthOption } from './api'
import { monthSubject } from './verdict'

/** The month chip's words: the month alone in this year ("Febrero"), with its year otherwise. */
export function chipLabel(option: MonthOption, today: string): string {
  return option.month.slice(0, 4) === today.slice(0, 4) ? monthSubject(option.month) : option.label
}

/** The latest day any account's data reaches, or null. */
export function latestThrough(coverage: readonly Coverage[]): string | null {
  return coverage.reduce<string | null>((max, c) => (c.through && (!max || c.through > max) ? c.through : max), null)
}
