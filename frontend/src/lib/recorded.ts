// What an AI recorded directly in the last days (GET /api/ai-changes,
// src/michelito/web/proposal_routes.py), for "Recorded by Claude" in Review.
import { useQuery } from '@tanstack/react-query'
import { t } from '@/i18n'
import { request } from '@/lib/api'
import type { LogEntry } from '@/lib/log'

export const recordedKey = ['proposals', 'recorded'] as const

const NAMES: Record<string, string> = { claude: 'Claude', gemini: 'Gemini' }

export function useRecorded() {
  return useQuery({ queryKey: recordedKey, queryFn: () => request<LogEntry[]>('/api/ai-changes') })
}

/** The AI that recorded them, by name; "your AIs" when there are several. */
export function recordedBy(entries: readonly Pick<LogEntry, 'author'>[]): string {
  const authors = [...new Set(entries.map((e) => e.author))]
  return authors.length === 1 && NAMES[authors[0]] ? NAMES[authors[0]] : t('connector.recorded.several')
}
