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

/** CPU time of this process in ms, not the clock: other work on the machine stretches the clock more. */
const cpu = (run: () => unknown) => {
  const started = process.cpuUsage()
  run()
  const used = process.cpuUsage(started)
  return (used.user + used.system) / 1000
}

test('normalise: a style value of 100,000 characters is read in proportion to its length, whatever the style, and is not quoted back whole', () => {
  const N = 100_000
  const rep = (s: string, n: number) => s.repeat(Math.floor(n / s.length))
  // Each of these took the old patterns between 4 and 40 seconds for at least one style.
  const hostile: Record<string, (n: number) => string> = {
    digits: n => rep('1', n) + 'x',
    'rgb( ': n => rep('rgb( ', n * 3.9),
    'rgb(   ': n => 'rgb(' + rep(' ', n),
    'rgb(   )x': n => 'rgb(' + rep(' ', n) + ')x',
    spaces: n => rep(' ', n) + 'x',
    numbers: n => rep('1 ', n),
    dots: n => rep('1.', n),
    parens: n => rep('(', n),
    commas: n => rep(',', n),
    hex: n => '#' + rep('a', n),
    words: n => rep('a ', n),
    quoted: n => rep('"a",', n),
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
      for (const [name, value] of Object.entries(hostile)) {
        const read = (n: number) => {
          const r = buildRequest(
            d,
            reg,
            {
              page: 'home',
              ops: [{ op: 'update', id, style: { [k]: value(n) } }],
            },
            { convert: true },
          )
          // what core says of the value that was let through is part of the same answer
          if (r.ok) diagnose(r, d, reg)
          return r
        }
        let r!: ReturnType<typeof read>
        const took = cpu(() => (r = read(N)))
        // only what takes a while is measured at a tenth too: in proportion that is a tenth of the time, for the old patterns a hundredth
        if (took > 100) {
          const tenth = cpu(() => read(N / 10))
          if (took > tenth * 40)
            slow.push(
              `${kind} ${k} ${name}: ${Math.round(took)} ms, a tenth of it ${Math.round(tenth)} ms`,
            )
        }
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

test('tree: twenty times the elements with the same words take about twenty times as long', () => {
  // Before, 20,000 elements took from 6 seconds to over a minute, and four times as long for twice the elements.
  const text = { kind: 'text', text: 'a' }
  const jsx = (n: number) => '<Text>a</Text>'.repeat(n)
  const cases: [string, number, (n: number) => unknown][] = [
    // the place of each element
    ['parse', 1000, n => parseJsx(jsx(n))],
    // the id of each element
    [
      'html',
      200,
      n => buildWrite(doc(), reg, { page: 'home', html: '<p>a</p>'.repeat(n) }),
    ],
    ['jsx', 200, n => buildWrite(doc(), reg, { page: 'home', jsx: jsx(n) })],
    [
      'jsx in a column',
      200,
      n =>
        buildWrite(doc(), reg, {
          page: 'home',
          jsx: `<Column>${jsx(n)}</Column>`,
        }),
    ],
    [
      'one insert',
      200,
      n =>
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
    ],
  ]
  for (const [name, n, run] of cases) {
    const least = (n: number) =>
      Math.min(...[1, 2, 3].map(() => cpu(() => run(n))))
    cpu(() => run(n))
    const small = least(n)
    const big = least(n * 20)
    // in proportion 20, and a square 400: the room on both sides is for a busy computer
    assert.ok(
      big < small * 130,
      `${name}: ${big} ms for ${n * 20} elements, ${small} ms for ${n}`,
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
  // a part that is no colour refuses the border, and is still read in one pass
  for (const css of [
    '2px rgb(0 0 0 / calc(1))',
    '3px rgb(1 2 3) rgb( 4 5 solid',
    '2px a)b rgb(1,2,3)c d',
  ])
    assert.equal(border(css), undefined, css)
})
