import { VENDORS, type VendorName } from '../document/vendors.ts'
import type { Language } from '../document/types.ts'
import type { Analytics } from './beacon.ts'
import { el } from './elementsBase.ts'
import type { HtmlNode } from './html.ts'

/**
 * The vendor scripts a site opted into: the settings on the tag of `_culm/vendors.js` (`data-ga4`, `data-gtm`, `data-meta-pixel`, `data-fathom`,
 * `data-cloudflare`, each holding the ID), the names in table order, and the origins the policy gains. All empty when no vendor is named or the
 * opt-in is missing, so a site that did not ask is what it was. Site-only, like the beacon: a surface's client carries none of it.
 */
export function vendorsOf(a: Analytics | undefined): {
  attrs: Record<string, string>
  names: VendorName[]
  origins: {
    script: string[]
    connect: string[]
    img: string[]
    frame: string[]
  }
} {
  const attrs: Record<string, string> = {}
  const names: VendorName[] = []
  const origins = {
    script: [] as string[],
    connect: [] as string[],
    img: [] as string[],
    frame: [] as string[],
  }
  for (const name of Object.keys(VENDORS) as VendorName[]) {
    const id = a?.vendors?.[name]
    if (
      a?.widenPolicy !== true ||
      typeof id !== 'string' ||
      !new RegExp(VENDORS[name].re).test(id)
    )
      continue
    names.push(name)
    attrs['data-' + name.replace(/[A-Z]/g, c => '-' + c.toLowerCase())] = id
    for (const k of Object.keys(origins) as (keyof typeof origins)[])
      for (const o of VENDORS[name][k])
        if (!origins[k].includes(o)) origins[k].push(o)
  }
  return { attrs, names, origins }
}

/**
 * The cookie prompt's rule: written only on a page that has the prompt, after the base rules, and not counted against the page's `css` limit. It draws a
 * bar over the foot of the window, above the header (z-index 40), the skip link (50), tips (60) and every authored layer (a fixed node at most 100, a front block 20000 + z); `hidden` still hides it. It is here and not in the base rules
 * because only a site writes it: a surface's client carries none of it.
 */
export const CONSENT_CSS =
  ':where(.s-consent){position:fixed;inset-inline:0;bottom:0;z-index:30000;padding:12px 16px;text-align:center;background:var(--s-bg);color:var(--s-ink);border-top:1px solid var(--s-line)}.s-consent[hidden]{display:none}:where(.s-consent p){margin:0 0 8px}:where(.s-consent button){font:inherit;margin:0 4px;padding:6px 14px;color:var(--s-ink);background:var(--s-bg);border:1px solid var(--s-ink);border-radius:4px;cursor:pointer}'

/**
 * The English words of the prompt. They are here and not in `UI` (`elementsBase.ts`) because only a site writes the prompt: a surface's client carries
 * none of it. A language's `labels` (`consent`, `consentText`, `accept`, `decline`) replace them as they replace the skip link's.
 */
const WORDS = {
  consent: 'Cookie choice',
  consentText: 'This site would like to use analytics cookies from:',
  accept: 'Accept',
  decline: 'Decline',
}

/**
 * Culm's cookie prompt, for a site whose `consent` is `"ask"`: a named region, hidden until `_culm/vendors.js` finds the visitor has not chosen, with the
 * words (the page's language's `labels`, else English), the vendors by their names, and two native buttons the loader listens to. It comes right
 * after the skip link (the page writes it there), so a keyboard visitor meets it before the page and the skip link stays first. Without JavaScript it stays hidden and no vendor runs either.
 */
export function consentPrompt(
  names: VendorName[],
  labels: Language['labels'] | undefined,
): HtmlNode {
  const say = (k: keyof typeof WORDS) => labels?.[k] ?? WORDS[k]
  const button = (v: string, key: 'accept' | 'decline') =>
    el('button', { type: 'button', 'data-culm-consent': v }, [say(key)])
  return el(
    'section',
    { class: 's-consent', 'aria-label': say('consent'), hidden: true },
    [
      el('p', {}, [
        say('consentText') + ' ' + names.map(n => VENDORS[n].name).join(', '),
      ]),
      button('granted', 'accept'),
      button('denied', 'decline'),
    ],
  )
}
