// A field's disabled prop and layer, its starting checked and value, in a real browser.
import assert from 'node:assert/strict'
import test, { after, before } from 'node:test'
import { compilePage, type Node } from '../src/index.ts'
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
const OPTS = [
  { value: 'a', label: 'Alpha' },
  { value: 'b b', label: 'Beta' },
]
// Every layer sets the same properties with a different value, so a layer that loses the cascade shows.
const looks = {
  base: { opacity: 1, bg: '#c0c0c0' },
  hover: { opacity: 0.9, bg: '#00ff00' },
  dark: { opacity: 0.8, bg: '#303030' },
  darkHover: { bg: '#00aa00' },
  disabled: { opacity: 0.5, bg: '#ff00ff' },
}
const field = (id: string, props: object, style?: object): Node => ({
  ...node(id, 'field'),
  props: { name: 'name', label: id, post: id, ...props },
  ...(style ? { style } : {}),
})
const form: Node = node('fm', 'form', [
  field('off', { required: true, disabled: true }, looks),
  field('on', { required: true }, looks),
  field('offtick', { input: 'checkbox', checked: true, disabled: true }),
  field('tick', { input: 'checkbox' }),
  field('ticked', { input: 'checkbox', checked: true }),
  field('size', { input: 'radio', options: OPTS, value: 'b b' }),
  field('topic', {
    input: 'select',
    options: OPTS,
    value: 'a',
    placeholder: 'Pick',
  }),
  field('offsize', {
    input: 'radio',
    options: OPTS,
    value: 'a',
    disabled: true,
  }),
])

async function open(run: (p: Page) => Promise<void>) {
  const r = compilePage(siteWith([form]), 'home', {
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
    await p.setViewport(800, 900)
    await p.setReducedMotion(false)
    assert.ok((await p.goto(url, 15000)).ok)
    await run(p)
    assert.deepEqual(p.errors, [])
  } finally {
    await p.close()
  }
}

const js = <T>(p: Page, expr: string) => p.evaluate<T>(expr)
const CTL = (name: string, which = '') =>
  `document.querySelector('[name=${name}]${which}')`
const centre = async (p: Page, expr: string) =>
  JSON.parse(
    await js<string>(
      p,
      `(() => { const r = ${expr}.getBoundingClientRect(); return JSON.stringify([r.x + r.width / 2, r.y + r.height / 2]) })()`,
    ),
  ) as [number, number]
async function until<T>(get: () => Promise<T>, ok: (v: T) => boolean) {
  let v = await get()
  for (let i = 0; i < 50 && !ok(v); i++) {
    await new Promise(r => setTimeout(r, 60))
    v = await get()
  }
  return v
}

test('a disabled text field takes no focus from Tab or from a click, an enabled one does, and the disabled one is still drawn', async () => {
  await open(async p => {
    assert.equal(await js(p, `${CTL('off')}.disabled`), true)
    assert.equal(await js(p, `${CTL('off')}.matches(':disabled')`), true)
    assert.equal(await js(p, `${CTL('on')}.disabled`), false)
    await p.tab()
    // the first stop is the field after the disabled one
    assert.equal(
      await js(p, `document.activeElement === ${CTL('on')}`),
      true,
      'Tab skips the disabled field',
    )
    const [x, y] = await centre(p, CTL('off'))
    await p.pointer(x, y, true)
    assert.equal(
      await js(p, `document.activeElement === ${CTL('off')}`),
      false,
      'a click does not focus it',
    )
    // no way to type into it: the browser does not let it hold focus, so keys go nowhere
    assert.equal(
      await js(
        p,
        `${CTL('off')}.focus(), document.activeElement === ${CTL('off')}`,
      ),
      false,
    )
    assert.ok(
      (await js<number>(p, `${CTL('off')}.getBoundingClientRect().height`)) >
        10,
    )
    const [fx, fy] = await centre(p, CTL('on'))
    await p.pointer(fx, fy, true)
    assert.equal(await js(p, `document.activeElement === ${CTL('on')}`), true)
  })
})

test('a disabled checkbox cannot be toggled by a click, and an enabled one can', async () => {
  await open(async p => {
    for (const [name, toggles] of [
      ['offtick', false],
      ['tick', true],
    ] as const) {
      const before = await js<boolean>(p, `${CTL(name)}.checked`)
      const [x, y] = await centre(p, CTL(name))
      await p.pointer(x, y, true)
      assert.equal(
        await js<boolean>(p, `${CTL(name)}.checked`),
        toggles ? !before : before,
        name,
      )
    }
  })
})

test('checked and value start chosen, and a form reset returns to them', async () => {
  await open(async p => {
    const seen = () =>
      js<string>(
        p,
        `JSON.stringify({
          ticked: ${CTL('ticked')}.checked,
          tick: ${CTL('tick')}.checked,
          size: [...document.querySelectorAll('[name=size]')].map(r => r.checked),
          topic: ${CTL('topic')}.value,
          topicLabel: ${CTL('topic')}.selectedOptions[0].textContent,
          offsize: [...document.querySelectorAll('[name=offsize]')].map(r => r.checked),
        })`,
      )
    const start = {
      ticked: true,
      tick: false,
      size: [false, true],
      topic: 'a',
      topicLabel: 'Alpha',
      offsize: [true, false],
    }
    assert.deepEqual(JSON.parse(await seen()), start)
    // the visitor changes every one of them
    await js(
      p,
      `(() => {
        ${CTL('ticked')}.click()
        ${CTL('tick')}.click()
        document.querySelectorAll('[name=size]')[0].click()
        ${CTL('topic')}.value = 'b b'
      })()`,
    )
    assert.deepEqual(JSON.parse(await seen()), {
      ...start,
      ticked: false,
      tick: true,
      size: [true, false],
      topic: 'b b',
      topicLabel: 'Beta',
    })
    await js(p, `document.querySelector('form').reset()`)
    assert.deepEqual(JSON.parse(await seen()), start)
    // the blank placeholder is still there, and was not chosen
    assert.equal(
      await js(p, `[...${CTL('topic')}.options].map(o => o.value).join('|')`),
      '|a|b b',
    )
  })
})

test('a static form leaves a disabled field out of its post and does not hold it to required', async () => {
  await open(async p => {
    // the entries the browser would post, and whether it would let the form go
    const posted = JSON.parse(
      await js<string>(
        p,
        `JSON.stringify([...new FormData(document.querySelector('form')).entries()].filter(([k]) => k !== 'form' && k !== 'website'))`,
      ),
    ) as [string, string][]
    // the disabled text field, the disabled tick box and the disabled radio group are not in it
    assert.deepEqual(Object.fromEntries(posted), {
      on: '',
      ticked: 'on',
      size: 'b b',
      topic: 'a',
    })
    // `on` is required and empty: the form is invalid until it is filled; `off` is required, empty and disabled: it never counts
    assert.equal(await js(p, `${CTL('off')}.validity.valueMissing`), false)
    assert.equal(await js(p, `${CTL('off')}.willValidate`), false)
    assert.equal(await js(p, `${CTL('on')}.validity.valueMissing`), true)
    await js(p, `${CTL('on')}.value = 'x'`)
    assert.equal(
      await js(p, `document.querySelector('form').checkValidity()`),
      true,
    )
    const after = JSON.parse(
      await js<string>(
        p,
        `JSON.stringify([...new FormData(document.querySelector('form')).keys()])`,
      ),
    ) as string[]
    assert.ok(
      after.includes('on') &&
        !after.includes('off') &&
        !after.includes('offtick') &&
        !after.includes('offsize'),
      JSON.stringify(after),
    )
  })
})

/** What a field's label and control are drawn with, as the browser computes it. */
const drawn = (p: Page, name: string) =>
  js<{ opacity: string; fill: string }>(
    p,
    `(() => { const c = ${CTL(name)}; return { opacity: getComputedStyle(c.closest('label')).opacity, fill: getComputedStyle(c).backgroundColor } })()`,
  )

for (const scheme of ['light', 'dark'] as const)
  test(`the disabled layer's opacity and fill are the computed ones in ${scheme}, at rest and under the pointer, over a hover and a dark layer that set other values`, async () => {
    await open(async p => {
      await p.setScheme(scheme)
      const dark = scheme === 'dark'
      const MAGENTA = { opacity: '0.5', fill: 'rgb(255, 0, 255)' }
      assert.deepEqual(await drawn(p, 'off'), MAGENTA, 'disabled at rest')
      // the enabled field beside it, with the same layers, shows the other values
      const rest = {
        opacity: dark ? '0.8' : '1',
        fill: dark ? 'rgb(48, 48, 48)' : 'rgb(192, 192, 192)',
      }
      assert.deepEqual(await drawn(p, 'on'), rest, 'enabled at rest')
      // the pointer over the enabled field: its own hover wins there
      const [x, y] = await centre(p, CTL('on'))
      await p.pointer(x, y)
      const hovered = await until(
        () => drawn(p, 'on'),
        v => v.fill !== rest.fill,
      )
      assert.deepEqual(
        hovered,
        dark
          ? { opacity: '0.8', fill: 'rgb(0, 170, 0)' }
          : { opacity: '0.9', fill: 'rgb(0, 255, 0)' },
        'enabled under the pointer',
      )
      // the pointer over the disabled one: :hover matches it, and the layer written after the states still wins
      const [dx, dy] = await centre(p, CTL('off'))
      await p.pointer(dx, dy)
      assert.equal(await js(p, `${CTL('off')}.matches(':hover')`), true)
      assert.deepEqual(
        await drawn(p, 'off'),
        MAGENTA,
        'disabled under the pointer',
      )
    })
  })
