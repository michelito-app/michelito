import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Copy, Share2 } from 'lucide-react'
import { type FormEvent, useId, useState } from 'react'
import { LoadError } from '@/components/LoadError'
import { PANEL, PANEL_TITLE, ROW_DIVIDER } from '@/components/summary/styles'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { t } from '@/i18n'
import {
  type InviteLink,
  type PendingInvitation,
  createInviteLink,
  expiryLine,
  fetchInvitations,
  invitationLabel,
  inviteByEmail,
  invitationsKey,
  revokeInvitation,
  shareLink,
  validEmail,
} from '@/lib/hosted'
import { cn } from '@/lib/utils'
import { SECTION_TITLE, TITLE } from '@/components/ui/surfaces'

type Notice = { text: string; good: boolean } | null

function message(failure: unknown): string {
  return failure instanceof Error ? failure.message : String(failure)
}

/** Settings → Invitations, only for the owner: a new single-use link (shown once, to share or
 * copy), an invitation by email, and the pending ones with a way to revoke each. */
export function InvitationSettings() {
  const client = useQueryClient()
  const pending = useQuery({ queryKey: invitationsKey, queryFn: fetchInvitations })
  const [notice, setNotice] = useState<Notice>(null)
  const refresh = () => client.invalidateQueries({ queryKey: invitationsKey })
  return (
    <section id="invitations" aria-labelledby="settings-invitations" className="flex scroll-mt-20 flex-col gap-4">
      <div className="flex flex-col gap-1">
        <h2 id="settings-invitations" className={SECTION_TITLE}>
          {t('auth.invitations.title')}
        </h2>
        <p className="text-sm text-muted-foreground">{t('auth.invitations.lead')}</p>
      </div>
      <NewLink onCreated={() => void refresh()} />
      <ByEmail onSent={() => void refresh()} />
      {notice && (
        <p
          role={notice.good ? 'status' : 'alert'}
          className={cn(
            'rounded-tile px-4 py-3 text-sm',
            notice.good ? 'bg-good-soft text-good-ink' : 'bg-over-soft text-over-ink',
          )}
        >
          {notice.text}
        </p>
      )}
      <h3 className={TITLE}>{t('auth.invitations.pending')}</h3>
      {pending.error ? (
        <LoadError what={t('auth.invitations.what')} error={pending.error} onRetry={() => void pending.refetch()} />
      ) : (
        pending.data && <PendingList items={pending.data} onNotice={setNotice} onChanged={() => void refresh()} />
      )}
    </section>
  )
}

function NewLink({ onCreated }: { onCreated: () => void }) {
  const [link, setLink] = useState<InviteLink | null>(null)
  const [copied, setCopied] = useState(false)
  const create = useMutation({
    mutationFn: createInviteLink,
    onSuccess: (made) => {
      setLink(made)
      setCopied(false)
      onCreated()
    },
  })

  async function copy(url: string) {
    try {
      await navigator.clipboard.writeText(url)
      setCopied(true)
    } catch {
      setCopied(false) // the address stays on screen, selectable, to copy by hand
    }
  }

  async function share(url: string) {
    const shared = await shareLink(url, t('auth.invitations.shareText'))
    if (shared === 'unavailable') await copy(url)
  }

  return (
    <div className="flex flex-col gap-3">
      <Button className="h-11 self-start px-4" disabled={create.isPending} onClick={() => create.mutate()}>
        {create.isPending ? t('auth.invitations.creating') : t('auth.invitations.create')}
      </Button>
      {create.error && (
        <p role="alert" className="text-sm text-destructive">
          {message(create.error)}
        </p>
      )}
      {link && (
        <div className="flex flex-col gap-2 rounded-tile bg-chip px-4 py-3">
          <span id="invite-link-label" className="text-xs font-semibold text-secondary-foreground">
            {t('auth.invitations.linkLabel')}
          </span>
          <output
            aria-labelledby="invite-link-label"
            data-testid="invite-link"
            className="min-w-0 font-mono text-sm font-semibold break-all select-all"
          >
            {link.url}
          </output>
          <p className="text-xs text-secondary-foreground">
            {t('auth.invitations.once')} {expiryLine(link.expires_at)}
          </p>
          <div className="flex flex-wrap gap-2">
            <Button className="h-11 px-4" onClick={() => void share(link.url)}>
              <Share2 size={16} aria-hidden="true" />
              {t('auth.invitations.share')}
            </Button>
            <Button variant="secondary" className="h-11 px-4" onClick={() => void copy(link.url)}>
              <Copy size={16} aria-hidden="true" />
              {copied ? t('auth.invitations.copied') : t('auth.invitations.copy')}
            </Button>
          </div>
        </div>
      )}
    </div>
  )
}

function ByEmail({ onSent }: { onSent: () => void }) {
  const [email, setEmail] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [sent, setSent] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const id = useId()

  async function submit(event: FormEvent) {
    event.preventDefault()
    setSent(null)
    if (!validEmail(email)) {
      setError(t('auth.signIn.badEmail'))
      return
    }
    setBusy(true)
    setError(null)
    try {
      await inviteByEmail(email)
      setSent(email.trim())
      setEmail('')
      onSent()
    } catch (failure) {
      setError(message(failure))
    } finally {
      setBusy(false)
    }
  }

  return (
    <form className="flex flex-col gap-2" onSubmit={submit} noValidate>
      <label htmlFor={`${id}-email`} className="text-sm font-medium">
        {t('auth.invitations.byEmail')}
      </label>
      <div className="flex flex-col gap-2 sm:flex-row">
        <Input
          id={`${id}-email`}
          type="email"
          inputMode="email"
          autoComplete="off"
          placeholder={t('auth.invitations.email')}
          aria-label={t('auth.invitations.email')}
          value={email}
          onChange={(event) => setEmail(event.target.value)}
          aria-invalid={error ? true : undefined}
          className="h-11 text-base md:text-sm"
        />
        <Button type="submit" variant="secondary" className="h-11 shrink-0 px-4" disabled={busy}>
          {busy ? t('auth.invitations.sending') : t('auth.invitations.sendEmail')}
        </Button>
      </div>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      {sent && (
        <p role="status" className="text-sm text-ink-2">
          {t('auth.invitations.emailSent', { email: sent })}
        </p>
      )}
    </form>
  )
}

interface ListProps {
  items: PendingInvitation[]
  onNotice: (notice: Notice) => void
  onChanged: () => void
}

function PendingList({ items, onNotice, onChanged }: ListProps) {
  if (items.length === 0) {
    return <p className={cn(PANEL, 'px-5 py-4 text-sm text-ink-2')}>{t('auth.invitations.none')}</p>
  }
  return (
    <ul className={cn(PANEL, 'flex flex-col px-5')} data-testid="pending-invitations">
      {items.map((item) => (
        <PendingRow key={`${item.kind}-${item.id}`} item={item} onNotice={onNotice} onChanged={onChanged} />
      ))}
    </ul>
  )
}

function PendingRow({ item, onNotice, onChanged }: { item: PendingInvitation } & Omit<ListProps, 'items'>) {
  const [asking, setAsking] = useState(false)
  const [busy, setBusy] = useState(false)

  async function revoke() {
    setBusy(true)
    onNotice(null)
    try {
      await revokeInvitation(item)
      onNotice({ text: t('auth.invitations.revoked'), good: true })
    } catch (failure) {
      onNotice({ text: message(failure), good: false })
    } finally {
      setBusy(false)
      setAsking(false)
      onChanged()
    }
  }

  return (
    <li className={cn(ROW_DIVIDER, 'flex flex-col gap-2 py-4')}>
      <div className="flex min-w-0 flex-col gap-0.5">
        <h4 className={cn(PANEL_TITLE, 'break-all')}>{invitationLabel(item)}</h4>
        <p className="text-sm text-ink-2">{expiryLine(item.expires_at)}</p>
      </div>
      {asking ? (
        <div
          role="alertdialog"
          aria-label={t('auth.invitations.revoke')}
          className="flex flex-col gap-2 rounded-tile bg-ground px-3 py-3"
        >
          <p className="text-sm text-ink-2">{t('auth.invitations.revokeLead')}</p>
          <div className="flex flex-col gap-2 sm:flex-row">
            <Button variant="destructive" className="h-11 px-4" disabled={busy} onClick={() => void revoke()}>
              {t('auth.invitations.revokeYes')}
            </Button>
            <Button variant="ghost" className="h-11 px-4" onClick={() => setAsking(false)}>
              {t('auth.invitations.cancel')}
            </Button>
          </div>
        </div>
      ) : (
        <Button variant="ghost" className="h-11 self-start px-4" onClick={() => setAsking(true)}>
          {t('auth.invitations.revoke')}
        </Button>
      )}
    </li>
  )
}
