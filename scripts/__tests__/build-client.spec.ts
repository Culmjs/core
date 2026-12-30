import assert from 'node:assert/strict'
import {
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import {
  API_VERSION,
  compileSite,
  createRegistry,
  emptySite,
  ICONS,
  type KeptPage,
  KINDS,
  SCHEMA_VERSION,
} from '@culmjs/core'
import { test } from 'node:test'
import { brotliCompressSync } from 'node:zlib'
import { LOOK } from '../../packages/core/__tests__/kit.ts'
import { everything, P } from '../../packages/surface/__tests__/kit.ts'
import {
  ask,
  askWhole,
  PROBES,
  WHOLE,
} from '../../packages/surface/__tests__/siteOnly.ts'
import {
  createSurface,
  type Surface,
} from '../../packages/surface/src/index.ts'
import { EMBEDS } from '../../packages/core/src/document/embed.ts'
import { SITE_PARTS } from '../../packages/core/src/compile/siteParts.ts'
import { SITE } from '../../packages/core/src/validate/siteChecks.ts'
import {
  clientParts,
  renderClient,
  renderClientIcons,
  renderReads,
  SURFACE_IS,
} from '../build-client.ts'

test('client.js is self-contained and deterministic', async t => {
  const text = await renderClient()
  assert.equal(text, await renderClient())
  const brotli = brotliCompressSync(text).length
  t.diagnostic(
    `client.js: ${Buffer.byteLength(text)} B raw, ${brotli} B Brotli`,
  )
  // provisional: 173,785 with forms, lists, surfaces, text and motion together, set again at the last merge
  assert.ok(brotli <= 175_000, `client.js is ${brotli} B Brotli`)
  assert.doesNotMatch(text, /\bimport\s*[\s{("'*]/) // same regex as the mount.js test
  assert.doesNotMatch(text, /\beval\(|new Function\b/)
  // a surface refuses every embed, so no provider's id pattern or address is in it
  for (const { re, src } of Object.values(EMBEDS))
    for (const part of [re, src])
      assert.ok(!text.includes(JSON.stringify(part).slice(1, -1)), part)
  // site-only pieces stay out of a surface's client: the page-view beacon (its file, its settings and its validation), the vendor table
  // and loader (their hosts, settings and validation) and any tracker text a later task adds (beta.9 Tasks 9.16 to 9.18); the one trace
  // of each is its script's own row in PageStats.scriptBytes
  assert.doesNotMatch(
    text,
    /data-plausible|data-umami|api\/event|culm:nav|__culmBeaconLocal|analytics\.plausible|analytics\.umami|googletagmanager|google-analytics|facebook\.net|usefathom|cloudflareinsights|data-ga4|data-gtm|data-meta-pixel|data-fathom|data-cloudflare|analytics\.vendors|widenPolicy|fbevents|gtag|s-consent|culm-consent|Cookie choice|analytics cookies/,
  )
  // the checks only a site runs (`validate/siteChecks.ts`), one sentence of each large file, and what only a site draws (`compile/siteParts.ts`):
  // the languages of code colours, the menus of a set of pages, the search, MathML, what a page posts, a framed island, a layer beside its
  // button and what the page's scroll moves
  assert.doesNotMatch(
    text,
    /A dialog needs a name|nothing a tool can run|The not-found page is one page|a live list copies every row|A state trigger needs|namespace satisfies|instanceof synchronized|\[rel=next\]|flex-direction:column;flex-wrap:nowrap|_culm\/-|_culm\/search|<\/math>|allow-scripts|animation-timeline:scroll\(root\)|s-ghost|Only a runtime surface can have an action|but this change puts it in repeated rows/,
  )
  // the final statement only: the bundle's strings contain `export { name as default }`
  const tail = text.match(/export\s*\{([^}]*)\};?\s*$/)
  assert.ok(tail, 'ends in one export statement')
  assert.deepEqual(
    tail[1]!
      .split(',')
      .map(s => s.split(' as ').pop()!.trim())
      .sort(),
    [
      'API_VERSION',
      'LOOK_FAMILIES',
      'SCHEMA_VERSION',
      'createRegistry',
      'createSurface',
      'emptySite',
    ],
  )
})

test('the checks of a page’s tools stay out of client.js: a surface has no tools', async () => {
  assert.doesNotMatch(
    await renderClient(),
    /waits for the visitor and sends|asks the visitor to confirm/,
  )
})

test('client.js exports emptySite and the core SCHEMA_VERSION, and a surface seeds from emptySite', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'culm-client-'))
  try {
    const file = join(dir, 'client.js')
    writeFileSync(file, await renderClient())
    const m = await import(pathToFileURL(file).href)
    assert.equal(typeof m.emptySite, 'function')
    assert.equal(m.SCHEMA_VERSION, SCHEMA_VERSION)
    const made = m.createSurface({
      document: m.emptySite('surface', LOOK),
      registry: m.createRegistry(),
      profile: {
        kinds: ['column', 'text'],
        blocks: [],
        layout: 'desktop',
        elements: 40,
        depth: 6,
      },
    })
    assert.equal(made.ok, true, JSON.stringify(made))
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('client.js and client-icons.js carry Lucide shapes, so they and the THIRD_PARTY_NOTICES of core and surface carry the Lucide and Feather notices', async () => {
  const [client, icons] = [await renderClient(), await renderClientIcons()]
  assert.ok(!client.includes('m22 7-8.991 5.727'), 'the mail icon is left out')
  assert.ok(icons.includes('m22 7-8.991 5.727'), 'the mail icon is in its file')
  // the client keeps the two it draws itself
  assert.ok(client.includes('M20 6 9 17l-5-5'), 'the tick is bundled')
  for (const text of [client, icons])
    assert.match(
      text.slice(0, 300),
      /^\/\*! [^\n]*Lucide[^\n]*ISC[^\n]*Feather[^\n]*MIT[^\n]*THIRD_PARTY_NOTICES/,
    )
  for (const pkg of ['core', 'surface']) {
    const licence = readFileSync(
      new URL(`../../packages/${pkg}/THIRD_PARTY_NOTICES`, import.meta.url),
      'utf8',
    ).replace(/\s+/g, ' ')
    for (const part of [
      'Lucide Contributors 2022',
      'Cole Bemis 2013-2022',
      // the ISC permission notice and the MIT one, each needed in all copies
      'provided that the above copyright notice and this permission notice appear in all copies',
      'The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software',
      'CC0 1.0',
    ])
      assert.ok(
        licence.includes(part),
        `${pkg}/THIRD_PARTY_NOTICES lacks: ${part}`,
      )
  }
})

test('the checks only a site needs stay out of the client', async () => {
  // one sentence of the site's checks: they come together, about 60 KB of them
  const text = await renderClient()
  for (const [what, words] of Object.entries({
    'a check of a site': 'is no block of the header',
    'the shader parser': 'host declarations only',
    'the size sets of a picture': 'srcset',
    'the diff of two sites': '"moved"',
  }))
    assert.ok(!text.includes(words), what)
  // and what a language changes in the header, which a surface does not have
  assert.doesNotMatch(text, /structuredClone\(\w+\.overrides\?\./)
})

/** Files of core that only a site needs, whole. A file that a surface needs a part of is not here: the names below hold what is in it. */
const SITE_FILES = [
  'compile/codeColours.ts',
  'compile/fitExact.ts',
  'compile/frame.ts',
  'compile/islands.ts',
  'compile/math.ts',
  'compile/motion.ts',
  'compile/motionTracks.ts',
  'compile/pageHead.ts',
  'compile/pageMenus.ts',
  'compile/printInk.ts',
  'compile/search.ts',
  'compile/siteElements.ts',
  'compile/siteParts.ts',
  'compile/sitePrint.ts',
  'compile/siteStyleRules.ts',
  'data/rowPages.ts',
  'document/shader/cost.ts',
  'document/shader/parse.ts',
  'registry/sha256.ts',
  'validate/app.ts',
  'validate/conditioned.ts',
  'validate/dialogs.ts',
  'validate/languages.ts',
  'validate/motion.ts',
  'validate/rows.ts',
  'validate/siteChecks.ts',
  'validate/tools.ts',
]

test('no file and no part that only a site needs is in the client', async () => {
  const { files, homes, text } = await clientParts()
  assert.ok(homes.size > 10)
  const short = (f: string) => f.replace('packages/core/src/', '')
  const core = new URL('../../packages/core/src/', import.meta.url)
  // a file that is moved is moved here too, or it is held no longer
  for (const f of SITE_FILES) assert.ok(existsSync(new URL(f, core)), f)
  const inside = [...files]
    .filter(([f]) => SITE_FILES.includes(short(f)))
    .map(([f, by]) => `${short(f)}, imported by ${by.map(short).join(', ')}`)
  // `SITE_PARTS` and `SITE` name the parts, also those in a file a surface shares; esbuild writes the file above its code, and a number after a name used twice
  const names = new Set(Object.keys({ ...SITE_PARTS, ...SITE }))
  const parts: string[] = []
  let at = ''
  for (const line of text.split('\n')) {
    at = /^\/\/ (packages\/\S+)$/.exec(line)?.[1] ?? at
    const name =
      /^(?:async )?(?:function\*?|var|let|const|class) (\w+?)\d*\b/.exec(
        line,
      )?.[1]
    if (name && names.has(name) && homes.has(at))
      parts.push(`${name} of ${short(at)}`)
  }
  assert.match(at, /^packages\//)
  assert.deepEqual({ inside, parts }, { inside: [], parts: [] })
})

type Applied = ReturnType<Surface['apply']>
type ClientModule = {
  createSurface: typeof createSurface
  createRegistry: typeof createRegistry
}
/** Runs `f` with the bundle, loaded as a page loads it. */
async function withClient(f: (m: ClientModule) => void, text = renderClient()) {
  const dir = mkdtempSync(join(tmpdir(), 'culm-client-'))
  try {
    const file = join(dir, 'client.js')
    writeFileSync(file, await text)
    f((await import(pathToFileURL(file).href)) as ClientModule)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}
const kinds = Object.keys(KINDS).filter(
  k => !['embed', 'island', 'instance'].includes(k),
)

test('client.js answers every line of the recorded streams, and draws them, as the source does', async () => {
  const streams = new URL(
    '../../packages/surface/__tests__/streams/',
    import.meta.url,
  )
  const run = (m: ClientModule, file: string) => {
    const made = m.createSurface({
      registry: m.createRegistry(),
      look: LOOK,
      profile: { ...P, blocks: [], kinds, elements: 1500 },
      icons: ICONS,
      id: 's',
    })
    assert.ok(made.ok)
    const { lines } = made.surface
      .stream()
      .write(readFileSync(new URL(file, streams), 'utf8') + '\n')
    return { lines, snapshot: made.surface.snapshot() }
  }
  const files = readdirSync(streams).filter(f => f.endsWith('.jsonl'))
  assert.ok(files.length > 5)
  await withClient(m => {
    for (const f of files)
      assert.deepEqual(run(m, f), run({ createSurface, createRegistry }, f), f)
  })
})

/** Every refusal inside an answer. */
const refusals = (v: unknown): { code?: string; rule?: string }[] =>
  v && typeof v === 'object'
    ? [
        ...('code' in v && 'message' in v ? [v as { code?: string }] : []),
        ...Object.values(v).flatMap(refusals),
      ]
    : []

test('client.js refuses every setting of a site, and takes those of forms and lists, in the words of the source', async () => {
  const same = (v: unknown) => JSON.parse(JSON.stringify(v)) as { ok: boolean }
  assert.ok(PROBES.length > 500)
  await withClient(m => {
    let taken = 0
    for (const p of PROBES) {
      const said = same(ask(m, p))
      assert.deepEqual(
        said,
        same(ask({ createSurface, createRegistry }, p)),
        p.name,
      )
      if (said.ok) taken++
      // a use of a piece changes styles and settings, not an action or a state
      if (p.taken && p.way !== 'use')
        assert.equal(said.ok, true, `${p.name}: ${JSON.stringify(said)}`)
      if (!p.says) continue
      assert.equal(said.ok, false, p.name)
      const rules = refusals(said).map(r => r.rule ?? r.code)
      // a use of a piece may not change such a setting at all
      assert.ok(
        rules.includes(p.says) ||
          (p.way === 'use' && rules.includes('INVALID_NODE')),
        `${p.name}: ${rules.join()}`,
      )
    }
    assert.ok(taken > 300, `${taken} taken`)
    // and what is set outside a block, and by each operation
    const here = { createSurface, createRegistry }
    for (const [name, what] of Object.entries(WHOLE)) {
      const said = same(askWhole(m, what))
      assert.deepEqual(said, same(askWhole(here, what)), name)
      if ('taken' in what) assert.equal(said.ok, true, name)
    }
  })
})

test('what the client takes for granted of a surface is what each surface has there', async () => {
  // a page, a frame, an MCP app and an editor each make theirs with `createSurface`, so its options and calls are every way in
  const read = new Set<string>()
  const wrong = new Set<string>()
  const g = globalThis as {
    surfaceRead?: (name: string, v: unknown) => unknown
  }
  g.surfaceRead = (name, v) => {
    read.add(name)
    if (v !== SURFACE_IS[name]) wrong.add(`${name} is ${String(v)}`)
    return v
  }
  try {
    await withClient(m => {
      for (const p of PROBES) ask(m, p)
      for (const what of Object.values(WHOLE)) askWhole(m, what)
      const { doc, options } = everything()
      const [page] = doc.pages
      let drawn = 0
      for (const child of page!.root.children!) {
        const made = m.createSurface({
          ...options,
          profile: { ...options.profile, elements: 1500, depth: 8 },
          document: {
            ...doc,
            pages: [{ ...page!, root: { ...page!.root, children: [child] } }],
          },
        } as never)
        if (!made.ok) continue
        for (const layout of ['desktop', 'tablet', 'phone'] as const)
          made.surface.setLayout(layout)
        // made again from its state
        const { document } = made.surface.state()
        const again = m.createSurface({
          ...options,
          profile: { ...options.profile, elements: 1500, depth: 8 },
          document,
        } as never)
        assert.equal(again.ok, true, child.id)
        drawn++
      }
      assert.ok(drawn > 100, `${drawn} drawn`)
    }, renderReads())
  } finally {
    delete g.surfaceRead
  }
  assert.deepEqual([...wrong], [])
  assert.deepEqual([...read].sort(), Object.keys(SURFACE_IS).sort())
})

test('client.js draws every icon it is passed, and every kind, as the source does', async () => {
  const { doc, options } = everything()
  const names = Object.keys(ICONS)
  const run = (m: ClientModule) => {
    const made = m.createSurface({
      registry: m.createRegistry(),
      look: LOOK,
      profile: { ...P, blocks: [], kinds, elements: 1500 },
      icons: ICONS,
      id: 's',
    })
    assert.ok(made.ok)
    // in parts, as a surface has at most 1,500 elements
    const drawn = []
    for (let i = 0; i < names.length; i += 100) {
      const r: Applied = made.surface.apply([
        ...(i ? [{ op: 'remove', id: 'icons' }] : []),
        {
          op: 'add',
          parent: 'homeroot',
          index: 0,
          node: {
            id: 'icons',
            kind: 'row',
            children: names.slice(i, i + 100).map((name, n) => ({
              id: `i${n}`,
              kind: 'icon',
              props: { name },
            })),
          },
        },
      ] as never)
      assert.ok(r.ok, JSON.stringify(r))
      assert.equal(r.notices, undefined)
      drawn.push(made.surface.snapshot())
    }
    // each block in a surface of its own: together they pass its ceilings
    const [page] = doc.pages
    const each = page!.root.children!.map(child => {
      const one = m.createSurface({
        ...options,
        profile: { ...options.profile, elements: 1500, depth: 8 },
        document: {
          ...doc,
          pages: [{ ...page!, root: { ...page!.root, children: [child] } }],
        },
        icons: { ...ICONS, ...options.icons },
        id: 'one',
      } as never)
      return one.ok
        ? { kind: child.kind, notices: one.notices, ...one.surface.snapshot() }
        : one
    })
    return { drawn, each }
  }
  await withClient(m => {
    const here = run({ createSurface, createRegistry })
    assert.equal(
      JSON.stringify(here.drawn).split('"svg"').length - 1,
      names.length,
    )
    const refused = here.each.filter(e => 'ok' in e)
    // only the buttons that play a video of another block
    assert.equal(refused.length, 1, JSON.stringify(refused))
    assert.deepEqual(run(m), here)
  })
})

test('an app that passes two icons draws two, and a third is a notice', async () => {
  await withClient(m => {
    const made = m.createSurface({
      registry: m.createRegistry(),
      look: LOOK,
      profile: { ...P, blocks: [], kinds },
      icons: { mail: ICONS.mail, github: ICONS.github },
    })
    assert.ok(made.ok)
    const r = made.surface.apply(
      ['mail', 'github', 'copy'].map(name => ({
        op: 'add',
        parent: 'homeroot',
        index: 0,
        node: { id: name, kind: 'icon', props: { name } },
      })) as never,
    )
    assert.ok(r.ok, JSON.stringify(r))
    assert.deepEqual(
      r.notices?.map(n => [n.nodeId, n.path]),
      [['copy', 'props.name']],
    )
    const drawn = JSON.stringify(r.patch.nodes)
    assert.equal(drawn.split('"svg"').length - 1, 2)
    assert.ok(drawn.includes('m22 7-8.991 5.727'))
    // with no drawing a link and a button keep their words, and the icon of a field is a notice too, one for each name in each setting
    const words = m.createSurface({
      registry: m.createRegistry(),
      look: LOOK,
      profile: { ...P, blocks: [], kinds },
    })
    assert.ok(words.ok)
    const w = words.surface.apply(
      [
        {
          id: 'link',
          kind: 'icon',
          props: {
            name: 'mail',
            label: 'Write',
            link: { url: 'https://e.org' },
          },
        },
        {
          id: 'go',
          kind: 'button',
          props: { icon: 'mail', iconOnly: true, label: 'Go' },
        },
        {
          id: 'size',
          kind: 'field',
          props: {
            input: 'select',
            icon: 'mail',
            label: 'Size',
            key: 'size',
            options: [{ value: 's', label: 'S' }],
          },
          style: { base: { appearance: 'none' } },
          action: { name: 'size', description: 'Size' },
        },
      ].map(node => ({
        op: 'add',
        parent: 'homeroot',
        index: 0,
        node,
      })) as never,
    )
    assert.ok(w.ok, JSON.stringify(w))
    assert.deepEqual(w.notices?.map(n => [n.nodeId, n.path]).sort(), [
      ['link', 'props.name'],
      ['size', 'props.icon'],
    ])
    assert.equal(w.patch.nodes.link!.tag, 'a')
    assert.deepEqual(w.patch.nodes.link!.content, ['Write'])
    assert.deepEqual(w.patch.nodes.go!.content, ['Go'])
    // what is no drawing is not drawn
    for (const mail of ['<script/>', '<path onload="x"/>', '<path', '', null]) {
      const bad = m.createSurface({
        registry: m.createRegistry(),
        document: made.surface.state().document,
        profile: { ...P, blocks: [], kinds },
        icons: { mail, github: ICONS.github },
      } as never)
      assert.ok(bad.ok)
      assert.deepEqual(bad.notices?.map(n => n.nodeId).sort(), ['copy', 'mail'])
    }
  })
})

test('a registry of the client holds a tool script, and says that a site needs one of core', async () => {
  await withClient(m => {
    const r = m.createRegistry()
    r.use({
      name: 'agent',
      version: 1,
      api: [API_VERSION],
      runs: ['browser'],
      trust: 'in-page',
      toolScript: { code: 'ok', table: 2 },
    } as never)
    assert.equal(r.toolScript()?.code, 'ok')
    assert.throws(() => r.toolScript()?.integrity, /registry of @culmjs\/core/)
    // a site without tools needs none, and pages kept from an earlier build do not ask for it
    const kept = new Map<string, KeptPage>()
    const site = () =>
      compileSite(
        emptySite('site', LOOK),
        { registry: r },
        {
          reuse: {
            salt: '',
            get: k => kept.get(k),
            set: (k, p) => void kept.set(k, p),
          },
        },
      )
    assert.deepEqual(site().problems, [])
    assert.equal(site().reused, 1)
  })
})

test('a plug-in with a GPU effect is registered by the client too', async () => {
  await withClient(m => {
    const r = m.createRegistry({ gpu: { enabled: true } } as never)
    r.use({
      name: 'mist',
      version: 1,
      api: [API_VERSION],
      runs: ['build'],
      trust: 'declarative',
      effects: [
        {
          name: 'fog',
          tier: 3,
          source: 'vec4 shade(vec2 uv){return vec4(u_set_tint,1.0);}',
          settings: { tint: { type: 'color', default: '#112233' } },
        },
      ],
    } as never)
    assert.ok(r.effect('fog'))
    // and a surface is drawn with it
    const made = m.createSurface({
      registry: r,
      look: LOOK,
      profile: { ...P, blocks: [], kinds },
    })
    assert.equal(made.ok, true, JSON.stringify(made))
  })
})
