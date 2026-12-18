// Input that is inside the size limit of a write must cost time in proportion to its length, not to its square.
import test from 'node:test'
import assert from 'node:assert/strict'
import { KINDS, createRegistry, emptySite } from '@culmjs/core'
import { LOOK, STYLES } from '../../src/cli/blank.ts'
import { buildRequest } from '../../src/jsx/batch.ts'
import { buildWrite, diagnose } from '../../src/jsx/write.ts'
import { parseJsx } from '../../src/jsx/parse.ts'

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
        // what core says of the value that was let through is part of the same answer
        if (r.ok) diagnose(r, d, reg)
        const took = performance.now() - started
        if (took > 1000)
          slow.push(`${kind} ${k} ${name}: ${Math.round(took)} ms`)
        if (r.ok)
          for (const w of r.warnings)
            if (w.message.length > 400)
              long.push(`${kind} ${k} ${name}: ${w.message.length} characters`)
        // a pattern that is slow again is slow for many styles: three are enough to say so
        assert.ok(slow.length < 3, slow.join('; '))
      }
  }
  assert.deepEqual(slow, [])
  assert.deepEqual(long, [])
})

const addedIds = (b: ReturnType<typeof buildWrite>): string[] => {
  assert.ok(b.ok, JSON.stringify(b).slice(0, 400))
  const ids: string[] = []
  const walk = (n: { id: string; children?: unknown[] }) => {
    ids.push(n.id)
    for (const c of n.children ?? []) walk(c as never)
  }
  for (const o of b.ops) if (o.op === 'add') walk(o.node as never)
  return ids
}

test('tree: nodes with the same words get the ids base, base2, base3 and so on, past a thousand and around ids that are taken', () => {
  // 17 characters of kind and words, so the number cuts into the base from 1000 on
  const many = addedIds(
    buildWrite(doc(), reg, {
      page: 'home',
      jsx: '<Text>alphabet soups</Text>'.repeat(1100),
    }),
  )
  const base = many[0]!
  assert.equal(base.length, 17)
  assert.deepEqual(
    many,
    Array.from({ length: 1100 }, (_, i) =>
      i === 0 ? base : base.slice(0, 20 - String(i + 1).length) + (i + 1),
    ),
  )

  // `texthi2` is given by the write itself and `texthi` is on the page and replaced, so it is free again
  const d = doc()
  d.pages[0]!.root.children = [
    { id: 'texthi', kind: 'column', name: 'Column', slot: {} },
  ]
  const mixed = addedIds(
    buildWrite(d, reg, {
      page: 'home',
      jsx: '<Text>hi</Text><Text id="texthi2">hi</Text><Text>hi</Text><Row><Text>hi</Text></Row><Text>yo</Text><Text>hi</Text>',
    }),
  )
  assert.deepEqual(mixed, [
    'texthi',
    'texthi2',
    'texthi3',
    'rowhi',
    'texthi4',
    'textyo',
    'texthi5',
  ])
})

test('tree: a write of thousands of elements with the same words is answered in seconds', () => {
  // Before, each of these took from 6 seconds to over a minute, and four times as long for twice the elements.
  // The bound is a ratio against a tenth of the elements measured in the same run: wall time fails on a loaded machine.
  const text = { kind: 'text', text: 'a' }
  const cases: Record<string, (n: number) => unknown> = {
    html: n =>
      buildWrite(doc(), reg, { page: 'home', html: '<p>a</p>'.repeat(n) }),
    jsx: n =>
      buildWrite(doc(), reg, { page: 'home', jsx: '<Text>a</Text>'.repeat(n) }),
    'jsx in a column': n =>
      buildWrite(doc(), reg, {
        page: 'home',
        jsx: `<Column>${'<Text>a</Text>'.repeat(n)}</Column>`,
      }),
    'one insert': n =>
      buildRequest(
        doc(),
        reg,
        {
          page: 'home',
          ops: [
            {
              op: 'insert',
              node: { kind: 'column', children: Array(n).fill(text) },
            },
          ],
        },
        { convert: true },
      ),
  }
  // CPU time of this process, not the clock: other work on the machine stretches the clock, not this.
  const took = (run: (n: number) => unknown, n: number) => {
    const started = process.cpuUsage()
    run(n)
    const used = process.cpuUsage(started)
    return (used.user + used.system) / 1000
  }
  for (const [name, run] of Object.entries(cases)) {
    took(run, 2000)
    const small = Math.min(took(run, 2000), took(run, 2000), took(run, 2000))
    // a second try only when the first is over, so a pause for garbage collection does not fail the test
    let big = took(run, 20_000)
    if (big >= small * 40) big = Math.min(big, took(run, 20_000))
    // ten times the elements costs about ten times as much (up to 18 measured); the old cost was a hundred times or more
    assert.ok(
      big < small * 40,
      `${name}: ${Math.round(big)} ms for 20,000 elements, ${Math.round(small)} ms for 2,000`,
    )
  }
})

test('parse: every element and setting keeps its line and column, and so does a string that is not closed', () => {
  const [a] = parseJsx(
    '<Column>\n  <Text level="h1"\n    id="t">Hi</Text>\n  <Row />\n</Column>',
  )
  const [t, r] = a!.children as [typeof a, typeof a]
  assert.deepEqual(a!.at, { line: 1, col: 1 })
  assert.deepEqual(t!.at, { line: 2, col: 3 })
  assert.deepEqual(t!.attrs.get('level')!.at, { line: 2, col: 9 })
  assert.deepEqual(t!.attrs.get('id')!.at, { line: 3, col: 5 })
  assert.deepEqual(r!.at, { line: 4, col: 3 })
  assert.throws(
    () =>
      parseJsx('<Column>\n  <Text>ok</Text>\n  <Text label="open>\n</Column>'),
    (e: { at?: unknown }) => {
      assert.deepEqual(e.at, { line: 3, col: 15 })
      return true
    },
  )
})

test('normalise: a border is read word by word with a colour as one word, also when a colour holds brackets or is not closed', () => {
  const border = (css: string) => {
    const b = buildWrite(doc(), reg, {
      page: 'home',
      jsx: `<Column style={{ border: ${JSON.stringify(css)} }} />`,
    })
    assert.ok(b.ok, JSON.stringify(b))
    const node = b.ops.find(o => o.op === 'add')!.node as {
      style: { base: { border: unknown } }
    }
    return node.style.base.border
  }
  assert.deepEqual(border('2px dashed rgba(0, 0, 0, 0.5)'), {
    width: 2,
    style: 'dashed',
    color: '#00000080',
  })
  assert.deepEqual(border('rgb( 1 2 3 )\t2px\ndashed'), {
    width: 2,
    color: '#010203',
    style: 'dashed',
  })
  assert.deepEqual(border('2px rgb(0 0 0 / calc(1))'), {
    width: 2,
    color: 'line',
  })
  assert.deepEqual(border('3px rgb(1 2 3) rgb( 4 5 solid'), {
    width: 5,
    color: '#010203',
    style: 'solid',
  })
  assert.deepEqual(border('2px a)b rgb(1,2,3)c d'), {
    width: 2,
    color: '#010203',
  })
})
