import { useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { t } from '@/i18n'
import {
  type NoticeAction,
  noticeConfirm,
  noticeDone,
  noticeQuestion,
  peekNotice,
  applyNotice,
} from '@/lib/notifications'
import { PAGE_TITLE } from '@/components/ui/surfaces'

type State =
  | { step: 'checking' }
  | { step: 'ask'; action: NoticeAction; busy: boolean }
  | { step: 'done'; action: NoticeAction }
  | { step: 'invalid' }

interface NoticePageProps {
  /** The token of an email link, already taken out of the address by the mode gate. */
  token: string
  onClose: () => void
}

const PAGE = 'mx-auto flex min-h-dvh w-full max-w-md flex-col justify-center gap-5 px-4 py-10'

/** What a link in a notification email opens, signed in or not: it says what the link would do
 * and does it only when the person confirms (a link that was merely opened changes nothing). */
export function NoticePage({ token, onClose }: NoticePageProps) {
  const [state, setState] = useState<State>({ step: 'checking' })

  useEffect(() => {
    let alive = true
    peekNotice(token).then(
      (action) => alive && setState({ step: 'ask', action, busy: false }),
      () => alive && setState({ step: 'invalid' }),
    )
    return () => {
      alive = false
    }
  }, [token])

  async function confirm(action: NoticeAction) {
    setState({ step: 'ask', action, busy: true })
    try {
      setState({ step: 'done', action: await applyNotice(token) })
    } catch {
      setState({ step: 'invalid' })
    }
  }

  return (
    <main className={PAGE}>
      <h1 className={PAGE_TITLE}>{t('notifications.notice.title')}</h1>
      {state.step === 'checking' && (
        <p role="status" className="text-sm text-muted-foreground">
          {t('notifications.notice.checking')}
        </p>
      )}
      {state.step === 'ask' && (
        <>
          <p className="text-base">{noticeQuestion(state.action)}</p>
          <div className="flex flex-col gap-2">
            <Button className="h-12 w-full text-base" disabled={state.busy} onClick={() => void confirm(state.action)}>
              {noticeConfirm(state.action)}
            </Button>
            <Button variant="secondary" className="h-12 w-full text-base" disabled={state.busy} onClick={onClose}>
              {t('notifications.notice.cancel')}
            </Button>
          </div>
        </>
      )}
      {state.step === 'done' && (
        <>
          <p role="status" className="text-base">
            {noticeDone(state.action)}
          </p>
          {state.action.purpose === 'off' && (
            <p className="text-sm text-muted-foreground">{t('notifications.notice.again')}</p>
          )}
        </>
      )}
      {state.step === 'invalid' && (
        <p role="alert" className="text-base">
          {t('notifications.notice.invalid')}
        </p>
      )}
      {(state.step === 'done' || state.step === 'invalid') && (
        <Button variant="secondary" className="h-12 w-full text-base" onClick={onClose}>
          {t('notifications.notice.continue')}
        </Button>
      )}
    </main>
  )
}
