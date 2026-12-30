import assert from 'node:assert/strict'
import test, { after, before } from 'node:test'
import {
  compilePage,
  TIMELINE_SCRIPT,
  type SiteDocument,
  type Step,
} from '@culmjs/core'
import {
  node,
  text,
  siteWith,
  sampleRegistry,
} from '../../core/__tests__/kit.ts'
import { openBrowser, type Browser } from '../src/measure/browser.ts'

let browser: Browser
before(async () => {
  const r = await openBrowser()
  assert.ok(r.ok, JSON.stringify(r))
  browser = r.browser
})
after(async () => {
  await browser?.close()
})
async function open(doc: SiteDocument, reduced = false, early = '') {
  const r = compilePage(doc, 'home', {
    registry: sampleRegistry(),
    mode: 'measure',
    data: { rows: { projects: [{ title: 'A' }, { title: 'B' }] } },
  })
  assert.ok(r.ok, JSON.stringify(r.problems))
  const p = await browser.newPage()
  await p.answer(async url =>
    url === 'https://site.culm.invalid/'
      ? {
          type: 'text/html',
          body: r.html.replace('<head>', () => '<head>' + early),
        }
      : url === 'https://site.culm.invalid/favicon.ico'
        ? { type: 'image/x-icon', body: '' }
        : undefined,
  )
  await p.setViewport(1280, 900)
  if (reduced) await p.setScheme('light')
  assert.ok((await p.goto('https://site.culm.invalid/', 15000)).ok)
  return p
}
async function read<T = unknown>(
  doc: SiteDocument,
  body: string,
  reduced = false,
  early = '',
) {
  const p = await open(doc, reduced, early)
  try {
    const got =
      await p.evaluate<T>(`(async()=>{const get=id=>document.querySelector('[data-id="'+id+'"]'),
      tick=()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
      ${body}})()`)
    assert.deepEqual(p.errors, [])
    assert.deepEqual(p.blocked, [])
    return got
  } finally {
    await p.close()
  }
}
const x: Step = {
  target: 'self',
  from: { xPx: 0 },
  to: { xPx: 100 },
  durationMs: 100,
}

test('generated WAAPI shares a clock through stagger, holds and discontinuous steps; rotation and independent CSS survive', async () => {
  const kids = ['a', 'b', 'c'].map(id => text(id, id))
  kids[0].motion = {
    trigger: 'load',
    steps: [{ ...x, from: { yPx: 25 }, to: { yPx: 25 } }],
  }
  kids[0].style = { base: { rotate: 15 } }
  const box = node('box', 'column', kids)
  box.motion = {
    trigger: 'load',
    steps: [
      { ...x, target: 'children', staggerMs: 40, ease: 'ease-out' },
      { ...x, target: { id: 'a' }, from: { yPx: 0 }, to: { yPx: 100 } },
      {
        ...x,
        target: { id: 'a' },
        from: { xPx: 200 },
        to: { xPx: 300 },
        delayMs: 50,
      },
    ],
  }
  const body = `
    ${TIMELINE_SCRIPT};
    const els=['a','b','c'].map(get);
    const animations=els.flatMap(el=>el.getAnimations().filter(a=>!(a instanceof CSSAnimation)));
    await Promise.all(animations.map(a=>a.ready));
    const same=new Set(animations.map(a=>a.startTime)).size;
    const css=els[0].getAnimations().find(a=>a instanceof CSSAnimation);css.pause();css.currentTime=50;
    const read=ms=>{for(const a of animations){a.pause();a.currentTime=ms}
      return els.map(el=>getComputedStyle(el).translate.split(' ').map(parseFloat))};
    return [same,animations.length,read(50),read(180),read(230),read(305),read(380),getComputedStyle(els[0]).transform]`
  const result = await read(siteWith([box]), body)
  assert.deepEqual(result, [
    1,
    4,
    [[75, 25], [19], [0]],
    [[100, 25], [100], [100]],
    [[100, 75], [100], [100]],
    [[100, 125], [100], [100]],
    [[250, 125], [100], [100]],
    'matrix(0.965926, 0.258819, -0.258819, 0.965926, 0, 0)',
  ])
})

// Chrome settles the pause of each part when it can, on a slow page not in one frame. `late` puts a part in that state by hand, 300 ms ahead as in a page load that was logged, and `see` says when the motion is seen.
const seen = (doc: SiteDocument, body: string) =>
  read<unknown[]>(
    doc,
    `const parts=()=>document.getAnimations(),
      settled=()=>Promise.all(parts().map(a=>a.ready)),
      late=a=>{a.startTime=document.timeline.currentTime-a.currentTime-300;a.pause()},
      clocks=()=>new Set(parts().filter(a=>a.playState==='running').map(a=>a.startTime)).size,
      at=()=>parts().map(a=>a.currentTime),
      frames=async n=>{for(let i=0;i<n;i++)await new Promise(r=>requestAnimationFrame(r))};
    await document.fonts.ready;await tick();${body}`,
    false,
    `<script>IntersectionObserver=class{constructor(f){window.see=v=>f([{isIntersecting:v}])}observe(){}disconnect(){}}</script>`,
  )
const three = (more: object = {}) => {
  const box = node(
    'box',
    'column',
    ['a', 'b', 'c'].map(id => text(id, id)),
  )
  box.motion = {
    trigger: 'load',
    host: true,
    steps: [{ ...x, target: 'children', staggerMs: 40, durationMs: 9000 }],
    ...more,
  }
  return siteWith([box])
}
test('the parts of a motion run on one clock when they come into view, also when Chrome has not settled the pause of all', async () => {
  assert.deepEqual(
    await seen(
      three(),
      `// all go on from the one that is least far
      const go=a=>{late(a);const least=Math.min(...at());see(true);
        return at().every(t=>Math.abs(t-least)<1)&&least};
      await settled();await frames(9);const first=go(parts()[0]);
      await settled();const one=clocks();
      await frames(9);see(false);await settled();
      await frames(9);const back=go(parts()[1]);await settled();
      return [first!==false,one,back>first,clocks()]`,
    ),
    [true, 1, true, 1],
  )
})
test('a part that has ended stays ended when the others go on after the motion left the view', async () => {
  const step = { ...x, durationMs: 9000, with: 'previous' as const }
  assert.deepEqual(
    await seen(
      three({
        steps: [
          { ...x, target: { id: 'a' } },
          { ...step, target: { id: 'b' } },
          { ...step, target: { id: 'c' } },
        ],
      }),
      `const [a,b]=parts();see(true);await a.finished;see(false);await settled();
      await frames(5);late(b);see(true);await settled();
      return [a.playState,a.currentTime,clocks()]`,
    ),
    ['finished', 100, 1],
  )
})
test('a loop runs each turn on one clock', async () => {
  assert.deepEqual(
    await seen(
      three({
        repeat: 'loop',
        steps: [{ ...x, target: 'children', staggerMs: 40, durationMs: 1500 }],
      }),
      `await settled();late(parts()[2]);see(true);await settled();const one=clocks();
      await Promise.all(parts().map(a=>a.finished));await frames(3);
      return [one,clocks(),parts().every(a=>a.playState==='running')]`,
    ),
    [1, 1, true],
  )
})
test('a split text that is built again out of view goes on with one clock', async () => {
  const reed = text('reed', 'one two three', {
    motion: {
      trigger: 'load',
      steps: [{ ...x, target: 'words', staggerMs: 40, durationMs: 9000 }],
    },
  })
  assert.deepEqual(
    await seen(
      siteWith([reed]),
      `see(true);await settled();await frames(9);see(false);await settled();
      const old=parts()[0];
      document.fonts.dispatchEvent(new Event('loadingdone'));await tick();
      const again=parts();await settled();late(again[1]);const least=Math.min(...at());see(true);
      const back=at().map(t=>Math.abs(t-least)<1);await settled();
      return [again.length,again[0]!==old,back,clocks()]`,
    ),
    [3, true, [true, true, true], 1],
  )
})

test('words that have ended stay ended when the split is built again out of view', async () => {
  const reed = text('reed', 'one two three', {
    motion: {
      trigger: 'load',
      steps: [
        { ...x, target: 'words', staggerMs: 60, durationMs: 300 },
        // it fades: of a block that moves itself the host measures whether it is seen
        {
          target: 'self',
          from: { opacity: 0.5 },
          to: { opacity: 1 },
          durationMs: 9000,
          with: 'previous',
        },
      ],
    },
  })
  const [before, after] = await seen(
    siteWith([reed]),
    `const states=()=>parts().map(a=>a.playState).sort();
    see(true);while(states().filter(s=>s==='finished').length<3)await frames(1);
    see(false);await settled();const before=states();
    document.fonts.dispatchEvent(new Event('loadingdone'));await tick();
    see(true);await settled();await tick();return [before,states()]`,
  )
  assert.deepEqual(before, ['finished', 'finished', 'finished', 'paused'])
  assert.deepEqual(after, ['finished', 'finished', 'finished', 'running'])
})

for (const [name, more] of [
  ['a motion', {}],
  ['a loop', { repeat: 'loop' }],
  // the page's own script may do that when it hears that it is shown
  [
    'a motion whose state is switched on as the tab is shown',
    { trigger: { state: 'mode', is: 'on' } },
  ],
] as const)
  test(`${name}: the time its tab was left for does not count`, async t => {
    const switched = 'trigger' in more
    const doc = three(more)
    if (switched)
      doc.pages[0]!.root.children![0]!.state = [
        { name: 'mode', values: 'on-off', initial: 'off' },
      ]
    const p = await open(doc)
    t.after(() => p.close())
    await p.evaluate(`(async()=>{window.at=()=>document.getAnimations().map(a=>a.currentTime);
      // a page that asks for frames: Chrome then holds the timeline still while the tab is hidden
      (function ask(){requestAnimationFrame(ask)})();
      while(!${switched}&&!at().some(t=>t>200))await new Promise(requestAnimationFrame);
      // the first picture after, once the page's own script has had its turn
      document.addEventListener('visibilitychange',()=>{if(document.hidden)return;
        if(${switched})document.querySelector('[data-id=box]').setAttribute('data-s-mode','on');
        requestAnimationFrame(()=>requestAnimationFrame(()=>window.back=at()))})})()`)
    const other = await browser.newPage()
    t.after(() => other.close())
    const hides = await p.evaluate<boolean>('document.hidden')
    // The headless shell hides no tab. There the page is told so, and its timeline stands still as in one that is hidden.
    if (!hides) {
      t.diagnostic('this browser hides no tab')
      await p.evaluate(
        `window.still=document.timeline.currentTime;Object.defineProperty(document,'hidden',{configurable:true,value:true});document.dispatchEvent(new Event('visibilitychange'))`,
      )
    }
    await new Promise(r => setTimeout(r, 1500))
    const left = await p.evaluate<number[]>('at()')
    if (hides) await other.close()
    else
      await p.evaluate(`Object.defineProperty(document.timeline,'currentTime',{configurable:true,value:still});
        requestAnimationFrame(()=>delete document.timeline.currentTime);
        delete document.hidden;document.dispatchEvent(new Event('visibilitychange'))`)
    const back = await p.evaluate<number[]>(
      `(async()=>{while(!window.back)await new Promise(requestAnimationFrame);return back})()`,
    )
    assert.equal(back.length, 3)
    const jump = Math.max(...back.map((t, i) => Math.abs(t - (left[i] ?? 0))))
    assert.ok(jump < 500, `${left} to ${back}`)
    assert.deepEqual(
      await p.evaluate(
        `(async()=>{const a=document.getAnimations();await Promise.all(a.map(a=>a.ready));return [new Set(a.map(a=>a.startTime)).size,a[0].playState]})()`,
      ),
      [1, 'running'],
    )
  })

test('native intersection starts the actual entrance once; reduced motion stays readable', async () => {
  const space = node('space', 'box')
  space.style = { base: { height: { n: 1800, unit: 'px' } } }
  const hero = text('hero', 'Reed', {
    motion: { trigger: 'enter-view', steps: [x] },
  })
  const doc = siteWith([space, hero])
  const got = await read(
    doc,
    `
    const el=get('hero');await tick();const before=el.getAnimations().length;
    el.scrollIntoView();await tick();
    const a=el.getAnimations()[0];await a.finished;
    const end=getComputedStyle(el).translate;
    scrollTo(0,0);await tick();el.scrollIntoView();await tick();
    return [before,end,el.getAnimations()[0]===a,a.playState]`,
  )
  assert.deepEqual(got, [0, '100px', true, 'finished'])
  assert.deepEqual(
    await read(
      doc,
      `const el=get('hero');el.scrollIntoView();await tick();return [el.getAnimations().length,getComputedStyle(el).translate]`,
      true,
    ),
    [0, 'none'],
  )
})

test('repeat copies activate only their own target and deactivate back to author layout', async () => {
  const root = node('panel', 'box', [
    text('title', 'Title', {
      props: { level: 'span', runs: [{ text: 'Title' }] },
    }),
  ])
  root.state = [{ name: 'mode', values: 'on-off', initial: 'off' }]
  root.motion = {
    trigger: { state: 'mode', is: 'on' },
    steps: [
      { ...x, target: { id: 'title' } },
      { ...x, target: 'self' },
    ],
  }
  const doc = siteWith(
    [
      {
        ...node('list', 'list', [
          { ...node('item', 'instance'), component: 'card' },
        ]),
        repeat: { source: 'projects' },
      },
    ],
    {
      components: [{ id: 'card', name: 'Card', root, props: [], variants: [] }],
    },
  )
  assert.deepEqual(
    await read(
      doc,
      `
    const o=get('item~1'),one=get('item.title~0'),two=get('item.title~1');
    const left=two.getBoundingClientRect().left;
    o.dataset.sMode='on';await tick();
    for(const a of o.getAnimations({subtree:true})){a.pause();a.currentTime=50}
    const active=[one.getAnimations().length,two.getBoundingClientRect().left-left,getComputedStyle(two).display];
    o.dataset.sMode='off';await tick();return [...active,two.getAnimations().length,getComputedStyle(two).display]`,
    ),
    [0, 50, 'inline-block', 0, 'inline'],
  )
})

test('releasing a settled activation reveals the earlier completed WAAPI track', async () => {
  const fade = (value: number): Step => ({
    ...x,
    from: { opacity: 1 },
    to: { opacity: value },
    durationMs: 20,
  })
  const child = text('label', 'Label', {
    motion: { trigger: 'enter-view', steps: [fade(0.5)] },
  })
  const box = node('box', 'box', [child])
  box.state = [{ name: 'mode', initial: 'off', values: 'on-off' }]
  box.motion = {
    trigger: { state: 'mode', is: 'on' },
    steps: [{ ...fade(0.75), target: 'children' }, x],
  }
  const got = await read(
    siteWith([box]),
    `
    const b=get('box'),el=get('label'),sample=()=>+getComputedStyle(el).opacity;
    const settled=async()=>{await tick();await Promise.all(el.getAnimations().map(a=>a.finished));await tick()}
    await settled();const first=sample();b.dataset.sMode='on';await settled();const second=sample();
    b.dataset.sMode='off';await tick();return [first,second,sample()]`,
  )
  assert.deepEqual(got, [0.5, 0.75, 0.5])
})

test('timeline opacity composes with the authored root-scroll reveal', async () => {
  const hero = text('hero', 'Reed', {
    style: { base: { appearAfter: 100 } },
    motion: {
      trigger: 'enter-view',
      steps: [
        {
          ...x,
          from: { opacity: 0.5 },
          to: { opacity: 0.5 },
        },
      ],
    },
  })
  const got = await read(
    siteWith([hero, node('space', 'box')]),
    `
    const el=get('hero');get('space').style.height='3000px';await tick();
    const native=CSS.supports('animation-timeline:scroll()'), out=[];
    for(const y of [0,954,1100,0]){scrollTo(0,y);await tick();out.push(+getComputedStyle(el).opacity)}
    return [native,out]`,
  )
  const [native, values] = got as [boolean, number[]]
  assert.deepEqual(values, native ? [0, 0.25, 0.5, 0] : [0.5, 0.5, 0.5, 0.5])
})

test('a block that has appeared in full stays a layer of its own: what it holds does not rise over a later block', async () => {
  const child = node('child', 'box')
  child.style = {
    base: { height: { n: 120, unit: 'px' }, z: 5, position: 'relative' },
  }
  const hero = node('hero', 'box', [child])
  hero.style = {
    base: { appearAfter: 10, height: { n: 80, unit: 'px' } },
  }
  hero.motion = {
    trigger: 'enter-view',
    steps: [{ ...x, from: { opacity: 0 }, to: { opacity: 1 }, durationMs: 1 }],
  }
  const next = node('next', 'box')
  next.style = {
    base: { height: { n: 100, unit: 'px' }, z: 1, position: 'relative' },
  }
  const got = await read(
    siteWith([node('room', 'box'), hero, next, node('space', 'box')]),
    `
    get('room').style.height='400px';get('space').style.height='3000px';
    scrollTo(0,300);for(let i=0;i<20;i++)await tick();
    const b=get('next').getBoundingClientRect();
    return [getComputedStyle(get('hero')).opacity,document.elementFromPoint(b.left+9,b.top+9).dataset.id]`,
  )
  assert.deepEqual(got, ['1', 'next'])
})

test('the delivered fallback never suppresses an unrelated keyboard or pointer activation', async () => {
  const fallback = {
    trigger: 'scroll',
    scrollFallback: 'timeline',
    effect: 'rise',
  } as const
  const wrap = node('wrap', 'box', [
    text('nested', 'Inside', { motion: fallback }),
  ])
  wrap.style = { base: { overflow: 'scroll-y' } }
  const input = (id: string, trigger: 'hover' | 'press') => {
    const target = text(`${id}label`, id)
    return {
      ...node(id, 'box', [target]),
      motion: { trigger, steps: [{ ...x, target: { id: target.id } }, x] },
    }
  }
  const got = await read(
    siteWith([
      text('native', 'Viewport', { motion: fallback }),
      wrap,
      input('key', 'hover'),
      input('click', 'press'),
    ]),
    `
    const native=CSS.supports('animation-timeline:view()'), out=get('native'), inside=get('nested');
    const view=el=>el.getAnimations().some(a=>a.timeline instanceof ViewTimeline);
    const key=get('key'),click=get('click'),keyTrack=()=>get('keylabel').getAnimations().length,
      pressTrack=()=>get('clicklabel').getAnimations().length;
    key.focus();const focus=keyTrack()===Number(key.matches(':hover,:focus-visible'));
    key.blur();const blur=keyTrack();
    click.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter'}));const keyboard=pressTrack();
    click.dispatchEvent(new KeyboardEvent('keyup',{key:'Enter'}));
    click.dispatchEvent(new PointerEvent('pointerdown',{button:0,bubbles:true}));const down=pressTrack();
    window.dispatchEvent(new PointerEvent('pointerup'));
    return [native ? view(out)&&!view(inside)&&out.getAnimations().every(a=>a instanceof CSSAnimation):true,
      [...document.scripts].some(s=>s.text.includes('data-culm-motion')),focus,blur,keyboard,down,pressTrack()]`,
  )
  assert.deepEqual(got, [true, true, true, 0, 1, 1, 0])
})

const pressPair = () =>
  siteWith(
    ['a', 'b'].map(id =>
      text(id, id, {
        motion: { trigger: 'press', steps: [{ ...x, staggerMs: 10 }] },
      }),
    ),
  )

test('an unrelated keyup or a repeated keydown cannot release or restart the held press', async () => {
  const got = await read(
    pressPair(),
    `
    const a=get('a'),b=get('b'),key=(el,type,key,repeat=false)=>el.dispatchEvent(new KeyboardEvent(type,{key,repeat,bubbles:true}));
    key(a,'keydown',' ');const first=a.getAnimations()[0],same=()=>!!first && a.getAnimations()[0]===first;
    key(a,'keydown',' ',true);const repeated=same();
    key(a,'keydown','Shift');key(a,'keyup','Shift');const unrelated=same();
    key(a,'keydown','Enter');key(a,'keyup',' ');const secondKey=same();
    key(a,'keyup','Enter');const released=a.getAnimations().length;
    key(b,'keydown','Enter',true);const strayRepeat=b.getAnimations().length;
    key(b,'keydown','Enter');b.dispatchEvent(new FocusEvent('blur'));
    return [repeated,unrelated,secondKey,released,strayRepeat,b.getAnimations().length]`,
  )
  assert.deepEqual(got, [true, true, true, 0, 0, 0])
})

test('distinct pointer contacts and a simultaneous key hold only the owners they pressed', async () => {
  const got = await read(
    pressPair(),
    `
    const a=get('a'),b=get('b'),touch=(el,type,pointerId)=>el.dispatchEvent(new PointerEvent(type,{pointerType:'touch',pointerId,button:0,bubbles:true}));
    const key=(type)=>b.dispatchEvent(new KeyboardEvent(type,{key:'Enter',bubbles:true}));
    const count=()=>[a,b].map(el=>el.getAnimations().length);
    touch(a,'pointerdown',11);touch(b,'pointerdown',22);const both=count();
    touch(window,'pointerup',11);const lifted=count();
    touch(b,'pointerdown',33);touch(window,'pointercancel',22);const remaining=count();
    key('keydown');touch(window,'pointerup',33);const keyed=count();
    key('keyup');const released=count();
    touch(a,'pointerdown',44);key('keydown');window.dispatchEvent(new Event('blur'));
    const blurred=count();touch(b,'pointerdown',55);touch(window,'pointerup',55);
    return [both,lifted,remaining,keyed,released,blurred,count()]`,
  )
  assert.deepEqual(got, [
    [1, 1],
    [0, 1],
    [0, 1],
    [0, 1],
    [0, 0],
    [0, 0],
    [0, 0],
  ])
})

test('a press on a focusable child survives a focus move within the same owner', async () => {
  const owner = node(
    'owner',
    'box',
    ['first', 'second'].map(id => ({
      ...node(id, 'button'),
      props: { label: id, link: { url: '#' } },
    })),
  )
  owner.motion = { trigger: 'press', steps: [{ ...x, staggerMs: 1 }] }
  const got = await read(
    siteWith([owner]),
    `
    const owner=get('owner'),one=get('first'),two=get('second');
    two.dispatchEvent(new PointerEvent('pointerdown',{pointerId:5,button:0,bubbles:true}));
    const a=owner.getAnimations()[0];
    one.dispatchEvent(new FocusEvent('blur',{relatedTarget:two}));
    const kept=!!a && owner.getAnimations()[0]===a;
    window.dispatchEvent(new PointerEvent('pointerup',{pointerId:5}));
    return [kept,owner.getAnimations().length]`,
  )
  assert.deepEqual(got, [true, 0])
})
