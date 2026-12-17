// A transition with `opening`, in a surface: a details and a block a state shows and hide play it in the mount's shadow root; a dialog is refused as before.
import test, { after, before } from 'node:test'
import assert from 'node:assert/strict'
import { compileSurface } from '@culmjs/core'
import {
  n,
  PROFILE,
  surfaceDoc,
  surfaceRegistry,
} from '../../core/__tests__/surfaceKit.ts'
import { fullState } from '../__tests__/kit.ts'
import { changed, entries } from '../src/patch.ts'
import { openProduct, type Product } from './fixtures/page.ts'

let p: Product
before(async () => {
  p = await openProduct()
})
after(async () => {
  await p?.close()
})

/** Long, so a frame that arrives late on a busy machine still falls inside the transition. */
const MS = 1200
const t = (what: string, opening = true) => ({
  what,
  ms: MS,
  ease: 'smooth',
  ...(opening ? { opening: true } : {}),
})
const words = (id: string, s: string) =>
  n(id, 'text', { props: { level: 'p', runs: [{ text: s }] } })
const doc = (opening = true, tail = '') =>
  surfaceDoc(
    n('acc', 'details', {
      props: { summary: `Question${tail}` },
      style: { base: { transition: t('all', opening) } },
      children: ['one', 'two', 'three'].map(x => words(x, `Answer ${x}`)),
    }),
    n('wrap', 'column', {
      state: [{ name: 'e', values: 'on-off', initial: 'off' }],
      children: [
        n('tg', 'button', {
          props: { label: 'Toggle' },
          on: [{ on: 'click', do: { toggle: 'e' } }],
        }),
        n('sh', 'column', {
          style: {
            base: {
              hidden: true,
              opacity: 0,
              ...(tail ? { gap: 4, bg: '#336699' } : {}),
              transition: t('opacity', opening),
            },
            when: [
              { state: 'e', is: 'on', decl: { hidden: false, opacity: 1 } },
            ],
          },
          children: [words('s1', 'Shown by a state')],
        }),
      ],
    }),
  )

const REC = `(read) => {
  const out = []
  let on = true
  const loop = () => {
    if (!on) return
    out.push(read())
    requestAnimationFrame(loop)
  }
  loop()
  return () => { on = false; return out }
}`
type Seen = { o: number; d: string; h: number }
const READ = (el: string) => `() => {
  const e = ${el}
  const s = e.querySelector(':scope > summary')
  return {
    o: parseFloat(getComputedStyle(e).opacity),
    d: getComputedStyle(e).display,
    h: e.getBoundingClientRect().height - (s ? s.getBoundingClientRect().height : 0),
  }
}`
/** Let the transition's length pass, counted in frames of the page's clock. */
const WAIT = (ms: number) => `new Promise(res => {
  const t0 = performance.now()
  const f = () => performance.now() - t0 > ${ms} ? res(true) : requestAnimationFrame(f)
  requestAnimationFrame(f)
})`
const ROOT = 'window.root'
const DETAILS = `${ROOT}.querySelector('details')`
const SHOWN = `${ROOT}.querySelector('[data-s-e] > :last-child')`
const TOGGLE = `[...${ROOT}.querySelectorAll('button')].find(b => b.textContent === 'Toggle')`

async function cycle(
  el: string,
  trigger: string,
  isOn: string,
  isOff: string,
  wait = MS + 200,
): Promise<{ opening: Seen[]; closing: Seen[] }> {
  const page = p.page
  const press = async () => {
    await page.evaluate(`${trigger}.focus()`)
    await page.key('Enter', true)
    await page.key('Enter', false)
  }
  const until = (cond: string) =>
    page.evaluate<boolean>(`new Promise(res => {
      const t0 = performance.now()
      const f = () => ${cond} ? res(true) : performance.now() - t0 > 20000 ? res(false) : requestAnimationFrame(f)
      f()
    })`)
  const run = async (now: string) => {
    await page.evaluate(`window.__stop = (${REC})(${READ(el)})`)
    await press()
    assert.ok(await until(now), now)
    await page.evaluate(WAIT(wait))
    return page.evaluate<Seen[]>('window.__stop()')
  }
  return { opening: await run(isOn), closing: await run(isOff) }
}
const between = (v: number, lo: number, hi: number) => v > lo && v < hi

async function mounted(opening = true, reduced = false) {
  const c = compileSurface(doc(opening), {
    registry: surfaceRegistry(),
    profile: PROFILE,
    links: { page: s => s, file: () => '' },
  })
  assert.ok(c.ok, JSON.stringify(!c.ok && c.problems))
  await p.load({ width: 600 })
  await p.page.setReducedMotion(reduced)
  await p.mount()
  assert.equal(await p.send(fullState(c)), true)
  return c
}

test('on a surface a details slides its content, on opening and on closing', async () => {
  await mounted()
  const { opening, closing } = await cycle(
    DETAILS,
    `${DETAILS}.querySelector(':scope > summary')`,
    `${DETAILS}.open`,
    `!${DETAILS}.open`,
  )
  const full = opening.at(-1)!.h
  assert.ok(full > 20, `open height ${full}`)
  assert.ok(
    opening.some(x => between(x.h, 0, full)),
    JSON.stringify(opening.map(x => x.h)),
  )
  assert.ok(
    closing.some(x => between(x.h, 0, full)),
    JSON.stringify(closing.map(x => x.h)),
  )
  assert.equal(closing.at(-1)!.h, 0)
})

test('on a surface a block a state shows and hides fades both ways, displayed all the while', async () => {
  await mounted()
  const on = `${ROOT}.querySelector('[data-s-e]').getAttribute('data-s-e')`
  const { opening, closing } = await cycle(
    SHOWN,
    TOGGLE,
    `${on} === 'on'`,
    `${on} === 'off'`,
  )
  assert.ok(
    opening.some(x => x.d !== 'none' && between(x.o, 0, 1)),
    JSON.stringify(opening.map(x => [x.o, x.d])),
  )
  assert.equal(opening.at(-1)!.o, 1)
  assert.ok(
    closing.some(x => x.d !== 'none' && between(x.o, 0, 1)),
    JSON.stringify(closing.map(x => [x.o, x.d])),
  )
  assert.equal(closing.at(-1)!.d, 'none')
})

test('a dialog with opening is refused on a surface, as a dialog is', () => {
  const c = compileSurface(
    surfaceDoc(
      n('dlg', 'box', {
        props: { layer: 'dialog' },
        style: { base: { transition: t('all') } },
      }),
    ),
    {
      registry: surfaceRegistry(),
      profile: PROFILE,
      links: { page: s => s, file: () => '' },
    },
  )
  assert.ok(!c.ok)
  assert.ok(
    c.problems.some(x => x.rule === 'surface.overlay'),
    JSON.stringify(c.problems),
  )
})

const QUICK = 300
const ON = `${ROOT}.querySelector('[data-s-e]').getAttribute('data-s-e')`

test('a surface set without opening goes at once, and under reduced motion one with it does too, nothing that is open hidden', async () => {
  for (const [opening, reduced] of [
    [false, false],
    [true, true],
  ] as const) {
    await mounted(opening, reduced)
    const d = await cycle(
      DETAILS,
      `${DETAILS}.querySelector(':scope > summary')`,
      `${DETAILS}.open`,
      `!${DETAILS}.open`,
      QUICK,
    )
    const full = d.opening.at(-1)!.h
    assert.ok(full > 20, `open height ${full}`)
    for (const x of [...d.opening, ...d.closing])
      assert.ok(x.h === 0 || x.h === full, `${opening} ${reduced}: ${x.h}`)
    const s = await cycle(
      SHOWN,
      TOGGLE,
      `${ON} === 'on'`,
      `${ON} === 'off'`,
      QUICK,
    )
    for (const x of [...s.opening, ...s.closing])
      assert.ok(x.o === 0 || x.o === 1, `${opening} ${reduced}: ${x.o}`)
    // open means seen
    assert.equal(s.opening.at(-1)!.o, 1)
    assert.notEqual(s.opening.at(-1)!.d, 'none')
  }
})

test('a patch that changes an open details and a shown block does not replay their fade', async () => {
  const c = await mounted()
  for (const [el, trigger, isOn] of [
    [
      DETAILS,
      `${DETAILS}.querySelector(':scope > summary')`,
      `${DETAILS}.open`,
    ],
    [SHOWN, TOGGLE, `${ON} === 'on'`],
  ] as const) {
    await p.page.evaluate(`${trigger}.focus()`)
    await p.page.key('Enter', true)
    await p.page.key('Enter', false)
    assert.ok(
      await p.page.evaluate<boolean>(`new Promise(res => {
        const t0 = performance.now()
        const f = () => ${isOn} ? res(true) : performance.now() - t0 > 20000 ? res(false) : requestAnimationFrame(f)
        f()
      })`),
    )
    await p.page.evaluate(WAIT(MS + 200))
    assert.ok(el)
  }
  // the next state of the same surface: the details' summary is a new entry and the shown block's look is new CSS (a node's class does not change with its look, so its entry does not)
  const next = compileSurface(doc(true, '!'), {
    registry: surfaceRegistry(),
    profile: PROFILE,
    links: { page: s => s, file: () => '' },
  })
  assert.ok(next.ok)
  const patch = {
    ...fullState(next),
    from: 1,
    v: 2,
    nodes: changed(entries(c.tree), entries(next.tree)),
  }
  assert.notEqual(next.css, c.css, 'the CSS is replaced too')
  assert.notEqual(next.css, c.css, 'the CSS is replaced too')
  assert.ok(
    Object.keys(patch.nodes).length >= 1,
    JSON.stringify(Object.keys(patch.nodes)),
  )
  const seen = (el: string) => `() => {
    const e = ${el}
    const s = e.querySelector(':scope > summary')
    return {
      o: parseFloat(getComputedStyle(e).opacity),
      d: getComputedStyle(e).display,
      h: e.getBoundingClientRect().height - (s ? s.getBoundingClientRect().height : 0),
      open: e.open === undefined ? true : e.open,
    }
  }`
  const full = await p.page.evaluate<number>(`(${seen(DETAILS)})().h`)
  await p.page.evaluate(
    `window.__a = (${REC})(${seen(DETAILS)}); window.__b = (${REC})(${seen(SHOWN)})`,
  )
  assert.equal(await p.send(patch), true)
  await p.page.evaluate(WAIT(MS + 200))
  const a = await p.page.evaluate<(Seen & { open: boolean })[]>('window.__a()')
  const b = await p.page.evaluate<(Seen & { open: boolean })[]>('window.__b()')
  assert.match(
    await p.page.evaluate<string>(`${ROOT}.textContent`),
    /Question!/,
    'the patch was drawn',
  )
  for (const x of a)
    assert.ok(
      x.open && x.h === full,
      `the details stayed open: ${JSON.stringify(x)}`,
    )
  for (const x of b)
    assert.ok(
      x.d !== 'none' && x.o === 1,
      `the block stayed shown: ${JSON.stringify(x)}`,
    )
})
