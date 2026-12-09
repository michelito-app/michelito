import { describe, expect, it } from 'vitest'
import { ApiError } from '@/lib/api'
import {
  type NoticeStorage,
  accountDeleted,
  cleanCode,
  confirmsEmail,
  cooldownLeft,
  deviceLabel,
  expiryLine,
  forgetAccountDeleted,
  invitationLabel,
  inviteToken,
  isDeadLink,
  linkToken,
  needsStepUp,
  rememberAccountDeleted,
  shareLink,
  validCode,
  validEmail,
} from '@/lib/hosted'

describe('hosted sign-in helpers', () => {
  it('accepts plausible emails only', () => {
    expect(validEmail(' ana@example.com ')).toBe(true)
    expect(validEmail('ana@example')).toBe(false)
    expect(validEmail('no email')).toBe(false)
  })

  it('keeps only six digits of what was typed or pasted', () => {
    expect(cleanCode('123 456')).toBe('123456')
    expect(cleanCode('12-34-56-78')).toBe('123456')
    expect(validCode('12345')).toBe(false)
    expect(validCode('123456')).toBe(true)
  })

  it('counts the resend cooldown down in whole seconds', () => {
    expect(cooldownLeft(1000, 1000)).toBe(60)
    expect(cooldownLeft(1000, 1000 + 59_500)).toBe(1)
    expect(cooldownLeft(1000, 1000 + 61_000)).toBe(0)
  })

  it('reads the desktop link token only from a well-formed fragment', () => {
    expect(linkToken('#link=abcdefghijklmnopqrstuvwxyz_-0123')).toBe(
      'abcdefghijklmnopqrstuvwxyz_-0123',
    )
    expect(linkToken('#link=short')).toBeNull()
    expect(linkToken('#other=abcdefghijklmnopqrstuvwxyz')).toBeNull()
  })

  it('names devices, unknown parts included', () => {
    expect(deviceLabel({ browser: 'Chrome', os: 'Android' })).toBe('Chrome en Android') // spanish-ui
    expect(deviceLabel({ browser: '', os: '' })).toBe('Navegador desconocido en sistema desconocido') // spanish-ui
  })

  it('opens the step-up only for the step_up_required reason', () => {
    expect(needsStepUp(new ApiError(403, 'x', 'step_up_required'))).toBe(true)
    expect(needsStepUp(new ApiError(403, 'missing header'))).toBe(false)
    expect(needsStepUp(new ApiError(401, 'x', 'step_up_required'))).toBe(false)
  })
})

describe('deleting the account', () => {
  it('confirms only with the account email, ignoring case and surrounding spaces', () => {
    expect(confirmsEmail('ana@example.com', 'ana@example.com')).toBe(true)
    expect(confirmsEmail('  Ana@example.com ', 'ana@example.com')).toBe(true)
    expect(confirmsEmail('ana@example.com.', 'ana@example.com')).toBe(false)
    expect(confirmsEmail('', 'ana@example.com')).toBe(false)
    expect(confirmsEmail('bob@example.com', 'ana@example.com')).toBe(false)
  })

  it('shows the deleted notice once after the account is deleted', () => {
    const storage = memoryStorage()
    expect(accountDeleted(storage)).toBe(false)
    rememberAccountDeleted(storage)
    expect(accountDeleted(storage)).toBe(true)
    expect(accountDeleted(storage)).toBe(true) // reading does not take it away
    forgetAccountDeleted(storage)
    expect(accountDeleted(storage)).toBe(false)
  })

  it('goes on without the notice when storage is unavailable', () => {
    const broken = {
      getItem: () => {
        throw new Error('blocked')
      },
      setItem: () => {
        throw new Error('blocked')
      },
      removeItem: () => {
        throw new Error('blocked')
      },
    }
    expect(() => rememberAccountDeleted(broken)).not.toThrow()
    expect(() => forgetAccountDeleted(broken)).not.toThrow()
    expect(accountDeleted(broken)).toBe(false)
    expect(accountDeleted(null)).toBe(false)
  })
})

function memoryStorage(): NoticeStorage {
  const items = new Map<string, string>()
  return {
    getItem: (key) => items.get(key) ?? null,
    setItem: (key, value) => void items.set(key, value),
    removeItem: (key) => void items.delete(key),
  }
}

describe('invitation links', () => {
  it('reads the invitation token only from a well-formed fragment', () => {
    expect(inviteToken('#invite=abcdefghijklmnopqrstuvwxyz_-0123')).toBe('abcdefghijklmnopqrstuvwxyz_-0123')
    expect(inviteToken('#invite=short')).toBeNull()
    expect(inviteToken('#link=abcdefghijklmnopqrstuvwxyz_-0123')).toBeNull()
  })

  it('calls a link dead only when the server says it no longer works', () => {
    expect(isDeadLink(new ApiError(400, 'x'))).toBe(true)
    expect(isDeadLink(new ApiError(429, 'x'))).toBe(false)
    expect(isDeadLink(new Error('offline'))).toBe(false)
  })

  it('names who each pending invitation is for', () => {
    expect(invitationLabel({ kind: 'link', email: null })).toBe('Enlace sin abrir') // spanish-ui
    const ana = 'ana@example.com'
    expect(invitationLabel({ kind: 'link', email: ana })).toBe('Enlace abierto por ana@example.com') // spanish-ui
    expect(invitationLabel({ kind: 'email', email: ana })).toBe('Por correo a ana@example.com') // spanish-ui
    expect(expiryLine('not a date')).toBe('')
    expect(expiryLine('2027-01-15T08:00:00Z')).toContain('2027')
  })

  it('shares through the share sheet, or says it is unavailable', async () => {
    const shared: ShareData[] = []
    const sharer = { share: async (data: ShareData) => void shared.push(data) }
    expect(await shareLink('https://app.example/#invite=x', 'hola', sharer)).toBe('shared') // spanish-ui
    expect(shared).toEqual([{ text: 'hola', url: 'https://app.example/#invite=x' }]) // spanish-ui
    expect(await shareLink('u', 't', undefined)).toBe('unavailable')
    const refusing = { share: async () => {}, canShare: () => false }
    expect(await shareLink('u', 't', refusing)).toBe('unavailable')
    const cancelled = {
      share: async () => {
        throw new DOMException('closed', 'AbortError')
      },
    }
    expect(await shareLink('u', 't', cancelled)).toBe('cancelled')
  })
})
