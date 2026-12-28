import assert from 'node:assert/strict'
import test from 'node:test'
import {
  compilePage,
  compileSurface,
  validateSite,
  type Node,
} from '../../src/index.ts'
import { nodeFonts } from '../../src/style/fonts.ts'
import { node, sampleRegistry, siteWith } from '../kit.ts'
import { PROFILE, surfaceDoc, surfaceRegistry } from '../surfaceKit.ts'

const registry = sampleRegistry()
const bill = [{ name: 'bill', values: ['m', 'y'], initial: 'm' }]
const hold = (...children: Node[]): Node => ({
  ...node('h', 'column', children),
  state: bill,
})
const said = (id: string, kind: Node['kind'], props: object, when: object) =>
  ({
    ...node(id, kind),
    props,
    style: { when: [{ state: 'bill', is: 'y', ...when }] },
  }) as Node
const price = (props: object = {}, own: object = {}) =>
  said('p', 'text', { runs: [{ text: '£12 a month' }], ...own }, { props })
const button = (props: object, own: object = {}) =>
  said('b', 'button', { label: 'Monthly', ...own }, { props })
const problems = (w: Node, more: object = {}) =>
  validateSite(siteWith([hold(w)], more), registry).map(p => [
    p.path,
    p.message,
  ])

test('a when entry puts other words on a text and a button, by CSS alone', () => {
  const page = compilePage(
    siteWith([
      hold(
        price({
          runs: [
            { text: '£120 ' },
            { text: 'a year', link: { url: 'https://a.example' } },
          ],
        }),
        button({ label: 'Yearly' }, { icon: 'check' }),
      ),
    ]),
    'home',
    { registry },
  )
  assert.ok(page.ok, JSON.stringify(!page.ok && page.problems))
  const c =
    /<p[^>]*class="(\S+)"[^>]*><span class="s-w s-w0">£12 a month<\/span><span class="s-w s-w1">£120 <a href="https:\/\/a\.example">a year<\/a><\/span><\/p>/.exec(
      page.html,
    )?.[1]
  assert.ok(c, page.html)
  assert.match(
    page.html,
    /<\/svg><span class="s-w s-w0">Monthly<\/span><span class="s-w s-w1">Yearly<\/span><\/button>/,
  )
  assert.ok(page.html.includes(`.${c} .s-w:not(.s-w0){display:none}`))
  assert.ok(
    page.html.includes(
      `:where([data-s-bill="y"]) .${c} .s-w.s-w1,.${c}:where([data-s-bill="y"]) .s-w.s-w1{display:inline}`,
    ),
  )
  assert.ok(!/<script>[^<]*_W/.test(page.html))
})

test('the words are held to what the kind takes', () => {
  assert.deepEqual(problems(price({ runs: [{ text: 'x' }] })), [])
  assert.deepEqual(problems(price({ icon: 'x' })), [
    [
      'style.when[0].props.icon',
      'A when entry can change disabled, current, label and runs, not "icon".',
    ],
  ])
  assert.deepEqual(problems(price({ label: 'x' })), [
    ['style.when[0].props.label', 'A text takes no "label" in a when entry.'],
  ])
  assert.match(
    problems(price({ runs: [{ text: 'x'.repeat(5001) }] }))[0]![1]!,
    /^Its runs /,
  )
  assert.match(
    problems(price({ runs: [{ text: 'x', lang: '??' }] }))[0]![1]!,
    /language code/,
  )
  const data =
    'These words come from data (or are split by motion), so a when entry cannot replace them: use two texts.'
  assert.deepEqual(
    problems({
      ...price({ runs: [{ text: 'x' }] }),
      motion: {
        trigger: 'enter-view',
        steps: [{ target: 'words', from: { opacity: 0 }, ms: 300 }],
      } as unknown as Node['motion'],
    }).filter(([p]) => p?.startsWith('style')),
    [['style.when[0].props.runs', data]],
  )
  assert.deepEqual(
    problems(
      price(
        { runs: [{ text: 'x' }] },
        {
          runs: [
            {
              text: '',
              bind: { from: 'value', field: 'eta' },
            },
          ],
        },
      ),
      { values: [{ name: 'eta', type: 'text', initial: '', keep: 'view' }] },
    ),
    [['style.when[0].props.runs', data]],
  )
  assert.deepEqual(problems(button({ label: 'x' }, { done: 'Copied' }))[0], [
    'style.when[0].props.label',
    'The script rewrites this label, so a when entry cannot: remove done and busy, or use two buttons.',
  ])
  assert.deepEqual(problems(said('p', 'text', { runs: [] }, {})), [
    ['style.when[0]', 'Its style.when[0] needs decl or props.'],
  ])
})

test('the words of an entry count wherever the words of a text do', () => {
  assert.deepEqual(
    nodeFonts(
      {},
      price({ runs: [{ text: 'x', style: { font: 'sys:mono' } }] }),
    ),
    ['sys:mono'],
  )
  // a card that is one link holds no other link, in any words
  const card = {
    ...node('card', 'box', [
      price({ runs: [{ text: 'x', link: { url: 'https://a.example' } }] }),
    ]),
    props: { link: { url: 'https://b.example' } },
  } as Node
  assert.equal(problems(card).length, 1)
  const small = problems(price({ runs: [{ text: 'x', style: { size: 9 } }] }))
  assert.deepEqual(small, [])
})

test('a surface puts other words on a text as a page does', () => {
  const at = (words: object) =>
    compileSurface(surfaceDoc(hold(price({ runs: [words] }))), {
      registry: surfaceRegistry(),
      profile: PROFILE,
    })
  const c = at({ text: '£120 a year' })
  assert.ok(c.ok, JSON.stringify(!c.ok && c.problems))
  assert.match(
    JSON.stringify(c.tree),
    /"s-w s-w1"\},"children":\["£120 a year"\]/,
  )
  const lang = at({ text: 'x', lang: 'fa' })
  assert.deepEqual(!lang.ok && lang.problems.map(p => p.path), [
    'style.when.0.props.runs.0.lang',
  ])
})
