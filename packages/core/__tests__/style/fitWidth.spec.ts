import assert from 'node:assert/strict'
import { test } from 'node:test'
import { compilePage, compileSurface } from '../../src/compile/index.ts'
import { createRegistry, type Node } from '../../src/index.ts'
import { defaultSiteStyles } from '../../src/style/index.ts'
import {
  itemsRegistry,
  LOOK,
  node,
  sampleRegistry,
  siteWith,
  text,
} from '../kit.ts'
import { PROFILE, surfaceDoc, surfaceRegistry } from '../surfaceKit.ts'

const reg = sampleRegistry()
const page = (nodes: Node[], more: object = {}, registry = reg) => {
  const r = compilePage(siteWith(nodes, more), 'home', { registry })
  assert.ok(r.ok, JSON.stringify(!r.ok && r.problems))
  return r.html
}
const line = (runs: object[], base: object = {}, more: object = {}) =>
  ({
    ...text('t', ''),
    props: { level: 'h1', runs },
    style: { base: { fitWidth: true, ...base } },
    ...more,
  }) as unknown as Node
const h1 = (html: string) => /<h1.*?<\/h1>/s.exec(html)![0]

test('a line of fitWidth is measured by a hidden copy of its words', () => {
  const html = page([line([{ text: 'Under' }, { text: 'tow' }])])
  assert.match(
    h1(html),
    /data-fit="Undertow".*><span><span>Under(<[^>]*>)*tow(<\/span>)+<\/h1>$/,
  )
  assert.match(html, /\[data-fit\]:not\(\[data-fit=""\]\)::after/)
  // the estimate stays for a browser without it
  assert.match(html, /font-size:clamp\(8px,calc\(100cqw \/ 4\.48\),1000px\)/)
})

test('the copy has the tracking the line has', () => {
  const html = page([line([{ text: 'Undertow' }], { letterSpacing: 0.045 })])
  assert.match(html, /--s-ls:0?\.045em/)
  // tracking a container gives reaches the line as it did
  assert.doesNotMatch(page([line([{ text: 'Undertow' }])]), /--s-ls:/)
  const look = { ...LOOK, headingTracking: -0.03 }
  assert.match(
    page([line([{ text: 'Undertow' }])], { look }),
    /--s-ls:var\(--s-head-track\)/,
  )
})

test('tracking of a named text style is followed, and that of a query keeps the estimate', () => {
  const styles = defaultSiteStyles(LOOK)
  styles.text[0]!.decl.letterSpacing = 0.07
  const t = line([{ text: 'Undertow' }])
  t.props = { ...t.props, textStyle: styles.text[0]!.id }
  assert.match(page([t], { styles }), /--s-ls:0?\.07em/)
  const asked = line([{ text: 'Undertow' }])
  asked.style!.atWidth = [{ min: 400, decl: { letterSpacing: 0.2 } }]
  const html = page([
    { ...node('q', 'box', [asked]), style: { base: { queryWidth: true } } },
  ])
  assert.doesNotMatch(html, /data-fit/)
})

test('a line whose copy could have another width keeps the estimate', () => {
  for (const [runs, base] of [
    [[{ text: 'Under', style: { weight: 800 } }, { text: 'tow' }], {}],
    [[{ text: 'Under' }, { br: true }, { text: 'tow' }], {}],
    [[{ text: 'Write', link: { email: 'a@example.org' } }], {}],
    [[{ text: '“Undertow”' }], { hangQuotes: true }],
  ] as const) {
    const html = page([line([...runs], base)])
    assert.doesNotMatch(html, /data-fit/, JSON.stringify(runs))
    assert.match(html, /calc\(100cqw/)
  }
})

test('a page without fitWidth has none of it, and a surface keeps the estimate', () => {
  assert.doesNotMatch(page([text('t', 'Undertow')]), /data-fit|--s-f1/)
  const r = compileSurface(surfaceDoc(line([{ text: 'Undertow' }])), {
    registry: surfaceRegistry(),
    profile: PROFILE,
  })
  assert.ok(r.ok, JSON.stringify(!r.ok && r.problems))
  assert.doesNotMatch(JSON.stringify(r), /data-fit|--s-f1/)
})

test('below a shader the copy is an element, as the shader host refuses a pseudo-element', () => {
  const hero = (more: object = {}) =>
    h1(
      page(
        [
          {
            ...node('hero', 'column', [
              text('p', 'Rotterdam'),
              line([{ text: 'Undertow' }], {}, more),
            ]),
            motion: { trigger: 'enter-view', gpu: 'mist' },
          } as unknown as Node,
        ],
        {
          customEffects: [
            {
              name: 'mist',
              settings: {},
              source: 'vec4 shade(vec2 uv){return vec4(1.);}',
            },
          ],
        },
        createRegistry({ gpu: { enabled: true } }),
      ),
    )
  assert.match(
    hero(),
    /data-fit="".*Undertow<\/span><\/span><span aria-hidden="true"[^>]*>Undertow<\/span><\/h1>/,
  )
  // split letters would take the copy for part of the line
  assert.match(
    hero({
      motion: {
        trigger: 'load',
        steps: [
          {
            target: 'letters',
            from: { opacity: 0 },
            to: { opacity: 1 },
            durationMs: 300,
          },
        ],
      },
    }),
    /data-fit="Undertow"/,
  )
})

test('a line with other words in a state is sized for the longest of them, by the estimate', () => {
  const values = [{ name: 'open', type: 'text', initial: 'no', keep: 'view' }]
  const sized = (words: string) => {
    const html = page(
      [
        line(
          [{ text: 'Shut' }],
          {},
          {
            style: {
              base: { fitWidth: true },
              when: [
                {
                  state: 'site.open',
                  is: 'yes',
                  props: { runs: [{ text: words }] },
                },
              ],
            },
          },
        ),
      ],
      { values },
    )
    assert.doesNotMatch(h1(html), /data-fit/)
    return /font-size:clamp\(8px,calc\(100cqw \/ ([\d.]+)\)/.exec(html)![1]
  }
  // 14 and 4 letters of 0.56 em
  assert.equal(sized('Open till late'), '7.84')
  assert.equal(sized('On'), '2.24')
})

test('a text or a button of a built row fits, and one whose words come in the browser is not fitted', () => {
  const at = { from: 'item' as const, field: 'title' }
  const row = {
    ...node('row', 'column', [
      line([{ text: '', bind: at }]),
      {
        ...node('b', 'button'),
        props: { label: 'x', link: { url: 'https://example.org' } },
        bind: { label: at },
        style: { base: { fitWidth: true } },
      } as Node,
    ]),
  }
  const list = { ...node('l', 'list', [row]), repeat: { source: 'items' } }
  const r = compilePage(siteWith([list as Node]), 'home', {
    registry: itemsRegistry(),
    data: { rows: { items: [{ title: 'Undertow', themes: [] }] } },
  })
  assert.ok(r.ok, JSON.stringify(!r.ok && r.problems))
  assert.equal(r.html.match(/data-fit="Undertow"/g)?.length, 2)

  const later = page(
    [
      line([
        { text: 'Hi ' },
        { text: '', bind: { from: 'value', field: 'who' } },
      ]),
    ],
    {
      values: [{ name: 'who', type: 'text', initial: '', keep: 'view' }],
    },
  )
  assert.doesNotMatch(later, /data-fit|100cqw/)
})
