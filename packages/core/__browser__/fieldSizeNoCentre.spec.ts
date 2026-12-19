// Task 1.25: a field's size keys reach its control with or without `centreMaxWidth`, read from the page.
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
async function open(
  nodes: Node[],
  centre: boolean,
  run: (p: Page) => Promise<void>,
) {
  const r = compilePage(
    { ...siteWith(nodes), centreMaxWidth: centre },
    'home',
    { registry: sampleRegistry(), mode: 'live' },
  )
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
    await p.setViewport(1000, 900)
    assert.ok((await p.goto(url, 15000)).ok)
    await run(p)
    assert.deepEqual(p.errors, [])
  } finally {
    await p.close()
  }
}

const field = (id: string, props: object, style?: Style) =>
  ({
    ...node(id, 'field'),
    props: { name: 'name', label: id, post: id, ...props },
    ...(style ? { style } : {}),
  }) as Node
const px = (n: number) => ({ n, unit: 'px' }) as const
const SIZED: Style = {
  base: { height: px(36), padding: [4, 12, 4, 12] },
  phone: { padding: [2, 6, 2, 6] },
}
const read = (p: Page, sel: string) =>
  p.evaluate<Record<string, string>>(
    `(() => { const c = getComputedStyle(document.querySelector(${JSON.stringify(sel)})); return { height: c.height, minHeight: c.minHeight, paddingTop: c.paddingTop, paddingLeft: c.paddingLeft } })()`,
  )

for (const centre of [false, true])
  test(`a text field's height and padding draw the control, not the label, ${centre ? 'with' : 'without'} centreMaxWidth`, async () => {
    await open(
      [node('fm', 'form', [field('a', {}, SIZED)])],
      centre,
      async p => {
        const ctl = await read(p, 'input[name=a]')
        assert.equal(ctl.height, '36px')
        assert.equal(ctl.minHeight, '0px')
        assert.equal(ctl.paddingTop, '4px')
        assert.equal(ctl.paddingLeft, '12px')
        const label = await read(
          p,
          'input[name=a] ~ *, label:has(input[name=a])',
        )
        assert.equal(label.paddingTop, '0px')
        assert.equal(label.paddingLeft, '0px')
        // the label is the words and the control, not a 36 px box of its own
        assert.notEqual(label.height, '36px')
      },
    )
  })

test('without centreMaxWidth a textarea of one row with a minHeight of 64 and fieldSizing content is 64 px empty, and a select takes a 36 px height', async () => {
  await open(
    [
      node('fm', 'form', [
        field(
          'm',
          { name: 'message', rows: 1 },
          { base: { minHeight: px(64), fieldSizing: 'content' } },
        ),
        field(
          's',
          { input: 'select', options: [{ value: 'a', label: 'A' }] },
          { base: { height: px(36) } },
        ),
      ]),
    ],
    false,
    async p => {
      assert.equal((await read(p, 'textarea[name=m]')).height, '64px')
      assert.equal((await read(p, 'select[name=s]')).height, '36px')
    },
  )
})
