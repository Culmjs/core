// A compiled surface carries no style attribute, so a page whose policy has `style-src 'self'` and no `'unsafe-inline'` draws it whole.
import test, { after, before } from 'node:test'
import assert from 'node:assert/strict'
import { compileSurface } from '@culmjs/core'
import {
  linkedNodes,
  PROFILE,
  styledNodes,
  surfaceDoc,
  surfaceRegistry,
} from '../../core/__tests__/surfaceKit.ts'
import { fullState } from '../__tests__/kit.ts'
import type { Patch, PatchElement } from '../src/index.ts'
import {
  openBrowser,
  type Browser,
  type Page,
} from '../../tools/src/measure/browser.ts'

const ORIGIN = 'https://csp.culm.invalid'
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/iZk9HQAAAABJRU5ErkJggg==',
  'base64',
)
const POLICY =
  "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; font-src 'self'"
// no inline script, style or style attribute: the page itself must pass the policy it tests
const PAGE = `<!doctype html><html><head><meta charset="utf-8"><link rel="stylesheet" href="/page.css"></head><body><div id="host"></div><script type="module" src="/boot.js"></script></body></html>`
const BOOT = `document.addEventListener('securitypolicyviolation', e => (window.violations ??= []).push(e.effectiveDirective + ' ' + e.blockedURI))
const { mountSurface } = await import('${ORIGIN}/mount.js')
window.view = mountSurface(document.getElementById('host'), { onAction() {} })
window.ready = true`
// JSON.parse keeps an own `__proto__` key that an object literal would turn into a prototype
const lit = (v: unknown) => `JSON.parse(${JSON.stringify(JSON.stringify(v))})`
// what the page's computed style must hold the same, as a style attribute and as a class
const PROPS = [
  'fill',
  'stroke',
  'stroke-width',
  'stop-color',
  'margin-inline-start',
  'margin-inline-end',
  'flex-shrink',
  'display',
  'aspect-ratio',
]

let browser: Browser
let page: Page
before(async () => {
  const o = await openBrowser()
  assert.ok(o.ok, o.ok ? '' : JSON.stringify(o.problems))
  browser = o.browser
  page = await browser.newPage()
  const mountJs = (await import('node:fs')).readFileSync(
    new URL('../src/mount.js', import.meta.url),
    'utf8',
  )
  let policy: string | undefined
  Object.assign(page, {
    // the policy of the next page, set by `load`
    setPolicy: (p?: string) => (policy = p),
  })
  await page.answer(async url => {
    const path = url.startsWith(ORIGIN) ? url.slice(ORIGIN.length) : ''
    if (path === '/favicon.ico')
      return { status: 204, type: 'image/x-icon', body: '' }
    if (path.startsWith('/page') && !path.endsWith('.css'))
      return { type: 'text/html', body: PAGE, ...(policy && { policy }) }
    if (path === '/page.css')
      return { type: 'text/css', body: '#host{width:900px}body{margin:0}' }
    if (path === '/boot.js') return { type: 'text/javascript', body: BOOT }
    if (path === '/mount.js') return { type: 'text/javascript', body: mountJs }
    if (path.startsWith('/f/')) return { type: 'image/png', body: PNG }
    return undefined
  })
})
after(async () => {
  await browser?.close()
})

let loads = 0
const load = async (policy?: string) => {
  ;(page as unknown as { setPolicy(p?: string): void }).setPolicy(policy)
  await page.setViewport(1400, 900)
  const r = await page.goto(`${ORIGIN}/page${loads++}`, 15_000)
  assert.ok(r.ok, r.problem)
  for (let i = 0; i < 50 && !(await page.evaluate('window.ready')); i++)
    await new Promise(r => setTimeout(r, 100))
  assert.equal(await page.evaluate('window.ready'), true)
}

const compiled = (): Patch & { css: string } => {
  const c = compileSurface(surfaceDoc(...styledNodes(), ...linkedNodes()), {
    registry: surfaceRegistry(),
    profile: { ...PROFILE, elements: 400 },
    links: { page: s => s, file: id => `/f/${id}` },
  })
  assert.ok(c.ok, JSON.stringify(!c.ok && c.problems))
  return fullState(c)
}

/** The patch as the style attributes it replaced: each `s-at<hash>` class is its rule's declarations as a `style`, and the rule is gone. */
const restyled = (state: Patch & { css: string }): Patch => {
  const styles = new Map<string, string>()
  const css = state.css.replace(/\.(s-at[\w-]+)\{([^}]*)\}/g, (_, c, body) => {
    styles.set(c, body.replaceAll('!important', ''))
    return ''
  })
  const nodes = structuredClone(state.nodes)
  const put = (e: PatchElement) => {
    const own = (e.attrs.class ?? '').split(' ')
    const at = own.filter(c => styles.has(c))
    if (at.length) {
      e.attrs.style = at.map(c => styles.get(c)).join(';')
      e.attrs.class = own.filter(c => !styles.has(c)).join(' ')
      if (!e.attrs.class) delete e.attrs.class
    }
    for (const c of e.content) if (typeof c === 'object' && 'tag' in c) put(c)
  }
  Object.values(nodes).forEach(put)
  return { ...state, css, nodes }
}

const computed = () =>
  page.evaluate<
    string[][]
  >(`(() => [...document.getElementById('host').shadowRoot.querySelectorAll('*')].map(e => {
    const c = getComputedStyle(e)
    return [e.localName + ':' + (e.getAttribute('data-id') ?? ''), ...${JSON.stringify(PROPS)}.map(p => p + '=' + c.getPropertyValue(p))]
  }))()`)

test('a compiled surface draws the same with each class put back as a style attribute', async () => {
  const state = compiled()
  const used = JSON.stringify(state.nodes).match(/s-at[\w-]+/g) ?? []
  assert.ok(new Set(used).size >= 8, used.join())
  assert.doesNotMatch(JSON.stringify(state.nodes), /"style"/)

  await load()
  await page.evaluate(`window.view.patch(${lit(state)})`)
  const asClasses = await computed()
  assert.equal(
    await page.evaluate(
      `document.getElementById('host').shadowRoot.querySelectorAll('[style]:not([role=status])').length`,
    ),
    0,
  )

  await load()
  await page.evaluate(`window.view.patch(${lit(restyled(state))})`)
  assert.ok(
    (await page.evaluate<number>(
      `document.getElementById('host').shadowRoot.querySelectorAll('[style]:not([role=status])').length`,
    )) >= 8,
  )
  assert.deepEqual(await computed(), asClasses)
  // the control: the classes with no rules draw differently
  await load()
  await page.evaluate(
    `window.view.patch(${lit({ ...state, css: state.css.replace(/\.s-at[\w-]+\{[^}]*\}/g, '') })})`,
  )
  assert.notDeepEqual(await computed(), asClasses)
  // the comparison reads something: the stroked path and the gradient stops are painted
  const flat = JSON.stringify(asClasses)
  assert.match(flat, /stroke-width=2px/)
  assert.match(flat, /stop-color=rgb/)
  assert.match(flat, /margin-inline-end=\d/)
})

test("style-src 'self' alone: no violation, and the shapes paint", async () => {
  await load(POLICY)
  await page.evaluate(`window.view.patch(${lit(compiled())})`)
  assert.deepEqual(await page.evaluate('window.violations ?? []'), [])
  assert.deepEqual(page.errors, [])
  const strokes = await page.evaluate<string[]>(
    `[...document.getElementById('host').shadowRoot.querySelectorAll('svg, path')].map(e => getComputedStyle(e).stroke)`,
  )
  assert.ok(
    strokes.some(s => s !== 'none'),
    strokes.join(),
  )
  // the line that reads changes out is hidden through `style.cssText`, which the policy lets a script set
  assert.deepEqual(
    await page.evaluate(`(() => {
      const c = getComputedStyle(document.getElementById('host').shadowRoot.querySelector('[role=status]'))
      return ['position', 'top', 'left', 'width', 'height', 'overflow', 'clip-path'].map(p => c.getPropertyValue(p))
    })()`),
    ['absolute', '0px', '0px', '1px', '1px', 'hidden', 'inset(50%)'],
  )
  // the control: with the policy in force, a style attribute is refused
  const blocked = await page.evaluate<string[]>(`(() => {
    const seen = []
    document.addEventListener('securitypolicyviolation', e => seen.push(e.effectiveDirective))
    const d = document.createElement('div')
    d.setAttribute('style', 'color:red')
    document.body.append(d)
    return new Promise(r => setTimeout(() => r(seen), 100))
  })()`)
  assert.ok(blocked.length)
})
