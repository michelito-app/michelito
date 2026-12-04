// Start-up timings on a throttled phone profile: how long until the shell paints and until the
// data is on screen, for a first visit (nothing kept) and a repeat one (service worker and cache).
//
//   npm run build
//   uv run python -m tests.e2e_server --port 8780      (from the repo's root; made-up data)
//   node e2e/startup-timing.ts --target http://127.0.0.1:8780 [--port 8790] [--runs 5]
//
// Not a spec: timings under throttling vary too much to gate CI. Run it before and after a change
// to the start-up path and compare with the budget below.
//
// The profile (Lighthouse's "slow 4G" phone): 150 ms of latency per request, 1.6 Mbit/s down,
// CPU four times slower. The network part is applied by a small proxy in front of the test server
// (so it also holds for what the service worker fetches, which page-level throttling misses); the
// proxy compresses text like the production proxy does, so transfer sizes are the real ones.
//
// Budget (medians, this profile; the script says which ones are over):
//   repeat visit: shell painted in 300 ms; data on screen in 1.5 s
//   first visit:  shell painted in 1 s; data on screen in 4 s
// Measured on 2026-12-04, Summary / Transactions, before -> after the shell was cached and
// painted first: repeat visit, shell 580 -> 170 ms, data 1.45 -> 1.3 s / 1.25 -> 1.15 s; first
// visit, shell 2.35 -> 0.52 s, data 3.5 -> 3.3 s / 3.1 -> 3.1 s (the first visit's data waits for
// the script, 350 kB compressed: splitting it is the next step there).
import { chromium, type Browser, type BrowserContext, type Page } from '@playwright/test'
import http from 'node:http'
import { Transform, type TransformCallback } from 'node:stream'
import zlib from 'node:zlib'

const LATENCY_MS = 150
const DOWN_BYTES_PER_S = (1.6 * 1024 * 1024) / 8
const CPU_SLOWDOWN = 4
const PHONE = { width: 390, height: 844 }
const COMPRESSIBLE = /^(text\/|application\/(json|javascript|manifest\+json))/
const TICK_MS = 20
const SETTLE_TIMEOUT_MS = 60_000

const BUDGET = {
  warm: { shell: 300, data: 1500 },
  cold: { shell: 1000, data: 4000 },
} as const

function arg(name: string, fallback: string): string {
  const at = process.argv.indexOf(`--${name}`)
  return at > 0 && process.argv[at + 1] ? process.argv[at + 1] : fallback
}

/** One shared download budget for every connection, like one radio link. */
class Link {
  private free = 0

  /** When `bytes` more may be sent (ms to wait from now). */
  reserve(bytes: number): number {
    const now = Date.now()
    const start = Math.max(now, this.free)
    this.free = start + (bytes / DOWN_BYTES_PER_S) * 1000
    return this.free - now
  }
}

class Throttle extends Transform {
  private readonly link: Link

  constructor(link: Link) {
    super()
    this.link = link
  }

  override _transform(chunk: Buffer, _encoding: string, done: TransformCallback): void {
    const size = Math.ceil((DOWN_BYTES_PER_S * TICK_MS) / 1000)
    const send = (from: number): void => {
      if (from >= chunk.length) return done()
      const piece = chunk.subarray(from, from + size)
      setTimeout(() => {
        this.push(piece)
        send(from + size)
      }, this.link.reserve(piece.length))
    }
    send(0)
  }
}

/** The slow link in front of `target`: latency, compression and a shared bandwidth limit. */
function slowProxy(target: URL, port: number): Promise<http.Server> {
  const link = new Link()
  const server = http.createServer((request, response) => {
    const headers = { ...request.headers, host: target.host }
    delete headers['accept-encoding']
    const upstream = http.request(
      { host: target.hostname, port: target.port, path: request.url, method: request.method, headers },
      (answer) => {
        const type = String(answer.headers['content-type'] ?? '')
        const status = answer.statusCode ?? 502
        // "Not modified" and "no content" have no body to compress.
        const hasBody = status !== 304 && status !== 204 && request.method !== 'HEAD'
        const compress =
          hasBody &&
          COMPRESSIBLE.test(type) &&
          /\bgzip\b/.test(String(request.headers['accept-encoding'] ?? ''))
        const out = { ...answer.headers }
        delete out['content-length']
        if (compress) out['content-encoding'] = 'gzip'
        setTimeout(() => {
          response.writeHead(status, out)
          const body = compress ? answer.pipe(zlib.createGzip()) : answer
          body.pipe(new Throttle(link)).pipe(response)
        }, LATENCY_MS)
      },
    )
    upstream.on('error', () => {
      response.writeHead(502)
      response.end()
    })
    request.pipe(upstream)
  })
  return new Promise((resolve) => server.listen(port, '127.0.0.1', () => resolve(server)))
}

interface Timing {
  /** First contentful paint: something of the interface is on screen. */
  shell: number
  /** The page's heading and its data are in, with no placeholder left. */
  data: number
}

/** Loads `path` in a new tab and reads when the shell painted and when the data was all in. */
async function visit(context: BrowserContext, base: string, path: string): Promise<Timing> {
  const page = await context.newPage()
  const session = await context.newCDPSession(page)
  await session.send('Emulation.setCPUThrottlingRate', { rate: CPU_SLOWDOWN })
  await page.goto(base + path, { waitUntil: 'commit' })
  const timing = await page.evaluate(
    (timeout) =>
      new Promise<{ shell: number; data: number }>((resolve, reject) => {
        const settled = (): boolean =>
          document.querySelector('main h1') !== null &&
          document.querySelector('[aria-busy="true"], [data-slot="skeleton"]') === null
        const paint = (): number =>
          performance.getEntriesByName('first-contentful-paint')[0]?.startTime ?? -1
        const started = performance.now()
        const check = (): void => {
          if (settled() && paint() >= 0) return resolve({ shell: paint(), data: performance.now() })
          if (performance.now() - started > timeout) return reject(new Error('never settled'))
          requestAnimationFrame(check)
        }
        check()
      }),
    SETTLE_TIMEOUT_MS,
  )
  await page.close()
  return timing
}

async function workerReady(page: Page): Promise<void> {
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready
  })
  // A worker that took over while this page was on its way does not get it: the next load does.
  if (!(await page.evaluate(() => navigator.serviceWorker.controller !== null))) await page.reload()
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null)
}

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b)
  return Math.round(sorted[Math.floor(sorted.length / 2)])
}

async function measure(browser: Browser, base: string, path: string, runs: number) {
  const cold: Timing[] = []
  const warm: Timing[] = []
  for (let run = 0; run < runs; run++) {
    const context = await browser.newContext({ viewport: PHONE, isMobile: true, hasTouch: true })
    cold.push(await visit(context, base, path))
    // Let the worker install and take the page before the repeat visit.
    const page = await context.newPage()
    await page.goto(base + path)
    await workerReady(page)
    await page.close()
    warm.push(await visit(context, base, path))
    await context.close()
  }
  const summary = (timings: Timing[]) => ({
    shell: median(timings.map((timing) => timing.shell)),
    data: median(timings.map((timing) => timing.data)),
  })
  return { cold: summary(cold), warm: summary(warm) }
}

async function main(): Promise<void> {
  const target = new URL(arg('target', 'http://127.0.0.1:8780'))
  const port = Number(arg('port', '8790'))
  const runs = Number(arg('runs', '5'))
  const proxy = await slowProxy(target, port)
  const browser = await chromium.launch()
  try {
    for (const path of ['/', '/transactions']) {
      const result = await measure(browser, `http://127.0.0.1:${port}`, path, runs)
      const over = (['cold', 'warm'] as const).flatMap((visit) =>
        (['shell', 'data'] as const)
          .filter((what) => result[visit][what] > BUDGET[visit][what])
          .map((what) => `${visit} ${what}`),
      )
      console.log(
        `${path.padEnd(14)} cold: shell ${result.cold.shell} ms, data ${result.cold.data} ms` +
          ` | warm: shell ${result.warm.shell} ms, data ${result.warm.data} ms` +
          (over.length > 0 ? ` | OVER BUDGET: ${over.join(', ')}` : ''),
      )
    }
  } finally {
    await browser.close()
    proxy.close()
    proxy.closeAllConnections()
  }
}

await main()
