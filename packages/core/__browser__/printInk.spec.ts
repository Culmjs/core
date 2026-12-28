// The colour of words on a printed page whose ground is not printed, read in Chrome with print media on.
import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import {
  createRegistry,
  type Look,
  type Node,
  type Style,
} from '../src/index.ts'
import { LOOK, node, text } from '../__tests__/kit.ts'
import { openBrowser, type Browser } from '../../tools/src/measure/browser.ts'
import { PICTURE, css, openDoc } from './openDoc.ts'

let browser: Browser
before(async () => {
  const o = await openBrowser()
  assert.ok(o.ok, JSON.stringify(o))
  browser = o.browser
})
after(() => browser?.close())

const WHITE = 'rgb(255, 255, 255)'
const INK = 'rgb(17, 17, 17)'
const BLACK = 'rgb(0, 0, 0)'
const px = (n: number) => ({ n, unit: 'px' }) as const
const styled = (n: Node, style: Style): Node => ({ ...n, style })
const registry = createRegistry({ gpu: { enabled: true } })
/** The element that holds these words and nothing else. */
const at = (words: string) =>
  `[...document.querySelectorAll('.s-site :is(p,h2,a,span,summary,li,code,pre,text)')].findLast(e => e.textContent === ${JSON.stringify(words)})`
const light = (id: string, words: string, more: Style['base'] = {}): Node =>
  styled(text(id, words), { base: { color: '#ffffff', ...more } })
/** A block with something laid behind its words. */
const over = (id: string, ground: Node, words: Node[]): Node =>
  styled(
    node(id, 'box', [
      { ...ground, placement: { mode: 'behind', x: 0, y: 0 } } as Node,
      ...words,
    ]),
    { base: { height: px(120) } },
  )
const video: Node = {
  ...node('vid', 'video'),
  props: { assetId: 'film' },
}
const picture: Node = {
  ...node('pic', 'image'),
  props: { src: PICTURE, alt: 'Dark' },
}

/** Opens the nodes and reads the colour of the words on the screen, then in print. */
const colours = async (
  look: Partial<Look>,
  nodes: Node[],
  want: Record<string, [screen: string, print: string]>,
  key: 'color' | 'fill' = 'color',
) =>
  openDoc(
    browser,
    nodes,
    {
      site: { print: true, look: { ...LOOK, dark: 'light', ...look } },
      registry,
    },
    async p => {
      const read = async () => {
        const got: Record<string, string> = {}
        for (const words of Object.keys(want))
          got[words] = words.startsWith('the number of ')
            ? (
                await css(
                  p,
                  `${at(words.slice(14))}.parentElement`,
                  [key],
                  '::before',
                )
              )[key]!
            : (await css(p, at(words), [key]))[key]!
        return got
      }
      const screen = await read()
      await p.setPrint(true)
      const print = await read()
      assert.deepEqual(
        Object.fromEntries(
          Object.keys(want).map(w => [w, [screen[w], print[w]]]),
        ),
        want,
      )
    },
  )

test('a light look whose own ground is dark keeps it in print, so its light words read', () =>
  openDoc(
    browser,
    [text('t', 'Words')],
    {
      site: {
        print: true,
        look: {
          ...LOOK,
          bg: '#101418',
          ink: '#f4f4f4',
          brand: '#9fd0ff',
          dark: 'light',
        },
      },
    },
    async p => {
      const ground = async () =>
        (await css(p, `document.querySelector('main')`, ['backgroundColor']))
          .backgroundColor
      await p.setPrint(true)
      assert.equal(await ground(), 'rgb(16, 20, 24)')
      assert.equal(
        (await css(p, at('Words'), ['color'])).color,
        'rgb(244, 244, 244)',
      )
    },
  ))

test('words that stood on the ground of the page are dark in print: a text, a link, a marked word, code, a table, a fold, a list, a gradient', () =>
  colours(
    { bg: '#8a8a8a', ink: '#000000', brand: '#000000' },
    [
      light('t', 'Plain'),
      {
        ...light('r', ''),
        props: {
          level: 'p',
          runs: [
            { text: 'Go ' },
            { text: 'linked', link: { url: 'https://example.org' } },
            { text: 'pale', style: { color: '#ffeeaa' } },
            { text: 'marked', style: { color: '#ffeeaa', bg: '#223344' } },
          ],
        },
        style: { base: { color: '#ffffff', links: { color: '#ddffdd' } } },
      },
      {
        ...light('c', ''),
        props: {
          level: 'code',
          runs: [{ text: 'let', style: { color: '#ffffff' } }],
        },
      },
      styled(
        node('tb', 'table', [
          node('tr', 'table-row', [
            node('td', 'table-cell', [text('tt', 'Cell')]),
          ]),
        ]),
        { base: { color: '#ffffff' } },
      ),
      {
        ...node('d', 'details', [
          text('dt', 'Inside'),
          // its own ground is printed, so the light words of the fold stay light on it
          styled(node('db', 'box', [text('dbt', 'On a band')]), {
            base: { bg: '#112233' },
          }),
        ]),
        props: { summary: 'Fold' },
        style: { base: { color: '#ffffff' } },
      },
      over('hero', picture, [light('gp', 'On a picture there')]),
      light('g', 'Gradient', {
        textFill: { from: '#ffffff', to: '#ddffdd', angle: 90 },
      }),
    ],
    {
      Plain: [WHITE, BLACK],
      linked: ['rgb(221, 255, 221)', BLACK],
      pale: ['rgb(255, 238, 170)', BLACK],
      marked: ['rgb(255, 238, 170)', 'rgb(255, 238, 170)'],
      let: [WHITE, BLACK],
      Cell: [WHITE, BLACK],
      Fold: [WHITE, BLACK],
      Inside: [WHITE, BLACK],
      'On a band': [WHITE, WHITE],
      'On a picture there': [WHITE, WHITE],
      Gradient: ['rgba(0, 0, 0, 0)', BLACK],
    },
  ))

test('a dark band in a light page prints as it is, and so do words over a picture', () =>
  colours(
    {},
    [
      styled(node('band', 'box', [light('b', 'Band')]), {
        base: { bg: '#112233' },
      }),
      over('hero', picture, [light('h', 'On a picture')]),
      // it reads no better on the screen: its author chose it
      light('pale', 'Pale by choice', { color: '#cccccc' }),
    ],
    {
      Band: [WHITE, WHITE],
      'Pale by choice': ['rgb(204, 204, 204)', 'rgb(204, 204, 204)'],
      'On a picture': [WHITE, WHITE],
    },
  ))

test('words over a video or a shader, which print leaves out, are dark', () =>
  colours(
    {},
    [
      over('hero', video, [
        light('h', 'On a video'),
        {
          ...node('ol', 'list', [node('li', 'box', [text('lt', 'One')])]),
          props: { marker: 'decimal' },
          style: { base: { color: '#ffffff' } },
        },
      ]),
      {
        ...styled(node('sh', 'box', [light('s', 'On a shader')]), {
          base: { height: px(100) },
        }),
        motion: { trigger: 'enter-view', gpu: 'contours' },
      } as Node,
      {
        ...styled(node('sd', 'box', [light('sdt', 'On its dark poster')]), {
          base: { height: px(100), bg: '#112233' },
        }),
        motion: { trigger: 'enter-view', gpu: 'contours' },
      } as Node,
    ],
    {
      'On a video': [WHITE, INK],
      One: [WHITE, INK],
      'the number of One': [WHITE, INK],
      'On a shader': [WHITE, INK],
      'On its dark poster': [WHITE, WHITE],
    },
  ))

test('a fill that print replaces takes its words along, and a colour print sets stays', () =>
  colours(
    {},
    [
      styled(
        node('x', 'box', [
          light('a', 'Lost'),
          {
            ...light('b', 'Said'),
            style: { base: { color: '#ffffff' }, print: { color: '#cccccc' } },
          },
        ]),
        { base: { bg: '#112233' }, print: { bg: '#ffffff' } },
      ),
      styled(
        node('band', 'box', [
          styled(node('in', 'box', [light('c', 'Lost in a band')]), {
            base: { bg: '#223344' },
            print: { bg: '#ffffff' },
          }),
        ]),
        { base: { bg: '#112233' } },
      ),
    ],
    {
      Lost: [WHITE, INK],
      'Lost in a band': [WHITE, INK],
      Said: [WHITE, 'rgb(204, 204, 204)'],
    },
  ))

/** Sets a state of the page, as a button would, by the attribute its layers read. */
const PLAN = [{ name: 'plan', values: ['free', 'pro'], initial: 'free' }]
const choose = (plan: string) =>
  `document.querySelector('[data-s-plan]').setAttribute('data-s-plan', '${plan}')`
/** The colour of words and the fill of the block round them, printed with each plan chosen. */
const printedBy = async (nodes: Node[], words: string, plans: string[]) => {
  const got: Record<string, [string, string]> = {}
  await openDoc(
    browser,
    [{ ...node('hold', 'box', nodes), state: PLAN } as Node],
    { site: { print: true, look: { ...LOOK, dark: 'light' } }, registry },
    async p => {
      await p.setPrint(true)
      for (const plan of plans) {
        await p.evaluate(choose(plan))
        got[plan] = [
          (await css(p, at(words), ['color'])).color!,
          (await css(p, `${at(words)}.parentElement`, ['backgroundColor']))
            .backgroundColor!,
        ]
      }
    },
  )
  return got
}
const pro = (decl: Style['base']) =>
  [{ state: 'plan', is: 'pro', decl }] as Style['when']
const LOST = { base: { bg: '#112233' }, print: { bg: '#ffffff' } } as Style

test('a chosen card keeps the pair of colours it is chosen with', async () =>
  assert.deepEqual(
    await printedBy(
      [
        styled(
          node('card', 'box', [
            styled(text('t', 'Pro'), {
              base: { color: '#112233' },
              when: pro({ color: '#ffffff' }),
            }),
          ]),
          { base: { bg: '#ffffff' }, when: pro({ bg: '#112233' }) },
        ),
      ],
      'Pro',
      ['free', 'pro'],
    ),
    {
      free: ['rgb(17, 34, 51)', WHITE],
      pro: [WHITE, 'rgb(17, 34, 51)'],
    },
  ))

test('words that only a state makes light are dark in print where their ground is not printed', async () =>
  assert.deepEqual(
    await printedBy(
      [
        styled(
          node('band', 'box', [
            styled(text('t', 'Pro'), {
              base: { color: '#777777' },
              when: pro({ color: '#ffffff' }),
            }),
          ]),
          LOST,
        ),
      ],
      'Pro',
      ['pro'],
    ),
    { pro: [INK, WHITE] },
  ))

test('one colour for the words of every state where there is one, else the fill a state gives is left out', async () => {
  const CLEAR = 'rgba(0, 0, 0, 0)'
  const card = (fill: Style['base']) =>
    styled(
      node('band', 'box', [
        styled(node('card', 'box', [light('t', 'Pro')]), { when: pro(fill) }),
      ]),
      LOST,
    )
  // dark words read on white and on this blue
  assert.deepEqual(
    await printedBy([card({ bg: '#6699cc' })], 'Pro', ['free', 'pro']),
    { free: [INK, CLEAR], pro: [INK, 'rgb(102, 153, 204)'] },
  )
  assert.deepEqual(
    await printedBy([card({ bg: '#112233' })], 'Pro', ['free', 'pro']),
    { free: [INK, CLEAR], pro: [INK, CLEAR] },
  )
})

test('a layer of a state, of a width and of a neighbour is read as a `when` is', () =>
  colours(
    {},
    [
      styled(
        node('band', 'box', [
          {
            ...text('off', 'Sold out'),
            props: { ...text('off', 'Sold out').props, disabled: true },
            style: {
              base: { color: '#777777' },
              disabled: { color: '#ffffff' },
            },
          },
          styled(
            node('wide', 'box', [
              styled(text('w', 'Wide'), {
                base: { color: '#777777' },
                atWidth: [{ min: 300, decl: { color: '#ffffff' } }],
              }),
            ]),
            { base: { queryWidth: true } },
          ),
          styled(text('n', 'Beside'), {
            base: { color: '#777777' },
            has: [{ before: 'box', decl: { color: '#ffffff' } }],
          }),
        ]),
        LOST,
      ),
    ],
    {
      'Sold out': [WHITE, INK],
      Wide: [WHITE, INK],
      Beside: [WHITE, INK],
    },
  ))

test('a light label in a drawing is dark in print where its ground is not printed', () =>
  colours(
    {},
    [
      over('hero', video, [
        {
          ...node('draw', 'shape'),
          props: {
            geometry: { type: 'scene', view: [200, 60] },
            marks: [{ label: 'Peak', at: [40, 30], fill: '#ffffff' }],
          },
          style: { base: { width: px(200), height: px(60) } },
        } as Node,
      ]),
    ],
    { Peak: [WHITE, INK] },
    'fill',
  ))

test('where a chosen fill is left out, the chosen card alone is outlined, in the colour of its words', () =>
  openDoc(
    browser,
    [
      {
        ...styled(
          node('band', 'box', [
            ...['free', 'pro'].map(is =>
              styled(node(is, 'box', [light(`t${is}`, `Plan ${is}`)]), {
                when: [{ state: 'plan', is, decl: { bg: '#112233' } }],
              }),
            ),
          ]),
          LOST,
        ),
        state: PLAN,
      } as Node,
    ],
    { site: { print: true, look: { ...LOOK, dark: 'light' } }, registry },
    async p => {
      const lines = async () => {
        const got: string[] = []
        for (const is of ['free', 'pro']) {
          const c = await css(p, `${at(`Plan ${is}`)}.parentElement`, [
            'outlineWidth',
            'outlineStyle',
            'outlineColor',
          ])
          got.push(
            c.outlineStyle === 'none' || c.outlineWidth === '0px'
              ? 'none'
              : `${c.outlineWidth} ${c.outlineColor}`,
          )
        }
        return got
      }
      assert.deepEqual(await lines(), ['none', 'none'])
      // the name the tick of a field reads its size from, which a card would hand down to a field in it
      assert.equal(
        await p.evaluate(
          `getComputedStyle(${at('Plan free')}).getPropertyValue('--s-mk')`,
        ),
        '',
      )
      await p.setPrint(true)
      assert.deepEqual(await lines(), [`2px ${INK}`, 'none'])
      await p.evaluate(choose('pro'))
      assert.deepEqual(await lines(), ['none', `2px ${INK}`])
    },
  ))
