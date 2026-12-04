// Notifications in hosted mode (src/michelito/hosted/notify_routes.py): the Settings switches
// and the links of the daily email. An email link carries a signed token in the URL fragment
// (`#notice=…`): the page asks first and only then posts it, so opening the link does nothing.
import { useQuery } from '@tanstack/react-query'
import { t } from '@/i18n'
import { request } from '@/lib/api'

export const KINDS = ['card_due', 'statement', 'review', 'upcoming'] as const
export type NotificationKind = (typeof KINDS)[number]
export const notificationsKey = ['notifications', 'preferences'] as const

export interface Preference {
  kind: NotificationKind
  enabled: boolean
}

/** What an email link does: mark a card as paid, or stop a kind (`all`: every kind). */
export interface NoticeAction {
  purpose: 'paid' | 'off'
  kind: NotificationKind | 'all'
}

const NOTICE = /^#notice=([A-Za-z0-9._-]{20,400})$/

/** The token of an email link in the URL fragment, if it has the right shape. */
export function noticeToken(hash: string): string | null {
  return NOTICE.exec(hash)?.[1] ?? null
}

/** Takes the email link out of the address at once (it must not stay in the history) and
 * returns its token if well formed. */
export function takeNoticeToken(): string | null {
  const { hash, pathname, search } = window.location
  if (!hash.startsWith('#notice=')) return null
  window.history.replaceState(window.history.state, '', pathname + search)
  return noticeToken(hash)
}

/** The server's order, with every kind present (one it did not send counts as off). */
export function ordered(found: readonly Preference[]): Preference[] {
  return KINDS.map((kind) => ({ kind, enabled: found.find((p) => p.kind === kind)?.enabled ?? false }))
}

export function kindTitle(kind: NotificationKind): string {
  return t(`notifications.kind.${kind}.title`)
}

export function kindHint(kind: NotificationKind): string {
  return t(`notifications.kind.${kind}.hint`)
}

/** What the page asks before using an email link. */
export function noticeQuestion(action: NoticeAction): string {
  if (action.purpose === 'paid') return t('notifications.notice.paidQuestion')
  if (action.kind === 'all') return t('notifications.notice.offAllQuestion')
  return t('notifications.notice.offQuestion', { kind: kindTitle(action.kind) })
}

/** What it says once the link was used. */
export function noticeDone(action: NoticeAction): string {
  if (action.purpose === 'paid') return t('notifications.notice.paidDone')
  if (action.kind === 'all') return t('notifications.notice.offAllDone')
  return t('notifications.notice.offDone', { kind: kindTitle(action.kind) })
}

export function noticeConfirm(action: NoticeAction): string {
  return t(action.purpose === 'paid' ? 'notifications.notice.paidConfirm' : 'notifications.notice.offConfirm')
}

export function usePreferences() {
  return useQuery({ queryKey: notificationsKey, queryFn: fetchPreferences })
}

export function fetchPreferences(): Promise<Preference[]> {
  return request<Preference[]>('/api/notifications/preferences')
}

export function setPreference(kind: NotificationKind, enabled: boolean): Promise<Preference[]> {
  return request<Preference[]>('/api/notifications/preferences', {
    method: 'PUT',
    body: JSON.stringify({ kind, enabled }),
  })
}

/** What a link would do, without doing it. */
export function peekNotice(token: string): Promise<NoticeAction> {
  return request<NoticeAction>('/api/notifications/link/peek', {
    method: 'POST',
    body: JSON.stringify({ token }),
  })
}

export function applyNotice(token: string): Promise<NoticeAction> {
  return request<NoticeAction>('/api/notifications/link', {
    method: 'POST',
    body: JSON.stringify({ token }),
  })
}
