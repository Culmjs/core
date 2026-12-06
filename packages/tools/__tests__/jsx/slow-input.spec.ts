// Input that is inside the size limit of a write must cost time in proportion to its length, not to its square.
import test from 'node:test'
import assert from 'node:assert/strict'
import { KINDS, createRegistry, emptySite } from '@culmjs/core'
import { LOOK, STYLES } from '../../src/cli/blank.ts'
import { buildRequest } from '../../src/jsx/batch.ts'

const reg = createRegistry()
const doc = () => {
  const d = { ...emptySite('Ada', LOOK), styles: STYLES }
  d.pages[0]!.root.children = [
    { id: 'lead', kind: 'text', name: 'Lead', slot: {}, props: { text: 'Hi' } },
    { id: 'col', kind: 'column', name: 'Col', slot: {} },
  ]
  return d
}

test('normalise: a style value of 100,000 characters is read in well under a second, whatever the style, and is not quoted back whole', () => {
  const N = 100_000
  const rep = (s: string, n = N) => s.repeat(Math.floor(n / s.length))
  // Each of these took the old patterns between 4 and 40 seconds for at least one style.
  const hostile: Record<string, string> = {
    digits: rep('1') + 'x',
    'rgb( ': rep('rgb( ', 390_000),
    'rgb(   ': 'rgb(' + rep(' '),
    'rgb(   )x': 'rgb(' + rep(' ') + ')x',
    spaces: rep(' ') + 'x',
    numbers: rep('1 '),
    dots: rep('1.'),
    parens: rep('('),
    commas: rep(','),
    hex: '#' + rep('a'),
    words: rep('a '),
    quoted: rep('"a",'),
  }
  const css = [
    'background',
    'background-color',
    'border',
    'borderTop',
    'border-radius',
    'box-shadow',
    'textShadow',
    'flex',
    'font-family',
    'font-size',
    'font-weight',
    'letter-spacing',
    'line-height',
    'margin',
    'max-width',
    'transform-origin',
  ]
  const d = doc()
  const slow: string[] = []
  const long: string[] = []
  for (const id of ['lead', 'col']) {
    const kind = id === 'lead' ? ('text' as const) : ('column' as const)
    const keys = new Set([...KINDS[kind].styles, ...css])
    for (const k of keys)
      for (const [name, v] of Object.entries(hostile)) {
        const started = performance.now()
        const r = buildRequest(
          d,
          reg,
          { page: 'home', ops: [{ op: 'update', id, style: { [k]: v } }] },
          { convert: true },
        )
        const took = performance.now() - started
        if (took > 1000)
          slow.push(`${kind} ${k} ${name}: ${Math.round(took)} ms`)
        if (r.ok)
          for (const w of r.warnings)
            if (w.message.length > 400)
              long.push(`${kind} ${k} ${name}: ${w.message.length} characters`)
      }
  }
  assert.deepEqual(slow, [])
  assert.deepEqual(long, [])
})
