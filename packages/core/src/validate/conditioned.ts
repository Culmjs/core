import type { Node, Problem, SiteDocument } from '../document/index.ts'
import { walkWithAncestors } from '../document/required.ts'
import { walk } from '../document/tree.ts'
import type { Registry } from '../registry/index.ts'
import {
  eachHeld,
  place,
  policy,
  sourcesOf,
  views,
  type Loc,
} from './required.ts'

/** A site's check on a change: a required form or field stays out of conditions. A surface refuses it in the document itself (`surfaceProblems`). */

const mayHold = (root: Node) => {
  let any = false
  walk(root, w => {
    any ||= w.kind === 'form' || w.kind === 'field' || w.kind === 'instance'
  })
  return any
}

/** Every form and every field of the trees the page is built from, in document order, and whether it can be left out: repeated rows or a show condition on it or an ancestor, or a page that is off. */
function heldOf(doc: SiteDocument, registry: Registry) {
  const out: {
    key: string
    source: string
    l: Loc
    required: boolean
    conditional: boolean
    field: boolean
  }[] = []
  // each form or field of a copy carries its name, which the unroll copies along: every use of a component's form says which it is
  // a page with neither, nor a component that may bring one, has nothing to list
  const copy = structuredClone({
    ...doc,
    pages: doc.pages.filter(p => mayHold(p.root)),
  })
  eachHeld(copy, (n, source) => {
    ;(n as Node & { $source?: string }).$source = source
  })
  for (const v of views(copy, registry, false)) {
    // a cut tree is refused by `checkShown` when it holds required content
    if (v.over) continue
    walkWithAncestors(v.tree, (n, up) => {
      if (n.kind !== 'form' && n.kind !== 'field') return
      out.push({
        field: n.kind === 'field',
        key: `${v.where}|${n.id}`,
        source: (n as Node & { $source: string }).$source,
        l: v.locate(n.id),
        required: v.required(n, up),
        conditional:
          v.off ||
          [n, ...up].some(
            a =>
              a.repeat !== undefined ||
              a.showIf !== undefined ||
              a.showIfAny !== undefined,
          ),
      })
    })
  }
  return out
}

type Held = ReturnType<typeof heldOf>

/** An operation of the batch, with the documents around it. */
export type FormStep = { op: string; from: SiteDocument; to: SiteDocument }

/**
 * A required form or field under a condition in `after` that the batch put there: one at a place that held an unconditioned form in
 * `before`, or a use of a form that had an unconditioned use and is left with no required one (a use added under the
 * condition does not stand for the one removed). A required form or field can be neither removed nor hidden, and a condition would
 * hide it. A check on the change, so a document that already has one stays valid. `steps`, one per operation, carry the forms
 * and fields through the batch (or a restore, which is one change): `makeComponent` and `detach` rename them (matched by position), and a name no form has after an operation
 * is forgotten, so a new form that takes it is a new form.
 */
export function conditionedRequired(
  before: SiteDocument,
  after: SiteDocument,
  registry: Registry,
  steps: readonly FormStep[],
): Problem | undefined {
  try {
    // which form or field of `before` each name stands for now; a name with no entry is a new one
    const ids = new Map([...sourcesOf(before)].map(s => [s, s]))
    // none that could have been put under a condition
    if (!ids.size) return undefined
    const unconditioned = (forms: Held) =>
      new Set(
        forms
          .filter(f => f.required && !f.conditional)
          .map(f => ids.get(f.source)),
      )
    const was = heldOf(before, registry)
    const kept = unconditioned(was)
    const already = new Set(
      was
        .filter(f => f.required && f.conditional && !kept.has(f.source))
        .map(f => f.source),
    )
    let free = was
      .filter(f => !f.conditional)
      .map(f => ({ key: f.key, origin: f.source }))
    for (const { op, from, to } of steps) {
      if (op === 'makeComponent' || op === 'detach') {
        const next = heldOf(to, registry)
        const keys = new Map<string, string>()
        heldOf(from, registry).forEach((f, i) => {
          const g = next[i]
          if (!g) return
          keys.set(f.key, g.key)
          const origin = ids.get(f.source)
          if (g.source !== f.source && origin !== undefined)
            ids.set(g.source, origin)
        })
        free = free.map(f => ({ ...f, key: keys.get(f.key) ?? f.key }))
      }
      const left = sourcesOf(to)
      for (const s of ids.keys()) if (!left.has(s)) ids.delete(s)
      const alive = new Set(ids.values())
      free = free.filter(f => alive.has(f.origin))
    }
    const places = new Set(free.map(f => f.key))
    const had = new Set(free.map(f => f.origin))
    const now = heldOf(after, registry)
    const still = unconditioned(now)
    const hit = now.find(f => {
      const o = ids.get(f.source)
      return (
        f.required &&
        f.conditional &&
        (places.has(f.key) ||
          (o !== undefined && had.has(o) && !still.has(o) && !already.has(o)))
      )
    })
    if (!hit) return undefined
    const id = hit.key.slice(hit.key.indexOf('|') + 1)
    const what = hit.field ? 'the field or its form' : 'the form'
    const where =
      'in repeated rows, under a show condition or on a page that is off, which can leave it out'
    return policy(
      'required',
      // a restore brings the mark of its revision back, so opting out before it does not help
      steps.some(s => s.op === 'restore')
        ? `"${id}" must stay on the page, but the revision to restore has it ${where}. Restore another revision, or make the change with a write, where a person can opt ${what} out with setRequired false.`
        : `"${id}" must stay on the page, but this change puts it ${where}. Keep it outside them, or a person can opt ${what} out with setRequired false.`,
      place(hit.l),
    )
  } catch {
    // as in `droppedRequired`: validation reports a document that cannot be unrolled
    return undefined
  }
}
