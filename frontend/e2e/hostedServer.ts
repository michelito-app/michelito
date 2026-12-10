// The hosted-mode e2e server (tests/e2e_hosted_server.py) and its outbox: emails are JSON files
// in <dir>/outbox, read here to get the codes. Synthetic addresses only; nothing is sent.
import { test } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import { readFileSync, readdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { SIBLING_STRIDE } from './ports'

/** The hosted project's server; hosted-mobile's and hosted-iphone's are SIBLING_STRIDE apart. */
export const HOSTED_PORT = Number(process.env.E2E_HOSTED_PORT ?? 8636)
/** One hosted server per project (playwright.config.ts): invitations are listed for every owner,
 * so a project's pending ones would show in another's Settings. */
export const HOSTED_PORTS = [HOSTED_PORT, HOSTED_PORT + SIBLING_STRIDE, HOSTED_PORT + 2 * SIBLING_STRIDE]
/** The folder (accounts, outbox) of the hosted server on `port`. */
export function hostedDir(port: number): string {
  return join(tmpdir(), `michelito-hosted-e2e-${port}`)
}
/** The demo the gate links to ("see sample data") from the hosted server on `port`. */
export function hostedDemoPort(port: number): number {
  return port + 1
}
/** Synthetic statement PDFs (tests/synthetic_pdf.py), written when a spec file loads: one folder
 * per worker running at the same time, so two never write the same file. */
const PDF_DIR = join(tmpdir(), `michelito-hosted-e2e-${HOSTED_PORT}-pdfs-${process.env.TEST_PARALLEL_INDEX ?? 0}`)
/** The made-up password of the locked synthetic statement. */
export const PDF_PASSWORD = 'made-up-password-123'
const REPO = resolve(import.meta.dirname, '..', '..')

/** The hosted server of the running test's project, and its folder. */
function server(): { port: number; dir: string } {
  const port = Number(new URL(test.info().project.use.baseURL!).port)
  return { port, dir: hostedDir(port) }
}

/** The running test's demo (with its way back to its hosted server). */
export function hostedDemoUrl(): string {
  return `http://127.0.0.1:${hostedDemoPort(server().port)}`
}

// The CLI runs with its own throwaway data folder setting: it never looks at a real one.
function env(): NodeJS.ProcessEnv {
  return { ...process.env, MICHELITO_DATA_DIR: `${server().dir}-no-local-data` }
}

interface Sent {
  to: string
  subject: string
  text: string
}

/** The emails sent to `to`, oldest first. */
export function emailsTo(to: string): Sent[] {
  const folder = join(server().dir, 'outbox')
  let names: string[]
  try {
    names = readdirSync(folder).filter((name) => name.endsWith('.json'))
  } catch {
    return []
  }
  // The mailer writes each email to a hidden temporary file and renames it: only complete
  // `<n>.json` files are read (a half-written one, from an older server, is skipped this time).
  const found: Sent[] = []
  for (const name of names.filter((n) => !n.startsWith('.')).sort()) {
    try {
      found.push(JSON.parse(readFileSync(join(folder, name), 'utf8')) as Sent)
    } catch {
      continue
    }
  }
  return found.filter((email) => email.to === to)
}

/** The 6-digit code of the newest email to `to`. */
export function codeIn(email: Sent): string {
  const match = /\b(\d{6})\b/.exec(email.text)
  if (!match) throw new Error('no code in the email')
  return match[1]
}

/** `michelito invite EMAIL` against the e2e server's folder, as on a server. */
export function invite(email: string): void {
  execFileSync(
    'uv',
    [
      'run',
      'michelito',
      'invite',
      email,
      '--data',
      server().dir,
      '--mailer',
      'outbox',
      '--public-url',
      `http://127.0.0.1:${server().port}`,
      // As tests/e2e_hosted_server.py: a full run sends more than the real 100 emails a day.
      '--daily-mail-limit',
      '10000',
    ],
    { cwd: REPO, env: env(), stdio: 'pipe' },
  )
}

/** `michelito owner EMAIL` against the e2e server's folder: that (made-up) email invites from the
 * app, as on a server. */
export function markOwner(email: string): void {
  execFileSync('uv', ['run', 'michelito', 'owner', email, '--data', server().dir], {
    cwd: REPO,
    env: env(),
    stdio: 'pipe',
  })
}

/** Make the last verification of `email`'s sessions older than the step-up window. */
export function expireStepUp(email: string): void {
  execFileSync(
    'uv',
    [
      'run',
      'python',
      '-m',
      'tests.e2e_hosted_server',
      'expire-step-up',
      '--dir',
      server().dir,
      '--email',
      email,
    ],
    { cwd: REPO, env: env(), stdio: 'pipe' },
  )
}

/** Play the Email Worker: sign and POST one synthetic forwarded email to `to`
 * (tests/e2e_hosted_server.py `deliver`). */
export function deliverEmail(to: string, kind: 'confirmation' | 'locked' | 'stranger'): void {
  execFileSync(
    'uv',
    [
      'run',
      'python',
      '-m',
      'tests.e2e_hosted_server',
      'deliver',
      '--dir',
      server().dir,
      '--port',
      String(server().port),
      '--to',
      to,
      '--kind',
      kind,
    ],
    { cwd: REPO, env: env(), stdio: 'pipe' },
  )
}

/** Write the synthetic statements (made up, from tests/samples.py) and return their paths. */
export function syntheticPdfs(): Record<string, string> {
  execFileSync('uv', ['run', 'python', '-m', 'tests.synthetic_pdf', '--out', PDF_DIR], {
    cwd: REPO,
    env: { ...process.env, MICHELITO_DATA_DIR: `${PDF_DIR}-no-local-data` },
    stdio: 'pipe',
  })
  const names = ['popular-card', 'bhd-card', 'bhd-savings', 'wrong-total', 'other-bank']
  return Object.fromEntries(names.map((name) => [name, join(PDF_DIR, `${name}.pdf`)]))
}

/** `michelito notify-digest` against the e2e server's folder, as the host's cron runs it, as of
 * `today` (YYYY-MM-DD): the emails land in the outbox. */
export function runDigest(today: string): void {
  execFileSync(
    'uv',
    [
      'run',
      'michelito',
      'notify-digest',
      '--data',
      server().dir,
      '--master-key',
      `${server().dir}.master.key`,
      '--mailer',
      'outbox',
      // The made-up devices of the push specs sit on real push hosts: nothing is sent to them.
      '--push',
      'off',
      // As tests/e2e_hosted_server.py: a full run's sign-in codes would use up the day's emails.
      '--daily-mail-limit',
      '10000',
      '--public-url',
      `http://127.0.0.1:${server().port}`,
      '--today',
      today,
    ],
    { cwd: REPO, env: env(), stdio: 'pipe' },
  )
}
