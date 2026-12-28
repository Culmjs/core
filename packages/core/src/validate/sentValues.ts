/**
 * A form that waits for the visitor shows each site value its press sends, when a tool can change that value: the visitor could not see
 * otherwise what they send. Values outlive a page, so the tools of the whole site count.
 */
import type { Node, SiteDocument } from '../document/index.ts'
import { whenDecls } from '../document/layers.ts'
import { reasonOf } from '../document/required.ts'
import { isObj } from '../document/rules.ts'
import type { Registry } from '../registry/index.ts'
import {
  chain,
  compose,
  isFormSpot,
  originOf,
  triggers,
  type Spot,
} from './origins.ts'
import { visibleText } from './required.ts'

/** The words a tool can set a value to; `any` when they cannot be listed, as with a field of a row or of an answer. */
type Words = Set<string> | 'any'
/** `by`: what does it, in words. */
type Change = { by: string; words: Words }

const SCROLL = 'a call can change by scrolling the page'

/** The words a field gives a value it is copied to. */
function wordsOf(field: Node | undefined): Words {
  const p = field?.props ?? {}
  if (p.input === 'checkbox' || p.input === 'switch')
    return new Set(['true', 'false'])
  return (p.input === 'select' || p.input === 'radio') &&
    Array.isArray(p.options)
    ? new Set([
        '',
        ...(p.options as unknown[]).map(o =>
          String(isObj(o) ? (o.value ?? '') : o),
        ),
      ])
    : 'any'
}

/** The site values that a call can change, on any page. */
function changed(doc: SiteDocument, registry: Registry): Map<string, Change> {
  const out = new Map<string, Change>()
  const pages = doc.pages
    .filter(p => p.on !== false)
    .map(p => compose(doc, registry, p.id)!.spots)
  const lives = new Map(
    pages.flat().flatMap(s => (s.node.live ? [[s.node.id, s.node]] : [])),
  )
  const ran = new Set<string>()
  const write = (value: string, words: Words, by: string) => {
    const was = out.get(value)
    out.set(value, {
      by: was ? was.by : by,
      words:
        words === 'any' || was?.words === 'any'
          ? 'any'
          : new Set([...(was?.words ?? []), ...words]),
    })
    // a live node that sends the value and writes nothing asks again, and its answer may store another
    for (const n of lives.values())
      if (
        n.live!.load !== 'submit' &&
        !(
          n.live!.load === 'trigger' &&
          doc.liveSources?.find(s => s.name === n.live!.source)?.method ===
            'POST'
        ) &&
        Object.values(n.live!.send ?? {}).some(
          x => 'value' in x && x.value === value,
        )
      )
        run(n, by)
  }
  const clear = (value: string, by: string) =>
    write(
      value,
      new Set([String(doc.values?.find(v => v.name === value)?.initial)]),
      by,
    )
  const run = (n: Node | undefined, by: string) => {
    if (!n || ran.has(n.id)) return
    ran.add(n.id)
    for (const r of [...(n.live!.then ?? []), ...(n.live!.else ?? [])])
      if ('store' in r) write(r.store, 'any', by)
      else if ('clear' in r) clear(r.clear, by)
  }
  /** What the triggers of a block on one event change. */
  const act = (s: Spot, on: string, spots: Spot[], by: string) => {
    for (const t of triggers(s.node)) {
      const d = t.do as Record<string, unknown>
      if (t.on !== on || !isObj(d)) continue
      if (typeof d.clear === 'string') clear(d.clear, by)
      else if (typeof d.load === 'string') run(lives.get(d.load), by)
      else if (typeof d.value === 'string') {
        const form = chain(s).find(isFormSpot)
        write(
          d.value,
          'from' in d
            ? wordsOf(
                spots.find(
                  f =>
                    f.node.kind === 'field' &&
                    f.node.props?.key === d.from &&
                    (form ? chain(f).includes(form) : f === s),
                )?.node,
              )
            : 'to' in d && !isObj(d.to)
              ? new Set([String(d.to)])
              : 'any',
          by,
        )
      }
    }
  }
  const islands: string[] = []
  for (const spots of pages) {
    const spotOf = (n: Node) => spots.find(s => s.node === n)
    for (const s of spots) {
      const judged =
        s.node.tool === undefined && s.node.acts === undefined
          ? undefined
          : originOf(doc, registry, spots, s)
      if (!judged || !('origin' in judged)) continue
      const { origin: o } = judged
      if (o.kind === 'islandActs') {
        const a = o.acts.find(x => x.class !== 'read' || x.changes)
        if (a) islands.push(a.name)
        continue
      }
      const by = `the tool "${s.node.tool!.name.slice(0, 40)}" can change`
      if ('fields' in o)
        for (const f of o.fields) act(spotOf(f)!, 'change', spots, by)
      if (o.kind === 'liveForm' || o.kind === 'triggerLoaded') run(s.node, by)
      // of the tools that press a button only this one sets a value
      if (o.kind === 'rowButton') act(s, 'click', spots, by)
    }
    // a call that fills a form scrolls the page to it
    for (const s of spots) {
      act(s, 'enter-view', spots, SCROLL)
      act(s, 'leave-view', spots, SCROLL)
      if (s.node.live?.load === 'enter-view') run(s.node, SCROLL)
    }
  }
  // last, as an island does not say which values it sets
  if (islands[0] !== undefined)
    for (const v of doc.values ?? [])
      write(
        v.name,
        v.type === 'boolean' ? new Set(['true', 'false']) : 'any',
        `the act "${islands[0].slice(0, 40)}" of an island may change (an island does not say which values it sets)`,
      )
  return out
}

/** Whether nothing in or on a block keeps it from being drawn, in any width and scheme; with a `word`, while the value `name` is that word. */
function drawn(n: Node, name: string, word?: string): boolean {
  const { layer, foldOn } = n.props ?? {}
  if (
    n.showIf ||
    n.showIfAny ||
    n.repeat ||
    n.each ||
    layer !== undefined ||
    (n.kind === 'details'
      ? foldOn !== 'never'
      : (foldOn ?? 'never') !== 'never')
  )
    return false
  if (word === undefined) return !reasonOf(n)
  const follows = (x: { state: string }) => x.state === `site.${name}`
  const when = n.style?.when ?? []
  const { hidden, ...base } = n.style?.base ?? {}
  let off = hidden === true
  for (const x of when)
    if (follows(x) && String(x.is) === word)
      for (const [part, d] of whenDecls(x)) {
        if (d.opacity === 0 || (part !== 'decl' && d.hidden)) return false
        if (part === 'decl') off = d.hidden ?? off
      }
  return (
    !off &&
    !reasonOf({
      ...n,
      style: { ...n.style, base, when: when.filter(x => !follows(x)) },
    })
  )
}

/** Whether a text in the form says the value: the value itself, or for each word it can be set to a text that shows for that word alone. */
function shows(
  form: Spot,
  spots: Spot[],
  name: string,
  words: Words,
  boolean: boolean,
) {
  const texts = spots.flatMap(s => {
    const up = chain(s)
    const runs = s.node.props?.runs
    return s.node.kind === 'text' && Array.isArray(runs) && up.includes(form)
      ? [
          {
            around: up.slice(0, up.indexOf(form)).map(a => a.node),
            runs: runs.filter(isObj).filter(r => !r.br && !r.math),
            sample: s.node.props!.sample === true,
          },
        ]
      : []
  })
  type Text = (typeof texts)[number]
  const seen = (t: Text, word?: string) =>
    t.around.every(n => drawn(n, name, word))
  if (
    texts.some(
      t =>
        t.runs.some(
          r =>
            isObj(r.bind) && r.bind.from === 'value' && r.bind.field === name,
        ) && seen(t),
    )
  )
    return true
  return (
    words !== 'any' &&
    [...words].every(word =>
      texts.some(
        t =>
          !t.sample &&
          t.runs.some(r => visibleText(r.text)) &&
          seen(t, word) &&
          // it is not there for any other word, of these or not
          (boolean ? ['true', 'false'] : [...words, `${word} `]).every(
            w => w === word || !seen(t, w),
          ),
      ),
    )
  )
}

/** Each value that a waiting form sends, a tool can change and the form does not show. */
export function unseenValues(
  doc: SiteDocument,
  registry: Registry,
): { form: Node; sent: string; value: string; by: string }[] {
  const out: { form: Node; sent: string; value: string; by: string }[] = []
  // every page is composed twice for this, so not where no waiting form sends a value
  let changes: Map<string, Change> | undefined
  for (const p of doc.pages) {
    const spots = compose(doc, registry, p.id)!.spots
    for (const s of spots) {
      const { tool, live, kind } = s.node
      if (kind !== 'form' || tool?.confirm !== 'visitor') continue
      for (const [sent, x] of Object.entries(live?.send ?? {})) {
        if (!('value' in x)) continue
        const c = (changes ??= changed(doc, registry)).get(x.value)
        const v = doc.values?.find(v => v.name === x.value)
        if (c && !shows(s, spots, x.value, c.words, v?.type === 'boolean'))
          out.push({ form: s.node, sent, value: x.value, by: c.by })
      }
    }
  }
  return out
}
