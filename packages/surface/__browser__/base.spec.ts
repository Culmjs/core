// A surface writes the base rules of what it draws: with every rule of a page in their place, nothing is drawn another way.
import test, { after, before } from 'node:test'
import assert from 'node:assert/strict'
import { compileSurface } from '@culmjs/core'
import { n } from '../../core/__tests__/surfaceKit.ts'
import { baseGroups, baseParts } from '../../core/src/compile/baseGroups.ts'
import { forLayout } from '../../core/src/compile/surfaceCss.ts'
import { BASE_CSS, surfaceBaseCss } from '../../core/src/style/baseCss.ts'
import { everything, fullState, make } from '../__tests__/kit.ts'
import { openProduct, type Product } from './fixtures/page.ts'

let p: Product
before(async () => {
  p = await openProduct()
})
after(async () => {
  await p?.close()
})

/** Every computed value of every element and its two generated boxes. */
const computed = () =>
  p.page.evaluate<Record<string, string>>(`(async () => {
  // a picture or a video has its size once it has loaded or failed
  const ready = e => e.localName === 'img' ? e.complete : e.readyState > 0 || e.error || e.networkState === 3 || !(e.src || e.querySelector('source'))
  for (let n = 0; n < 200 && ![...window.root.querySelectorAll('img,video')].every(ready); n++)
    await new Promise(r => setTimeout(r, 20))
  const out = {}
  const all = [...window.root.querySelectorAll('*')].filter(e => e.role !== 'status')
  all.forEach((e, i) => {
    for (const box of [null, '::before', '::after']) {
      const c = getComputedStyle(e, box)
      if (box && c.content === 'none') continue
      out[i + ' ' + e.localName + (box ?? '') + ' ' + (e.getAttribute('data-id') ?? '')] =
        [...c].filter(k => !/^--s-(label(-.*)?|lu|lv)$/.test(k)).map(k => k + ':' + c.getPropertyValue(k)).join(';')
    }
  })
  return out
})()`)

test('everything a surface draws looks as it does with every base rule of a page', async () => {
  const { doc, options } = everything()
  const made = compileSurface(doc, options)
  assert.ok(made.ok, JSON.stringify(made))
  const { layout } = options.profile
  const own = forLayout(
    surfaceBaseCss(baseGroups(made.tree), baseParts(made.tree)),
    layout,
  )
  const page = forLayout(BASE_CSS, layout).replace(
    'min-height:100vh;min-height:100dvh;position',
    'min-height:0;position',
  )
  assert.ok(made.css.includes(own))
  assert.ok(own.length < page.length - 500)
  const state = fullState(made)
  await p.load()
  await p.mount()
  await p.send(state)
  const small = await computed()
  assert.ok(Object.keys(small).length > 200)
  await p.load()
  await p.mount()
  await p.send({ ...state, css: state.css.replace(own, () => page) })
  const whole = await computed()
  for (const k of new Set([...Object.keys(small), ...Object.keys(whole)]))
    if (small[k] !== whole[k]) {
      // only the properties that differ: the whole list is thousands of characters, cut off in a report
      const [a, b] = [small[k], whole[k]].map(x => x?.split(';') ?? [])
      assert.deepEqual(
        a!.filter(x => !b!.includes(x)),
        b!.filter(x => !a!.includes(x)),
        k,
      )
      assert.fail(`${k}: the same properties in another order or number`)
    }
})

test('no block, drawn alone, has an element that a base rule left out would dress', async () => {
  const { doc, options } = everything()
  const { layout } = options.profile
  const page = doc.pages[0]!
  const whole = forLayout(BASE_CSS, layout)
  await p.load()
  await p.mount()
  const tags = new Set<string>()
  let v = 0
  // a form has a hidden input of its own, which would bring the rules of a select
  const alone = n('alone', 'field', {
    props: {
      input: 'select',
      label: 'Size',
      key: 'size',
      options: [{ value: 's', label: 'S' }],
    },
    action: { name: 'size', description: 'Size' },
  })
  for (const block of [...page.root.children!, alone]) {
    const made = compileSurface(
      {
        ...doc,
        pages: [{ ...page, root: { ...page.root, children: [block] } }],
      },
      options,
    )
    // two buttons that play a video of another block
    if (!made.ok) {
      assert.match(
        made.problems[0]!.message,
        /that is not a video/,
        `${block.id} ${JSON.stringify(made.problems)}`,
      )
      continue
    }
    const own = forLayout(
      surfaceBaseCss(baseGroups(made.tree), baseParts(made.tree)),
      layout,
    )
    assert.ok(made.css.includes(own))
    await p.send({ ...fullState(made), v: ++v })
    const { seen, bare } = await p.page.evaluate<{
      seen: string[]
      bare: string[]
    }>(`(() => {
      const rules = css => {
        const sheet = new CSSStyleSheet()
        sheet.replaceSync(css)
        const flat = list => [...list].flatMap(r => r.selectorText ? [r.selectorText] : flat(r.cssRules ?? []))
        return flat(sheet.cssRules)
      }
      const own = new Set(rules(${JSON.stringify(own)}))
      // it sets two variables, which only the link rules after it read
      const inert = ':where(.s-site) :where(header, nav)'
      const bare = rules(${JSON.stringify(whole)}).filter(s => !own.has(s) && s !== inert &&
        window.root.querySelector(s.replace(/::[a-z-]+(\\([^)]*\\))?|:(hover|focus-visible|focus|active)\\b/g, '') || '*'))
      return { seen: [...new Set([...window.root.querySelectorAll('*')].map(e => e.localName))], bare }
    })()`)
    assert.deepEqual(bare, [], `${block.kind} ${block.id}`)
    for (const t of seen) tags.add(t)
  }
  for (const t of ['span', 'select', 'video', 'textarea', 'th', 'summary'])
    assert.ok(tags.has(t), t)
})

test("a column's align places its children, as it does on a page", async () => {
  const s = make()
  for (const align of ['start', 'center', 'end'])
    assert.ok(
      s.apply([
        {
          op: 'add',
          parent: 'homeroot',
          index: 0,
          node: {
            id: align,
            kind: 'column',
            style: { base: { align } },
            children: [
              {
                id: `${align}t`,
                kind: 'text',
                props: { runs: [{ text: 'Short' }] },
              },
              { id: `${align}b`, kind: 'button', props: { label: 'Go' } },
            ],
          },
        } as never,
      ]).ok,
    )
  await p.load()
  await p.mount()
  await p.send(s.snapshot())
  const gaps = await p.page.evaluate<Record<string, [number, number]>>(`(() => {
    const at = id => window.root.querySelector('[data-id=' + id + ']').getBoundingClientRect()
    const out = {}
    for (const a of ['start', 'center', 'end'])
      for (const c of ['t', 'b']) {
        const box = at(a), child = at(a + c)
        out[a + c] = [Math.round(child.left - box.left), Math.round(box.right - child.right)]
      }
    return out
  })()`)
  for (const c of ['t', 'b']) {
    assert.equal(gaps[`start${c}`]![0], 0)
    assert.ok(gaps[`start${c}`]![1] > 50, JSON.stringify(gaps))
    assert.ok(
      Math.abs(gaps[`center${c}`]![0] - gaps[`center${c}`]![1]) <= 1,
      JSON.stringify(gaps),
    )
    assert.equal(gaps[`end${c}`]![1], 0)
    assert.ok(gaps[`end${c}`]![0] > 50, JSON.stringify(gaps))
  }
})
