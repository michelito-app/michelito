import { defineConfig, devices } from '@playwright/test'
import { HOSTED_PORTS, hostedDemoPort, hostedDir } from './e2e/hostedServer'
import { SIBLING_STRIDE } from './e2e/ports'
import type { Options } from './e2e/fixtures'

// E2E_PORT: another port if a test server (another copy of the repo) is already on 8598.
const PORT = Number(process.env.E2E_PORT ?? 8598)
// Household recurring charges and crypto income: their own server (the household flag of
// tests/e2e_server.py, which adds the household accounts and the P2P one) on the next port, so the
// figures the other specs expect don't change.
const HOUSEHOLD_PORT = PORT + 1
const HOUSEHOLD_SPECS = /(household|crypto)\.spec\.ts$/
// The public demo (`michelito demo`, tests/e2e_demo_server.py): its own server on PORT + 2.
const DEMO_PORT = PORT + 2
const DEMO_SPECS = /demo\.spec\.ts$/
// Hosted mode (tests/e2e_hosted_server.py, accounts and email sign-in with an outbox folder): its
// own server outside the e2e range of the others (E2E_HOSTED_PORT, 8636 by default).
// The gate's demo exit: a demo of its own on E2E_HOSTED_PORT + 1 that links back to it.
const HOSTED_SPECS = /hosted(-gate|-forwarding|-delete|-connector|-notifications|-push|-invite)?\.spec\.ts$/
// Deleting the account, push, invitation links and the statements: on WebKit at an iPhone’s size too.
const HOSTED_IPHONE_SPECS = /hosted-(delete|push|invite|forwarding)\.spec\.ts$/
// The phone layout and the installable app: a phone viewport and touch.
const MOBILE_SPECS = /(mobile|pwa)\.spec\.ts$/
// The Summary's cards: on the desktop project and on the phone one too.
const SUMMARY_SPECS = /summary-cards\.spec\.ts$/
const PHONE = { ...devices['Desktop Chrome'], isMobile: true, hasTouch: true }
// Shared is mobile-first: its spec runs on the desktop project and at both phone widths too.
const SHARED_SPECS = /shared\.spec\.ts$/
// The «+» (cash and transfer vouchers), confirming an occurrence and the reconcile: desktop and phone too.
const CASH_SPECS = /(efectivo|transfer-vouchers)\.spec\.ts$/
// Transfer vouchers in Review and against a statement (tests/e2e_vouchers.py's test routes, on
// every base server): desktop and both phones.
const VOUCHER_SPECS = /vouchers\.spec\.ts$/
// The calm screens (one spec per screen): desktop and both phones.
const CALM_SPECS = /calm-[a-z-]+\.spec\.ts$/
// Live sync (provisional transactions from bank alerts): its own server, with made-up
// provisionals and a test-only route (tests/e2e_live.py), so the other specs' figures stay the
// same. Desktop, phone and WebKit at an iPhone's size; ports from 8640 (8598-8600 and 8636 are
// taken).
const LIVE_PORT = Number(process.env.E2E_LIVE_PORT ?? 8640)
const LIVE_SPECS = /live\.spec\.ts$/
// Merchant receipts (made-up Amazon charges and the emails about them, tests/e2e_receipts.py):
// their own server too, on a desktop, a phone and WebKit at an iPhone's size.
const RECEIPTS_PORT = Number(process.env.E2E_RECEIPTS_PORT ?? 8644)
const RECEIPTS_SPECS = /receipts\.spec\.ts$/
// Installment plans (a made-up monthly store charge, the installments flag of
// tests/e2e_server.py): their own server too, since the charge shifts the months' totals; on a
// desktop and on WebKit at an iPhone's size. Port 8646 (8648-8652 are off limits).
const INSTALLMENTS_PORT = Number(process.env.E2E_INSTALLMENTS_PORT ?? 8646)
const INSTALLMENT_SPECS = /installments\.spec\.ts$/
// Feature discovery (the Summary's Discover card, the section intros): a made-up newcomer whose
// data fires all seven cards (the discovery flag of tests/e2e_server.py), on a desktop and on
// WebKit at an iPhone's size. Every other project sees discovery as already read (e2e/fixtures.ts).
const DISCOVERY_PORT = Number(process.env.E2E_DISCOVERY_PORT ?? 8656)
const DISCOVERY_SPECS = /discovery\.spec\.ts$/
// Isolation (why each project has its own server): a server keeps one database while it lives, and
// the specs write to it (they mark items reviewed, pay cards, share expenses…). When two projects
// shared a server, or two files of one project ran side by side, a spec found what another had
// written (the calm Review specs found nothing left to review). So:
// - every project has a server, and a database, of its own: the first project of each kind keeps
//   its port, the others add SIBLING_STRIDE (e2e/ports.ts) once each;
// - every project runs one file at a time (`workers: 1` per project; `--workers=2` runs two
//   projects side by side, never two files of one);
// - e2e/fixtures.ts rebuilds the database before each file (`POST /e2e/reset`), so a file finds
//   the made-up data whatever ran before it.
// A reset route alone would not do with shared servers (one file's reset would pull the data from
// under another file running at the same time), and restoring by hand in each spec misses
// whatever a new spec forgets to undo. The hosted specs sign up a new account per test, so they
// need no reset, but their server lists every pending invitation to any owner: one server per
// hosted project too (e2e/hostedServer.ts finds the running test's).
const [HOSTED_PORT, HOSTED_MOBILE_PORT, HOSTED_IPHONE_PORT] = HOSTED_PORTS
const MOBILE_PORT = PORT + SIBLING_STRIDE
const IPHONE_PORT = PORT + 2 * SIBLING_STRIDE
const MOBILE_360_PORT = PORT + 3 * SIBLING_STRIDE
const LIVE_MOBILE_PORT = LIVE_PORT + SIBLING_STRIDE
const LIVE_IPHONE_PORT = LIVE_PORT + 2 * SIBLING_STRIDE
const RECEIPTS_MOBILE_PORT = RECEIPTS_PORT + SIBLING_STRIDE
const RECEIPTS_IPHONE_PORT = RECEIPTS_PORT + 2 * SIBLING_STRIDE
const INSTALLMENTS_IPHONE_PORT = INSTALLMENTS_PORT + SIBLING_STRIDE
const DISCOVERY_IPHONE_PORT = DISCOVERY_PORT + SIBLING_STRIDE
// 8501 is the real board's port (`michelito board`) and 8648-8652 are off limits: the tests never
// use them, not even for a sibling server. Two servers on one port would also share a database.
const RESERVED_PORT = 8501
const OFF_LIMITS = { from: 8648, to: 8652 }
const PORTS = [
  PORT,
  HOUSEHOLD_PORT,
  DEMO_PORT,
  MOBILE_PORT,
  IPHONE_PORT,
  MOBILE_360_PORT,
  ...HOSTED_PORTS,
  ...HOSTED_PORTS.map(hostedDemoPort),
  LIVE_PORT,
  LIVE_MOBILE_PORT,
  LIVE_IPHONE_PORT,
  RECEIPTS_PORT,
  RECEIPTS_MOBILE_PORT,
  RECEIPTS_IPHONE_PORT,
  INSTALLMENTS_PORT,
  INSTALLMENTS_IPHONE_PORT,
  DISCOVERY_PORT,
  DISCOVERY_IPHONE_PORT,
]
const forbidden = PORTS.filter(
  (port) => port === RESERVED_PORT || (port >= OFF_LIMITS.from && port <= OFF_LIMITS.to),
)
if (forbidden.length > 0) {
  throw new Error(
    `The e2e servers would use port ${forbidden.join(', ')} (8501 is the board's; 8648-8652 are off limits): pick other E2E_*_PORT values (the tests use E2E_PORT, +1, +2 and +${SIBLING_STRIDE}, +${2 * SIBLING_STRIDE}, +${3 * SIBLING_STRIDE}; each other E2E_*_PORT and +${SIBLING_STRIDE}, +${2 * SIBLING_STRIDE}, and the hosted ones +1 for their demo).`,
  )
}
const repeated = PORTS.filter((port, index) => PORTS.indexOf(port) !== index)
if (repeated.length > 0) {
  throw new Error(`Two e2e servers would share port ${repeated.join(', ')}: pick other E2E_*_PORT values.`)
}

/** A tests/e2e_server.py server (made-up data, its own temporary database) with these flags. */
function e2eServer(port: number, flag?: 'household' | 'live' | 'receipts' | 'installments' | 'discovery') {
  return {
    command: `cd .. && uv run python -m tests.e2e_server${flag ? ` --${flag}` : ''} --port ${port}`,
    url: `http://127.0.0.1:${port}/api/months`,
    reuseExistingServer: false,
    timeout: 60_000,
  }
}

/** A hosted server (tests/e2e_hosted_server.py) and the demo its gate links to, on port + 1. */
function hostedServers(port: number) {
  const demo = hostedDemoPort(port)
  return [
    {
      command: `cd .. && uv run python -m tests.e2e_demo_server --port ${demo} --return-url http://127.0.0.1:${port}/`,
      url: `http://127.0.0.1:${demo}/api/health`,
      reuseExistingServer: false,
      timeout: 60_000,
    },
    {
      command: `cd .. && uv run python -m tests.e2e_hosted_server --port ${port} --dir ${hostedDir(port)} --demo-url http://127.0.0.1:${demo}`,
      url: `http://127.0.0.1:${port}/api/health`,
      reuseExistingServer: false,
      timeout: 60_000,
    },
  ]
}

/** The `use` of a project on its own tests/e2e_server.py server (reset before each file). */
function onServer(port: number) {
  return { baseURL: `http://127.0.0.1:${port}`, resetsDatabase: true }
}

// The test servers (tests/e2e_server.py) serve the API and the built interface with made-up data
// in a temporary database. Run `npm run build` before `npm run e2e`.
export default defineConfig<Options>({
  testDir: 'e2e',
  // Files run one after another within each project (see «Isolation» above).
  fullyParallel: false,
  workers: 1,
  reporter: [['list']],
  use: {
    trace: 'retain-on-failure',
    // The app's service worker (only in pwa.spec.ts) would stand between the page and page.route.
    serviceWorkers: 'block',
  },
  projects: [
    {
      name: 'chromium',
      workers: 1,
      use: { ...devices['Desktop Chrome'], ...onServer(PORT) },
      testIgnore: [
        HOUSEHOLD_SPECS,
        DEMO_SPECS,
        MOBILE_SPECS,
        HOSTED_SPECS,
        LIVE_SPECS,
        RECEIPTS_SPECS,
        INSTALLMENT_SPECS,
        DISCOVERY_SPECS,
      ],
    },
    {
      name: 'household',
      workers: 1,
      use: { ...devices['Desktop Chrome'], ...onServer(HOUSEHOLD_PORT) },
      testMatch: HOUSEHOLD_SPECS,
    },
    {
      name: 'demo',
      workers: 1,
      use: { ...devices['Desktop Chrome'], baseURL: `http://127.0.0.1:${DEMO_PORT}` },
      testMatch: DEMO_SPECS,
    },
    {
      name: 'mobile',
      workers: 1,
      use: { ...PHONE, viewport: { width: 390, height: 844 }, ...onServer(MOBILE_PORT) },
      testMatch: [MOBILE_SPECS, SHARED_SPECS, SUMMARY_SPECS, CASH_SPECS, VOUCHER_SPECS, CALM_SPECS],
    },
    {
      // Safari's engine on an iPhone-sized screen: the phone specs again, on WebKit.
      name: 'iphone',
      workers: 1,
      use: { ...devices['iPhone 15'], ...onServer(IPHONE_PORT) },
      testMatch: [MOBILE_SPECS, SHARED_SPECS, SUMMARY_SPECS, CASH_SPECS, VOUCHER_SPECS, CALM_SPECS],
    },
    {
      name: 'hosted',
      workers: 1,
      use: { ...devices['Desktop Chrome'], baseURL: `http://127.0.0.1:${HOSTED_PORT}` },
      testMatch: HOSTED_SPECS,
    },
    {
      name: 'hosted-mobile',
      workers: 1,
      use: {
        ...PHONE,
        viewport: { width: 390, height: 844 },
        baseURL: `http://127.0.0.1:${HOSTED_MOBILE_PORT}`,
      },
      testMatch: HOSTED_SPECS,
    },
    {
      name: 'hosted-iphone',
      workers: 1,
      use: { ...devices['iPhone 15'], baseURL: `http://127.0.0.1:${HOSTED_IPHONE_PORT}` },
      testMatch: HOSTED_IPHONE_SPECS,
    },
    {
      name: 'mobile-360',
      workers: 1,
      use: { ...PHONE, viewport: { width: 360, height: 740 }, ...onServer(MOBILE_360_PORT) },
      testMatch: [/mobile\.spec\.ts$/, SHARED_SPECS],
    },
    {
      name: 'live',
      workers: 1,
      use: { ...devices['Desktop Chrome'], ...onServer(LIVE_PORT) },
      testMatch: LIVE_SPECS,
    },
    {
      name: 'live-mobile',
      workers: 1,
      use: { ...PHONE, viewport: { width: 390, height: 844 }, ...onServer(LIVE_MOBILE_PORT) },
      testMatch: LIVE_SPECS,
    },
    {
      name: 'live-iphone',
      workers: 1,
      use: { ...devices['iPhone 15'], ...onServer(LIVE_IPHONE_PORT) },
      testMatch: LIVE_SPECS,
    },
    {
      name: 'receipts',
      workers: 1,
      use: { ...devices['Desktop Chrome'], ...onServer(RECEIPTS_PORT) },
      testMatch: RECEIPTS_SPECS,
    },
    {
      name: 'receipts-mobile',
      workers: 1,
      use: { ...PHONE, viewport: { width: 390, height: 844 }, ...onServer(RECEIPTS_MOBILE_PORT) },
      testMatch: RECEIPTS_SPECS,
    },
    {
      name: 'receipts-iphone',
      workers: 1,
      use: { ...devices['iPhone 15'], ...onServer(RECEIPTS_IPHONE_PORT) },
      testMatch: RECEIPTS_SPECS,
    },
    {
      name: 'installments',
      workers: 1,
      use: { ...devices['Desktop Chrome'], ...onServer(INSTALLMENTS_PORT) },
      testMatch: INSTALLMENT_SPECS,
    },
    {
      name: 'installments-iphone',
      workers: 1,
      use: { ...devices['iPhone 15'], ...onServer(INSTALLMENTS_IPHONE_PORT) },
      testMatch: INSTALLMENT_SPECS,
    },
    {
      name: 'discovery',
      workers: 1,
      use: { ...devices['Desktop Chrome'], ...onServer(DISCOVERY_PORT), quietDiscovery: false },
      testMatch: DISCOVERY_SPECS,
    },
    {
      name: 'discovery-iphone',
      workers: 1,
      use: { ...devices['iPhone 15'], ...onServer(DISCOVERY_IPHONE_PORT), quietDiscovery: false },
      testMatch: DISCOVERY_SPECS,
    },
  ],
  webServer: [
    e2eServer(PORT),
    e2eServer(MOBILE_PORT),
    e2eServer(IPHONE_PORT),
    e2eServer(MOBILE_360_PORT),
    e2eServer(HOUSEHOLD_PORT, 'household'),
    e2eServer(LIVE_PORT, 'live'),
    e2eServer(LIVE_MOBILE_PORT, 'live'),
    e2eServer(LIVE_IPHONE_PORT, 'live'),
    e2eServer(RECEIPTS_PORT, 'receipts'),
    e2eServer(RECEIPTS_MOBILE_PORT, 'receipts'),
    e2eServer(RECEIPTS_IPHONE_PORT, 'receipts'),
    e2eServer(INSTALLMENTS_PORT, 'installments'),
    e2eServer(INSTALLMENTS_IPHONE_PORT, 'installments'),
    e2eServer(DISCOVERY_PORT, 'discovery'),
    e2eServer(DISCOVERY_IPHONE_PORT, 'discovery'),
    {
      command: `cd .. && uv run python -m tests.e2e_demo_server --port ${DEMO_PORT}`,
      url: `http://127.0.0.1:${DEMO_PORT}/api/health`,
      reuseExistingServer: false,
      timeout: 60_000,
    },
    ...HOSTED_PORTS.flatMap(hostedServers),
  ],
})
