import { SITE_PARTS } from '../../src/compile/siteParts.ts'
import '../asWritten.ts'
import assert from 'node:assert/strict'
import { withPattern } from '../withPattern.ts'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import {
  compilePage,
  compileSubtree,
  type Motion,
  type Step,
  type CompileOptions,
  type Node,
  type HtmlNode,
} from '../../src/index.ts'
import { prepare, siteElement } from '../../src/compile/page.ts'
import { motionCss } from '../../src/compile/motion.ts'
import { sharing } from '../../src/compile/shareRules.ts'
import { split } from '../../src/compile/subtree.ts'
import type { Scene } from '../../src/scripts/motionHost.ts'
import {
  PLAYBACK_TIMELINE_SCRIPT,
  TRIGGERS_TIMELINE_SCRIPT,
  TIMELINE_SCRIPT,
} from '../../src/scripts/scriptsMin.ts'
import { node, sampleRegistry, siteWith, text } from '../kit.ts'

test('both a grouped SVG owner and its nested target receive the scoped classes', () => {
  const bit = {
    ...node('bit', 'shape'),
    slot: { x: 1, y: 2, w: 30, h: 40 },
    props: { geometry: { type: 'ellipse' as const } },
  }
  const part = {
    ...node('part', 'shape', [bit]),
    slot: { x: 0, y: 0, w: 50, h: 50 },
    props: { geometry: { type: 'group' as const, combine: 'union' as const } },
    motion: {
      trigger: 'hover',
      steps: [{ ...rise(), target: { id: 'bit' } }],
    } satisfies Motion,
  }
  const group = {
    ...node('mark', 'shape', [part]),
    props: { geometry: { type: 'group' as const } },
  }
  const p = page(siteWith([group]))
  assert.match(p.html, /<svg x="0"[^>]*class="cm-o\d+"/)
  assert.match(p.html, /<svg x="1"[^>]*class="cm-t\d+"/)
  assert.deepEqual(
    p.scripts.map(s => s.name),
    [],
  )
})

const registry = sampleRegistry()
const rise = (distance = 16): Step => ({
  target: 'self',
  from: { opacity: 0, yPx: distance },
  to: { opacity: 1, yPx: 0 },
  durationMs: 400,
  ease: 'ease-out',
})
const docFor = (motion?: Motion) =>
  siteWith([
    {
      ...node('hero', 'column', [text('title', 'Reed Ledger')]),
      ...(motion && { motion }),
    },
  ])
const page = (
  doc: ReturnType<typeof docFor>,
  mode?: CompileOptions['mode'],
) => {
  const p = compilePage(doc, 'home', { registry, mode })
  assert.ok(p.ok, JSON.stringify(p.problems))
  return p
}
const cssOnly = (trigger: Motion['trigger'], ...steps: Step[]) => {
  const p = page(docFor({ trigger, steps }))
  assert.deepEqual(
    p.scripts.map(s => s.name),
    [],
  )
  assert.match(p.css, /prefers-reduced-motion:\s*no-preference/)
  assert.match(p.css, /@keyframes/)
  return p
}

test('the published plain page matches the captured c11f84f fixture byte for byte, but for the rules of one body Task 1.33 shares', () => {
  const plainBaselineHtml = readFileSync(
    new URL('./motion-plain.html.txt', import.meta.url),
    'utf8',
  )
  const meta =
    '<meta http-equiv="Content-Security-Policy" content="default-src &#39;none&#39;; script-src &#39;sha256-iUY5Wv1bdMwf9jcnQARgZ1CVyfibEcYvjp28w14MH8A=&#39;; style-src &#39;unsafe-inline&#39;; img-src &#39;self&#39; data: https:; font-src &#39;self&#39;; media-src &#39;self&#39;; frame-src &#39;none&#39;; connect-src &#39;none&#39;; form-action &#39;self&#39;; worker-src &#39;none&#39;; base-uri &#39;none&#39;; object-src &#39;none&#39;">'
  assert.equal(
    withPattern(page(docFor()).html),
    plainBaselineHtml.replace(
      '<meta charset="utf-8">',
      `<meta charset="utf-8">${meta}`,
    ),
  )
})
test('load and keyboard-equivalent hover use finite gated CSS; a generic press needs keys', () => {
  assert.match(cssOnly('load', rise()).css, /400ms/)
  assert.match(cssOnly('hover', rise()).css, /:focus-visible/)
  assert.match(cssOnly('hover', rise()).css, /:hover/)
  assert.ok(
    page(docFor({ trigger: 'press', steps: [rise()] })).scripts.some(
      s => s.name === 'timeline',
    ),
  )
})
test('two steps share the target and the second delay follows the first duration', () => {
  const m: Motion = {
    trigger: 'load',
    steps: [rise(), { ...rise(40), delayMs: 40 }],
  }
  const doc = docFor(m)
  doc.pages[0].root.children![0].style = { base: { rotate: 15 } }
  const p = page(doc)
  assert.match(p.css, /transform:rotate\(15deg\)/)
  assert.match(p.css, /translate:/)
  assert.match(p.css, /440ms/)
  assert.deepEqual(
    p.scripts.map(s => s.name),
    [],
  )
  assert.equal(page(doc).html, p.html)
})
test('native scroll, including the native branch of the compatibility option', () => {
  const nativeScroll = cssOnly('scroll', rise())
  assert.match(nativeScroll.css, /animation-timeline:\s*view\(\)/)
  assert.match(
    nativeScroll.css,
    /@supports\s*\(animation-timeline:\s*view\(\)\)/,
  )
  const compat = page(
    docFor({ trigger: 'scroll', scrollFallback: 'timeline', steps: [rise()] }),
  )
  assert.equal(compat.css, nativeScroll.css)
})

test('a native viewport track refuses an intervening scrollport; explicit fallback stays host-only', () => {
  for (const layer of ['base', 'phone'] as const) {
    const m: Motion = { trigger: 'scroll', steps: [rise()] }
    const owner = {
      ...node('hero', 'column', [text('title', 'Reed')]),
      motion: m,
    }
    const scroller = node('scroller', 'column', [owner])
    scroller.style = { [layer]: { overflow: 'scroll-x' } }
    const doc = siteWith([scroller])
    const r = compilePage(doc, 'home', { registry })
    assert.equal(r.ok, false)
    assert.ok(
      r.problems.some(
        p =>
          p.nodeId === 'hero' &&
          p.path === 'motion.trigger' &&
          /viewport/i.test(p.message) &&
          /scroller/.test(p.message),
      ),
      JSON.stringify(r.problems),
    )
    m.scrollFallback = 'timeline'
    assert.doesNotMatch(page(doc).css, /animation-timeline:view\(\)/)
    scroller.style = { [layer]: { overflow: 'clip' } }
    assert.match(page(doc).css, /animation-timeline:view\(\)/)
  }
})

test('a nested scrollport only blocks views in which a complete owner-to-target path is visible', () => {
  for (const hidden of [
    'owner',
    'scroller',
    'target',
    'wrapper',
    'ancestor',
  ] as const) {
    const target = text('title', 'Reed')
    const wrapper = node('wrapper', 'box', [target])
    const owner = node('hero', 'box', [wrapper])
    owner.motion = {
      trigger: 'scroll',
      steps: [{ ...rise(), target: { id: 'title' } }],
    }
    const scroller = node('scroller', 'column', [owner])
    scroller.style = {
      tablet: { overflow: 'scroll-x' },
      phone: { overflow: 'visible' },
    }
    const ancestor = node('ancestor', 'column', [scroller])
    const obscured = { owner, scroller, target, wrapper, ancestor }[hidden]
    obscured.style = {
      ...obscured.style,
      tablet: { ...obscured.style?.tablet, hidden: true },
      phone: { ...obscured.style?.phone, hidden: false },
    }
    const doc = siteWith([ancestor])
    assert.match(page(doc).css, /animation-timeline:--cm-v/)
    delete obscured.style.tablet!.hidden
    const bad = compilePage(doc, 'home', { registry })
    assert.ok(
      !bad.ok &&
        bad.problems.some(
          p => p.nodeId === 'hero' && p.path === 'motion.trigger',
        ),
    )
  }
})
const scrollIn = (style: Node['style'], over: Partial<Node> = {}) => {
  const hero = text('hero', 'Reed', {
    motion: { trigger: 'scroll', steps: [rise()] },
    ...over,
  })
  const scroller = node('scroller', 'column', [hero])
  scroller.style = style
  const wrap = node('wrap', 'column', [scroller])
  wrap.style = { base: { queryWidth: true } }
  return compilePage(siteWith([wrap]), 'home', { registry })
}
test('a scrollport that only md, sm or atWidth makes refuses a native viewport track too', () => {
  const at = (overflow: 'scroll-x' | 'scroll-y' | 'clip') => [
    { md: { overflow } },
    { sm: { overflow } },
    { atWidth: [{ min: 200, decl: { overflow } }] },
    // 640 to 767 px scrolls, though a phone does not
    { md: { overflow }, sm: { overflow: 'visible' as const } },
    // 601 to 639 px scrolls, though a phone does not
    { sm: { overflow }, phone: { overflow: 'visible' as const } },
    // the container is wide enough on a desktop, though the narrower layers stop the scrolling
    {
      atWidth: [{ min: 200, decl: { overflow } }],
      tablet: { overflow: 'visible' as const },
    },
  ]
  for (const overflow of ['scroll-x', 'scroll-y'] as const)
    for (const style of at(overflow)) {
      const r = scrollIn(style)
      assert.ok(
        !r.ok &&
          r.problems.some(
            p =>
              p.nodeId === 'hero' &&
              p.path === 'motion.trigger' &&
              /scroller/.test(p.message),
          ),
        JSON.stringify([style, r.problems]),
      )
    }
  for (const style of at('clip')) {
    const r = scrollIn(style)
    assert.ok(r.ok, JSON.stringify([style, r.problems]))
  }
})
test('a scrollport in a width layer refuses nothing where the target is not shown or a narrower layer stops it', () => {
  const hidden = (style: Node['style']) => ({ style })
  for (const [style, over] of [
    [{ md: { overflow: 'scroll-x' } }, hidden({ md: { hidden: true } })],
    [{ sm: { overflow: 'scroll-x' } }, hidden({ sm: { hidden: true } })],
    // hidden from 640 to 767 px only, where it scrolls
    [
      { md: { overflow: 'scroll-x' }, sm: { overflow: 'visible' } },
      hidden({ md: { hidden: true }, sm: { hidden: false } }),
    ],
    [
      { tablet: { overflow: 'scroll-x' }, md: { overflow: 'visible' } },
      hidden({ tablet: { hidden: true }, md: { hidden: false } }),
    ],
    [
      {
        atWidth: [{ min: 200, decl: { overflow: 'scroll-x' } }],
        tablet: { overflow: 'visible' },
      },
      { hide: { desktop: true } },
    ],
  ] as [Node['style'], Partial<Node>][]) {
    const r = scrollIn(style, over)
    assert.ok(r.ok, JSON.stringify([style, over, r.problems]))
  }
  // shown only in the band that scrolls, or only in a wide container that scrolls
  for (const [style, over] of [
    [
      { md: { overflow: 'scroll-x' }, sm: { overflow: 'visible' } },
      hidden({ base: { hidden: true }, md: { hidden: false } }),
    ],
    [
      { base: { overflow: 'scroll-x' } },
      hidden({
        base: { hidden: true },
        atWidth: [{ min: 200, decl: { hidden: false } }],
      }),
    ],
  ] as [Node['style'], Partial<Node>][])
    assert.equal(scrollIn(style, over).ok, false, JSON.stringify(style))
})

test('a phone-hidden child cannot exempt its visible sibling from the scrollport refusal', () => {
  const first = text('first', 'Hidden', { hide: { phone: true } })
  const second = text('second', 'Visible')
  const owner = node('hero', 'box', [first, second])
  owner.motion = {
    trigger: 'scroll',
    steps: [{ ...rise(), target: 'children' }],
  }
  const scroller = node('scroller', 'column', [owner])
  scroller.style = { phone: { overflow: 'scroll-y' } }
  const doc = siteWith([scroller])
  assert.equal(compilePage(doc, 'home', { registry }).ok, false)
  second.hide = { phone: true }
  assert.match(page(doc).css, /animation-timeline:--cm-v/)
  // A later state can show this child again on phone.
  owner.state = [{ name: 'mode', values: 'on-off', initial: 'off' }]
  second.style = {
    when: [{ state: 'mode', is: 'on', decl: { hidden: false } }],
  }
  assert.equal(compilePage(doc, 'home', { registry }).ok, false)
})
test('native fallback membership is per rendered owner, including when a scrollport is layout-dependent', () => {
  const m: Motion = {
    trigger: 'scroll',
    scrollFallback: 'timeline',
    steps: [rise()],
  }
  const track = (id: string) => text(id, 'Reed', { motion: m })
  const hidden = track('onlydesktop')
  hidden.hide = { tablet: true, phone: true }
  const inside = node('scroller', 'column', [track('inside'), hidden])
  inside.style = { tablet: { overflow: 'scroll-y' } }
  const dark = node('dark', 'box', [track('light')])
  dark.style = { dark: { overflow: 'scroll-x' } }
  const gone = track('gone')
  gone.showIf = { from: 'site', field: 'missing' }
  const doc = siteWith([track('outside'), inside, dark, gone])
  doc.look.dark = 'light'
  const [home] = doc.pages
  const p = prepare(
    doc,
    [home.root, doc.header, doc.footer],
    { registry },
    undefined,
    undefined,
    undefined,
    SITE_PARTS,
  )
  const rendered = new Map<Node, HtmlNode>()
  const site = siteElement(doc, home, p, { used: false }, rendered)
  const result = motionCss(p.trees, site, rendered, registry, {
    ...p,
    texts: undefined,
  })
  assert.deepEqual(result.problems, [])
  assert.deepEqual(
    [...result.nativeScroll].map(n => n.id),
    ['outside', 'onlydesktop', 'light'],
  )
})

test('scrollport and visibility must coincide in the same theme, including for the wide side-header wrapper', () => {
  const m: Motion = { trigger: 'scroll', steps: [rise()] }
  const hero = text('hero', 'Reed', {
    motion: m,
    style: { dark: { hidden: true } },
  })
  const wrap = node('wrap', 'column', [hero])
  wrap.style = { dark: { overflow: 'scroll-y' } }
  const doc = siteWith([wrap])
  doc.look.dark = 'auto'
  assert.match(page(doc).css, /animation-timeline:view\(\)/)
  delete hero.style
  assert.equal(compilePage(doc, 'home', { registry }).ok, false)
  // A desktop hide inherits onto tablet; its phone reset reveals the target only
  // below the side-header rule's min-width:901px.
  const phone = text('phone', 'Mobile', { hide: { desktop: true }, motion: m })
  const header = node('head', 'column', [phone])
  header.style = { base: { side: 240 } }
  const withHeader = siteWith([], { header })
  assert.match(page(withHeader).css, /animation-timeline:view\(\)/)
  // folded on phone alone, it is a scrollport at 601 px too, where the target shows
  header.style = { base: { side: { width: 240, foldOn: 'phone' } } }
  phone.hide = undefined
  phone.style = { base: { hidden: true }, md: { hidden: false } }
  assert.equal(compilePage(withHeader, 'home', { registry }).ok, false)
  header.style = { base: { side: { width: 240, foldOn: 'tablet' } } }
  assert.match(page(withHeader).css, /animation-timeline:view\(\)/)
  delete phone.style
  assert.equal(compilePage(withHeader, 'home', { registry }).ok, false)
})
test('a scrollport and the complete target path need a common declared-state assignment', () => {
  const target = text('title', 'Reed')
  const wrap = node('wrap', 'column', [target])
  const hero = node('hero', 'column', [wrap])
  hero.motion = {
    trigger: 'scroll',
    steps: [{ ...rise(), target: { id: 'title' } }],
  }
  const box = node('scroller', 'column', [hero])
  box.state = ['mode', 'panel'].map(name => ({
    name,
    values: 'on-off',
    initial: 'off',
  }))
  box.style = {
    when: [{ state: 'mode', is: 'on', decl: { overflow: 'scroll-x' } }],
  }
  const doc = siteWith([box])
  target.style = { when: [{ state: 'mode', is: 'on', decl: { hidden: true } }] }
  assert.match(page(doc).css, /animation-timeline:--cm-v/)
  hero.motion.scrollFallback = 'timeline'
  assert.match(page(doc).css, /animation-timeline:--cm-v/)
  delete hero.motion.scrollFallback
  // A later show makes on/on a witness.
  target.style.when!.push({ state: 'panel', is: 'on', decl: { hidden: false } })
  assert.equal(compilePage(doc, 'home', { registry }).ok, false)
  // But not if a wrapper hides that same assignment.
  wrap.style = { when: [{ state: 'panel', is: 'on', decl: { hidden: true } }] }
  assert.match(page(doc).css, /animation-timeline:--cm-v/)
  delete wrap.style
  delete target.style
  box.style.when!.push({
    state: 'mode',
    is: 'on',
    decl: { overflow: 'visible' },
  })
  assert.match(page(doc).css, /animation-timeline:--cm-v/)
})

test('shadowed composed holders can supply different values to actual style selectors', () => {
  const state = (initial: string) => [
    { name: 'mode', values: 'on-off' as const, initial },
  ]
  const target = text('title', 'Reed', {
    style: {
      base: { hidden: true },
      when: [{ state: 'mode', is: 'off', decl: { hidden: false } }],
    },
  })
  const inner = node('inner', 'column', [target])
  inner.motion = {
    trigger: 'scroll',
    steps: [{ ...rise(), target: { id: 'title' } }],
  }
  const scroller = node('scroller', 'column', [inner])
  scroller.state = state('on')
  scroller.style = {
    when: [{ state: 'mode', is: 'on', decl: { overflow: 'scroll-x' } }],
  }
  const doc = siteWith([scroller], {
    header: { ...node('header', 'instance'), component: 'banner' },
    components: [
      {
        id: 'banner',
        name: 'Banner',
        props: [],
        variants: [],
        root: {
          ...node('bar', 'column', [text('label', 'Header')]),
          state: state('off'),
        },
      },
    ],
  })
  // The local holder can scroll while the site wrapper shows the target.
  const bad = compilePage(doc, 'home', { registry })
  assert.ok(
    !bad.ok &&
      bad.problems.some(
        p => p.nodeId === 'inner' && p.path === 'motion.trigger',
      ),
    JSON.stringify(bad.problems),
  )
  // The later matching on hide always wins while scrolling.
  target.style!.when!.push({ state: 'mode', is: 'on', decl: { hidden: true } })
  assert.match(page(doc).css, /animation-timeline:--cm-v/)
})

test('many declared values need only the matching branches, and a real overlap still selects fallback', () => {
  const values = Array.from({ length: 16 }, (_, i) => `v${i}`)
  const states = Array.from({ length: 8 }, (_, i) => ({
    name: `mode${i}`,
    values,
    initial: 'v0',
  }))
  const target = text('title', 'Reed', {
    style: {
      when: states.map(s => ({
        state: s.name,
        is: 'v1',
        decl: { hidden: true },
      })),
    },
  })
  target.motion = {
    trigger: 'scroll',
    effect: 'rise',
    scrollFallback: 'timeline',
  }
  const outer = node('scroller', 'column', [target])
  outer.state = states
  outer.style = {
    when: states.map(s => ({
      state: s.name,
      is: 'v1',
      decl: { overflow: 'scroll-x' },
    })),
  }
  const doc = siteWith([outer])
  assert.match(page(doc).css, /@supports \(animation-timeline:view\(\)\)/)
  target.style!.when!.pop() // the last holder value now exposes the bad scrollport
  assert.doesNotMatch(
    page(doc).css,
    /@supports \(animation-timeline:view\(\)\)/,
  )
})
test('built-in rise compiles identically to its explicit steps; edit/subtree stay static', () => {
  for (const distance of [undefined, 0, 42, 100]) {
    const doc = docFor({
      trigger: 'load',
      effect: 'rise',
      settings: distance === undefined ? {} : { distance },
    })
    const explicit = docFor({ trigger: 'load', steps: [rise(distance)] })
    assert.equal(page(doc).css, page(explicit).css)
    assert.equal(page(doc, 'measure').css, page(doc).css)
    assert.equal(page(doc, 'edit').html, page(docFor(), 'edit').html)
    const sub = (d: typeof doc) =>
      compileSubtree(d, 'home', 'hero', { registry })
    assert.deepEqual(sub(doc), sub(docFor()))
  }
})
test('an omitted rendered target or owner emits no motion, including samples, hidden and empty media', () => {
  for (const child of [
    { ...node('gone', 'image'), props: { alt: 'Absent' } },
    text('gone', 'Sample', {
      props: { sample: true, runs: [{ text: 'Sample' }] },
    }),
    text('gone', 'Hidden', {
      hide: { desktop: true, tablet: true, phone: true },
    }),
    text('gone', 'Conditional', { showIf: { from: 'site', field: 'show' } }),
  ]) {
    const owner = node('hero', 'column', [child, text('kept', 'Here')])
    const doc = siteWith([owner])
    const plain = page(doc)
    owner.motion = {
      trigger: 'hover',
      steps: [{ ...rise(), target: { id: 'gone' } }],
    }
    child.motion = { trigger: 'load', effect: 'rise' }
    assert.equal(page(doc).html, plain.html)
    child.motion.trigger = owner.motion.trigger = 'enter-view'
    assert.equal(page(doc).html, plain.html)
  }
})

test('timeline data is escaped on each rendered owner; one charged host for shared roots, live and measure', () => {
  const doc = docFor({
    trigger: 'enter-view',
    steps: [{ ...rise(), target: { id: 'title' } }],
  })
  doc.footer.children = [
    text('credits', 'Credits', {
      motion: { trigger: 'enter-view', effect: 'rise' },
    }),
  ]
  for (const mode of ['live', 'measure'] as const) {
    for (const stateful of [false, true]) {
      doc.footer.state = stateful
        ? [{ name: 'mode', initial: 'off', values: 'on-off' }]
        : []
      const p = page(doc, mode)
      const bytes = p.stats.scriptBytes
      assert.deepEqual(
        p.scripts.map(s => s.name),
        stateful ? ['states', 'timeline'] : ['timeline'],
      )
      assert.equal(
        p.html.match(/ data-culm-motion="[^"]*&quot;[^"]*"/g)?.length,
        2,
      )
      assert.equal(Buffer.byteLength(p.scripts.at(-1)!.code!), bytes.timeline)
      assert.equal(
        Buffer.byteLength(p.html.match(/<script>(.*?)<\/script>/s)![1]),
        bytes.base + bytes.states + bytes.timeline!,
      )
      assert.equal(
        bytes.base,
        p.scripts.length - 1,
        'no base script, and the joiners between the others',
      )
    }
  }
  const edit = page(doc, 'edit')
  assert.deepEqual(edit.scripts, [])
  assert.doesNotMatch(edit.html, /data-culm-motion/)
  const sub = compileSubtree(doc, 'home', 'hero', { registry })
  assert.doesNotMatch(JSON.stringify(sub), /data-culm-motion/)
})

test('stationary entrances ship only playback; one interactive shared-root scene restores the full host', () => {
  const doc = docFor({
    trigger: 'enter-view',
    steps: [{ ...rise(), target: { id: 'title' } }],
  })
  const compiled = page(doc)
  assert.equal(compiled.scripts.at(-1)?.code, PLAYBACK_TIMELINE_SCRIPT)
  const bytes = Buffer.byteLength(PLAYBACK_TIMELINE_SCRIPT)
  assert.equal(compiled.stats.scriptBytes.timeline, bytes)
  assert.ok(bytes < Buffer.byteLength(TIMELINE_SCRIPT))
  doc.footer.children = [
    text('other', 'Survey', {
      motion: { trigger: 'pointer-x', steps: [rise()] },
    }),
  ]
  const mixed = page(doc)
  assert.equal(mixed.scripts.at(-1)?.code, TRIGGERS_TIMELINE_SCRIPT)
  assert.equal(
    mixed.stats.scriptBytes.timeline,
    Buffer.byteLength(TRIGGERS_TIMELINE_SCRIPT),
  )
})

test('timeline tokens bind checked component descendants after repeat expansion; no rows cost nothing', () => {
  const root = node('panel', 'column', [text('title', 'Title')])
  root.motion = {
    trigger: 'enter-view',
    steps: [{ ...rise(), target: { id: 'title' } }],
  }
  const use = { ...node('item', 'instance'), component: 'card' }
  const doc = siteWith(
    [{ ...node('list', 'list', [use]), repeat: { source: 'projects' } }],
    {
      components: [{ id: 'card', name: 'Card', root, props: [], variants: [] }],
    },
  )
  assert.deepEqual(
    page(doc).scripts.map(s => s.name),
    [],
  )
  const r = compilePage(doc, 'home', {
    registry,
    mode: 'measure',
    data: { rows: { projects: [{ title: 'A' }, { title: 'B' }] } },
  })
  assert.ok(r.ok, JSON.stringify(r.problems))
  for (const i of [0, 1]) {
    assert.match(
      r.html,
      new RegExp(`<li[^>]*data-id="item~${i}"[^>]* data-culm-motion="([^"]*)"`),
    )
    assert.match(
      r.html,
      new RegExp(`<p[^>]*cm-e\\d+[^>]*data-id="item\\.title~${i}"`),
    )
  }
  for (const [, attr] of r.html.matchAll(/ data-culm-motion="([^"]*)"/g))
    assert.doesNotMatch(attr, /title|item~/)
})

test('every fallback is charged, but only the representable scroll owner has native playback', () => {
  const fallback: Motion = {
    trigger: 'scroll',
    scrollFallback: 'timeline',
    effect: 'rise',
  }
  const outside = text('outside', 'Viewport', { motion: fallback })
  const scroller = node('scroller', 'column', [
    text('inside', 'Nested', { motion: fallback }),
  ])
  scroller.style = { base: { overflow: 'scroll-y' } }
  const p = page(
    siteWith([
      outside,
      scroller,
      text('timed', 'Timed', {
        motion: { trigger: 'enter-view', effect: 'rise' },
      }),
    ]),
    'measure',
  )
  const data = [...p.html.matchAll(/ data-culm-motion="([^"]*)"/g)].map(
    ([, s]) => JSON.parse(s.replaceAll('&quot;', '"')),
  )
  assert.deepEqual(
    data.map(s => [s.trigger, !!s.native]),
    [
      ['scroll', true],
      ['scroll', false],
      ['enter-view', false],
    ],
  )
  assert.ok(p.stats.scriptBytes.timeline)
})

test('a press timeline on a plain owner is reachable by keyboard', () => {
  const doc = docFor({
    trigger: 'press',
    steps: [rise(), { ...rise(), target: 'children' }],
  })
  assert.match(
    page(doc, 'measure').html,
    /<div[^>]*data-id="hero"[^>]*tabindex="0"[^>]*data-culm-motion=/,
  )
})

test('a pin cannot reserve space or ship its host when its visual child was omitted', () => {
  const owner = node('owner', 'box', [
    { ...node('missing', 'image'), props: { alt: 'Missing' } },
  ])
  const doc = siteWith([owner])
  const plain = page(doc)
  owner.motion = { trigger: 'scroll', pinPx: 500, effect: 'rise' }
  assert.equal(page(doc).html, plain.html)
})

test('a path in a nested SVG group resolves its own direct geometry, separate from an ordinary target', () => {
  const part = (id: string) => ({
    ...node(id, 'shape'),
    slot: { x: 0, y: 0, w: 20, h: 20 },
    props: {
      geometry: { type: 'path' as const, d: 'M0 0L10 10' },
      stroke: { width: 1, color: 'ink' as const },
    },
  })
  const group = node('group', 'shape', [part('other'), part('mark')])
  group.props = { geometry: { type: 'group' } }
  group.motion = {
    trigger: 'enter-view',
    steps: [
      { ...rise(), target: { id: 'mark' } },
      {
        target: { id: 'mark', part: 'path' },
        from: { draw: 0 },
        to: { draw: 1 },
        durationMs: 250,
      },
    ],
  }
  const p = page(siteWith([group]))
  assert.match(p.html, /<svg[^>]+data-culm-motion=/)
  assert.match(
    p.html,
    /<svg x="0"[^>]+cm-e\d+[^>]*><path d="M0 0L10 10" class="cm-e\d+"/,
  )
  assert.equal(p.html.match(/<path d="M0 0L10 10" class=/g)?.length, 1)
})

test('dynamic text keeps prepared fixed blocks and leaves only measured group timing open', () => {
  const hero = text('hero', 'Reed', {
    motion: {
      trigger: 'enter-view',
      steps: [
        {
          ...rise(),
          target: 'letters',
          from: { xPercent: 105 },
          to: { xPercent: 0 },
          staggerMs: 42,
          mask: true,
          ease: 'expo-out',
        },
        { ...rise(), delayMs: 25 },
      ],
    },
  })
  const html = page(siteWith([hero])).html
  const s = JSON.parse(
    html.match(/ data-culm-motion="([^"]*)"/)![1].replaceAll('&quot;', '"'),
  )
  assert.equal(s.tracks.length, 0)
  const [letters, fixed] = s.parts
  assert.deepEqual(
    [
      letters.unit,
      letters.stagger,
      letters.duration,
      letters.mask,
      fixed.delay,
      fixed.duration,
    ],
    ['letters', 42, 400, true, 25, 400],
  )
  assert.match(letters.tracks[0][1][0].easing, /^linear\(/)
  assert.equal(letters.tracks[0][1][0].translate, '105%')
})

function headingParts(steps: Step[], appear = false) {
  const hero = text('hero', 'Reed Ledger', {
    props: { level: 'h2', runs: [{ text: 'Reed Ledger' }] },
    ...(appear && { style: { base: { appearAfter: 100 } } }),
    motion: { trigger: 'enter-view', steps },
  })
  const p = page(siteWith([hero]))
  const scene: Scene = JSON.parse(
    p.html.match(/ data-culm-motion="([^"]*)"/)![1].replaceAll('&quot;', '"'),
  )
  assert.ok(scene.parts)
  return { parts: scene.parts, css: p.css }
}

test('dynamic blocks carry the vertical scale of the same owner or split unit only', () => {
  const step = (
    target: Step['target'],
    from: Step['from'],
    to: Step['to'],
  ): Step => ({ target, from, to, durationMs: 100 })
  const horizontal = (target: Step['target']) =>
    step(target, { scaleX: 2 }, { scaleX: 3 })
  const { parts } = headingParts([
    step('self', { scale: 1 }, { scale: 2 }),
    step('letters', { opacity: 0 }, { opacity: 1 }),
    horizontal('self'),
    horizontal('letters'),
    step('letters', { scale: 1 }, { scale: 4 }),
    horizontal('self'),
    horizontal('letters'),
    horizontal('words'),
  ])
  const curve = (i: number) => parts[i].tracks[0][1].map(f => f.scale)
  assert.deepEqual([2, 3, 5, 6, 7].map(curve), [
    ['2 2', '3 2'],
    ['2 1', '3 1'],
    ['2 2', '3 2'],
    ['2 4', '3 4'],
    ['2 1', '3 1'],
  ])
})

test('split opacity fades members while only the reveal-bearing heading uses the alpha channel', () => {
  const fade = (target: Step['target']): Step => ({
    target,
    from: { opacity: 0.2 },
    to: { opacity: 0.8 },
    durationMs: 100,
  })
  const { parts } = headingParts(
    (['letters', 'self', 'words', 'lines'] as const).map(fade),
    true,
  )
  for (const p of parts) {
    const [, frames, , reveal] = p.tracks[0]
    assert.deepEqual(frames, [{ opacity: 0.2 }, { opacity: 0.8 }])
    assert.deepEqual(
      reveal,
      p.unit ? undefined : [{ '--cm-alpha': 0.2 }, { '--cm-alpha': 0.8 }],
    )
  }
  assert.doesNotMatch(headingParts([fade('letters')], true).css, /--cm-alpha/)
})

const sceneOf = (html: string): Scene =>
  JSON.parse(
    html.match(/ data-culm-motion="([^"]*)"/)![1].replaceAll('&quot;', '"'),
  )
const refusedAt = (doc: ReturnType<typeof siteWith>, path: string) => {
  const r = compilePage(doc, 'home', { registry })
  assert.ok(!r.ok)
  assert.ok(
    r.problems.some(p => p.path === path),
    JSON.stringify(r.problems),
  )
}

test('a loop repeats load and enter-view programs only, and always runs on the host', () => {
  for (const trigger of ['hover', 'press', 'scroll', 'pointer-x'] as const)
    refusedAt(
      docFor({ trigger, repeat: 'loop', steps: [rise()] }),
      'motion.repeat',
    )
  refusedAt(
    docFor({
      trigger: 'load',
      repeat: 'twice' as 'loop',
      steps: [rise()],
    }),
    'motion.repeat',
  )
  for (const trigger of ['load', 'enter-view'] as const) {
    // A load on self alone is CSS without the loop; the loop needs the clock.
    const p = page(docFor({ trigger, repeat: 'loop', steps: [rise()] }))
    assert.equal(p.scripts.at(-1)?.name, 'timeline')
    assert.equal(sceneOf(p.html).loop, true)
    const effect = page(docFor({ trigger, repeat: 'loop', effect: 'rise' }))
    assert.equal(sceneOf(effect.html).loop, true)
  }
  // Without the loop the scene carries no key for it.
  assert.equal(
    'loop' in
      sceneOf(page(docFor({ trigger: 'enter-view', steps: [rise()] })).html),
    false,
  )
})

test('a blur frame is held from 0 to 100 px and compiles to a filter on both paths', () => {
  const blur = (from: number, to = 0): Step => ({
    target: 'self',
    from: { opacity: 0, blur: from },
    to: { opacity: 1, blur: to },
    durationMs: 600,
    ease: 'ease-out',
    delayMs: 180,
  })
  for (const bad of [101, -1])
    refusedAt(
      docFor({ trigger: 'load', steps: [blur(bad)] }),
      'motion.steps.0.from.blur',
    )
  const css = page(docFor({ trigger: 'load', steps: [blur(8)] }))
  assert.deepEqual(
    css.scripts.map(s => s.name),
    [],
  )
  assert.match(
    css.css,
    /0%\{opacity:0;filter:blur\(8px\)\}100%\{opacity:1;filter:blur\(0px\)\}/,
  )
  const host = page(docFor({ trigger: 'enter-view', steps: [blur(8)] }))
  const frames = sceneOf(host.html).tracks.flatMap(t => t[1])
  assert.ok(
    frames.some(f => f.filter === 'blur(8px)'),
    JSON.stringify(frames),
  )
  assert.ok(frames.some(f => f.filter === 'blur(0px)'))
})

test('a blur alone does not make an inline target a block', () => {
  const span = text('word', 'Reed', {
    props: { level: 'span', runs: [{ text: 'Reed' }] },
    motion: {
      trigger: 'load',
      steps: [
        {
          target: 'self',
          from: { opacity: 0, blur: 8 },
          to: { opacity: 1, blur: 0 },
          durationMs: 600,
        },
      ],
    },
  })
  const p = page(siteWith([span]))
  assert.doesNotMatch(p.html, /cm-inline/)
  assert.doesNotMatch(p.css, /display:inline-block/)
})

test('a per-unit hover needs a motion that splits the text into letters or words', () => {
  const split = (target: Step['target'], hover: object = { yPx: -8 }) =>
    siteWith([
      text('title', 'Reed Ledger', {
        motion: {
          trigger: 'enter-view',
          steps: [
            {
              target,
              from: { opacity: 0, yPx: 12 },
              to: { opacity: 1, yPx: 0 },
              durationMs: 400,
              staggerMs: 30,
              ease: 'ease-out',
            },
          ],
        },
        style: { base: { unitHover: hover } } as Node['style'],
      }),
    ])
  refusedAt(split('self'), 'style.base.unitHover')
  refusedAt(split('lines'), 'style.base.unitHover')
  refusedAt(
    siteWith([
      text('title', 'Reed', {
        style: { base: { unitHover: { yPx: -8 } } } as Node['style'],
      }),
    ]),
    'style.base.unitHover',
  )
  for (const bad of [{ yPx: 41 }, { yPx: -41 }])
    refusedAt(split('letters', bad), 'style.base.unitHover.yPx')
  for (const bad of [{}, { yPx: -8, x: 1 }])
    refusedAt(split('letters', bad), 'style.base.unitHover')
  for (const target of ['letters', 'words'] as const) {
    const p = page(split(target, { yPx: -8, color: 'accent' }))
    assert.match(p.css, /--s-uh-y:-8px/)
    assert.match(p.css, /--s-uh-c:var\(--s-accent/)
    assert.match(
      p.css,
      /@media \(hover:hover\)\{.*\.cm-frag:not\(:has\(\.cm-frag\)\):hover\{translate:0 var\(--s-uh-y\);color:var\(--s-uh-c\)\}/,
    )
  }
  // A colour is optional, and the rule then leaves the colour alone.
  const plain = page(split('letters'))
  assert.match(plain.css, /:hover\{translate:0 var\(--s-uh-y\)\}/)
  // A text keeps its entrance motion beside the hover.
  assert.equal(sceneOf(plain.html).text?.letters, '')
})

test('a blur entrance on a path, or on an instance with a filtered root, follows the target', () => {
  const blurTo = (target: Step['target']): Motion => ({
    trigger: 'enter-view',
    steps: [
      {
        target,
        from: { opacity: 0, blur: 8 },
        to: { opacity: 1, blur: 0 },
        durationMs: 600,
        ease: 'ease-out',
      },
    ],
  })
  // The blur lands on the path, not on the shape's own filter.
  const dot = (target: Step['target']) => ({
    ...node('dot', 'shape'),
    props: { geometry: { type: 'path' as const, d: 'M0 0L10 10' }, blur: 2 },
    motion: blurTo(target),
  })
  page(siteWith([dot('path')]))
  const inner = {
    ...node('wrap', 'shape', [
      { ...dot('self'), slot: { x: 0, y: 0, w: 20, h: 20 } },
    ]),
    props: { geometry: { type: 'group' as const } },
  }
  inner.children![0].motion = undefined
  page(
    siteWith([
      {
        ...inner,
        motion: blurTo({ id: 'dot', part: 'path' }),
      },
    ]),
  )
  refusedAt(siteWith([dot('self')]), 'motion.steps.0.from.blur')
  // A use is as filtered as its component's root.
  const root = node('panel', 'column', [text('title', 'Reed')])
  root.style = { base: { filter: { grayscale: 1 } } }
  const doc = (r: Node, use: Partial<Node> = {}) =>
    siteWith(
      [
        {
          ...node('hero', 'column', [
            { ...node('use', 'instance'), component: 'card', ...use },
          ]),
          motion: blurTo({ id: 'use' }),
        },
      ],
      {
        components: [
          { id: 'card', name: 'Card', root: r, props: [], variants: [] },
        ],
      },
    )
  refusedAt(doc(root), 'motion.steps.0.from.blur')
  const plain = node('panel', 'column', [text('title', 'Reed')])
  page(doc(plain))
  // An override on the use sets the filter.
  refusedAt(
    doc(plain, {
      overrides: { panel: { style: { base: { filter: { grayscale: 1 } } } } },
    }),
    'motion.steps.0.from.blur',
  )
})

test('a blur entrance is refused where it would replace the node’s own filter', () => {
  const entrance = (target: Step['target'] = 'self'): Motion => ({
    trigger: 'enter-view',
    steps: [
      {
        target,
        from: { opacity: 0, blur: 8 },
        to: { opacity: 1, blur: 0 },
        durationMs: 600,
        ease: 'ease-out',
        delayMs: 180,
      },
    ],
  })
  const filtered = text('title', 'Reed', {
    style: { phone: { filter: { brightness: 1.2 } } },
    motion: entrance(),
  })
  refusedAt(siteWith([filtered]), 'motion.steps.0.from.blur')
  const flipped = {
    ...node('panel', 'box'),
    style: { base: { flip: { y: true, blur: 4 } } },
    motion: entrance(),
  }
  refusedAt(siteWith([flipped]), 'motion.steps.0.from.blur')
  const shadowed = {
    ...node('dot', 'shape'),
    props: { geometry: { type: 'ellipse' as const }, shadow: 'soft' },
    motion: entrance(),
  }
  refusedAt(siteWith([shadowed]), 'motion.steps.0.from.blur')
  // The target decides: a parent blurring a filtered child is refused too.
  refusedAt(
    siteWith([
      {
        ...node('hero', 'column', [
          text('title', 'Reed', {
            style: { base: { filter: { grayscale: 1 } } },
          }),
        ]),
        motion: entrance({ id: 'title' }),
      },
    ]),
    'motion.steps.0.from.blur',
  )
  // A plain text still takes it, and a filter elsewhere does not matter.
  page(siteWith([text('title', 'Reed', { motion: entrance() })]))
  page(
    siteWith([
      text('title', 'Reed', { motion: entrance() }),
      text('other', 'Ledger', {
        style: { base: { filter: { grayscale: 1 } } },
      }),
    ]),
  )
  // A filter of its own without a blur in the motion is fine.
  page(
    siteWith([
      {
        ...filtered,
        motion: {
          trigger: 'enter-view',
          steps: [{ ...rise(), target: 'self' }],
        },
      },
    ]),
  )
})

test('a pulse stays listed where a browser has no view timeline and one timed motion plays alone', () => {
  const card = {
    ...node('card', 'box'),
    style: { base: { pulse: { kind: 'beat' as const, ms: 900 } } },
    motion: { trigger: 'load' as const, steps: [rise()] },
  }
  const hero = {
    ...node('hero', 'column', [card]),
    motion: {
      trigger: 'scroll' as const,
      steps: [{ ...rise(), target: 'children' as const }],
    },
  }
  const { css } = page(siteWith([hero]))
  const without = css.slice(css.indexOf('@supports not (animation-timeline'))
  assert.match(
    without,
    /^@supports not[^{]*\{[^{]*\{animation:var\(--s-pu,none\),/,
  )
})

// ---- equal motions write their keyframes and rules once

const unshared = <T>(run: () => T): T => {
  sharing.on = false
  try {
    return run()
  } finally {
    sharing.on = true
  }
}
const fades = (durationMs = 400): Step => ({
  target: 'self',
  from: { opacity: 0 },
  to: { opacity: 1 },
  durationMs,
})
const line = (id: string, trigger: Motion['trigger'], ...steps: Step[]) =>
  text(id, id, { motion: { trigger, steps } })
const motionOf = (...nodes: Node[]) => {
  const { css } = page(siteWith(nodes))
  return css.slice(
    css.indexOf('@media (prefers-reduced-motion:no-preference){'),
  )
}
const FADE = '{0%{opacity:0}100%{opacity:1}}'

test('two equal motions write one @keyframes and one rule, in either clock', () => {
  assert.equal(
    motionOf(line('a', 'load', fades()), line('b', 'load', fades())),
    `@media (prefers-reduced-motion:no-preference){@keyframes cm-k1-0${FADE}.cm-t1,.cm-t2{animation:cm-k1-0 400ms linear 0ms both}}`,
  )
  assert.equal(
    motionOf(line('a', 'scroll', fades()), line('b', 'scroll', fades())),
    `@media (prefers-reduced-motion:no-preference){@supports (animation-timeline:view()){@keyframes cm-k1-0${FADE}.cm-t1,.cm-t2{animation:cm-k1-0 auto linear 0ms both;animation-timeline:view();animation-range:0% 100%}}}`,
  )
  // a block's own hover is one form too
  assert.match(
    motionOf(line('a', 'hover', fades()), line('b', 'hover', fades())),
    /\.cm-t1:is\(:hover,:focus-visible\),\.cm-t2:is\(:hover,:focus-visible\)\{animation:cm-k1-0 /,
  )
})

test('the atomic box of an inline block that moves is written once too', () => {
  const span = (id: string) => ({
    ...line(id, 'load', rise()),
    props: { level: 'span', runs: [{ text: id }] },
  })
  assert.ok(
    motionOf(span('a'), span('b')).includes(
      ':where(.cm-t1.cm-inline:is(span,a)),:where(.cm-t2.cm-inline:is(span,a)){display:inline-block}',
    ),
  )
})

test('equal frames with another duration or trigger share the frames only', () => {
  const css = motionOf(
    line('a', 'load', fades()),
    line('b', 'load', fades(700)),
    line('c', 'hover', fades()),
  )
  assert.equal(css.split('@keyframes').length - 1, 1)
  assert.match(css, /\.cm-t1\{animation:cm-k1-0 400ms/)
  assert.match(css, /\.cm-t2\{animation:cm-k1-0 700ms/)
  assert.match(css, /\.cm-t3:is\([^)]*\)\{animation:cm-k1-0 400ms/)
})

test('a timed motion never names keyframes that only a browser with view timelines has', () => {
  const css = motionOf(
    line('a', 'scroll', fades()),
    line('b', 'load', fades()),
    line('c', 'scroll', fades(700)),
  )
  assert.equal(css.split('@keyframes').length - 1, 1)
  // the one copy is the timed motion's, outside every @supports
  assert.match(css, /\}@keyframes cm-k2-0\{[^@]*\.cm-t2\{animation:cm-k2-0 /)
  assert.match(css, /\.cm-t1,\.cm-t3\{animation:cm-k2-0 auto/)
})

test('frames that are written differently stay apart: an appearAfter block, and two axes on one element', () => {
  const late = line('late', 'load', fades())
  late.style = { base: { appearAfter: 100 } }
  const css = motionOf(line('a', 'load', fades()), late)
  assert.match(css, /@keyframes cm-k1-0\{0%\{opacity:0\}100%/)
  assert.match(css, /@keyframes cm-k2-0\{0%\{opacity:0;--cm-alpha:0\}100%/)

  const x = { ...fades(), from: { xPx: 9 }, to: { xPx: 0 } }
  const y = { ...fades(), from: { yPx: 9 }, to: { yPx: 0 } }
  const both = {
    ...node('both', 'column', [line('child', 'load', x)]),
    motion: {
      trigger: 'load',
      steps: [{ ...y, target: 'children' }],
    } satisfies Motion,
  }
  const axes = motionOf(line('alone', 'load', x), both)
  assert.match(axes, /@keyframes cm-k\d-0\{0%\{translate:9px 0px\}/)
  assert.match(axes, /@keyframes cm-k\d-0\{0%\{--cm-x:9px\}/)
})

test('one element never carries one keyframes name twice: not for two programs, nor for two steps', () => {
  const owner = {
    ...node('owner', 'column', [line('child', 'hover', fades())]),
    state: [{ name: 'mode', values: 'on-off' as const, initial: 'off' }],
    motion: {
      trigger: { state: 'mode', is: 'on' },
      steps: [{ ...fades(), target: 'children' }],
    } satisfies Motion,
  }
  const css = motionOf(owner, line('other', 'load', fades()))
  // the third motion stands alone on its element, so it may take the first one's name
  assert.deepEqual(css.match(/@keyframes cm-k[\d-]+/g), [
    '@keyframes cm-k1-0',
    '@keyframes cm-k2-0',
  ])
  assert.match(css, /\.cm-t3\{animation:cm-k1-0 /)
  const twice = motionOf(line('a', 'load', fades(), fades()))
  assert.match(twice, /animation:cm-k1-0 [^,]*,cm-k1-1 /)
})

test('a page without equal motions is written as it was, and sharing off writes each alone', () => {
  const doc = siteWith([
    line('a', 'load', fades()),
    line('b', 'scroll', rise()),
    line('c', 'hover', rise(9)),
  ])
  assert.equal(page(doc).html, unshared(() => page(doc)).html)
  const same = siteWith([
    line('a', 'load', fades()),
    line('b', 'load', fades()),
  ])
  const alone = unshared(() => page(same))
  assert.match(alone.css, /\.cm-t2\{animation:cm-k2-0 /)
  // the elements keep their own classes, so only the css differs
  const body = (html: string) => html.slice(html.indexOf('<body'))
  assert.equal(body(page(same).html), body(alone.html))
  assert.ok(page(same).css.length < alone.css.length)
})

test('a subtree for the editor holds no motion, equal or not', () => {
  const pair = [line('a', 'load', fades()), line('b', 'load', fades())]
  const bare = pair.map(n => ({ ...n, motion: undefined }))
  const sub = (kids: Node[]) =>
    compileSubtree(siteWith([node('hero', 'column', kids)]), 'home', 'hero', {
      registry,
    })
  assert.deepEqual(sub(pair), sub(bare))
})

test('a subtree split out of a sheet with shared keyframes keeps them', () => {
  const { css } = page(
    siteWith([line('a', 'load', fades()), line('b', 'load', fades(700))]),
  )
  const kept = split(css, new Set(['cm-t2']), true)
  assert.match(kept, /@keyframes cm-k1-0\{/)
  assert.match(kept, /\.cm-t2\{animation:cm-k1-0 700ms/)
  assert.doesNotMatch(kept, /\.cm-t1/)
})

test('a button that a when entry or its row disables keeps its hover and press motion for the time it is on; one that is off for good has none', () => {
  const written = (trigger: 'hover' | 'press', go: Partial<Node>) => {
    const button: Node = {
      ...node('go', 'button'),
      props: { label: 'Go on' },
      motion: { trigger, steps: [fades()] },
      ...go,
    }
    const box: Node = {
      ...node('box', 'column', [button]),
      state: [{ name: 'step', values: ['one', 'two'], initial: 'one' }],
    }
    return page(siteWith([box])).css
  }
  const when = (is: string, disabled: boolean) => ({
    style: { when: [{ state: 'step', is, props: { disabled } }] },
  })
  const off = { props: { label: 'Go on', disabled: true } }
  for (const [trigger, held] of [
    ['hover', ':is(:hover,:focus-visible)'],
    ['press', ':active'],
  ] as const) {
    for (const go of [
      when('one', true),
      when('two', true),
      { ...off, ...when('two', false) },
    ])
      assert.ok(
        written(trigger, go).includes(`:not(:disabled)${held}`),
        JSON.stringify(go),
      )
    assert.ok(!written(trigger, off).includes(held))
    assert.ok(!written(trigger, {}).includes(':not(:disabled)'))
  }
})

test('a block that appears after a scroll and has a motion of its opacity multiplies the two outside the frames, where every browser reads a variable as it is now', () => {
  for (const trigger of ['load', 'enter-view'] as const) {
    const late = line('late', trigger, fades())
    late.style = { base: { appearAfter: 100 } }
    const css = page(siteWith([late])).css
    assert.doesNotMatch(css, /@keyframes [\w-]+\{[^@]*?opacity:var\(/)
    assert.match(css, /to\{--cm-in:1;visibility:visible\}/)
    assert.match(
      css,
      /opacity:calc\(var\(--cm-in\)\s?\*\s?var\(--cm-alpha\)\)!important;\s?isolation:\s?isolate/,
    )
  }
  const plain = text('late', 'Reed', { style: { base: { appearAfter: 100 } } })
  const css = page(siteWith([plain])).css
  assert.match(css, /to\{opacity:1;visibility:visible\}/)
  assert.ok(!css.includes('--cm-in'))
})
