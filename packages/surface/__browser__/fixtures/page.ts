// A product page with the mount loaded, in one headless Chrome; no network, every request answered here.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import {
  openBrowser,
  type Browser,
  type Page,
} from '../../../tools/src/measure/browser.ts'
import { renderClient } from '../../../../scripts/build-client.ts'
import type { Patch, SurfaceEvent } from '../../src/index.ts'

// built on the first request, then kept
let client: string | undefined
export const ORIGIN = 'https://product.culm.invalid'
export type ProductPage = {
  rules?: string
  policy?: string
  width?: number
  wrap?: 'div' | 'dialog'
  dir?: 'rtl'
  hosts?: string[]
  below?: number
  /** A `<base href>` in the head. */
  base?: string
  /** The published mount of beta.10 (`mount-beta10.js`) in place of this release's; `once`: for the first load only. */
  mount?: 'beta.10' | 'beta.10 once'
  /** Code of the page's own, after the mount is loaded. */
  script?: string
}
export type Product = {
  page: Page
  /** Every address the page asked for, in order. */
  requests: string[]
  /** The product page: `#parent` > one `div` per host (default `['host']`), `below` px of filler after it; `/mount.js` loaded and `window.mountSurface`, `window.events = []`, `window.views = {}` set. */
  load(o?: ProductPage): Promise<void>
  /** `views[host] = mountSurface(el, { onAction: e => events.push({ host, ...e }) })`, then `window.root = el.shadowRoot` for `host`. */
  mount(host?: string): Promise<void>
  /** `views[host].patch(patch)`; a throw fails the test. */
  send(patch: Patch, host?: string): Promise<boolean>
  /** The message `views[host].patch` threw, or undefined. */
  throws(patch: unknown, host?: string): Promise<string | undefined>
  /** What was reported, without the id of each and the state it was made on (`raw` keeps the state: events.spec.ts). */
  events(raw?: boolean): Promise<(SurfaceEvent & { host: string })[]>
  /** The shadow root of `host` as data: elements as `[namespace, localName, sorted [name, value][], children]`, text as itself; `ignore` names attributes left out. */
  /** What the shadow root holds, without the line that says changes aloud (a11y.spec.ts). */
  dom(host?: string, ignore?: string[]): Promise<unknown>
  /** The same shape for `writeHtml(tree)` parsed by a `template` in the page: Chrome's own parser, for comparison only. */
  parsed(html: string, ignore?: string[]): Promise<unknown>
  close(): Promise<void>
}

const OLD_MOUNT = new URL('./mount-beta10.js', import.meta.url)
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/iZk9HQAAAABJRU5ErkJggg==',
  'base64',
)
// the page code that reads a shadow root as data, shared by `dom` and `parsed`
const WALK = `const walk = (n, ignore) => n.nodeType === 3 ? n.data : [n.namespaceURI, n.localName,
  [...n.attributes].filter(a => !ignore.includes(a.name)).map(a => [a.name, a.value]).sort((a, b) => a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0),
  [...n.childNodes].map(c => walk(c, ignore))]`
// JSON.parse keeps an own `__proto__` key that an object literal would turn into a prototype
const lit = (v: unknown) => `JSON.parse(${JSON.stringify(JSON.stringify(v))})`

export async function openProduct(): Promise<Product> {
  const o = await openBrowser()
  assert.ok(o.ok, o.ok ? '' : JSON.stringify(o.problems))
  const browser: Browser = o.browser
  const page = await browser.newPage()
  const mountJs = readFileSync(
    new URL('../../src/mount.js', import.meta.url),
    'utf8',
  )
  const requests: string[] = []
  let body = ''
  let policy: string | undefined
  let loads = 0
  let old: ProductPage['mount']
  await page.answer(async url => {
    // full Chrome asks for the favicon of every page itself (the headless shell does not): the page did not ask, so it is answered and not listed
    if (url === `${ORIGIN}/favicon.ico`)
      return { status: 204, type: 'image/x-icon', body: '' }
    requests.push(url)
    const path = url.startsWith(ORIGIN) ? url.slice(ORIGIN.length) : ''
    if (path.startsWith('/page'))
      return { type: 'text/html', body, ...(policy && { policy }) }
    if (path === '/mount.js') {
      const body = old ? readFileSync(OLD_MOUNT, 'utf8') : mountJs
      if (old === 'beta.10 once') old = undefined
      return { type: 'text/javascript', body }
    }
    if (path === '/client.js')
      return {
        type: 'text/javascript',
        body: (client ??= await renderClient()),
      }
    if (path.startsWith('/f/')) return { type: 'image/png', body: PNG }
    if (path.startsWith('/fonts/'))
      return { type: 'font/woff2', body: new Uint8Array([119, 79, 70, 50]) }
    return undefined
  })
  const p: Product = {
    page,
    requests,
    async load(more = {}) {
      const hosts = more.hosts ?? ['host']
      policy = more.policy
      old = more.mount
      body = `<!doctype html><html${more.dir ? ` dir="${more.dir}"` : ''}><head><meta charset="utf-8">${more.base ? `<base href="${more.base}">` : ''}<style>body{margin:0}${more.rules ?? ''}</style></head><body><${more.wrap ?? 'div'} id="parent"${more.wrap === 'dialog' ? ' open' : ''}>${hosts
        .map(
          h =>
            `<div id="${h}" data-host style="width:${more.width ?? 1200}px"></div>`,
        )
        .join(
          '',
        )}</${more.wrap ?? 'div'}><div style="height:${more.below ?? 0}px"></div><script type="module">import { mountSurface } from '${ORIGIN}/mount.js'
window.mountSurface = mountSurface
window.events = []
window.views = {}
${more.script ?? ''}
</script></body></html>`
      await page.setViewport(1400, 900)
      const r = await page.goto(`${ORIGIN}/page${loads++}`, 15_000)
      assert.ok(r.ok, r.problem)
      assert.equal(
        await page.evaluate('typeof window.mountSurface'),
        'function',
      )
    },
    async mount(host = 'host') {
      await page.evaluate(`{
        const host = ${JSON.stringify(host)}
        const el = document.querySelector('[data-host]#' + host)
        window.views[host] = window.mountSurface(el, { onAction: e => window.events.push({ host, ...e }) })
        window.root = el.shadowRoot
      }`)
    },
    send: (patch, host = 'host') =>
      page.evaluate(
        `window.views[${JSON.stringify(host)}].patch(${lit(patch)})`,
      ),
    throws: (patch, host = 'host') =>
      page.evaluate(`(() => {
        try { window.views[${JSON.stringify(host)}].patch(${lit(patch)}) } catch (e) { return String(e.message) }
      })()`),
    events: raw =>
      page.evaluate(
        raw
          ? 'window.events.map(({ id, ...e }) => e)'
          : 'window.events.map(({ id, surface, v, revision, ...e }) => e)',
      ),
    dom: (host = 'host', ignore = []) =>
      page.evaluate(`(() => { ${WALK}
        return [...document.querySelector('[data-host]#' + ${JSON.stringify(host)}).shadowRoot.childNodes].filter(c => c.role !== 'status').map(c => walk(c, ${lit(ignore)})) })()`),
    parsed: (html, ignore = []) =>
      page.evaluate(`(() => { ${WALK}
        const t = document.createElement('template')
        t.innerHTML = ${JSON.stringify(html)}
        return [...t.content.childNodes].map(c => walk(c, ${lit(ignore)})) })()`),
    close: () => browser.close(),
  }
  return p
}
