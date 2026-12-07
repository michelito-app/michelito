import { t } from '@/i18n'
import type { Coverage } from '@/lib/api'

/** The coverage pill's words: how many account statements the month still lacks, or that they
 * are all in; null without accounts. */
export function coverageLine(coverage: readonly Coverage[]): string | null {
  if (coverage.length === 0) return null
  const missing = coverage.filter((c) => !c.complete).length
  if (missing === 0) return t('summary.coverage.upToDate')
  return t('summary.coverage.missing', { count: missing })
}
