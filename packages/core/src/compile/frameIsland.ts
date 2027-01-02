import type { Look } from '../document/index.ts'
import { integrityOf, withMountAsValue } from '../registry/island.ts'
import type { IslandDef } from '../registry/index.ts'
import { siteColors } from '../style/colors.ts'
import { HEX, smoothing } from '../style/look.ts'
import { FRAME_SCRIPT } from '../scripts/scriptsMin.ts'

const enc = new TextEncoder()

/**
 * The one script of a framed island's document (`module` is the bytes of the module's part of it): its module with the default export taken as `var __m` (a policy of hashes allows no other
 * way to run it, and nothing can import it), then the frame runtime, which mounts `__m` once the page says so. `text` is what the browser
 * reads between the tags, so it is what is hashed: line ends are the parser's (`\n`), and a module cannot close the tag or open a comment.
 */
export const frameScript = (() => {
  const made = new WeakMap<
    object,
    { text: string; integrity: string; bytes: number; module: number }
  >()
  return (def: Pick<IslandDef, 'module'>) => {
    let f = made.get(def)
    if (!f) {
      const own = def.module.replace(/\r\n?/g, '\n').replace(/\0/g, '�')
      const text = (withMountAsValue(own) ?? own)
        // `<\/script` and `<\!--` mean the same inside a string, a regular expression or a template, and cannot end or hide the script
        .replace(/<(?=\/script|!--)/gi, '<\\')
      const full = `${text}\n;${FRAME_SCRIPT}`
      const data = enc.encode(full)
      f = {
        text: full,
        integrity: integrityOf(data),
        bytes: data.length,
        module: enc.encode(text).length,
      }
      made.set(def, f)
    }
    return f
  }
})()

/** The most a frame may grow to: at least 900 pixels, whatever it reserved, and no more than the island says (`size.maxH`). */
export const frameCap = (def: Pick<IslandDef, 'size'>): number =>
  Math.min(Math.max(def.size.h, 900), def.size.maxH ?? Infinity)

const hex = (v: unknown, or: string) =>
  typeof v === 'string' && HEX.test(v) ? v : or

/** The colours of the site a frame is told in `init`, and draws its own page with: the dark ones when the site is always dark (`auto` and `light` get the light ones). */
export function frameLook(look: Look) {
  const { light, dark } = siteColors(look)
  const c = look.dark === 'dark' ? dark : light
  return {
    brand: hex(c.brand, '#000000'),
    ink: hex(c.ink, '#000000'),
    bg: hex(c.bg, '#ffffff'),
  }
}

/**
 * The document of a framed island: the `srcdoc` of its iframe. The first element is the policy of the frame itself (a `<meta>` placed after
 * content is ignored): nothing is allowed but the one script, whose hash it names, and style. The page's policy is inherited as well, and the
 * hash of the script is in it too. The sandbox of the iframe is `allow-scripts` and nothing else.
 */
export function frameDoc(def: Pick<IslandDef, 'module'>, look: Look): string {
  const { integrity, text } = frameScript(def)
  const l = frameLook(look)
  const dark = siteColors(look).dark
  const scheme = (c: { ink: string; bg: string }) =>
    `color:${hex(c.ink, l.ink)};background:${hex(c.bg, l.bg)}`
  const css =
    `body{margin:0;font:16px/1.4 system-ui,sans-serif;${scheme(look.dark === 'dark' ? dark : l)}${smoothing(look)}}` +
    (look.dark === 'auto'
      ? `@media(prefers-color-scheme:dark){body{${scheme(dark)}}}`
      : '')
  return (
    `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src '${integrity}'; style-src 'unsafe-inline'; form-action 'none'">` +
    `<style>${css}</style><script type="module">${text}</script>`
  )
}
