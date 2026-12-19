// A text control's own text in a real browser: the placeholder colour, the control size with its 16 px floor on a phone, and the colour scheme of a control and a link.
import assert from 'node:assert/strict'
import test, { after, before } from 'node:test'
import { compilePage, type Node, type Style } from '../src/index.ts'
import { node, sampleRegistry, siteWith } from '../__tests__/kit.ts'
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
type Scheme = 'light' | 'dark'
async function open(
  nodes: Node[],
  scheme: Scheme,
  width: number,
  run: (p: Page) => Promise<void>,
) {
  const r = compilePage(siteWith(nodes), 'home', {
    registry: sampleRegistry(),
    mode: 'live',
  })
  assert.ok(r.ok, JSON.stringify(!r.ok && r.problems))
  const p = await browser.newPage()
  try {
    await p.answer(async u =>
      u === url
        ? { type: 'text/html', body: r.html }
        : u === url + 'favicon.ico'
          ? { type: 'image/x-icon', body: '' }
          : undefined,
    )
    await p.setViewport(width, 900)
    // the scheme the test asserts is set here: the machine's own appearance is never read
    await p.setScheme(scheme)
    assert.ok((await p.goto(url, 15000)).ok)
    await run(p)
    assert.deepEqual(p.errors, [])
  } finally {
    await p.close()
  }
}

const field = (id: string, style?: Style, props: object = {}) =>
  ({
    ...node(id, 'field'),
    props: {
      name: 'name',
      label: id,
      post: id,
      placeholder: 'Zed',
      ...props,
    },
    ...(style ? { style } : {}),
  }) as Node
const link = (id: string, style?: Style) =>
  ({
    ...node(id, 'button'),
    props: { label: id, link: { url: 'https://x.org/' } },
    ...(style ? { style } : {}),
  }) as Node
const forms = (...fields: Node[]) => node('fm', 'form', fields)
const js = <T>(p: Page, expr: string) => p.evaluate<T>(expr)
const CTL = (id: string) => `document.querySelector('input[name=${id}]')`
// a field posts under its `post`, which these tests set to its id; a field's control is the input the label holds
const read = (p: Page, el: string, pseudo: string | null, props: string[]) =>
  js<Record<string, string>>(
    p,
    `(() => { const c = getComputedStyle(${el}, ${JSON.stringify(pseudo)}); return ${JSON.stringify(
      props,
    )}.reduce((o, k) => (o[k] = c[k], o), {}) })()`,
  )

test('a placeholder colour paints the control in the browser in each scheme, at full strength, and a field without one keeps the browser colour', async () => {
  const nodes = [
    forms(
      field('a', {
        base: { placeholder: '#ff0000' },
        dark: { placeholder: '#00ff00' },
        hover: { placeholder: '#0000ff' },
      }),
      field('b'),
      field('m', { base: { placeholder: '#ff0000' } }, { name: 'message' }),
    ),
  ]
  await open(nodes, 'light', 1000, async p => {
    const a = await read(p, CTL('a'), '::placeholder', ['color', 'opacity'])
    assert.deepEqual(a, { color: 'rgb(255, 0, 0)', opacity: '1' })
    const b = await read(p, CTL('b'), '::placeholder', ['color'])
    assert.notEqual(b.color, 'rgb(255, 0, 0)')
    // a message field is a textarea
    const m = await read(
      p,
      `document.querySelector('textarea')`,
      '::placeholder',
      ['color'],
    )
    assert.equal(m.color, 'rgb(255, 0, 0)')
    // the colour is the control's, not the label's: the label's own text keeps the page's
    const label = await read(p, `${CTL('a')}.parentElement`, null, ['color'])
    assert.notEqual(label.color, 'rgb(255, 0, 0)')
  })
  await open(nodes, 'dark', 1000, async p => {
    const a = await read(p, CTL('a'), '::placeholder', ['color'])
    assert.equal(a.color, 'rgb(0, 255, 0)')
  })
})

test('a placeholder colour follows the control: a hover layer and a disabled layer change it', async () => {
  const nodes = [
    forms(
      field('a', {
        base: { placeholder: '#ff0000' },
        hover: { placeholder: '#0000ff' },
      }),
      field(
        'd',
        {
          base: { placeholder: '#ff0000' },
          disabled: { placeholder: '#808080' },
        },
        { disabled: true },
      ),
    ),
  ]
  await open(nodes, 'light', 1000, async p => {
    assert.equal(
      (await read(p, CTL('d'), '::placeholder', ['color'])).color,
      'rgb(128, 128, 128)',
    )
    const at = JSON.parse(
      await js<string>(
        p,
        `(() => { const r = ${CTL('a')}.getBoundingClientRect(); return JSON.stringify({ x: r.x + r.width / 2, y: r.y + r.height / 2 }) })()`,
      ),
    ) as { x: number; y: number }
    await p.pointer(at.x, at.y)
    assert.equal(
      (await read(p, CTL('a'), '::placeholder', ['color'])).color,
      'rgb(0, 0, 255)',
    )
  })
})

test('a control size sets the control text where a layer says, kept at 16 px on a phone, and a control with none is 16 px as it was', async () => {
  const nodes = [
    forms(
      // shadcn's text-base md:text-sm: 14 px from 768 px, 16 below
      field('a', {
        base: { input: { size: 14 } },
        md: { input: { size: 16 } },
      }),
      field('s', { base: { input: { size: 12 } } }),
      field('l', { base: { input: { size: 20 } } }),
      field('n', {}),
      field('t', { base: { size: 30, input: { size: 14 } } }),
    ),
  ]
  const sizes = (p: Page) =>
    js<Record<string, string>>(
      p,
      `Object.fromEntries(['a','s','l','n','t'].map(id => [id, getComputedStyle(document.querySelector('input[name=' + id + ']')).fontSize]))`,
    )
  await open(nodes, 'light', 1280, async p => {
    assert.deepEqual(await sizes(p), {
      a: '14px',
      s: '12px',
      l: '20px',
      n: '16px',
      t: '14px',
    })
    // a node's `size` goes on the label, and the control keeps its own
    assert.equal(
      (await read(p, `${CTL('t')}.parentElement`, null, ['fontSize'])).fontSize,
      '30px',
    )
  })
  // 767 px and under: the md layer; the floor is for a phone only, so a 12 px control is 12 px at 700 px
  await open(nodes, 'light', 700, async p => {
    assert.deepEqual(await sizes(p), {
      a: '16px',
      s: '12px',
      l: '20px',
      n: '16px',
      t: '14px',
    })
  })
  // 768 px is above the md band
  await open(nodes, 'light', 768, async p => {
    assert.equal((await sizes(p)).a, '14px')
  })
  // a phone: the floor holds whatever a layer sets, and a larger size stays
  await open(nodes, 'light', 390, async p => {
    assert.deepEqual(await sizes(p), {
      a: '16px',
      s: '16px',
      l: '20px',
      n: '16px',
      t: '16px',
    })
  })
})

test('a control size set in a phone layer is still 16 px on a phone, and the size a width layer sets shows in its band only', async () => {
  const nodes = [
    forms(
      field('p', { phone: { input: { size: 12 } } }),
      field('w', {
        base: { input: { size: 18 } },
        sm: { input: { size: 13 } },
      }),
    ),
  ]
  await open(nodes, 'light', 1280, async p => {
    assert.equal((await read(p, CTL('p'), null, ['fontSize'])).fontSize, '16px')
    assert.equal((await read(p, CTL('w'), null, ['fontSize'])).fontSize, '18px')
  })
  // sm holds below 640 px: 13 px, which a phone then floors
  await open(nodes, 'light', 620, async p => {
    assert.equal((await read(p, CTL('w'), null, ['fontSize'])).fontSize, '13px')
  })
  await open(nodes, 'light', 390, async p => {
    assert.equal((await read(p, CTL('p'), null, ['fontSize'])).fontSize, '16px')
    assert.equal((await read(p, CTL('w'), null, ['fontSize'])).fontSize, '16px')
  })
})

test('a colour scheme on a control and on a link holds in a dark page, and one without it follows the page', async () => {
  const nodes = [
    forms(
      field('a', { base: { colorScheme: 'light' } }, { input: 'date' }),
      field('b', {}, { input: 'date' }),
      field(
        'c',
        { base: { colorScheme: 'light' }, dark: { colorScheme: 'dark' } },
        { input: 'number' },
      ),
      field('k', { base: { colorScheme: 'light' } }, { input: 'checkbox' }),
    ),
    link('lk', { base: { colorScheme: 'light' } }),
    link('lp'),
  ]
  const scheme = (p: Page, el: string) =>
    read(p, el, null, ['colorScheme']).then(r => r.colorScheme)
  const links = `[...document.querySelectorAll('a[href="https://x.org/"]')]`
  await open(nodes, 'dark', 1000, async p => {
    assert.equal(await scheme(p, CTL('a')), 'light')
    assert.equal(await scheme(p, CTL('b')), 'dark')
    // the dark layer takes it back
    assert.equal(await scheme(p, CTL('c')), 'dark')
    assert.equal(await scheme(p, CTL('k')), 'light')
    assert.equal(await scheme(p, `${links}[0]`), 'light')
    assert.equal(await scheme(p, `${links}[1]`), 'dark')
    // the label round a control keeps the page's
    assert.equal(await scheme(p, `${CTL('a')}.parentElement`), 'dark')
  })
  await open(nodes, 'light', 1000, async p => {
    assert.equal(await scheme(p, CTL('a')), 'light')
    assert.equal(await scheme(p, CTL('c')), 'light')
    assert.equal(await scheme(p, CTL('b')), 'normal')
    assert.equal(await scheme(p, `${links}[1]`), 'normal')
  })
})
