import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import test from 'node:test'
import {
  buildIdentity,
  compilePage,
  compileSite,
} from '../../src/compile/index.ts'
import {
  frameDoc,
  frameLook,
  frameScript,
} from '../../src/compile/frameIsland.ts'
import { BUDGETS, byteLength } from '../../src/compile/budgets.ts'
import { FRAME_SCRIPT, ISLANDS_PATH } from '../../src/scripts/scriptsMin.ts'
import type { IslandDef, Look, SiteDocument } from '../../src/index.ts'
import { LOOK, siteWith, text } from '../kit.ts'
import { counter, island, packageRegistry, registryWith } from '../islandKit.ts'

const links = { page: (s: string) => s, file: (id: string) => `/f/${id}` }
const API = { name: 'api', url: 'https://api.example.com' }
const ITEMS = { name: 'items', backend: 'api', path: '/items' }
const sha = (s: string) =>
  `sha256-${createHash('sha256').update(s).digest('base64')}`
const reg = (def: IslandDef = counter(), trusted?: true) =>
  packageRegistry(def, trusted ? { trusted } : {})
const withApp = (children = [island('a')], more: Partial<SiteDocument> = {}) =>
  siteWith(children, {
    backends: [API],
    liveSources: [ITEMS],
    grants: [{ island: 'counter', source: 'items' }],
    ...more,
  })
const compile = (
  doc: SiteDocument,
  registry = reg(),
  mode?: 'live' | 'edit' | 'measure',
) => {
  const r = compilePage(doc, 'home', {
    registry,
    links,
    ...(mode ? { mode } : {}),
  })
  assert.ok(r.ok, JSON.stringify(!r.ok && r.problems))
  return r
}
const unescape = (s: string) =>
  s
    .replaceAll('&quot;', '"')
    .replaceAll('&#39;', "'")
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>')
    .replaceAll('&amp;', '&')
const iframes = (html: string) =>
  [...html.matchAll(/<iframe\b[^>]*>/g)].map(m => m[0])
const attr = (tag: string, name: string) =>
  new RegExp(` ${name}="([^"]*)"`).exec(tag)?.[1]
/** The inline script of a frame document, as the browser reads it. */
const scriptOf = (doc: string) => {
  const m = /<script type="module">([\s\S]*)<\/script>$/.exec(doc)
  assert.ok(m, doc)
  return m[1]!
}

test('frameDoc starts with the policy meta, which names the hash of the one script of the document', () => {
  const doc = frameDoc(counter(), LOOK)
  const m =
    /^<meta http-equiv="Content-Security-Policy" content="([^"]*)">/.exec(doc)
  assert.ok(m, doc.slice(0, 200))
  assert.equal(
    m[1],
    `default-src 'none'; script-src '${sha(scriptOf(doc))}'; style-src 'unsafe-inline'; form-action 'none'`,
  )
  // one script, and it is the last thing in the document
  assert.equal(doc.match(/<script/g)!.length, 1)
  assert.equal(frameScript(counter()).integrity, sha(scriptOf(doc)))
  assert.ok(scriptOf(doc).includes(FRAME_SCRIPT))
})

test('the text of a frame takes the fontSmoothing of the site, and nothing is written where it is not set', () => {
  assert.match(
    frameDoc(counter(), { ...LOOK, fontSmoothing: 'antialiased' }),
    /<style>body\{[^}]*;-webkit-font-smoothing:antialiased;-moz-osx-font-smoothing:grayscale\}/,
  )
  assert.doesNotMatch(frameDoc(counter(), LOOK), /font-smoothing/)
})

test('the module of a frame is its own text with the default export taken as an assignment', () => {
  const doc = frameDoc(counter(), LOOK)
  assert.ok(!/export\s+default/.test(scriptOf(doc)))
  assert.match(scriptOf(doc), /function mount\(el\)\{el\.textContent="0"\}/)
  const named = frameDoc(
    counter({ module: 'const m=()=>1;export{m as default};' }),
    LOOK,
  )
  assert.ok(!/export/.test(scriptOf(named)))
  assert.match(scriptOf(named), /const m=\(\)=>1;/)
})

test('what the browser hashes is what is hashed: line ends are normalised, and a module cannot close the script or open a comment', () => {
  const crlf = counter({
    module: 'export default function mount(el){\r\nel.x=1\r\n\rel.y=2}',
  })
  const s = frameScript(crlf)
  assert.ok(!s.text.includes('\r'))
  assert.equal(s.integrity, sha(s.text))
  const hostile = counter({
    module:
      'export default function mount(el){el.a="</script><script>alert(1)</script><!--x"}',
  })
  const doc = frameDoc(hostile, LOOK)
  // an opening tag in script data is nothing without a comment before it; the one closing tag is the compiler's
  assert.equal(doc.match(/<\/script/gi)!.length, 1)
  assert.ok(!doc.includes('<!--'))
  // the text between the tags is exactly what is hashed
  assert.equal(frameScript(hostile).integrity, sha(scriptOf(doc)))
})

test('a framed island is one iframe: sandbox allow-scripts only, a title, lazy, the reserved height, and the srcdoc', () => {
  const r = compile(withApp())
  const [tag, ...more] = iframes(r.html)
  assert.equal(more.length, 0)
  assert.equal(attr(tag!, 'sandbox'), 'allow-scripts')
  for (const word of [
    'allow-same-origin',
    'allow-forms',
    'allow-popups',
    'allow-top-navigation',
  ])
    assert.ok(!tag!.includes(word), word)
  assert.equal(attr(tag!, 'loading'), 'lazy')
  assert.equal(attr(tag!, 'height'), '120')
  assert.equal(attr(tag!, 'title'), 'counter')
  assert.equal(attr(tag!, 'data-f'), 'counter')
  assert.equal(unescape(attr(tag!, 'srcdoc')!), frameDoc(counter(), LOOK))
  // not an in-page island: no module tag, no data-i
  assert.ok(!/data-i|islands\/counter/.test(r.html))
  assert.deepEqual(
    r.scripts.map(s => s.name),
    ['live', 'islands', 'frames/counter'],
  )
  assert.ok(!r.assets?.some(a => a.path.startsWith('_culm/islands/')))
})

test('the cap a frame may grow to is written for the page: the larger of the reserved height and 900, up to maxH', () => {
  const cap = (size: IslandDef['size']) =>
    attr(
      iframes(
        compile(siteWith([island('a')]), reg(counter({ size })), 'live').html,
      )[0]!,
      'data-f-x',
    )
  assert.equal(cap({ h: 120 }), '900')
  assert.equal(cap({ h: 1200 }), '1200')
  assert.equal(cap({ h: 120, maxH: 400 }), '400')
  assert.equal(cap({ h: 120, maxH: 4000 }), '900')
})

test('a module that closes the attribute and the frame yields one frame and no script outside it', () => {
  const evil = counter({
    module:
      'export default function mount(el){}//"></iframe><script>alert(1)</script><iframe srcdoc="',
  })
  const r = compile(siteWith([island('a')]), reg(evil))
  assert.equal(iframes(r.html).length, 1)
  assert.equal(r.html.match(/<\/iframe>/g)!.length, 1)
  assert.ok(!r.html.includes('<script>alert(1)'))
  assert.ok(!/<script>alert/.test(r.html))
  // the only scripts outside the frame are the ones the compiler wrote
  const outside = r.html.replace(/<iframe\b[^>]*><\/iframe>/, '')
  for (const s of outside.matchAll(/<script\b[^>]*>/g))
    assert.ok(!s[0].includes('alert'), s[0])
  assert.ok(!outside.includes('alert(1)'))
})

test('the hash of the frame script is in the site policy, and frame-src gains nothing for it', () => {
  const doc = withApp()
  const registry = reg()
  const site = compileSite(doc, { registry, links })
  assert.deepEqual(site.problems, [])
  const hash = frameScript(registry.island('counter')!).integrity
  const script = /script-src ([^;]*)/.exec(site.policy)![1]!
  assert.ok(script.includes(`'${hash}'`), script)
  assert.match(site.policy, /frame-src 'none'/)
  assert.ok(!script.includes("'self'") && !script.includes('unsafe-inline'))
  // the page's own meta carries the same policy
  const page = site.files.find(f => f.path === 'index.html')!.content
  assert.ok(unescape(page).includes(hash))
  // an unframed site's policy has no such hash
  const plain = compileSite(siteWith([text('t', 'x')]), { registry, links })
  assert.ok(!plain.policy.includes(hash))
  // and the page lists it as a script it runs (it is not an inline script of the page)
  const r = compile(doc)
  const f = r.scripts.find(s => s.name === 'frames/counter')!
  assert.equal(f.integrity, hash)
  assert.equal(f.code, undefined)
  assert.equal(f.src, undefined)
})

test('the manifest prices the frame script, and the page counts the runtime and the module in appScripts', () => {
  const registry = reg()
  const site = compileSite(withApp(), { registry, links })
  const m = site.manifest.scripts.find(s => s.name === 'frames/counter')!
  assert.equal(
    m.bytes,
    byteLength(frameScript(registry.island('counter')!).text),
  )
  assert.deepEqual(m.pages, ['home'])
  const r = compile(withApp(), registry)
  assert.equal(r.stats.scriptBytes.frame, byteLength(FRAME_SCRIPT))
  assert.equal(
    r.stats.scriptBytes.modules,
    frameScript(registry.island('counter')!).module,
  )
  assert.ok(r.stats.scriptBytes.islands! > 0)
  // a big module is past appScripts like any other
  const big = 'export default function mount(){}//' + 'x'.repeat(11_500)
  const over = compile(
    siteWith([island('a')]),
    reg(counter({ module: big, budget: 12_000 })),
  )
  const p = over.problems.find(x => x.path === 'appScripts')!
  assert.equal(p.code, 'RESOURCE_LIMIT_EXCEEDED')
  assert.equal(BUDGETS.appScripts, 13_575)
})

test('the page gets the grants of the frames it draws in culm-live, and the live script with them; a frame with none gets none', () => {
  const live = (html: string) =>
    JSON.parse(/id="culm-live">(.*?)<\/script>/.exec(html)![1]!) as Record<
      string,
      unknown
    >
  const r = compile(withApp())
  const cfg = live(r.html) as {
    g: Record<string, string[]>
    s: Record<string, unknown[]>
  }
  assert.deepEqual(cfg.g, { counter: ['items'] })
  assert.equal(cfg.s.items![1], '/items')
  assert.ok(r.scripts.some(s => s.name === 'live'))
  // a grant to an island the page does not draw is not written into it
  const other = compile(withApp([text('t', 'x')]), reg())
  assert.ok(!/culm-live/.test(other.html))
  // no grant: no table, no live script
  const none = compile(withApp([island('a')], { grants: undefined }))
  assert.ok(!/culm-live/.test(none.html))
  assert.ok(!none.scripts.some(s => s.name === 'live'))
  // the sources a frame declares are not grants
  const declared = compile(
    siteWith([island('a')], { backends: [API], liveSources: [ITEMS] }),
    reg(counter({ sources: ['items'] })),
  )
  assert.ok(!/culm-live/.test(declared.html))
})

test('the editor and a measured page draw the fallback and reserve the height: no frame, no script', () => {
  for (const mode of ['edit', 'measure'] as const) {
    const r = compile(withApp(), reg(), mode)
    assert.equal(iframes(r.html).length, 0, mode)
    assert.ok(!/srcdoc|data-f/.test(r.html), mode)
    assert.match(r.html, /min-height:120px/)
    assert.match(r.html, /Fallback/)
    assert.ok(!r.scripts.some(s => s.name.startsWith('frames')), mode)
  }
})

test('a local island asked to run framed is a frame; a package island asked to run in-page is a frame unless the package is trusted', () => {
  const local = compile(
    siteWith([island('a', { run: 'framed' })]),
    registryWith(counter()),
  )
  assert.equal(iframes(local.html).length, 1)
  assert.deepEqual(
    local.scripts.map(s => s.name),
    ['islands', 'frames/counter'],
  )
  // untrusted: the compiler fails closed to the fallback; validation says why
  // untrusted: the page is refused, and says why
  const asked = siteWith([island('a', { run: 'in-page' })])
  const refused = compilePage(asked, 'home', { registry: reg(), links })
  assert.equal(refused.ok, false)
  assert.equal(!refused.ok && refused.problems[0]!.code, 'POLICY_VIOLATION')
  assert.match(!refused.ok ? refused.problems[0]!.message : '', /"pkg"/)
  const trusted = compile(
    siteWith([island('a', { run: 'in-page' })]),
    reg(counter(), true),
  )
  assert.equal(iframes(trusted.html).length, 0)
  assert.match(trusted.html, /data-i="counter"/)
})

test('identity follows the trust of a package: the same document is another build when the package is trusted', async () => {
  const doc = siteWith([island('a', { run: 'in-page' })])
  const id = (registry: ReturnType<typeof reg>) =>
    buildIdentity(doc, { rows: {} }, registry)
  assert.notEqual(await id(reg(counter(), true)), await id(reg(counter())))
  // and a grant is part of the document
  const granted = withApp()
  const bare = withApp([island('a')], { grants: undefined })
  assert.notEqual(
    await buildIdentity(granted, { rows: {} }, reg()),
    await buildIdentity(bare, { rows: {} }, reg()),
  )
})

test('the islands script is the page script of a page with only frames', () => {
  const r = compile(siteWith([island('a')]))
  assert.ok(r.html.includes(`src="/${ISLANDS_PATH}"`))
  assert.equal(
    [...r.html.matchAll(/<script [^>]*type="module"[^>]*>/g)].length,
    0,
  )
})

test('every frame instance on a page counts: two frames of one island cost twice the runtime and the module, and the page lists its script once', () => {
  const registry = reg()
  const one = compile(withApp([island('a')]), registry)
  const two = compile(withApp([island('a'), island('b')]), registry)
  const s = frameScript(registry.island('counter')!)
  assert.equal(one.stats.scriptBytes.frame, byteLength(FRAME_SCRIPT))
  assert.equal(two.stats.scriptBytes.frame, 2 * byteLength(FRAME_SCRIPT))
  assert.equal(one.stats.scriptBytes.modules, s.module)
  assert.equal(two.stats.scriptBytes.modules, 2 * s.module)
  // the hash is one: both frames carry the same script
  assert.equal(two.scripts.filter(x => x.name === 'frames/counter').length, 1)
  assert.equal(iframes(two.html).length, 2)
  // past the ceiling by instances alone: a module that fits once does not fit eight times
  const mid = 'export default function mount(){}//' + 'x'.repeat(1200)
  const many = Array.from({ length: 8 }, (_, i) => island(`f${i}`))
  const r = compile(withApp(many), reg(counter({ module: mid, budget: 4000 })))
  assert.ok(r.problems.some(p => p.path === 'appScripts'))
})

test('frameLook sends dark tokens when look.dark is "dark", and the light ones for "light" and "auto"', () => {
  const look: Look = {
    ...LOOK,
    darkBrand: '#99bbff',
    darkInk: '#eeeeee',
    darkBg: '#101014',
  }
  assert.deepEqual(frameLook({ ...look, dark: 'dark' }), {
    brand: '#99bbff',
    ink: '#eeeeee',
    bg: '#101014',
  })
  for (const dark of ['light', 'auto'] as const)
    assert.deepEqual(frameLook({ ...look, dark }), {
      brand: LOOK.brand,
      ink: LOOK.ink,
      bg: LOOK.bg,
    })
})

test('an auto site writes d in data-f-c, a light or dark site does not', () => {
  const look: Look = {
    ...LOOK,
    darkBrand: '#99bbff',
    darkInk: '#eeeeee',
    darkBg: '#101014',
  }
  const cfg = (dark: Look['dark']) => {
    const r = compile(withApp([island('a')], { look: { ...look, dark } }))
    return JSON.parse(unescape(attr(iframes(r.html)[0]!, 'data-f-c')!)) as {
      l: unknown
      d?: unknown
    }
  }
  const auto = cfg('auto')
  assert.deepEqual(auto.l, frameLook({ ...look, dark: 'auto' }))
  assert.deepEqual(auto.d, frameLook({ ...look, dark: 'dark' }))
  assert.notDeepEqual(auto.d, auto.l)
  for (const dark of ['light', 'dark'] as const)
    assert.equal('d' in cfg(dark), false, dark)
})

test('frameLook of a look whose own colours are dark, with no dark tokens, sends those colours', () => {
  const look: Look = {
    ...LOOK,
    brand: '#ffcc00',
    ink: '#f0f0f0',
    bg: '#111111',
    dark: 'dark',
  }
  assert.deepEqual(frameLook(look), {
    brand: '#ffcc00',
    ink: '#f0f0f0',
    bg: '#111111',
  })
})
