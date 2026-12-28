/**
 * A form that waits for the visitor shows each site value its press sends, whoever sets it: a tool, another page, another tab or a block that
 * comes into sight. The visitor could not see otherwise what they send.
 */
import type { Node, SiteDocument } from '../document/index.ts'
import { declsOf } from '../document/layers.ts'
import { reasonOf } from '../document/required.ts'
import { isObj } from '../document/rules.ts'
import type { Registry } from '../registry/index.ts'
import { chain, type Spot } from './effects.ts'
import { compose } from './origins.ts'

/** Whether nothing in or on a block hides or cuts what it holds, in any width, scheme or state. */
function drawn(n: Node): boolean {
  const { layer, foldOn } = n.props ?? {}
  return !(
    n.showIf ||
    n.showIfAny ||
    n.repeat ||
    n.each ||
    layer !== undefined ||
    // the visitor can fold it, also when it starts open
    (n.kind === 'details' ? foldOn : (foldOn ?? 'never')) !== 'never' ||
    reasonOf(n) ||
    declsOf(n.style).some(
      d =>
        d.clampLines !== undefined ||
        d.nowrap ||
        d.appearAfter !== undefined ||
        (d.overflow ?? 'visible') !== 'visible' ||
        d.clip ||
        d.cut ||
        d.mask ||
        d.fade,
    )
  )
}

const shows = (form: Spot, spots: Spot[], value: string) =>
  spots.some(s => {
    const up = chain(s)
    const runs = s.node.props?.runs
    return (
      s.node.kind === 'text' &&
      Array.isArray(runs) &&
      (runs as Record<string, unknown>[]).some(
        r =>
          isObj(r) &&
          !r.br &&
          !r.math &&
          isObj(r.bind) &&
          r.bind.from === 'value' &&
          r.bind.field === value,
      ) &&
      up.includes(form) &&
      up.slice(0, up.indexOf(form)).every(a => drawn(a.node))
    )
  })

/** Each site value that a waiting form sends and does not show, on the pages as composed. */
export const unseenValues = (doc: SiteDocument, registry: Registry) =>
  doc.pages.flatMap(p => {
    const { spots } = compose(doc, registry, p.id)!
    return spots
      .filter(s => s.node.kind === 'form' && s.node.tool?.confirm === 'visitor')
      .flatMap(s =>
        Object.entries(s.node.live?.send ?? {}).flatMap(([sent, x]) =>
          'value' in x && !shows(s, spots, x.value)
            ? [{ form: s.node, sent, value: x.value }]
            : [],
        ),
      )
  })
