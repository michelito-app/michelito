import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { crc32, iconPixels, iconPng } from './icon.ts'
import { isShell, manifest, SHARE_TARGET, THEME_COLOR } from './plugin.ts'
import {
  APP_ROOTS,
  CACHE_PREFIX,
  clickTarget,
  isAppPage,
  notificationOf,
  sameOrigin,
  serviceWorkerSource,
} from './sw.ts'

describe('icon', () => {
  it('is a PNG of the requested size', () => {
    const png = iconPng(48)
    expect([...png.subarray(0, 8)]).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
    expect(png.subarray(12, 16).toString('ascii')).toBe('IHDR')
    expect(png.readUInt32BE(16)).toBe(48)
    expect(png.readUInt32BE(20)).toBe(48)
    expect(png.subarray(-8, -4).toString('ascii')).toBe('IEND')
  })

  it('computes the standard CRC-32', () => {
    expect(crc32(new TextEncoder().encode('IEND'))).toBe(0xae426082)
  })

  it('has transparent corners, except the maskable one', () => {
    const corner = (pixels: Uint8Array) => pixels[3]
    const center = (pixels: Uint8Array, size: number) =>
      pixels[(Math.floor(size / 2) * size + 2) * 4 + 3]
    expect(corner(iconPixels(32))).toBe(0)
    expect(center(iconPixels(32), 32)).toBe(255)
    expect(corner(iconPixels(32, true))).toBe(255)
  })

  it('is the sidebar logo: a mango route with a ringed stop on the night band', () => {
    const size = 112
    const pixels = iconPixels(size)
    const rgb = (x: number, y: number) => {
      const at = (Math.floor((y / 28) * size) * size + Math.floor((x / 28) * size)) * 4
      return [pixels[at], pixels[at + 1], pixels[at + 2]]
    }
    expect(rgb(4, 24)).toEqual([0x14, 0x20, 0x2b]) // the band
    expect(rgb(13.5, 14.1)).toEqual([0xf2, 0xa9, 0x00]) // on the route, between two bends
    expect(rgb(20, 11.6)).toEqual([0xff, 0xff, 0xff]) // the stop's ring
    expect(rgb(20, 9)).toEqual([0x14, 0x20, 0x2b]) // the stop's hollow centre
  })
})

describe('manifest', () => {
  it('is installable: name, standalone, start URL and 192/512 icons (one maskable)', () => {
    const value = manifest() as {
      name: string
      display: string
      start_url: string
      theme_color: string
      icons: { sizes: string; purpose: string }[]
    }
    expect(value.name).toBe('Michelito')
    expect(value.display).toBe('standalone')
    expect(value.start_url).toBe('/')
    expect(value.theme_color).toBe(THEME_COLOR)
    expect(value.icons.map((icon) => icon.sizes)).toEqual(['192x192', '512x512', '512x512'])
    expect(value.icons.some((icon) => icon.purpose === 'maskable')).toBe(true)
  })

  it('lists itself, so the app can tell it is already installed', () => {
    expect(manifest().related_applications).toEqual([{ platform: 'webapp', url: '/manifest.webmanifest' }])
  })

  it('receives PDFs shared from the phone (Web Share Target) as a multipart POST', () => {
    const value = manifest() as {
      share_target: {
        action: string
        method: string
        enctype: string
        params: { files: { name: string; accept: string[] }[] }
      }
    }
    expect(value.share_target).toMatchObject({
      action: SHARE_TARGET,
      method: 'POST',
      enctype: 'multipart/form-data',
    })
    expect(value.share_target.params.files[0].accept).toContain('application/pdf')
  })
})

describe('app shell', () => {
  it('keeps the interface files, never the other font alphabets', () => {
    expect(isShell('index.html')).toBe(true)
    expect(isShell('theme.js')).toBe(true)
    expect(isShell('assets/index-abc.js')).toBe(true)
    expect(isShell('assets/index-abc.css')).toBe(true)
    expect(isShell('icons/icon-192.png')).toBe(true)
    expect(isShell('assets/inter-latin-400-normal-abc.woff2')).toBe(true)
    expect(isShell('assets/inter-cyrillic-400-normal-abc.woff2')).toBe(false)
    expect(isShell('assets/inter-latin-400-normal-abc.woff')).toBe(false)
  })

  it('the worker carries its version and list, and leaves /api alone', () => {
    const source = serviceWorkerSource('v1', ['/', '/assets/a.js'])
    expect(source).toContain(JSON.stringify(`${CACHE_PREFIX}v1`))
    expect(source).toContain('["/","/assets/a.js"]')
    expect(source).toContain("url.pathname.startsWith('/api/')")
    expect(source).not.toMatch(/indexedDB/i)
  })

  it('opens the app from the cached page at once, falling back to the network without it', () => {
    const source = serviceWorkerSource('v1', ['/'])
    const navigate = source.slice(source.indexOf("request.mode === 'navigate'"))
    expect(navigate).toContain('cachedPage().then((page) => page || fetch(request))')
    // Anything else goes to the network first.
    expect(navigate).toContain('fetch(request).catch(() => cachedPage()')
    // The worker is plain JavaScript that parses, with the same test of what a screen is.
    expect(() => new Function(source)).not.toThrow()
    expect(source).toContain(JSON.stringify(APP_ROOTS))
  })

  it('only the app’s own screens open from the cache, not the pages the server writes', () => {
    for (const path of ['/', '/transactions', '/transactions/abc123', '/shared/people/3']) {
      expect(isAppPage(path, APP_ROOTS)).toBe(true)
    }
    for (const path of [
      '/oauth/authorize',
      '/privacy',
      '/.well-known/oauth-authorization-server',
      '/icons/icon-192.png',
      '/share-target',
      '/unknown',
    ]) {
      expect(isAppPage(path, APP_ROOTS)).toBe(false)
    }
  })

  it('knows every screen the router has', () => {
    const app = readFileSync(new URL('../src/App.tsx', import.meta.url), 'utf8')
    const roots = [...app.matchAll(/<Route path="([^"*/:]+)/g)].map((match) => match[1])
    expect(roots.length).toBeGreaterThan(10)
    expect([...new Set(roots)].sort()).toEqual([...APP_ROOTS].sort())
  })

  it('keeps the plain index.html as the page, not the server’s home with its landing', () => {
    const source = serviceWorkerSource('v1', ['/', '/assets/a.js'])
    expect(source).toContain("const PAGE_SOURCE = '/index.html'")
    expect(source).toContain('cache.put(PAGE, response)')
    expect(source).toContain('PRECACHE.filter((path) => path !== PAGE)')
  })

  it('leaves the share target to the network, before looking at the method', () => {
    const source = serviceWorkerSource('v1', ['/'])
    const share = source.indexOf("url.pathname === '/share-target'")
    expect(share).toBeGreaterThan(0)
    expect(share).toBeLessThan(source.indexOf("request.method !== 'GET'"))
  })
})

describe('push', () => {
  const ORIGIN = 'https://michelito.app'

  it('shows the message with its tag, and a single button that opens its own page', () => {
    const shown = notificationOf(
      {
        title: 'Cards',
        body: 'Card ···1234 is due on Monday.',
        tag: 'card_due',
        url: `${ORIGIN}/accounts`,
        actions: [{ action: 'paid', title: 'Paid', url: `${ORIGIN}/#notice=abc` }],
      },
      ORIGIN,
    )
    expect(shown.title).toBe('Cards')
    expect(shown.options.tag).toBe('card_due')
    expect(shown.options.actions).toEqual([{ action: 'paid', title: 'Paid' }])
    expect(clickTarget(shown.options.data, '', ORIGIN)).toBe(`${ORIGIN}/accounts`)
    expect(clickTarget(shown.options.data, 'paid', ORIGIN)).toBe(`${ORIGIN}/#notice=abc`)
  })

  it('never leads outside the app, and survives a message with nothing in it', () => {
    expect(sameOrigin('https://evil.example/x', ORIGIN)).toBe(`${ORIGIN}/`)
    expect(sameOrigin('javascript:alert(1)', ORIGIN)).toBe(`${ORIGIN}/`)
    expect(sameOrigin('/review', ORIGIN)).toBe(`${ORIGIN}/review`)
    const empty = notificationOf({}, ORIGIN)
    expect(empty.title).toBe('Michelito')
    expect(empty.options.actions).toEqual([])
    expect(clickTarget(null, 'paid', ORIGIN)).toBe(`${ORIGIN}/`)
  })

  it('the worker shows pushes and opens their page on a click', () => {
    const source = serviceWorkerSource('v1', ['/'])
    expect(source).toContain("self.addEventListener('push'")
    expect(source).toContain("self.addEventListener('notificationclick'")
    expect(source).toContain('self.registration.showNotification(shown.title, shown.options)')
    expect(() => new Function(source)).not.toThrow()
  })
})

