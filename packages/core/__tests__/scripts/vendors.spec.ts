import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { test } from 'node:test'
import { transformSync } from 'esbuild'
import { hostVendors } from '../../src/scripts/vendorsHost.ts'
import {
  INLINE_HASHES,
  VENDORS_INTEGRITY,
  VENDORS_PATH,
  VENDORS_SCRIPT,
} from '../../src/scripts/scriptsMin.ts'

type Tag = { src?: string; async?: boolean; attrs: Record<string, string> }

/** A page of one host, with the settings on the script's own tag; what it makes is every script tag it appends to the head. */
function world(
  run: (d: never, w: never) => void,
  settings: Record<string, string>,
  o: { host?: string; seam?: boolean },
) {
  const tags: Tag[] = []
  const d = {
    currentScript: { getAttribute: (k: string) => settings[k] ?? null },
    head: {
      appendChild: (t: Tag) => void tags.push(t),
    },
    createElement: (name: string) => {
      assert.equal(name, 'script')
      const t: Tag = {
        attrs: {},
      }
      return Object.assign(t, {
        setAttribute: (k: string, v: string) => void (t.attrs[k] = v),
      })
    },
  }
  const w: Record<string, unknown> = {
    location: { hostname: o.host ?? 'example.com' },
    ...(o.seam ? { __culmBeaconLocal: 1 } : {}),
  }
  run(d as never, w as never)
  return { tags, w }
}

/** The source and the shipped text, side by side: they must make the same tags and the same globals. */
function rig(
  settings: Record<string, string>,
  o: { host?: string; seam?: boolean } = {},
) {
  const src = world(hostVendors, settings, o)
  const shipped = world(
    (d, w) => new Function('document', 'window', VENDORS_SCRIPT)(d, w),
    settings,
    o,
  )
  assert.equal(JSON.stringify(shipped.tags), JSON.stringify(src.tags))
  assert.deepEqual(Object.keys(shipped.w), Object.keys(src.w))
  return src
}

test('GA4: gtag is a function that pushes its arguments object, the config is queued, and the Google tag loads from the documented host', () => {
  const { tags, w } = rig({ 'data-ga4': 'G-ABCD123456' })
  assert.equal(tags.length, 1)
  assert.equal(
    tags[0]!.src,
    'https://www.googletagmanager.com/gtag/js?id=G-ABCD123456',
  )
  assert.equal(tags[0]!.async, true)
  const layer = w.dataLayer as ArrayLike<unknown>[]
  assert.equal(layer.length, 2)
  // an `arguments` object, not an array: gtag.js ignores a pushed array
  for (const e of layer) assert.ok(!Array.isArray(e))
  assert.deepEqual(Array.from(layer[0]!).slice(0, 1), ['js'])
  assert.ok(Array.from(layer[0]!)[1] instanceof Date)
  assert.deepEqual(Array.from(layer[1]!), ['config', 'G-ABCD123456'])
  assert.equal(typeof w.gtag, 'function')
})

test('GTM: gtm.start is pushed first and gtm.js loads from the documented host', () => {
  const { tags, w } = rig({ 'data-gtm': 'GTM-ABCD123' })
  assert.equal(tags.length, 1)
  assert.equal(
    tags[0]!.src,
    'https://www.googletagmanager.com/gtm.js?id=GTM-ABCD123',
  )
  assert.equal(tags[0]!.async, true)
  const layer = w.dataLayer as { 'gtm.start': number; event: string }[]
  assert.equal(layer.length, 1)
  assert.equal(layer[0]!.event, 'gtm.js')
  assert.equal(typeof layer[0]!['gtm.start'], 'number')
})

test('GA4 and GTM together share one dataLayer', () => {
  const { tags, w } = rig({ 'data-ga4': 'G-ABCD1234', 'data-gtm': 'GTM-ABCD' })
  assert.equal(tags.length, 2)
  assert.equal((w.dataLayer as unknown[]).length, 3)
})

test('Meta Pixel: fbq is the documented stub (queue, push, loaded, version), init and PageView are queued, and fbevents.js loads', () => {
  const { tags, w } = rig({ 'data-meta-pixel': '123456789012345' })
  assert.equal(tags.length, 1)
  assert.equal(tags[0]!.src, 'https://connect.facebook.net/en_US/fbevents.js')
  assert.equal(tags[0]!.async, true)
  const fbq = w.fbq as unknown as {
    queue: ArrayLike<unknown>[]
    push: unknown
    loaded: boolean
    version: string
  }
  assert.equal(typeof fbq, 'function')
  assert.equal(fbq.push, fbq)
  assert.equal(w._fbq, fbq)
  assert.equal(fbq.loaded, true)
  assert.equal(fbq.version, '2.0')
  assert.deepEqual(
    fbq.queue.map(a => Array.from(a)),
    [
      ['init', '123456789012345'],
      ['track', 'PageView'],
    ],
  )
  // the real script replaces the stub: callMethod takes the queue's place
  const called: unknown[][] = []
  ;(fbq as unknown as { callMethod: (...a: unknown[]) => void }).callMethod = (
    ...a
  ) => void called.push(a)
  ;(w.fbq as (...a: unknown[]) => void)('track', 'Lead')
  assert.deepEqual(called, [['track', 'Lead']])
})

test('Fathom: its script loads with the site ID, and history page views are its own (data-spa auto)', () => {
  const { tags } = rig({ 'data-fathom': 'ABCDEFGH' })
  assert.equal(tags.length, 1)
  assert.equal(tags[0]!.src, 'https://cdn.usefathom.com/script.js')
  assert.deepEqual(tags[0]!.attrs, {
    'data-site': 'ABCDEFGH',
    'data-spa': 'auto',
  })
})

test('Cloudflare: its beacon loads with the token as it documents, in data-cf-beacon', () => {
  const { tags } = rig({
    'data-cloudflare': '0123456789abcdef0123456789abcdef',
  })
  assert.equal(tags.length, 1)
  assert.equal(
    tags[0]!.src,
    'https://static.cloudflareinsights.com/beacon.min.js',
  )
  assert.deepEqual(JSON.parse(tags[0]!.attrs['data-cf-beacon']!), {
    token: '0123456789abcdef0123456789abcdef',
  })
})

test('a vendor with no setting is not started, and nothing is made of nothing', () => {
  const { tags, w } = rig({})
  assert.deepEqual(tags, [])
  assert.deepEqual(Object.keys(w), ['location'])
  const one = rig({ 'data-fathom': 'ABCDEFGH' })
  assert.equal(one.w.dataLayer, undefined)
  assert.equal(one.w.fbq, undefined)
})

test('on a local address nothing starts, until a test sets the seam', () => {
  for (const host of [
    '',
    'localhost',
    '0.0.0.0',
    '127.0.0.1',
    '127.0.0.2',
    '127.0.0.10',
    '::1',
    '[::1]',
    'site.localhost',
  ]) {
    assert.deepEqual(
      rig({ 'data-fathom': 'ABCDEFGH' }, { host }).tags,
      [],
      host || '(empty)',
    )
    assert.equal(
      rig({ 'data-fathom': 'ABCDEFGH' }, { host, seam: true }).tags.length,
      1,
      host || '(empty)',
    )
  }
  for (const host of ['notlocalhost', 'localhost.evil.com', '128.0.0.1'])
    assert.equal(rig({ 'data-fathom': 'ABCDEFGH' }, { host }).tags.length, 1)
})

test('the shipped file is ES2017, has no markup writes, its hash is no inline hash, and sits at its path', () => {
  assert.equal(VENDORS_PATH, '_culm/vendors.js')
  const out = (target: string) =>
    transformSync(VENDORS_SCRIPT, { target, minify: false }).code
  assert.equal(out('es2017'), out('esnext'))
  assert.equal(
    VENDORS_INTEGRITY,
    `sha256-${createHash('sha256').update(VENDORS_SCRIPT).digest('base64')}`,
  )
  assert.ok(!INLINE_HASHES.includes(VENDORS_INTEGRITY))
  assert.match(VENDORS_SCRIPT, /^\(function/)
  assert.doesNotMatch(
    VENDORS_SCRIPT,
    /eval|Function\(|innerHTML|document\.write|\?\.|\?\?/,
  )
})

type ConsentEl = {
  hidden: boolean
  offsetHeight: number
  attrs: Record<string, string>
  focused: number
  contains: (node: unknown) => boolean
  setAttribute: (k: string, v: string) => void
  getAttribute: (k: string) => string | null
  focus: (opts?: unknown) => void
}

/** A consent-mode DOM harness running either `hostVendors` or the shipped `VENDORS_SCRIPT`. */
function consentRig(
  run: (d: never, w: never) => void,
  o: {
    stored?: string
    throwStorage?: boolean
    hasBanner?: boolean
    bannerHeight?: number
    host?: string
    fontsReady?: Promise<unknown>
  } = {},
) {
  const tags: Tag[] = []
  const store = new Map<string, string>(
    o.stored !== undefined ? [['culm-consent', o.stored]] : [],
  )
  const dListeners = new Map<string, ((e?: unknown) => void)[]>()
  const wListeners = new Map<string, ((e?: unknown) => void)[]>()
  let reloads = 0
  let firstBtnFocused = 0
  const mainFocused: unknown[] = []
  let banner: ConsentEl | null =
    o.hasBanner === false
      ? null
      : {
          hidden: true,
          offsetHeight: o.bannerHeight ?? 64,
          attrs: {},
          focused: 0,
          contains: node => node === acceptBtn || node === banner,
          setAttribute(k, v) {
            this.attrs[k] = v
          },
          getAttribute(k) {
            return this.attrs[k] ?? null
          },
          focus() {
            this.focused++
          },
        }
  const acceptBtn = {
    getAttribute: (k: string) => (k === 'data-culm-consent' ? 'granted' : null),
    focus: () => void firstBtnFocused++,
  }
  const mainEl = {
    attrs: {} as Record<string, string>,
    setAttribute(k: string, v: string) {
      this.attrs[k] = v
    },
    focus(opts?: unknown) {
      mainFocused.push(opts ?? true)
    },
  }
  const rootStyle = { paddingBottom: '', scrollPaddingBottom: '' }
  const settings: Record<string, string> = {
    'data-fathom': 'ABCDEFGH',
    'data-consent': 'ask',
  }
  const d: Record<string, unknown> = {
    currentScript: { getAttribute: (k: string) => settings[k] ?? null },
    activeElement: null as unknown,
    documentElement: { style: rootStyle },
    head: { appendChild: (t: Tag) => void tags.push(t) },
    createElement: (name: string) => {
      assert.equal(name, 'script')
      const t: Tag = { attrs: {} }
      return Object.assign(t, {
        setAttribute: (k: string, v: string) => void (t.attrs[k] = v),
      })
    },
    querySelector: (sel: string) =>
      sel === '.s-consent'
        ? banner
        : sel === 'main'
          ? mainEl
          : sel === '.s-consent button'
            ? banner
              ? acceptBtn
              : null
            : null,
    addEventListener: (t: string, f: (e?: unknown) => void) =>
      dListeners.set(t, [...(dListeners.get(t) ?? []), f]),
    ...(o.fontsReady ? { fonts: { ready: o.fontsReady } } : {}),
  }
  const localStorage = {
    getItem: (k: string) => {
      if (o.throwStorage) throw new Error('blocked')
      return store.get(k) ?? null
    },
    setItem: (k: string, v: string) => {
      if (o.throwStorage) throw new Error('blocked')
      store.set(k, v)
    },
    removeItem: (k: string) => {
      if (o.throwStorage) throw new Error('blocked')
      store.delete(k)
    },
  }
  const w: Record<string, unknown> = {
    location: {
      hostname: o.host ?? 'example.com',
      reload: () => void reloads++,
    },
    addEventListener: (t: string, f: (e?: unknown) => void) =>
      wListeners.set(t, [...(wListeners.get(t) ?? []), f]),
  }
  if (o.throwStorage)
    Object.defineProperty(w, 'localStorage', {
      get() {
        throw new Error('SecurityError')
      },
    })
  else w.localStorage = localStorage
  run(d as never, w as never)
  const click = (attrVal: string | null) => {
    let prevented = false
    const matched = {
      getAttribute: (k: string) => (k === 'data-culm-consent' ? attrVal : null),
    }
    const e = {
      target: { closest: () => matched },
      preventDefault: () => void (prevented = true),
    }
    dListeners.get('click')?.forEach(f => f(e))
    return prevented
  }
  return {
    tags,
    store,
    rootStyle,
    mainEl,
    d,
    localStorage,
    get banner() {
      return banner
    },
    setBanner(b: ConsentEl | null) {
      banner = b
    },
    get reloads() {
      return reloads
    },
    get firstBtnFocused() {
      return firstBtnFocused
    },
    get mainFocused() {
      return mainFocused
    },
    click,
    nav: () => dListeners.get('culm:nav')?.forEach(f => f()),
    resize: () => wListeners.get('resize')?.forEach(f => f()),
    storage: (e: {
      key: string | null
      newValue: string | null
      storageArea?: unknown
    }) => wListeners.get('storage')?.forEach(f => f(e)),
  }
}

const bothConsent =
  (
    fn: (
      make: (
        o?: Parameters<typeof consentRig>[1],
      ) => ReturnType<typeof consentRig>,
      kind: string,
    ) => void | Promise<void>,
  ) =>
  async () => {
    await fn(o => consentRig(hostVendors, o), 'source')
    await fn(
      o =>
        consentRig(
          (d, w) => new Function('document', 'window', VENDORS_SCRIPT)(d, w),
          o,
        ),
      'shipped',
    )
  }

test(
  'data-consent="ask": unchosen shows banner and pads root; Accept starts once, stores choice, hides banner and restores focus; Decline when granted reloads; #culm-consent reopens',
  bothConsent(make => {
    const r = make({ bannerHeight: 72 })
    assert.deepEqual(r.tags, [])
    assert.equal(r.banner!.hidden, false)
    assert.equal(r.rootStyle.paddingBottom, '72px')
    assert.equal(r.rootStyle.scrollPaddingBottom, '72px')

    // S21: invalid data-culm-consent values are ignored without clearing or starting
    r.click('bogus')
    r.click('')
    assert.deepEqual(r.tags, [])
    assert.equal(r.store.get('culm-consent'), undefined)
    assert.equal(r.banner!.hidden, false)

    // Accept while focus sits inside the banner restores focus to <main>
    r.d.activeElement = r.banner
    r.click('granted')
    assert.equal(r.tags.length, 1)
    assert.equal(r.store.get('culm-consent'), 'granted')
    assert.equal(r.banner!.hidden, true)
    assert.equal(r.rootStyle.paddingBottom, '')
    assert.equal(r.rootStyle.scrollPaddingBottom, '')
    assert.equal(r.mainEl.attrs.tabindex, '-1')
    assert.deepEqual(r.mainFocused, [{ preventScroll: true }])

    // #culm-consent link reopens the prompt and focuses its first button without reloading
    assert.equal(r.click(null), true)
    assert.equal(r.store.has('culm-consent'), false)
    assert.equal(r.banner!.hidden, false)
    assert.equal(r.rootStyle.paddingBottom, '72px')
    assert.equal(r.firstBtnFocused, 1)
    assert.equal(r.reloads, 0)

    // Accepting again does not start vendors a second time
    r.click('granted')
    assert.equal(r.tags.length, 1)
    assert.equal(r.banner!.hidden, true)

    // Withdrawing consent after vendors already ran persists denied and reloads
    r.click('denied')
    assert.equal(r.store.get('culm-consent'), 'denied')
    assert.equal(r.reloads, 1)
  }),
)

test(
  'data-consent="ask": Decline before Accept stores denied and never reloads; stored choice & broken storage behave cleanly; culm:nav re-paints and clears stale padding when banner disappears',
  bothConsent(make => {
    const r = make({ bannerHeight: 60 })
    r.click('denied')
    assert.deepEqual(r.tags, [])
    assert.equal(r.store.get('culm-consent'), 'denied')
    assert.equal(r.banner!.hidden, true)
    assert.equal(r.reloads, 0)

    // Stored granted starts immediately; stored denied hides; invalid stored value re-prompts
    const granted = make({ stored: 'granted' })
    assert.equal(granted.tags.length, 1)
    assert.equal(granted.banner!.hidden, true)
    const denied = make({ stored: 'denied' })
    assert.equal(denied.tags.length, 0)
    assert.equal(denied.banner!.hidden, true)
    const bogus = make({ stored: 'maybe' })
    assert.equal(bogus.tags.length, 0)
    assert.equal(bogus.banner!.hidden, false)

    // Storage throwing keeps choice for this document across culm:nav
    const noStorage = make({ throwStorage: true })
    assert.equal(noStorage.banner!.hidden, false)
    noStorage.click('granted')
    assert.equal(noStorage.tags.length, 1)
    noStorage.banner!.hidden = false
    noStorage.nav()
    assert.equal(noStorage.banner!.hidden, true)

    // B26: swapping to a page without .s-consent clears stale padding
    const drop = make({ bannerHeight: 80 })
    assert.equal(drop.rootStyle.paddingBottom, '80px')
    drop.setBanner(null)
    drop.nav()
    assert.equal(drop.rootStyle.paddingBottom, '')
    assert.equal(drop.rootStyle.scrollPaddingBottom, '')
  }),
)

test(
  'data-consent="ask": pad re-measures on resize and document.fonts.ready; storage event syncs consent across tabs',
  bothConsent(async make => {
    let resolveFonts!: () => void
    const fontsReady = new Promise<void>(res => {
      resolveFonts = res
    })
    const r = make({ bannerHeight: 50, fontsReady })
    assert.equal(r.rootStyle.paddingBottom, '50px')

    // Webfont reflow changes banner height; document.fonts.ready re-pads
    r.banner!.offsetHeight = 90
    resolveFonts()
    await fontsReady
    await new Promise(res => setImmediate(res))
    assert.equal(r.rootStyle.paddingBottom, '90px')
    assert.equal(r.rootStyle.scrollPaddingBottom, '90px')

    // Window resize re-pads
    r.banner!.offsetHeight = 104
    r.resize()
    assert.equal(r.rootStyle.paddingBottom, '104px')

    // Unrelated storage key or different storageArea is ignored
    r.storage({ key: 'culm-scheme', newValue: 'dark' })
    r.storage({
      key: 'culm-consent',
      newValue: 'granted',
      storageArea: {},
    })
    assert.equal(r.tags.length, 0)
    assert.equal(r.banner!.hidden, false)

    // Cross-tab Accept starts vendors and hides banner without writing storage back
    r.storage({
      key: 'culm-consent',
      newValue: 'granted',
      storageArea: r.localStorage,
    })
    assert.equal(r.tags.length, 1)
    assert.equal(r.banner!.hidden, true)
    assert.equal(r.rootStyle.paddingBottom, '')
    assert.equal(r.store.has('culm-consent'), false)

    // Cross-tab clear (key: null) re-shows banner and re-pads
    r.storage({ key: null, newValue: null, storageArea: r.localStorage })
    assert.equal(r.banner!.hidden, false)
    assert.equal(r.rootStyle.paddingBottom, '104px')

    // Cross-tab Decline after vendors ran reloads this tab
    r.storage({
      key: 'culm-consent',
      newValue: 'denied',
      storageArea: r.localStorage,
    })
    assert.equal(r.reloads, 1)

    // Cross-tab Decline before vendors ran just hides banner (no reload)
    const fresh = make({ bannerHeight: 60 })
    fresh.storage({
      key: 'culm-consent',
      newValue: 'denied',
      storageArea: fresh.localStorage,
    })
    assert.equal(fresh.tags.length, 0)
    assert.equal(fresh.banner!.hidden, true)
    assert.equal(fresh.reloads, 0)
  }),
)
