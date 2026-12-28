import assert from 'node:assert/strict'
import test, { after, before } from 'node:test'
import {
  compilePage,
  type Color,
  type Style,
  type Node,
  type SiteDocument,
} from '../src/index.ts'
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
  run: (p: Page) => Promise<void>,
  reduced = false,
) {
  const r = compilePage(siteWith(nodes), 'home', {
    registry: sampleRegistry(),
    mode: 'live',
  })
  assert.ok(r.ok, JSON.stringify(r.problems))
  const p = await browser.newPage()
  try {
    await p.answer(async u =>
      u === url
        ? { type: 'text/html', body: r.html }
        : u === url + 'favicon.ico'
          ? { type: 'image/x-icon', body: '' }
          : undefined,
    )
    await p.setViewport(800, 600)
    await p.setReducedMotion(reduced)
    assert.ok((await p.goto(url, 15000)).ok)
    await run(p)
    assert.deepEqual(p.errors, [])
  } finally {
    await p.close()
  }
}

const sized = {
  width: { n: 200, unit: 'px' },
  height: { n: 80, unit: 'px' },
} as const
const pulsing = (kind: 'ping' | 'beat'): Node => ({
  ...node(kind, 'box'),
  style: { base: { ...sized, bg: 'brand', pulse: { kind, ms: 1800 } } },
})
const drifting: Node = {
  ...node('drift', 'box'),
  props: {
    pattern: { tile: 'dots', color: 'ink', strength: 40, drift: 'x' },
  },
  style: { base: sized },
}
const nodes = [pulsing('ping'), pulsing('beat'), drifting]
// The animation names of the two pulsing boxes (they carry --s-pu) and of the pattern layer (the one element painted with the dots).
const names = `JSON.stringify([...document.querySelectorAll('*')].filter(el => {
  const s = getComputedStyle(el)
  return s.getPropertyValue('--s-pu') !== '' || s.backgroundImage.startsWith('radial-gradient')
}).map(el => getComputedStyle(el).animationName))`
const read = async (p: Page) =>
  JSON.parse(await p.evaluate<string>(names)) as string[]

test('a pulse and a drifting pattern play with full motion', async () => {
  await open(nodes, async p => {
    const [ping, beat, drift, ...rest] = await read(p)
    assert.deepEqual(rest, [])
    assert.equal(ping, 's-ping')
    assert.equal(beat, 's-beat')
    assert.match(drift, /^s-dr-/)
    assert.equal(await p.evaluate<number>('document.getAnimations().length'), 3)
  })
})

test('a block that pulses only on hover does not play the pulse of the block around it', async () => {
  const inner: Node = {
    ...node('inner', 'box'),
    style: { base: sized, hover: { pulse: { kind: 'beat', ms: 900 } } },
  }
  const outer: Node = {
    ...node('outer', 'box'),
    children: [inner],
    style: {
      base: { padding: 40, bg: 'brand', pulse: { kind: 'ping', ms: 1800 } },
    },
  }
  await open([outer], async p => {
    // The outer box is the one painted with the brand colour; the inner box is its only child.
    const both = JSON.parse(
      await p.evaluate<string>(
        `(() => { const o = [...document.querySelectorAll('*')].find(el => getComputedStyle(el).animationName === 's-ping'); return JSON.stringify(o ? [getComputedStyle(o).animationName, getComputedStyle(o.firstElementChild).animationName, o.children.length] : []) })()`,
      ),
    ) as [string, string, number]
    assert.deepEqual(both, ['s-ping', 'none', 1])
  })
})

test('under reduced motion a pulse and a drifting pattern hold still', async () => {
  await open(
    nodes,
    async p => {
      assert.deepEqual(await read(p), ['none', 'none', 'none'])
      assert.equal(
        await p.evaluate<number>('document.getAnimations().length'),
        0,
      )
    },
    true,
  )
})

/** A page of `nodes` under `centreMaxWidth`, opened `width` px wide (390 by default) in the given scheme; `run` reads it. */
async function phone(
  nodes: Node[],
  run: (p: Page) => Promise<void>,
  scheme: 'light' | 'dark' = 'light',
  more: Partial<SiteDocument> = {},
  width = 390,
) {
  const r = compilePage(
    siteWith(nodes, { centreMaxWidth: true, ...more }),
    'home',
    {
      registry: sampleRegistry(),
      mode: 'live',
    },
  )
  assert.ok(r.ok, JSON.stringify(r.problems))
  const p = await browser.newPage()
  try {
    await p.answer(async u =>
      u === url
        ? { type: 'text/html', body: r.html }
        : u === url + 'favicon.ico'
          ? { type: 'image/x-icon', body: '' }
          : undefined,
    )
    await p.setViewport(width, 800)
    await p.setScheme(scheme)
    assert.ok((await p.goto(url, 15000)).ok)
    await run(p)
  } finally {
    await p.close()
  }
}

test('a code text of one long line fits a 390 px page wherever it sits, and scrolls inside its own box', async () => {
  const code = (): Node => ({
    ...node('code', 'text'),
    props: { level: 'code', runs: [{ text: 'x'.repeat(100) }] },
  })
  const grid = (kids: Node[]): Node => ({
    ...node('grid', 'grid', kids),
    props: { cols: 2, phoneCols: 1 },
  })
  const placed: [string, Node][] = [
    ['in a grid', grid([code()])],
    ['in a column in a grid', grid([node('col', 'column', [code()])])],
    ['in a column', node('col', 'column', [code()])],
    ['in a row', node('row', 'row', [code()])],
  ]
  for (const [where, tree] of placed)
    await phone([tree], async p => {
      const m = JSON.parse(
        await p.evaluate<string>(
          `(() => { const e = document.querySelector('pre'); const b = e.getBoundingClientRect(), q = e.parentElement.getBoundingClientRect(); return JSON.stringify({ w: b.width, parent: q.width, scroll: e.scrollWidth > e.clientWidth, page: document.documentElement.scrollWidth }) })()`,
        ),
      ) as { w: number; parent: number; scroll: boolean; page: number }
      assert.ok(m.w <= m.parent + 0.5, `${where}: pre ${m.w} in ${m.parent}`)
      assert.ok(m.scroll, `${where}: the line scrolls inside the pre`)
      assert.equal(m.page, 390, `${where}: the page does not scroll sideways`)
    })
})

test('a code text of width fit keeps its content width under centreMaxWidth and does not scroll', async () => {
  const code: Node = {
    ...node('code', 'text'),
    props: { level: 'code', runs: [{ text: 'x = 1' }] },
    style: { base: { width: 'fit' } },
  }
  await phone([node('col', 'column', [code])], async p => {
    const m = JSON.parse(
      await p.evaluate<string>(
        `(() => { const e = document.querySelector('pre'); return JSON.stringify({ w: e.getBoundingClientRect().width, scroll: e.scrollWidth > e.clientWidth }) })()`,
      ),
    ) as { w: number; scroll: boolean }
    assert.ok(m.w > 60, `pre ${m.w} wide`)
    assert.ok(!m.scroll, 'a short line does not scroll')
  })
})

test("a field's text reads against its own background inside a deep box in the light scheme", async () => {
  const field: Node = {
    ...node('f', 'field'),
    props: { name: 'name', label: 'Name', key: 'name' },
  }
  const deep: Node = {
    ...node('deep', 'box', [field]),
    style: { base: { bg: 'deep', color: 'on-deep' } },
  }
  await phone([node('form', 'form', [deep])], async p => {
    const [ink, bg] = JSON.parse(
      await p.evaluate<string>(
        `(() => { const s = getComputedStyle(document.querySelector('input[data-key]')); return JSON.stringify([s.color, s.backgroundColor]) })()`,
      ),
    ) as [string, string]
    const lum = (c: string) => {
      const v = (c.match(/[\d.]+/g) ?? []).slice(0, 3).map(Number)
      const [r, g, b] = v.map(x => {
        const s = x / 255
        return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
      })
      return 0.2126 * r + 0.7152 * g + 0.0722 * b
    }
    const [hi, lo] = [lum(ink), lum(bg)].sort((a, b) => b - a)
    assert.notEqual(ink, bg)
    assert.ok((hi + 0.05) / (lo + 0.05) >= 4.5, `${ink} on ${bg}`)
  })
})

test('a required select with nothing chosen blocks the submit; its input style sets its background', async () => {
  const select: Node = {
    ...node('s', 'field'),
    props: {
      name: 'subject',
      label: 'Topic',
      key: 'topic',
      input: 'select',
      required: true,
      options: [
        { value: 'a', label: 'Alpha' },
        { value: 'b', label: 'Beta' },
      ],
    } as never,
    style: { base: { input: { bg: 'brand' } } },
  }
  await phone([node('form', 'form', [select])], async p => {
    const m = JSON.parse(
      await p.evaluate<string>(
        `(() => {
          const f = document.querySelector('form'), s = f.querySelector('select')
          const before = f.checkValidity()
          f.requestSubmit()
          const blocked = s.matches(':user-invalid')
          s.value = 'b'
          return JSON.stringify({
            before, blocked, after: f.checkValidity(),
            bg: getComputedStyle(s).backgroundColor,
            brand: (() => { const t = document.createElement('i'); t.style.backgroundColor = 'var(--s-brand)'; document.querySelector('.s-site').appendChild(t); return getComputedStyle(t).backgroundColor })(),
          })
        })()`,
      ),
    ) as {
      before: boolean
      blocked: boolean
      after: boolean
      bg: string
      brand: string
    }
    assert.equal(m.before, false, 'nothing chosen: invalid')
    assert.equal(
      m.blocked,
      true,
      'the select shows :user-invalid after a submit',
    )
    assert.equal(m.after, true, 'a choice makes it valid')
    assert.match(m.brand, /^rgb\(/)
    assert.equal(m.bg, m.brand, 'the select is painted with the input style')
  })
})

test('a checkbox sits beside its words, and a radio group is a frameless fieldset of rows', async () => {
  const box: Node = {
    ...node('c', 'field'),
    props: {
      name: 'name',
      label: 'Agree to the terms',
      key: 'agree',
      input: 'checkbox',
    },
  }
  const radio: Node = {
    ...node('r', 'field'),
    props: {
      name: 'subject',
      label: 'Size',
      key: 'size',
      input: 'radio',
      options: [
        { value: 's', label: 'Small' },
        { value: 'l', label: 'Large' },
      ],
    } as never,
  }
  await phone([node('form', 'form', [box, radio])], async p => {
    const m = JSON.parse(
      await p.evaluate<string>(
        `(() => {
          const r = e => e.getBoundingClientRect()
          const label = document.querySelector('input[type=checkbox]').parentElement
          const cb = r(label.querySelector('input')), lb = r(label)
          const fs = document.querySelector('fieldset'), cs = getComputedStyle(fs)
          const rows = [...fs.querySelectorAll('label')].map(l => r(l))
          return JSON.stringify({
            sameLine: cb.top >= lb.top - 1 && cb.bottom <= lb.bottom + 1 && lb.height < 40,
            boxW: cb.width,
            border: cs.borderTopWidth, pad: cs.paddingLeft,
            stacked: rows[1].top >= rows[0].bottom - 1,
            radios: fs.querySelectorAll('input[type=radio]').length,
            names: [...fs.querySelectorAll('input')].map(i => i.name),
          })
        })()`,
      ),
    ) as {
      sameLine: boolean
      boxW: number
      border: string
      pad: string
      stacked: boolean
      radios: number
      names: string[]
    }
    assert.ok(m.sameLine, 'the box and its words share a line')
    assert.ok(m.boxW > 10 && m.boxW < 30, `box ${m.boxW} wide`)
    assert.equal(m.border, '0px')
    assert.equal(m.pad, '0px')
    assert.ok(m.stacked, 'one choice under the other')
    assert.deepEqual(m.names, ['subject', 'subject'])
  })
})

test("a required checkbox's invalid layer shows on its row after a blocked submit", async () => {
  const box: Node = {
    ...node('c', 'field'),
    props: {
      name: 'name',
      label: 'Agree',
      key: 'agree',
      input: 'checkbox',
      required: true,
    } as never,
    style: { invalid: { opacity: 0.5 } },
  }
  await phone([node('form', 'form', [box])], async p => {
    const m = JSON.parse(
      await p.evaluate<string>(
        `(() => {
          const f = document.querySelector('form'), i = f.querySelector('input[type=checkbox]'), row = i.closest('label')
          const before = getComputedStyle(row).opacity
          f.requestSubmit()
          const after = getComputedStyle(row).opacity
          i.click()
          return JSON.stringify({ before, after, ticked: getComputedStyle(row).opacity })
        })()`,
      ),
    ) as { before: string; after: string; ticked: string }
    assert.deepEqual(m, { before: '1', after: '0.5', ticked: '1' })
  })
})

test("a radio group's bg and radius paint its fieldset, and a text field's invalid layer shows on its label", async () => {
  const radio: Node = {
    ...node('r', 'field'),
    props: {
      name: 'subject',
      label: 'Size',
      key: 'size',
      input: 'radio',
      options: [
        { value: 's', label: 'Small' },
        { value: 'l', label: 'Large' },
      ],
    } as never,
    style: { base: { bg: 'brand', radius: 12 } },
  }
  const text: Node = {
    ...node('t', 'field'),
    props: { name: 'email', label: 'Email', key: 'email', required: true },
    style: { invalid: { opacity: 0.5 } },
  }
  await phone([node('form', 'form', [radio, text])], async p => {
    const m = JSON.parse(
      await p.evaluate<string>(
        `(() => {
          const fs = document.querySelector('fieldset'), cs = getComputedStyle(fs)
          const f = document.querySelector('form'), lab = f.querySelector('input[name=email]').closest('label')
          const before = getComputedStyle(lab).opacity
          f.requestSubmit()
          return JSON.stringify({
            bg: cs.backgroundColor, radius: cs.borderTopLeftRadius,
            brand: getComputedStyle(document.documentElement).getPropertyValue('--s-brand'),
            before, after: getComputedStyle(lab).opacity,
          })
        })()`,
      ),
    ) as { bg: string; radius: string; before: string; after: string }
    assert.notEqual(m.bg, 'rgba(0, 0, 0, 0)', 'the fieldset is painted')
    assert.equal(m.radius, '12px')
    assert.deepEqual([m.before, m.after], ['1', '0.5'])
  })
})

test('in a right-to-left page a code text reads left to right', async () => {
  const code: Node = {
    ...node('code', 'text'),
    props: { level: 'code', runs: [{ text: 'a = 1' }] },
  }
  await phone(
    [node('col', 'column', [code])],
    async p => {
      const m = JSON.parse(
        await p.evaluate<string>(
          `(() => { const s = getComputedStyle(document.querySelector('pre')); return JSON.stringify([s.direction, s.unicodeBidi]) })()`,
        ),
      ) as string[]
      assert.deepEqual(m, ['ltr', 'isolate'])
    },
    'light',
    { languages: [{ code: 'ar', dir: 'rtl' }] },
  )
})

test('in a right-to-left page code among words reads left to right, alone and in a link', async () => {
  const words: Node = {
    ...node('words', 'text'),
    props: {
      level: 'p',
      runs: [
        { text: 'تابع ' },
        { text: 'doc.merge()', code: true },
        { text: ' و ' },
        { text: 'a.b()', code: true, link: { url: 'https://x.org' } },
        { text: ' را ببینید' },
      ],
    },
  }
  await phone(
    [node('col', 'column', [words])],
    async p => {
      // the place of the first letter and of the last bracket
      const m = JSON.parse(
        await p.evaluate<string>(
          `(() => JSON.stringify([...document.querySelectorAll('.s-code')].map(e => {
            const w = document.createTreeWalker(e, 4); const t = w.nextNode(); const n = t.length
            const at = i => { const r = document.createRange(); r.setStart(t, i); r.setEnd(t, i + 1); return r.getBoundingClientRect().left }
            return [at(0) < at(1), at(n - 3) < at(n - 2), at(n - 2) < at(n - 1)]
          })))()`,
        ),
      ) as boolean[][]
      assert.deepEqual(m, [
        [true, true, true],
        [true, true, true],
      ])
    },
    'light',
    { languages: [{ code: 'fa', dir: 'rtl' }] },
  )
})

test('in a right-to-left page the last dropdown stays in view, and its dot sits inside the panel', async () => {
  const menu: Node = {
    ...node('menu', 'menu'),
    props: { which: 'menu', foldOn: 'phone', currentMark: 'dot' },
  }
  const row: Node = {
    ...node('row', 'row', [
      { ...node('t', 'text'), props: { level: 'p', runs: [{ text: 'x' }] } },
      menu,
    ]),
    style: { base: { justify: 'between' } },
  }
  await phone(
    [row],
    async p => {
      // the dot is generated content, so its box is read from its computed edge in the link
      const m = JSON.parse(
        await p.evaluate<string>(
          `(() => { const d = document.querySelector('details'); d.open = true; const b = e => e.getBoundingClientRect(), panel = b(d.querySelector('div')), a = document.querySelector('a[aria-current=page]'), l = b(a), s = getComputedStyle(a, '::before'), edge = l.right - parseFloat(s.right); return JSON.stringify({ panel: [panel.left, panel.right], dot: [edge - parseFloat(s.width), edge] }) })()`,
        ),
      ) as { panel: number[]; dot: number[] }
      assert.ok(
        m.panel[0] >= 0 && m.panel[1] <= 390,
        `panel ${m.panel} in 0..390`,
      )
      assert.ok(
        m.dot[0] >= m.panel[0] && m.dot[1] <= m.panel[1],
        `dot ${m.dot} in panel ${m.panel}`,
      )
    },
    'light',
    { languages: [{ code: 'ar', dir: 'rtl' }] },
  )
})

/** A dropdown menu of four long page names in a row of `kids`, opened `width` px wide: the summary's and the open panel's [left, right, top, bottom]. */
async function dropdownAt(
  kids: (menu: Node) => Node[],
  o: {
    width: number
    dir: 'ltr' | 'rtl'
    justify: 'start' | 'between' | 'end'
    props: Record<string, unknown>
  },
) {
  const menu = {
    ...node('menu', 'menu'),
    props: { which: 'menu', currentMark: 'dot', ...o.props },
  } as Node
  // the row sits 300 px down, so a panel that opens upward has room
  const row = {
    ...node('row', 'row', kids(menu)),
    style: { base: { justify: o.justify, padding: [300, 0, 0, 0] } },
  } as Node
  const site = siteWith([row])
  const pages = ['about', 'journal', 'contactus'].map(id => ({
    ...site.pages[0],
    id,
    slug: '/' + id,
    title: id + ' page title long',
    root: node(id + 'root', 'box'),
  }))
  let m = { s: [] as number[], q: [] as number[] }
  await phone(
    [row],
    async p => {
      m = JSON.parse(
        await p.evaluate<string>(
          `(() => { const d = document.querySelector('details'); d.open = true; const r = e => { const b = e.getBoundingClientRect(); return [b.left, b.right, b.top, b.bottom] }; return JSON.stringify({ s: r(d.querySelector('summary')), q: r(d.querySelector('div')) }) })()`,
        ),
      ) as typeof m
    },
    'light',
    {
      pages: [site.pages[0], ...pages],
      ...(o.dir === 'rtl' ? { languages: [{ code: 'ar', dir: 'rtl' }] } : {}),
    },
    o.width,
  )
  return m
}
const word = (id: string, text: string): Node => ({
  ...node(id, 'text'),
  props: { level: 'p', runs: [{ text }] },
})
const inView = (m: { q: number[] }, width: number, what: string) =>
  assert.ok(
    m.q[0] >= 0 && m.q[1] <= width && m.q[2] >= 0,
    `${what}: panel ${m.q.map(Math.round)} in 0..${width}`,
  )

test('a phone dropdown between a brand and actions in a right-to-left header opens on the screen', async () => {
  const m = await dropdownAt(
    // a wide brand and two scheme buttons push the summary toward the page's left edge, as on the audit's Arabic site
    menu => [
      word('brand', 'The house of the written line'),
      menu,
      word('act', 'Day Night'),
    ],
    { width: 390, dir: 'rtl', justify: 'between', props: { foldOn: 'phone' } },
  )
  inView(m, 390, 'rtl [brand, menu, actions]')
})

test('a phone dropdown packed at the start of a row opens on the screen, in either direction', async () => {
  for (const dir of ['ltr', 'rtl'] as const)
    for (const props of [{ foldOn: 'phone' }, { as: 'dropdown' }])
      inView(
        await dropdownAt(menu => [word('logo', 'Logo'), menu], {
          width: 390,
          dir,
          justify: 'start',
          props,
        }),
        390,
        `${dir} ${JSON.stringify(props)} [logo, menu] start`,
      )
})

test('a desktop dropdown that is the last item of its row opens on the screen', async () => {
  for (const dir of ['ltr', 'rtl'] as const)
    for (const justify of ['start', 'between', 'end'] as const)
      inView(
        await dropdownAt(menu => [word('logo', 'Logo'), menu], {
          width: 1280,
          dir,
          justify,
          props: { as: 'dropdown' },
        }),
        1280,
        `${dir} ${justify} [logo, menu]`,
      )
})

test('a dropdown that opens upward stays on the screen, just above its summary', async () => {
  for (const width of [390, 1280])
    for (const dir of ['ltr', 'rtl'] as const) {
      const m = await dropdownAt(menu => [word('logo', 'Logo'), menu], {
        width,
        dir,
        justify: 'between',
        props: { as: 'dropdown', drop: 'up' },
      })
      inView(m, width, `${width} ${dir} up`)
      assert.ok(
        m.q[3] <= m.s[2] && m.s[2] - m.q[3] < 20,
        `${width} ${dir}: panel ${m.q.map(Math.round)} above summary ${m.s.map(Math.round)}`,
      )
    }
})

test("a field's transition runs on its control, and a table row takes one", async () => {
  const t = (ms: number) => ({ what: 'colour', ms, ease: 'linear' }) as const
  const field = {
    ...node('f', 'field'),
    props: { name: 'email' },
    style: { base: { bg: 'brand', transition: t(150) } },
  } as Node
  const cell = node('c', 'table-cell')
  const row = {
    ...node('r', 'table-row', [cell]),
    style: { base: { transition: t(300) }, hover: { bg: 'brand' } },
  } as Node
  await open(
    [node('fm', 'form', [field]), node('tb', 'table', [row])],
    async p => {
      const read = (sel: string) =>
        p.evaluate<string>(`(() => {
          const e = document.querySelector(${JSON.stringify(sel)}), c = getComputedStyle(e)
          return [c.transitionProperty, c.transitionDuration].join('|')
        })()`)
      assert.equal(
        await read('input[name=email]'),
        'color, background-color, border-color|0.15s',
      )
      assert.equal(
        await read(':has(> input[name=email])'),
        'color, background-color, border-color|0.15s',
      )
      assert.equal(
        await read('tr'),
        'color, background-color, border-color|0.3s',
      )
    },
  )
})

test("a field's control takes time to change its fill on focus", async () => {
  const field = {
    ...node('f', 'field'),
    props: { name: 'email' },
    style: {
      base: {
        bg: 'bg',
        transition: { what: 'colour', ms: 1500, ease: 'linear' },
      },
      focus: { bg: 'ink' },
    },
  } as Node
  await open([node('fm', 'form', [field])], async p => {
    const [start, mid, end] = JSON.parse(
      await p.evaluate<string>(`(async () => {
        const e = document.querySelector('input[name=email]')
        const fill = () => getComputedStyle(e).backgroundColor
        const out = [fill()]
        e.focus()
        fill()
        // the transition is held and set to a time, so a slow machine cannot move it between two reads
        const tr = e.getAnimations().find(a => a.transitionProperty === 'background-color')
        if (!tr) throw new Error('the fill does not transition')
        tr.pause()
        tr.currentTime = 400
        out.push(fill())
        tr.finish()
        out.push(fill())
        return JSON.stringify(out)
      })()`),
    ) as string[]
    assert.notEqual(start, end, 'the focus layer changes the fill')
    assert.ok(mid !== start && mid !== end, `${start} ${mid} ${end}`)
  })
})

test('a focus outline is replaced, removed beside a ring, or left as it was, on a button, a link and a field', async () => {
  const ring = { x: 0, y: 0, blur: 0, spread: 3, color: '#3b82f680' }
  const shown: { color: Color; width: number; offset: number } = {
    color: '#ff0000',
    width: 3,
    offset: 4,
  }
  const go = { url: 'https://x.invalid/' }
  const btn = (id: string, style: object, link?: object): Node => ({
    ...node(id, 'button'),
    props: { label: id, ...(link ? { link } : {}) },
    style,
  })
  const none = { focus: { outline: 'none', shadow: ring } }
  const drawn: Style = { focus: { outline: shown } }
  const tint = { focus: { outline: { color: '#ff0000' } } }
  const field = {
    ...node('fld', 'field'),
    props: { name: 'email', label: 'fld' },
    style: none,
  } as Node
  const fielddrawn = {
    ...node('fielddrawn', 'field'),
    props: { name: 'subject', label: 'fielddrawn' },
    style: drawn,
  } as Node
  const icondrawn: Node = {
    ...node('icondrawn', 'icon'),
    props: { name: 'star', label: 'icondrawn', link: go },
    style: drawn,
  }
  await open(
    [
      btn('linknone', none, go),
      btn('buttonnone', none),
      btn('linkdrawn', drawn, go),
      btn('buttondrawn', drawn),
      btn('linktint', tint, go),
      btn('buttontint', tint),
      btn('linkplain', {}, go),
      btn('buttonplain', {}),
      icondrawn,
      node('fm', 'form', [field, fielddrawn]),
    ],
    async p => {
      const seen = new Map<string, Record<string, string>>()
      for (let i = 0; i < 20 && seen.size < 11; i++) {
        await p.tab()
        const r = JSON.parse(
          await p.evaluate<string>(`(() => {
            const e = document.activeElement
            const c = getComputedStyle(e)
            const name = e.matches('input') ? e.closest('label').childNodes[0].textContent.trim() : (e.getAttribute('aria-label') || e.textContent.trim())
            return JSON.stringify({ name, tag: e.tagName, focusVisible: e.matches(':focus-visible'),
              style: c.outlineStyle, width: c.outlineWidth, color: c.outlineColor, offset: c.outlineOffset, shadow: c.boxShadow })
          })()`),
        ) as Record<string, string>
        if (r.focusVisible) seen.set(r.name!, r)
      }
      const at = (n: string) => seen.get(n)!
      const RING = 'rgba(59, 130, 246, 0.5) 0px 0px 0px 3px'
      for (const n of ['linknone', 'buttonnone', 'fld']) {
        assert.equal(at(n).style, 'none', n)
        // an outline of style none paints nothing whatever width it reports (the browser keeps `medium`, 3px)
        assert.equal(at(n).shadow, RING, `${n} keeps one mark: the ring`)
      }
      assert.equal(at('linknone').tag, 'A')
      assert.equal(at('buttonnone').tag, 'BUTTON')
      // an outline object on an icon link and on a field control, as on a button
      for (const n of ['linkdrawn', 'buttondrawn', 'icondrawn', 'fielddrawn']) {
        assert.deepEqual(
          [at(n).style, at(n).width, at(n).color, at(n).offset, at(n).shadow],
          ['solid', '3px', 'rgb(255, 0, 0)', '4px', 'none'],
          n,
        )
      }
      // a colour alone recolours the outline the element already has: the browser's ring on a link, core's on a button
      assert.deepEqual(
        [at('linktint').style, at('linktint').color],
        ['auto', 'rgb(255, 0, 0)'],
      )
      assert.deepEqual(
        [
          at('buttontint').style,
          at('buttontint').width,
          at('buttontint').color,
          at('buttontint').offset,
        ],
        ['solid', '2px', 'rgb(255, 0, 0)', '2px'],
      )
      // a node that sets no outline keeps what it had: the browser's ring on a link, core's on a button
      assert.equal(at('linkplain').style, 'auto')
      assert.deepEqual(
        [
          at('buttonplain').style,
          at('buttonplain').width,
          at('buttonplain').offset,
        ],
        ['solid', '2px', '2px'],
      )
    },
  )
})

test('in the dark scheme the darkFocus ring is the mark when dark replaces the shadow, and a darkFocus outline recolours the outline', async () => {
  const ring = (color: Color) => ({ x: 0, y: 0, blur: 0, spread: 3, color })
  const marked: Node = {
    ...node('marked', 'button'),
    props: { label: 'marked' },
    style: {
      focus: { outline: 'none', shadow: ring('#ff000080') },
      dark: { shadow: { x: 0, y: 1, blur: 2, spread: 0, color: '#00000040' } },
      darkFocus: { shadow: ring('#00ff0080') },
    },
  }
  const tinted: Node = {
    ...node('tinted', 'button'),
    props: { label: 'tinted' },
    style: { darkFocus: { outline: { color: '#00ff00' } } },
  }
  const link = { url: 'https://x.invalid/' }
  const linked: Node = {
    ...node('linked', 'button'),
    props: { label: 'linked', link },
    style: marked.style,
  }
  const fielded = {
    ...node('fielded', 'field'),
    props: { name: 'email', label: 'fielded' },
    style: marked.style,
  } as Node
  await open(
    [marked, linked, tinted, node('fm', 'form', [fielded])],
    async p => {
      await p.setScheme('dark')
      await p.goto(url, 15000)
      const seen = new Map<string, Record<string, string>>()
      for (let i = 0; i < 10 && seen.size < 4; i++) {
        await p.tab()
        const r = JSON.parse(
          await p.evaluate<string>(`(() => {
          const e = document.activeElement
          const c = getComputedStyle(e)
          return JSON.stringify({ name: e.matches('input') ? e.closest('label').childNodes[0].textContent.trim() : e.textContent.trim(), visible: e.matches(':focus-visible'), style: c.outlineStyle, color: c.outlineColor, shadow: c.boxShadow })
        })()`),
        ) as Record<string, string>
        if (r.visible) seen.set(r.name!, r)
      }
      // a button, a link button and a field control: the outline is gone and the darkFocus ring is the mark
      for (const n of ['marked', 'linked', 'fielded']) {
        assert.equal(seen.get(n)!.style, 'none', n)
        assert.equal(
          seen.get(n)!.shadow,
          'rgba(0, 255, 0, 0.5) 0px 0px 0px 3px',
          n,
        )
      }
      assert.deepEqual(
        [seen.get('tinted')!.style, seen.get('tinted')!.color],
        ['solid', 'rgb(0, 255, 0)'],
      )
    },
  )
})

test('each whole mark the focus-mark guard accepts is drawn on every kind of control, in light and in dark', async () => {
  const ring = (color: Color) => ({ x: 0, y: 0, blur: 0, spread: 3, color })
  // light draws the mark in focus; dark replaces it in `dark` and draws it again whole in darkFocus
  const marks: Record<string, Style> = {
    ring: {
      focus: { outline: 'none', shadow: ring('#ff000080') },
      dark: { shadow: { x: 0, y: 1, blur: 2, spread: 0, color: '#00000040' } },
      darkFocus: { shadow: ring('#00ff0080') },
    },
    edge: {
      focus: { outline: 'none', border: { width: 3, color: '#ff0000' } },
      dark: { border: { width: 1, color: '#00000040' } },
      darkFocus: { border: { width: 4, color: '#00ff00' } },
    },
  }
  const opts = [
    { value: 'a', label: 'A' },
    { value: 'b', label: 'B' },
  ]
  const KINDS = [
    'button',
    'linkbutton',
    'iconlink',
    'text',
    'select',
    'textarea',
    'checkbox',
    'radio',
  ]
  const link = { url: 'https://x.invalid/' }
  const nodes = Object.entries(marks).flatMap(([m, style]) => {
    const id = (k: string) => `${k}${m}`
    const field = (k: string, props: object) =>
      ({
        ...node(id(k), 'field'),
        props: { label: id(k), ...props },
        style,
      }) as Node
    return [
      {
        ...node(id('button'), 'button'),
        props: { label: id('button') },
        style,
      },
      {
        ...node(id('linkbutton'), 'button'),
        props: { label: id('linkbutton'), link },
        style,
      },
      {
        ...node(id('iconlink'), 'icon'),
        props: { name: 'star', label: id('iconlink'), link },
        style,
      },
      node(`fa${m}`, 'form', [
        field('text', { name: 'email' }),
        field('select', { name: 'subject', input: 'select', options: opts }),
        field('textarea', { name: 'message' }),
        field('checkbox', { name: 'name', input: 'checkbox' }),
      ]),
      node(`fb${m}`, 'form', [
        field('radio', { name: 'email', input: 'radio', options: opts }),
      ]),
    ] as Node[]
  })
  // the element the compiler writes the mark on: a tick field's row or a radio group's fieldset, else the focused control
  const read = async (p: Page) => {
    const seen = new Map<string, Record<string, string>>()
    for (let i = 0; i < 40 && seen.size < 16; i++) {
      await p.tab()
      const r = JSON.parse(
        await p.evaluate<string>(`(() => {
          const e = document.activeElement
          const host = e.type === 'checkbox' ? e.closest('label') : e.type === 'radio' ? e.closest('fieldset') : e
          const name = e.type === 'radio' ? host.querySelector('legend').textContent
            : e.matches('input, select, textarea') ? [...e.closest('label').childNodes].find(n => n.nodeType === 3).textContent.trim()
            : e.getAttribute('aria-label') || e.textContent.trim()
          const c = getComputedStyle(host)
          return JSON.stringify({ name, visible: e.matches(':focus-visible'), outline: getComputedStyle(e).outlineStyle,
            shadow: c.boxShadow, border: [c.borderTopWidth, c.borderTopStyle, c.borderTopColor].join(' ') })
        })()`),
      ) as Record<string, string>
      if (r.visible) seen.set(r.name!, r)
    }
    return seen
  }
  const check = (
    seen: Map<string, Record<string, string>>,
    shadow: string,
    border: string,
  ) => {
    for (const m of Object.keys(marks))
      for (const k of KINDS) {
        const n = `${k}${m}`
        const r = seen.get(n)
        assert.ok(r, `${n} was focused: ${[...seen.keys()]}`)
        assert.equal(r.outline, 'none', n)
        if (m === 'ring') assert.equal(r.shadow, shadow, n)
        else assert.equal(r.border, border, n)
      }
  }
  await open(nodes, async p => {
    await p.setScheme('light')
    await p.goto(url, 15000)
    check(
      await read(p),
      'rgba(255, 0, 0, 0.5) 0px 0px 0px 3px',
      '3px solid rgb(255, 0, 0)',
    )
    await p.setScheme('dark')
    await p.goto(url, 15000)
    check(
      await read(p),
      'rgba(0, 255, 0, 0.5) 0px 0px 0px 3px',
      '4px solid rgb(0, 255, 0)',
    )
  })
})
