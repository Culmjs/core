import { compilePage } from '../../src/compile/index.ts'
import type { Node, SiteDocument } from '../../src/index.ts'
import { sampleRegistry, siteWith } from '../kit.ts'

const OPTS = [
  { value: 'a', label: 'Alpha' },
  { value: 'b b', label: 'Beta' },
]
const RING = { x: 0, y: 0, blur: 0, spread: 3, color: '#3b82f680' }
/** One style that uses every layer a field takes and none of the beta.10 Task 1.5 forms. */
const STYLE = {
  base: {
    padding: 6,
    opacity: 1,
    bg: 'bg',
    border: { width: 1, color: 'line' },
    radius: 4,
    shadow: 'soft',
    color: 'ink',
    input: { bg: 'bg', color: 'brand', border: 'line', radius: 3 },
    transition: { what: 'all', ms: 150, ease: 'smooth' },
  },
  hover: { bg: 'muted', input: { border: 'ink' } },
  focus: { outline: 'none', shadow: [RING] },
  checked: { bg: 'brand', input: { color: 'ink' } },
  invalid: { borderColor: 'brand' },
  dark: { bg: 'ink', input: { bg: 'ink' } },
  darkHover: { bg: 'brand' },
  darkFocus: { shadow: [{ ...RING, color: '#60a5fa' }] },
  disabled: { opacity: 0.5, bg: '#ff00ff' },
  tablet: { padding: 8 },
  phone: { padding: 4, radius: 2 },
}
/** A field; `style` null leaves the style out. */
const f = (
  id: string,
  props: Record<string, unknown>,
  style: unknown = STYLE,
): Node =>
  ({
    id,
    kind: 'field',
    name: id,
    slot: {},
    props: { post: id, label: id, ...props },
    ...(style === null ? {} : { style }),
  }) as Node

/** A form holding a field of every input type, with the layers above and without them. */
export const baselineDoc = (centre: boolean): SiteDocument => {
  const kids = [
    f('t1', {}),
    f('t2', { input: 'email', required: true, placeholder: 'you@x.y' }),
    f('t3', { input: 'password' }),
    f('t4', { input: 'search', disabled: true }),
    f('t5', { input: 'number', min: 1, max: 9, step: 1 }),
    f('t6', { input: 'date' }),
    f('t7', {
      input: 'select',
      options: OPTS,
      value: 'b b',
      placeholder: 'Pick',
    }),
    f('t8', { name: 'message', label: 'Say', placeholder: 'Words' }),
    f('c1', { input: 'checkbox' }),
    f('c2', { input: 'checkbox', checked: true, disabled: true }),
    f(
      'c3',
      { input: 'checkbox', required: true },
      { focus: { shadow: [RING] } },
    ),
    f('r1', { input: 'radio', options: OPTS }),
    f('r2', { input: 'radio', options: OPTS, value: 'a', disabled: true }),
    f(
      'r3',
      { input: 'radio', options: OPTS },
      { base: { bg: 'bg', radius: 6 } },
    ),
    f('p1', { input: 'checkbox' }, null),
    f('p2', { input: 'radio', options: OPTS }, null),
    f('p3', {}, null),
  ]
  const form: Node = {
    id: 'fm',
    kind: 'form',
    name: 'fm',
    slot: {},
    children: kids,
  }
  return { ...siteWith([form]), centreMaxWidth: centre }
}

/** The css and html of the document in every mode, by name. */
export function baselineSections(): Record<string, string> {
  const out: Record<string, string> = {}
  for (const centre of [false, true])
    for (const mode of ['live', 'edit', 'measure'] as const) {
      const r = compilePage(baselineDoc(centre), 'home', {
        registry: sampleRegistry(),
        mode,
      })
      if (!r.ok) throw new Error(JSON.stringify(r.problems))
      out[`centre=${centre} ${mode} css`] = r.css
      out[`centre=${centre} ${mode} html`] = r.html
    }
  return out
}
