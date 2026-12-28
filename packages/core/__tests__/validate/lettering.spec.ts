// beta.11: `dropCap` and `hangQuotes`, the start of a text.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { validateSite, type Node } from '../../src/index.ts'
import { compilePage } from '../../src/compile/index.ts'
import { itemsRegistry, node, sampleRegistry, siteWith, text } from '../kit.ts'

const registry = sampleRegistry()
const said = (...nodes: Node[]) =>
  validateSite(siteWith(nodes), registry).map(p => `${p.path}: ${p.message}`)
const t = (words: string, style: object, props: object = {}, more = {}): Node =>
  ({
    ...text('t', words, {
      props: { level: 'p', runs: [{ text: words }], ...props },
    } as never),
    style,
    ...more,
  }) as Node
const page = (...nodes: Node[]) => {
  const r = compilePage(siteWith(nodes), 'home', { registry, mode: 'live' })
  assert.ok(r.ok, JSON.stringify(!r.ok && r.problems))
  return r
}
const CAP = { dropCap: { lines: 3 } }

test('dropCap goes on a paragraph or heading that is not cut, split or fitted, in a layout layer', () => {
  assert.deepEqual(
    said(
      t('The tide', {
        base: { dropCap: { lines: 3, color: 'brand', font: 'sys:serif' } },
        phone: { dropCap: 'none' },
        dark: { dropCap: { lines: 3, color: 'ink' } },
      }),
    ),
    [],
  )
  const goes = (x: string) =>
    `style.base.dropCap: dropCap goes with a paragraph or a heading that is not split, cut or fitted: remove ${x}, or the dropCap.`
  assert.deepEqual(said(t('a', { base: { ...CAP, clampLines: 2 } })), [
    goes('clampLines'),
  ])
  assert.deepEqual(said(t('a', { base: CAP }, { level: 'span' })), [
    goes('level "span"'),
  ])
  const splits = {
    trigger: 'enter-view',
    steps: [
      {
        target: 'words',
        from: { opacity: 0 },
        to: { opacity: 1 },
        durationMs: 300,
      },
    ],
  } as const
  // alone, and in a list after another motion
  for (const motion of [
    splits,
    [
      {
        trigger: 'hover',
        steps: [
          {
            target: 'self',
            from: { opacity: 1 },
            to: { opacity: 0.5 },
            durationMs: 300,
          },
        ],
      },
      splits,
    ],
  ])
    assert.deepEqual(
      said(
        t(
          'a b',
          { base: CAP },
          {},
          {
            motion,
          },
        ),
      ).filter(x => x.includes('dropCap')),
      [goes('the motion that splits its words')],
    )
  assert.match(
    said(t('a', { hover: CAP })).join(),
    /style\.hover\.dropCap applies in the base, tablet, md, sm, phone, dark and print layers only/,
  )
  for (const bad of [
    { lines: 1 },
    { lines: 7 },
    { lines: 2.5 },
    {},
    true,
    { lines: 3, size: 4 },
  ])
    assert.match(said(t('a', { base: { dropCap: bad } })).join(), /dropCap/)
  assert.match(
    said(t('a', { base: { dropCap: { lines: 3, font: 'cat:gone' } } })).join(),
    /uses the font "cat:gone", which the site does not have/,
  )
  assert.match(
    said({ ...node('r', 'row'), style: { base: CAP } } as Node).join(),
    /dropCap does not apply to row/,
  )
})

test('a drop cap is one rule on the first letter; letters that join get none', () => {
  const { css } = page(t('The tide', { base: CAP }))
  assert.match(css, /::first-letter\{-webkit-initial-letter:var\(--s-di\)/)
  assert.match(css, /--s-di:3;--s-df:inline-start/)
  const joined = page(t('«باد از سوی کویر', { base: CAP }))
  assert.doesNotMatch(joined.css, /first-letter|--s-di/)
  assert.doesNotMatch(page(t('The tide', {})).css, /first-letter|s-hq/)
})

test('hangQuotes puts the opening mark, and only it, in an element of its own', () => {
  const hung = { base: { hangQuotes: true } }
  assert.match(
    page(t('“Nobody” asked.”', hung)).html,
    /<p[^>]*><span class="s-hq">“<\/span>Nobody” asked\.”<\/p>/,
  )
  // in a run of its own look, and in no text without the setting or the mark
  assert.match(
    page(
      t('', hung, {
        runs: [{ text: '«هیچ', style: { italic: true } }, { text: ' x' }],
      }),
    ).html,
    /<span class="c\w+"><span class="s-hq">«<\/span>هیچ<\/span> x/,
  )
  assert.doesNotMatch(page(t('Nobody', hung)).html, /class="s-hq"/)
  assert.doesNotMatch(page(t('“Nobody”', {})).html, /s-hq/)
  // the copy for programs reads it as it was
  assert.deepEqual(said(t('“Nobody”', hung)), [])
})

test('hangQuotes is refused where lines do not start at the edge, beside a dropCap, and on words the page does not have yet', () => {
  assert.match(
    said(
      t('“a”', { base: { hangQuotes: true }, phone: { textAlign: 'center' } }),
    ).join(),
    /^style\.phone\.hangQuotes: .*textAlign "center"/,
  )
  assert.deepEqual(
    said(
      t('“a”', {
        base: { hangQuotes: true },
        phone: { textAlign: 'center', hangQuotes: false },
      }),
    ),
    [],
  )
  assert.match(
    said(t('“a”', { base: { ...CAP, hangQuotes: true } })).join(),
    /both dress the first letter: keep one/,
  )
  const quote = t(
    '',
    { base: { hangQuotes: true } },
    { runs: [{ text: '', bind: { from: 'item', field: 'title' } }] },
  )
  const inRow = (more: object) =>
    validateSite(
      siteWith(
        [
          {
            ...node('l', 'list', [node('b', 'box', [quote])]),
            repeat: { source: 'items' },
            ...more,
          } as Node,
        ],
        {
          backends: [{ name: 'api', url: 'https://api.example.com' }],
          liveSources: [
            { name: 'quotes', backend: 'api', path: '/q', method: 'GET' },
          ],
        } as never,
      ),
      itemsRegistry(),
    )
      .map(p => p.message)
      .join()
  const LATE = /hangQuotes needs the words when the page is built/
  assert.match(inRow({ live: { source: 'quotes', load: 'view' } }), LATE)
  assert.doesNotMatch(inRow({}), LATE)
})
