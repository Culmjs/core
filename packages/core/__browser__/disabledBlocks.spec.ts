// `props.disabled` and its layer on a text, a block and a button, in a real browser with a trusted pointer and keys.
import assert from 'node:assert/strict'
import test, { after, before } from 'node:test'
import { compilePage, type Node } from '../src/index.ts'
import { node, sampleRegistry, siteWith, text } from '../__tests__/kit.ts'
import {
  openBrowser,
  type Browser,
  type Page,
} from '../../tools/src/measure/browser.ts'

let browser: Browser
before(async () => {
  const b = await openBrowser()
  assert.ok(b.ok, JSON.stringify(b))
  browser = b.browser
})
after(() => browser?.close())

const url = 'https://site.culm.invalid/'
const OFF = { disabled: true }

async function open(
  nodes: Node[],
  run: (p: Page) => Promise<void>,
  scheme: 'light' | 'dark' = 'light',
) {
  const r = compilePage(siteWith(nodes), 'home', {
    registry: sampleRegistry(),
    mode: 'live',
  })
  assert.ok(r.ok, JSON.stringify(!r.ok && r.problems))
  const files = new Map((r.assets ?? []).map(a => [url + a.path, a.content]))
  const p = await browser.newPage()
  try {
    await p.answer(async u =>
      u === url
        ? { type: 'text/html', body: r.html }
        : files.has(u)
          ? { type: 'text/javascript', body: files.get(u)! }
          : u === url + 'favicon.ico'
            ? { type: 'image/x-icon', body: '' }
            : undefined,
    )
    await p.setViewport(800, 900)
    await p.setReducedMotion(false)
    await p.setScheme(scheme)
    assert.ok((await p.goto(url, 15000)).ok)
    await run(p)
    assert.deepEqual(p.errors, [])
  } finally {
    await p.close()
  }
}

type Key = Parameters<Page['key']>[0]
const press = async (p: Page, k: Key) => {
  await p.key(k, true)
  await p.key(k, false)
}
const btn = (id: string, props: object = {}, more: object = {}): Node => ({
  ...node(id, 'button'),
  props: { label: id, ...props },
  ...more,
})
const B = (id: string) =>
  `[...document.querySelectorAll('button')].find(e => e.textContent.trim() === '${id}')`
const now = (p: Page) =>
  p.evaluate<string>('document.activeElement.textContent.trim()')
/** A trusted click on the middle of what `expr` names. */
const click = async (p: Page, expr: string) => {
  const [x, y] = JSON.parse(
    await p.evaluate<string>(
      `(r => JSON.stringify([r.x + r.width / 2, r.y + r.height / 2]))(${expr}.getBoundingClientRect())`,
    ),
  ) as [number, number]
  await p.pointer(x, y, true)
}
const frames = (p: Page) =>
  p.evaluate(
    `new Promise(r => requestAnimationFrame(() => requestAnimationFrame(() => r(0))))`,
  )

const toggle = { on: [{ on: 'click', do: { toggle: 'x' } }] }
const flips = (kids: Node[]): Node =>
  ({
    ...node('h', 'column', kids),
    state: [{ name: 'x', values: 'on-off', initial: 'off' }],
  }) as Node
const X = `document.querySelector('[data-s-x]').getAttribute('data-s-x')`

test('a click on a disabled button, on its words and on its icon, flips nothing, and an enabled one flips', async () => {
  const hover = { on: [...toggle.on, { on: 'hover', do: { toggle: 'x' } }] }
  await open(
    [
      flips([
        btn('off', { ...OFF, icon: 'star' }, hover),
        btn('on', {}, toggle),
      ]),
    ],
    async p => {
      await click(p, B('off'))
      assert.equal(
        await p.evaluate(X),
        'off',
        'its words, and the pointer over it',
      )
      await click(p, `${B('off')}.querySelector('svg')`)
      assert.equal(await p.evaluate(X), 'off', 'its icon')
      await p.evaluate(`${B('off')}.click()`)
      assert.equal(await p.evaluate(X), 'off', 'a click a script makes')
      await click(p, B('on'))
      assert.equal(await p.evaluate(X), 'on')
    },
  )
})

test('Tab passes a disabled button, which takes no focus from a script, so Enter reaches the one after it', async () => {
  await open(
    [flips([btn('a'), btn('off', OFF, toggle), btn('c')])],
    async p => {
      await p.tab()
      assert.equal(await now(p), 'a')
      await p.tab()
      assert.equal(await now(p), 'c')
      await p.evaluate(`${B('off')}.focus()`)
      assert.equal(await now(p), 'c', 'it takes no focus from a script')
      await press(p, 'Enter')
      assert.equal(await p.evaluate(X), 'off')
    },
  )
})

test('the arrow keys pass a disabled button, in a block with keys and in a tab list', async () => {
  const tab = (v: string, props: object = {}) =>
    btn(
      `t${v}`,
      { tabs: 'tab', ...props },
      { on: [{ on: 'click', do: { set: 'tab', to: v } }] },
    )
  const panel = (v: string) => ({
    ...node(`p${v}`, 'box', [text(`w${v}`, v)]),
    props: { tabs: 'panel' },
    style: {
      base: { hidden: true },
      when: [{ state: 'tab', is: v, decl: { hidden: false } }],
    },
  })
  await open(
    [
      {
        ...node('m', 'row', [btn('a'), btn('off', OFF), btn('c')]),
        props: { keys: 'arrows' },
      },
      {
        ...node('h', 'column', [
          {
            ...node('l', 'row', [tab('1'), tab('2', OFF), tab('3')]),
            props: { tabs: 'list' },
          },
          ...['1', '2', '3'].map(panel),
        ]),
        state: [{ name: 'tab', values: ['1', '2', '3'], initial: '1' }],
      } as unknown as Node,
    ],
    async p => {
      await p.evaluate(`${B('a')}.focus()`)
      await press(p, 'ArrowRight')
      assert.equal(await now(p), 'c')
      await press(p, 'ArrowLeft')
      assert.equal(await now(p), 'a')
      await p.evaluate(`${B('t1')}.focus()`)
      await press(p, 'ArrowRight')
      assert.equal(await now(p), 't3')
      assert.equal(
        await p.evaluate(
          `document.querySelector('[data-s-tab]').getAttribute('data-s-tab')`,
        ),
        '3',
      )
      await click(p, B('t2'))
      assert.equal(
        await p.evaluate(`${B('t2')}.getAttribute('aria-selected')`),
        'false',
      )
    },
  )
})

test('a disabled button opens no popover, and a disabled submit button sends no form, not from Enter in a field either', async () => {
  await open(
    [
      btn('opens', { ...OFF, opens: 'pop', command: 'toggle-popover' }),
      {
        ...node('pop', 'box', [text('pt', 'Pop')]),
        props: { layer: 'popover-auto' },
      },
      node('f', 'form', [
        { ...node('who', 'field'), props: { name: 'name', label: 'Who' } },
        btn('send', OFF),
      ]),
    ],
    async p => {
      await p.evaluate(
        `window.sent = 0, document.addEventListener('submit', e => { e.preventDefault(); window.sent++ })`,
      )
      await click(p, B('opens'))
      assert.equal(
        await p.evaluate(
          `document.getElementById('w-pop').matches(':popover-open')`,
        ),
        false,
      )
      await click(p, B('send'))
      await p.evaluate(`document.querySelector('[name=name]').focus()`)
      await press(p, 'Enter')
      assert.equal(await p.evaluate('window.sent'), 0)
      await p.evaluate(`${B('send')}.disabled = false`)
      await click(p, B('send'))
      assert.equal(await p.evaluate('window.sent'), 1, 'it was the attribute')
    },
  )
})

test('the pointer over a disabled button, text or block plays no hover motion, and over an enabled button it does', async () => {
  const motion = {
    trigger: 'hover',
    steps: [
      {
        target: 'self',
        from: { opacity: 1 },
        to: { opacity: 0.2 },
        durationMs: 60,
        ease: 'linear',
      },
    ],
  }
  await open(
    [
      btn('off', OFF, { motion }),
      {
        ...node('g', 'box', [text('gt', 'Words')]),
        props: OFF,
        motion,
      } as unknown as Node,
      btn('on', {}, { motion }),
    ],
    async p => {
      const playing = (expr: string) =>
        p.evaluate<number>(`${expr}.getAnimations().length`)
      const G = `document.querySelector('[data-off]')`
      for (const [expr, n] of [
        [B('off'), 0],
        [G, 0],
        [B('on'), 1],
      ] as const) {
        const [x, y] = JSON.parse(
          await p.evaluate<string>(
            `(r => JSON.stringify([r.x + 5, r.y + 5]))(${expr}.getBoundingClientRect())`,
          ),
        ) as [number, number]
        await p.pointer(x, y)
        await frames(p)
        assert.equal(await p.evaluate(`${expr}.matches(':hover')`), true, expr)
        assert.equal(await playing(expr), n, expr)
      }
      assert.equal(await p.evaluate(`${G}.hasAttribute('tabindex')`), false)
    },
  )
})

for (const scheme of ['light', 'dark'] as const)
  test(`the disabled layer paints a button, a text and a block in ${scheme}, at rest and under the pointer, over a hover and a dark layer`, async () => {
    const style = {
      base: { opacity: 1, bg: '#c0c0c0' },
      hover: { opacity: 0.9, bg: '#00ff00' },
      dark: { opacity: 0.8, bg: '#303030' },
      darkHover: { bg: '#00aa00' },
      disabled: { opacity: 0.5, bg: '#ff00ff' },
    } as Node['style']
    const all = (props: NonNullable<Node['props']>, k: string): Node[] => [
      btn(`b${k}`, props, { style }),
      text(`t${k}`, 'a', {
        props: { runs: [{ text: 'Words' }], ...props },
        style,
      }),
      { ...node(`g${k}`, 'row', [text(`w${k}`, 'In')]), props, style },
    ]
    await open(
      [...all(OFF, 'off'), ...all({}, 'on')],
      async p => {
        const main = `[...document.querySelector('main').querySelectorAll('button,p,div')].filter(e => /^(boff|bon|Words|In)$/.test(e.textContent.trim()) && getComputedStyle(e).backgroundColor !== 'rgba(0, 0, 0, 0)')`
        const look = (i: number) =>
          p.evaluate<string>(
            `(s => s.opacity + ' ' + s.backgroundColor)(getComputedStyle(${main}[${i}]))`,
          )
        assert.equal(await p.evaluate(`${main}.length`), 6)
        for (let i = 0; i < 6; i++) {
          const off = i < 3
          const want = off
            ? '0.5 rgb(255, 0, 255)'
            : scheme === 'dark'
              ? '0.8 rgb(48, 48, 48)'
              : '1 rgb(192, 192, 192)'
          assert.equal(await look(i), want, `${i} at rest`)
        }
        for (let i = 0; i < 3; i++) {
          const [x, y] = JSON.parse(
            await p.evaluate<string>(
              `(r => JSON.stringify([r.x + 5, r.y + 5]))(${main}[${i}].getBoundingClientRect())`,
            ),
          ) as [number, number]
          await p.pointer(x, y)
          await frames(p)
          assert.equal(
            await p.evaluate(`${main}[${i}].matches(':hover')`),
            true,
          )
          assert.equal(await look(i), '0.5 rgb(255, 0, 255)', `${i} hovered`)
        }
      },
      scheme,
    )
  })

test('a disabled block, text and button fill less than their parent, and a disabled text and button go on shimmering', async () => {
  const base = {
    width: 'fill',
    maxWidth: { fillLess: 32 },
  }
  const style = { base, disabled: { opacity: 0.5 } } as Node['style']
  const loop = {
    ...style,
    base: { ...base, animate: 'shimmer' },
  } as Node['style']
  await open(
    [
      node('c', 'column', [
        { ...node('g', 'box', [text('gt', 'Words')]), props: OFF, style },
        text('t', 'a', {
          props: { runs: [{ text: 'Loading' }], ...OFF },
          style: loop,
        }),
        btn('b', OFF, { style: loop }),
      ]),
    ],
    async p => {
      const kid = `document.querySelector('[data-off]').parentElement.children`
      // a shimmer stands still until a frame has found it near the window
      const read = await p.evaluate<[number, string, string[]][]>(
        `new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))).then(() => [...${kid}].map(e => [e.parentElement.getBoundingClientRect().width - e.getBoundingClientRect().width, getComputedStyle(e).opacity, e.getAnimations().map(a => a.animationName + ' ' + a.playState)]))`,
      )
      assert.deepEqual(read, [
        [32, '0.5', []],
        [32, '0.5', ['s-lp-shimmer running']],
        [32, '0.5', ['s-lp-shimmer running']],
      ])
    },
  )
})
