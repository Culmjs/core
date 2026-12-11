import assert from 'node:assert/strict'
import test, { after, before } from 'node:test'
import { compilePage, type Node } from '../src/index.ts'
import { PLAYBACK_TIMELINE_SCRIPT } from '../src/scripts/scriptsMin.ts'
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
/** A second browser whose pages note each heading an animation is made on, from before any page script runs (the page policy runs no script of the test's own). Opened for one test and closed after it. */
async function recording(run: (b: Browser) => Promise<void>) {
  const r = await openBrowser({
    initScript:
      "{const a=Element.prototype.animate;window.__made=[];Element.prototype.animate=function(...x){const h=this.closest('h2');window.__made.push(h?[...document.querySelectorAll('h2')].indexOf(h):-1);return a.apply(this,x)}}",
  })
  assert.ok(r.ok, JSON.stringify(r))
  try {
    await run(r.browser)
  } finally {
    await r.browser.close()
  }
}
/** How many animations each heading has been given so far, by its place among the page's headings. */
const made = `JSON.stringify([...document.querySelectorAll('h2')].map((_,i)=>window.__made.filter(n=>n===i).length))`

const url = 'https://site.culm.invalid/'
// The page's policy runs no script of the test's own, so the wait is evaluated.
const wait = (ms: number) => `new Promise(r=>setTimeout(r,${ms}))`
async function open(
  nodes: Node[],
  run: (p: Page) => Promise<void>,
  reduced = false,
  edit: (html: string) => string = h => h,
  using = browser,
) {
  const r = compilePage(siteWith(nodes), 'home', {
    registry: sampleRegistry(),
    mode: 'live',
  })
  assert.ok(r.ok, JSON.stringify(r.problems))
  const html = edit(
    r.html.replace(
      '</head>',
      () =>
        `<style>html,body{margin:0}h2{font:48px/1.4 Arial;margin:0}</style></head>`,
    ),
  )
  const files = new Map((r.assets ?? []).map(a => [url + a.path, a.content]))
  const p = await using.newPage()
  try {
    await p.answer(async u =>
      u === url
        ? { type: 'text/html', body: html }
        : files.has(u)
          ? { type: 'text/javascript', body: files.get(u)! }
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

// A hover test's heading sits away from the viewport origin: Chrome may send a fresh tab's mouse move to (0,0), which would hover it before the test moves anything (the convention in pointer.spec.ts).
const awayFromOrigin = (h: string) =>
  h.replace('</head>', () => `<style>h2{margin:150px 0 0 100px}</style></head>`)

// A 200 px bar sliding one width to the right over 2 s, linear: 2.5 s and 5 s
// fall at different points of the cycle, and neither is its end.
const slider = (): Node => ({
  ...node('track', 'column', [
    {
      ...node('bar', 'box'),
      style: {
        base: {
          width: { n: 200, unit: 'px' },
          height: { n: 40, unit: 'px' },
          bg: 'ink',
        },
      },
      motion: {
        trigger: 'enter-view',
        repeat: 'loop',
        steps: [
          {
            target: 'self',
            from: { xPercent: 0 },
            to: { xPercent: 100 },
            durationMs: 2000,
            ease: 'linear',
          },
        ],
      },
    },
  ]),
})
const left = `(()=>{const b=document.querySelector('[data-culm-motion]');return b.getBoundingClientRect().left-b.parentElement.getBoundingClientRect().left})()`

test('a looping motion is somewhere else in its cycle after 2.5 s and 5 s', async () => {
  await open([slider()], async p => {
    await p.evaluate(wait(2500))
    const a = await p.evaluate<number>(left)
    await p.evaluate(wait(2500))
    const b = await p.evaluate<number>(left)
    assert.ok(Math.abs(a - b) > 20, `${a} vs ${b}`)
    // A motion that played once would rest at its end, 200 px to the right.
    for (const x of [a, b]) assert.ok(x < 190, `${x}`)
    assert.ok(
      await p.evaluate<boolean>(
        `document.getAnimations().some(a=>a.playState==='running')`,
      ),
    )
  })
})

test('a stationary loop runs on the playback host too', async () => {
  // An opacity loop on a child moves nothing, so the page ships the playback profile.
  const fader: Node = {
    ...node('track', 'column', [text('word', 'Reed')]),
    motion: {
      trigger: 'enter-view',
      repeat: 'loop',
      steps: [
        {
          target: { id: 'word' },
          from: { opacity: 0 },
          to: { opacity: 1 },
          durationMs: 2000,
          ease: 'linear',
        },
      ],
    },
  }
  const r = compilePage(siteWith([fader]), 'home', {
    registry: sampleRegistry(),
    mode: 'live',
  })
  assert.ok(r.ok)
  assert.equal(r.scripts.at(-1)?.code, PLAYBACK_TIMELINE_SCRIPT)
  await open([fader], async p => {
    const alpha = `+getComputedStyle(document.querySelector('[data-culm-motion] p')).opacity`
    await p.evaluate(wait(2500))
    const a = await p.evaluate<number>(alpha)
    await p.evaluate(wait(2500))
    const b = await p.evaluate<number>(alpha)
    assert.ok(Math.abs(a - b) > 0.1, `${a} vs ${b}`)
    for (const x of [a, b]) assert.ok(x < 0.95, `${x}`)
  })
})

test('under reduced motion a loop holds still', async () => {
  await open(
    [slider()],
    async p => {
      const a = await p.evaluate<number>(left)
      await p.evaluate(wait(2500))
      const b = await p.evaluate<number>(left)
      assert.equal(a, 0)
      assert.equal(b, 0)
      assert.equal(
        await p.evaluate<number>(`document.getAnimations().length`),
        0,
      )
    },
    true,
  )
})

test('a per-unit hover lifts only the letter under the pointer', async () => {
  const title = text('title', '', {
    props: { level: 'h2', runs: [{ text: 'Reed' }] },
    motion: {
      trigger: 'enter-view',
      steps: [
        {
          target: 'letters',
          from: { opacity: 0, yPx: 12 },
          to: { opacity: 1, yPx: 0 },
          durationMs: 100,
          staggerMs: 30,
          ease: 'ease-out',
        },
      ],
    },
    style: { base: { unitHover: { yPx: -8, color: 'accent' } } },
  })
  await open(
    [title],
    async p => {
      const tops = `[...document.querySelectorAll('h2 .cm-frag:not(:has(.cm-frag))')].map(e=>{const r=e.getBoundingClientRect();return [r.left+r.width/2,r.top+r.height/2,r.top]})`
      await p.evaluate(wait(800))
      const before = await p.evaluate<[number, number, number][]>(tops)
      assert.equal(before.length, 4)
      await p.pointer(before[2][0], before[2][1])
      await p.evaluate(wait(600))
      const lifted = await p.evaluate<[number, number, number][]>(tops)
      lifted.forEach(([, , top], i) =>
        assert.ok(
          Math.abs(top - before[i][2] - (i === 2 ? -8 : 0)) < 0.5,
          `letter ${i}: ${before[i][2]} to ${top}`,
        ),
      )
      const colours = await p.evaluate<string[]>(
        `[...document.querySelectorAll('h2 .cm-frag:not(:has(.cm-frag))')].map(e=>getComputedStyle(e).color)`,
      )
      assert.notEqual(colours[2], colours[0])
      assert.equal(colours[1], colours[0])
      // The pointer leaves: the letter settles back.
      await p.pointer(790, 590)
      await p.evaluate(wait(600))
      const back = await p.evaluate<[number, number, number][]>(tops)
      back.forEach(([, , top], i) =>
        assert.ok(Math.abs(top - before[i][2]) < 0.5),
      )
    },
    false,
    awayFromOrigin,
  )
})

test('a per-unit hover without a split takes its colour and does not lift', async () => {
  const title = text('title', '', {
    props: { level: 'h2', runs: [{ text: 'Reed' }] },
    motion: {
      trigger: 'enter-view',
      steps: [
        {
          target: 'letters',
          from: { opacity: 0, yPx: 12 },
          to: { opacity: 1, yPx: 0 },
          durationMs: 100,
          staggerMs: 30,
          ease: 'ease-out',
        },
      ],
    },
    style: { base: { unitHover: { yPx: -8, color: 'accent' } } },
  })
  await open(
    [title],
    async p => {
      // The heading's colour, its box, its fragments and the hover colour, read through a probe child.
      const read = `(()=>{const e=document.querySelector('h2'),r=e.getBoundingClientRect(),t=e.appendChild(document.createElement('i'));t.style.color='var(--s-uh-c)';const h=getComputedStyle(t).color;t.remove();return [getComputedStyle(e).color,r.top,e.querySelectorAll('.cm-frag').length,r.left,h]})()`
      await p.evaluate(wait(300))
      const [colour, top, frags, left, hover] =
        await p.evaluate<[string, number, number, number, string]>(read)
      assert.equal(frags, 0)
      // A stray hover before the pointer moves would hide a missing rule.
      assert.notEqual(colour, hover)
      await p.pointer(left + 20, top + 20)
      await p.evaluate(wait(400))
      const [after, topAfter] =
        await p.evaluate<[string, number, number, number, string]>(read)
      assert.equal(after, hover)
      assert.equal(topAfter, top)
    },
    true,
    awayFromOrigin,
  )
})

const split = (
  words: string,
  target: 'words' | 'letters' | 'lines',
  more: {
    mask?: boolean
    style?: object
    trigger?: 'load' | 'enter-view'
    loop?: boolean
  } = {},
) =>
  text('title', '', {
    props: { level: 'h2', runs: [{ text: words }] },
    motion: {
      trigger: more.trigger ?? 'enter-view',
      ...(more.loop ? { repeat: 'loop' } : {}),
      steps: [
        {
          target,
          from: { opacity: 0, yPx: 12 },
          to: { opacity: 1, yPx: 0 },
          durationMs: 100,
          staggerMs: 10,
          ease: 'ease-out',
          ...(more.mask ? { mask: true } : {}),
        },
      ],
    },
    style: { base: { ...more.style } },
  })

// Every leaf stands within 0.5 px of the same characters in a hidden, unsplit clone;
// the result also counts the leaves, the line tops of both, and the worst glyph clip.
const placed = (original: string) => `(()=>{
  const h=document.querySelector('h2'),box=h.getBoundingClientRect(),
    leaves=[...h.querySelectorAll('.cm-frag:not(:has(.cm-frag))')],
    c=h.cloneNode(false),
    ref=document.createElement('div')
  ;[...c.attributes].forEach(a=>a.name.startsWith('data-cm')&&c.removeAttribute(a.name))
  c.textContent=${JSON.stringify(original)}
  ref.style.cssText='position:absolute;visibility:hidden;left:'+box.left+'px;top:'+box.top+'px;width:'+box.width+'px'
  ref.append(c)
  document.body.append(ref)
  const t=c.firstChild,r=document.createRange(),q=document.createRange()
  let at=0,drift=0,clip=0,clippers=0
  const lines=new Set()
  for(const leaf of leaves){
    const s=leaf.textContent.trim(),i=t.data.indexOf(s,at)
    if(i<0||!s){drift=1e9;continue}
    at=i+s.length
    r.setStart(t,i);r.setEnd(t,i+s.length);q.selectNodeContents(leaf)
    const a=r.getClientRects()[0],b=q.getClientRects()[0]
    drift=Math.max(drift,Math.abs(a.left-b.left),Math.abs(a.top-b.top))
    lines.add(Math.round(b.top))
    for(let p=leaf.parentElement;p&&p!==h;p=p.parentElement){
      if(getComputedStyle(p).overflow==='hidden'){clippers++;const o=p.getBoundingClientRect()
        clip=Math.max(clip,o.left-b.left,b.right-o.right,o.top-b.top,b.bottom-o.bottom)}}
  }
  const cloneTops=new Set()
  for(let i=0;i<t.data.length;i++){if(!t.data[i].trim())continue;r.setStart(t,i);r.setEnd(t,i+1);cloneTops.add(Math.round(r.getClientRects()[0].top))}
  ref.remove()
  return {count:leaves.length,drift,clip,clippers,lines:lines.size,cloneLines:cloneTops.size}
})()`
type Placed = {
  count: number
  drift: number
  clip: number
  clippers: number
  lines: number
  cloneLines: number
}
const ARCH = 'Architecture After Permanence'

for (const [name, target, count, mask] of [
  ['words', 'words', 3, false],
  ['letters', 'letters', 27, false],
  ['masked letters', 'letters', 27, true],
] as const)
  test(`a ${name} split keeps every leaf where the text stood`, async () => {
    await open([split(ARCH, target, { mask })], async p => {
      await p.evaluate(wait(1200))
      const r = await p.evaluate<Placed>(placed(ARCH))
      assert.ok(r.count >= count, `${r.count} leaves`)
      assert.ok(r.drift <= 0.5, `drift ${r.drift}`)
      if (mask) {
        assert.ok(r.clippers > 0, 'no clipping parent found')
        assert.ok(r.clip <= 0.5, `clip ${r.clip}`)
      }
    })
  })

const LONG =
  'Architecture After Permanence, Toward a Year of Wavy AVA Type and Typography'
const centred = {
  width: { n: 700, unit: 'px' },
  textAlign: 'center',
  balance: true,
}

// No comma: a comma becomes a unit of its own that `balance` can break away from its word.
const KERNED =
  'Architecture After Permanence Toward a Year of Wavy AVA Type and Typography'

test('a centred, balanced heading splits into letters on the lines it had', async () => {
  await open([split(KERNED, 'letters', { style: centred })], async p => {
    await p.evaluate(wait(1500))
    const r = await p.evaluate<Placed>(placed(KERNED))
    assert.ok(r.count >= 60, `${r.count} leaves`)
    assert.ok(r.drift <= 0.5, `drift ${r.drift}`)
    assert.equal(r.lines, r.cloneLines)
  })
})

// Known limit: under `balance` a punctuation unit can take a break away from its word (it depends
// on the width). The mend never recovers it, so the split is refused and the text stays static.
test('a balanced, centred letter split that would part a comma from its word is refused and stays static', async () => {
  // a heading of the same motion that splits, first, shows that the trigger ran
  const control = {
    ...split(KERNED, 'letters', { style: centred }),
    id: 'control',
    name: 'control',
  }
  await recording(rec =>
    open(
      [control, split(LONG, 'letters', { style: centred })],
      async p => {
        await p.evaluate(wait(600))
        await p.evaluate(`document.querySelectorAll('h2')[1].scrollIntoView()`)
        await p.evaluate(wait(900))
        const [split1, refused] = JSON.parse(await p.evaluate<string>(made))
        assert.ok(split1 >= 60, `${split1} animations on the control`)
        assert.equal(refused, 0)
        const h = `document.querySelectorAll('h2')[1]`
        assert.equal(await p.evaluate<number>(`${h}.childElementCount`), 0)
        assert.equal(await p.evaluate<string>(`${h}.textContent`), LONG)
      },
      false,
      undefined,
      rec,
    ),
  )
})

// Without a width, `balance` refuses the split at 800 px and takes it at 600 px.
for (const loop of [false, true])
  test(`a ${loop ? 'looping ' : ''}split refused at one width and taken at another animates every leaf`, async () => {
    await open(
      [split(LONG, 'letters', { style: { balance: true }, loop })],
      async p => {
        const leaves = `[...document.querySelectorAll('h2 .cm-frag:not(:has(.cm-frag))')]`
        await p.evaluate(wait(600))
        assert.equal(
          await p.evaluate<number>(`${leaves}.length`),
          0,
          'not refused',
        )
        await p.setViewport(600, 600)
        await p.evaluate(wait(150))
        const n = await p.evaluate<number>(`${leaves}.length`)
        assert.ok(n >= 60, `${n} leaves`)
        const animated = await p.evaluate<number>(
          `${leaves}.filter(l=>l.getAnimations().length).length`,
        )
        assert.equal(animated, n, `${animated} of ${n} leaves animate`)
      },
    )
  })

// As built the Hebrew drift is 0.016 px; with the rtl branch forced off, words and lines drift
// 0.625 px, so 0.1 px tells the two apart. A Hebrew letters split is not asserted: whether it is
// made or refused depends on the installed Hebrew font.
const HE =
  'שלום עולם זה טקסט ארוך בעברית עם הרבה מילים שלום עולם זה טקסט ארוך בעברית עם הרבה מילים'
for (const [target, count] of [
  ['words', 10],
  ['lines', 2],
] as const)
  test(`a right-to-left ${target} split keeps every unit in place`, async () => {
    await open(
      [split(HE, target)],
      async p => {
        await p.evaluate(wait(1200))
        const r = await p.evaluate<Placed>(placed(HE))
        assert.ok(r.count >= count, `${r.count} leaves`)
        assert.ok(r.drift <= 0.1, `drift ${r.drift}`)
      },
      false,
      h => h.replace('<h2', '<h2 dir="rtl"'),
    )
  })

for (const mask of [false, true])
  test(`a lines split ${mask ? 'with' : 'without'} a mask keeps the lines and clips no glyph`, async () => {
    await open([split(LONG, 'lines', { mask, style: centred })], async p => {
      await p.evaluate(wait(1500))
      const r = await p.evaluate<Placed>(placed(LONG))
      assert.ok(r.count >= 1, `${r.count} leaves`)
      assert.ok(r.drift <= 0.5, `drift ${r.drift}`)
      assert.equal(r.lines, r.cloneLines)
      if (mask) assert.ok(r.clippers > 0, 'no clipping parent found')
      assert.ok(r.clip <= 0.5, `clip ${r.clip}`)
    })
  })

// As in 0.0.1-beta.3, a text whose split is refused plays no motion and stands still, in place and fully shown, whatever the trigger and wherever its first frame would put it.
for (const [why, words, extra] of [
  ['Arabic letters', 'مرحبا بالعالم', {}],
  ['more than 2,000 elements', 'a'.repeat(2001), {}],
  ['Mongolian letters', 'ᠮᠣᠩᠭᠣᠯ ᠪᠢᠴᠢᠭ', {}],
] as [string, string, Record<string, unknown>][])
  for (const trigger of ['load', 'enter-view'] as const)
    test(`a refused split (${why}, ${trigger}) plays nothing and stays static`, async () => {
      const title = text('title', '', {
        props: { level: 'h2', runs: [{ text: words }], ...extra },
        motion: {
          trigger,
          steps: [
            {
              target: 'letters',
              from: { opacity: 0, xPx: 2000 },
              to: { opacity: 1, xPx: 0 },
              durationMs: 600,
              ease: 'linear',
            },
          ],
        },
      } as Partial<Node>)
      await open([title], async p => {
        for (const ms of [50, 900]) {
          await p.evaluate(wait(ms))
          const r = JSON.parse(
            await p.evaluate<string>(
              `(()=>{const h=document.querySelector('h2'),c=getComputedStyle(h);return JSON.stringify([h.getAnimations({subtree:true}).length,+c.opacity,c.translate,h.childElementCount,h.textContent])})()`,
            ),
          )
          assert.deepEqual(r, [0, 1, 'none', 0, words], `${why} ${ms} ms`)
        }
      })
    })

test('a refused split on a scroll trigger plays nothing and stays static as it is scrolled through', async () => {
  const far: Node = {
    ...node('spacer', 'box'),
    style: { base: { height: { n: 100, unit: 'vh' } } },
  }
  const title = text('title', '', {
    props: { level: 'h2', runs: [{ text: 'مرحبا بالعالم' }] },
    motion: {
      trigger: 'scroll',
      steps: [
        {
          target: 'letters',
          from: { opacity: 0, yPx: 40 },
          to: { opacity: 1, yPx: 0 },
          durationMs: 600,
          ease: 'linear',
        },
      ],
    },
  } as Partial<Node>)
  await recording(rec =>
    open(
      [far, title, { ...far, id: 'spacer2', name: 'spacer2' }],
      async p => {
        for (const y of [0, 400, 500, 600, 700]) {
          await p.evaluate(`scrollTo(0,${y})`)
          await p.evaluate(wait(200))
          const r = JSON.parse(
            await p.evaluate<string>(
              `(()=>{const h=document.querySelector('h2'),c=getComputedStyle(h);return JSON.stringify([h.getAnimations({subtree:true}).length,+c.opacity,c.translate,h.childElementCount,h.textContent,window.__made.length])})()`,
            ),
          )
          assert.deepEqual(r, [0, 1, 'none', 0, 'مرحبا بالعالم', 0], `at ${y}`)
        }
      },
      false,
      undefined,
      rec,
    ),
  )
})

test('a loop that remounts pauses again while it is off-screen', async () => {
  const far: Node = {
    ...node('spacer', 'box'),
    style: { base: { height: { n: 100, unit: 'vh' } } },
  }
  const far2 = { ...far, id: 'spacer2', name: 'spacer2' }
  await open([slider(), far, far2], async p => {
    await p.evaluate(wait(500))
    await p.evaluate(`scrollTo(0,1200)`)
    await p.evaluate(wait(300))
    await p.setReducedMotion(true)
    await p.setReducedMotion(false)
    await p.evaluate(wait(500))
    const states = `document.getAnimations().map(a=>a.playState)`
    const off = await p.evaluate<string[]>(states)
    // Off-screen the loop holds no running animation (it may hold none at all)...
    assert.ok(!off.includes('running'), `${off}`)
    // ...and a loop that was only dead would pass that: back in view it runs.
    await p.evaluate(`scrollTo(0,0)`)
    await p.evaluate(wait(500))
    assert.ok((await p.evaluate<string[]>(states)).includes('running'))
  })
})

test('a per-unit hover lifts the third word of a words split', async () => {
  const title = split(ARCH, 'words', {
    style: { unitHover: { yPx: -8 } },
  })
  await open(
    [title],
    async p => {
      const tops = `[...document.querySelectorAll('h2 .cm-frag:not(:has(.cm-frag))')].map(e=>{const r=e.getBoundingClientRect();return [r.left+r.width/2,r.top+r.height/2,r.top]})`
      await p.evaluate(wait(1000))
      const before = await p.evaluate<[number, number, number][]>(tops)
      assert.equal(before.length, 3)
      await p.pointer(before[2][0], before[2][1])
      await p.evaluate(wait(600))
      const lifted = await p.evaluate<[number, number, number][]>(tops)
      lifted.forEach(([, , top], i) =>
        assert.ok(Math.abs(top - before[i][2] - (i === 2 ? -8 : 0)) < 0.5),
      )
    },
    false,
    awayFromOrigin,
  )
})

test('a pulse keeps playing beside appearAfter and beside a CSS entrance, and neither replaces the other', async () => {
  const pulse = { kind: 'beat', ms: 900 } as const
  const box = (id: string, more: object): Node => ({
    ...node(id, 'box'),
    style: {
      base: {
        height: { n: 40, unit: 'px' },
        pulse,
        ...more,
      },
    } as Node['style'],
  })
  const entrance = {
    trigger: 'load',
    steps: [
      {
        target: 'self',
        from: { opacity: 0 },
        to: { opacity: 1 },
        durationMs: 400,
      },
    ],
  } as Node['motion']
  await open(
    [
      box('appears', { appearAfter: 100 }),
      { ...box('enters', {}), motion: entrance },
      { ...box('both', { appearAfter: 100 }), motion: entrance },
    ],
    async p => {
      const names = await p.evaluate<string[]>(
        `[...document.querySelector('main > div').children].map(e=>getComputedStyle(e).animationName)`,
      )
      assert.equal(names.length, 3)
      assert.match(names[0]!, /s-beat.*s-appear/)
      assert.match(names[1]!, /s-beat.*cm-k/)
      assert.match(names[2]!, /s-beat.*cm-k.*appear/)
    },
  )
})
