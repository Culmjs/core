// The computed style of every element of a page, read in a browser under each scheme, width and forced state, to compare two compiles of one document.
import type { Browser, Page } from '../../tools/src/measure/browser.ts'

const URL = 'https://site.culm.invalid/'
export const WIDTHS = [1280, 1000, 700, 620, 390] as const
const PSEUDO = [
  '',
  '::before',
  '::after',
  '::placeholder',
  '::marker',
  '::details-content',
  '::backdrop',
]

/** Each state pseudo-class matches every element (and `[open]` every element): one pass reads every state layer on at once. */
export const forced = (css: string) =>
  css
    .replace(
      /:(hover|focus-visible|focus-within|focus|active|checked|user-invalid|invalid|disabled|popover-open)(?![\w-])/g,
      ':is(*)',
    )
    .replace(/\[open\]/g, ':is(*)')

// a short hash of each element's style, in document order; on a difference the caller reads the element in full
const READ = `(() => {
  const h = s => { let a = 0x811c9dc5, b = 0x01000193; for (let i = 0; i < s.length; i++) { a = Math.imul(a ^ s.charCodeAt(i), 16777619); b = Math.imul(b + s.charCodeAt(i), 2654435761) } return (a >>> 0).toString(36) + (b >>> 0).toString(36) }
  const out = []
  for (const el of document.querySelectorAll('*'))
    for (const pe of ${JSON.stringify(PSEUDO)}) {
      const cs = getComputedStyle(el, pe || null)
      let s = ''
      // custom properties are listed in no fixed order
      for (const k of [...cs].sort()) s += k + ':' + cs.getPropertyValue(k) + ';'
      out.push(h(s))
    }
  return JSON.stringify(out)
})()`

const FULL = (i: number) => `(() => {
  const els = [...document.querySelectorAll('*')], pe = ${JSON.stringify(PSEUDO)}
  const el = els[Math.floor(${i} / pe.length)], cs = getComputedStyle(el, pe[${i} % pe.length] || null)
  const o = {}
  for (let k = 0; k < cs.length; k++) o[cs[k]] = cs.getPropertyValue(cs[k])
  return JSON.stringify({ el: el.outerHTML.slice(0, 120), pe: pe[${i} % pe.length], o })
})()`

async function settle(p: Page) {
  await p.evaluate(
    `new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))`,
  )
  // a transition or a loop shows its end value, or its start for one that never ends, at the same instant on both pages;
  // finishing one can start another on a child that inherits, so repeat until none is left (bounded: a loop is paused)
  await p.evaluate(
    `(async () => {
      // a closed details' content is styled only when it is read, and that read starts its transitions: read it first, so they are finished too
      const left = () => {
        document.querySelectorAll('*').forEach(e => getComputedStyle(e).color)
        return document.getAnimations().filter(a => a.playState === 'running')
      }
      for (let n = 0; n < 10 && left().length; n++) {
        left().forEach(a => { try { a.finish() } catch { a.pause(); a.currentTime = 0 } })
        await new Promise(r => requestAnimationFrame(r))
      }
    })()`,
  )
}

export type Looks = { key: string; hashes: string[] }[]

/** Opens the page and reads every element's style in light and dark, at each width, with the states as they are and then all on. */
export async function looks(
  browser: Browser,
  html: string,
  assets: { path: string; content: string }[] = [],
  each?: (p: Page, key: string, hashes: string[]) => Promise<void>,
): Promise<Looks> {
  const files = new Map(assets.map(a => [URL + a.path, a.content]))
  const p = await browser.newPage()
  try {
    await p.answer(async u =>
      u === URL
        ? { type: 'text/html', body: html }
        : files.has(u)
          ? { type: 'text/javascript', body: files.get(u)! }
          : { status: 404, type: 'text/plain', body: '' },
    )
    await p.setReducedMotion(false)
    await p.setViewport(WIDTHS[0], 800)
    const r = await p.goto(URL, 30000)
    if (!r.ok) throw new Error(`the page did not load: ${r.problem}`)
    await p.evaluate(
      `window.__css = [...document.querySelectorAll('style')].map(s => s.textContent)`,
    )
    const out: Looks = []
    for (const scheme of ['light', 'dark'] as const) {
      await p.setScheme(scheme)
      for (const w of WIDTHS) {
        await p.setViewport(w, 800)
        for (const all of [false, true]) {
          await p.evaluate(
            `document.querySelectorAll('style').forEach((s, i) => { s.textContent = ${all} ? (${forced.toString()})(window.__css[i]) : window.__css[i] })`,
          )
          await settle(p)
          const key = `${scheme} ${w}px ${all ? 'every state on' : 'at rest'}`
          const hashes = JSON.parse(await p.evaluate<string>(READ)) as string[]
          out.push({ key, hashes })
          await each?.(p, key, hashes)
        }
      }
    }
    return out
  } finally {
    await p.close()
  }
}

/** The first element whose style differs between two reads, in full, for a message. */
export async function firstDifference(
  browser: Browser,
  pages: { html: string; assets?: { path: string; content: string }[] }[],
  key: string,
  at: number,
): Promise<string> {
  const read: string[] = []
  for (const page of pages)
    await looks(browser, page.html, page.assets, async (p, k) => {
      if (k === key) read.push(await p.evaluate<string>(FULL(at)))
    })
  const [a, b] = read.map(r => JSON.parse(r)) as {
    el: string
    pe: string
    o: Record<string, string>
  }[]
  const props = Object.keys({ ...a!.o, ...b!.o }).filter(
    k => a!.o[k] !== b!.o[k],
  )
  return `${key}: ${a!.el}${a!.pe} differs in ${props.map(k => `${k} (${a!.o[k]} / ${b!.o[k]})`).join(', ')}`
}
