// Compiles a document of one page, opens it in Chrome and reads computed values, for the specs that only need that.
import assert from 'node:assert/strict'
import {
  compilePage,
  validateSite,
  type CompileOptions,
  type Node,
  type Registry,
  type SiteDocument,
} from '../src/index.ts'
import { sampleRegistry, siteWith } from '../__tests__/kit.ts'
import type { Browser, Page } from '../../tools/src/measure/browser.ts'

const URL = 'https://site.culm.invalid/'
export type Opening = {
  width?: number
  scheme?: 'light' | 'dark'
  forced?: boolean
  centre?: SiteDocument['centreMaxWidth']
  /** The page as it is with scripts off: none is in it. */
  scripts?: false
  /** An image at the end of the page that takes so many ms, so the page is there well before it has loaded. */
  slow?: number
  site?: Partial<SiteDocument>
  compile?: Partial<CompileOptions>
  registry?: Registry
}
/** A picture of 200 by 40, all dark, which the page can ask for. */
export const PICTURE = `${URL}picture.svg`

export async function openDoc(
  browser: Browser,
  nodes: Node[],
  o: Opening,
  run: (p: Page) => Promise<void>,
) {
  const doc = siteWith(nodes, {
    ...o.site,
    ...(o.centre ? { centreMaxWidth: o.centre } : {}),
  })
  const registry = o.registry ?? sampleRegistry()
  assert.deepEqual(validateSite(doc, registry), [])
  const r = compilePage(doc, 'home', {
    registry,
    mode: 'live',
    ...o.compile,
  })
  assert.ok(r.ok, JSON.stringify(!r.ok && r.problems))
  const files = new Map((r.assets ?? []).map(a => [URL + a.path, a.content]))
  const p = await browser.newPage()
  try {
    let asked = 0
    await p.answer(async u => {
      if (u.startsWith(URL + 'slow'))
        await new Promise(r => setTimeout(r, o.slow))
      return u === URL
        ? {
            type: 'text/html',
            body: (o.scripts === false
              ? r.html.replace(/<script[^>]*>.*?<\/script>/gs, '')
              : r.html
            ).replace(
              '</body>',
              o.slow ? `<img src="/slow${asked++}.png"></body>` : '</body>',
            ),
          }
        : files.has(u)
          ? { type: 'text/javascript', body: files.get(u)! }
          : u === PICTURE
            ? {
                type: 'image/svg+xml',
                body: '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="40"><rect width="200" height="40" fill="#123"/></svg>',
              }
            : u === URL + 'favicon.ico' || u.startsWith(URL + 'slow')
              ? { type: 'image/x-icon', body: '' }
              : undefined
    })
    await p.setViewport(o.width ?? 1200, 800)
    await p.setReducedMotion(false)
    await p.setScheme(o.scheme ?? 'light')
    await p.setForcedColors(!!o.forced)
    assert.ok((await p.goto(URL, 15000)).ok)
    await run(p)
    assert.deepEqual(p.errors, [])
  } finally {
    await p.close()
  }
}

/** The computed style of an element, or of its pseudo-element, as plain strings. */
export const css = (p: Page, el: string, props: string[], pseudo = '') =>
  p.evaluate<Record<string, string>>(
    `(() => { const c = getComputedStyle(${el}, ${JSON.stringify(pseudo)} || null); return ${JSON.stringify(props)}.reduce((o, k) => (o[k] = c[k], o), {}) })()`,
  )
/** An element's place and size in the window. */
export const box = (p: Page, el: string) =>
  p.evaluate<{ x: number; y: number; width: number; height: number }>(
    `(() => { const { x, y, width, height } = ${el}.getBoundingClientRect(); return { x, y, width, height } })()`,
  )
/** Moves the mouse to the middle of an element. */
export const hover = async (p: Page, el: string) => {
  const b = await box(p, el)
  await p.pointer(b.x + b.width / 2, b.y + b.height / 2)
}
