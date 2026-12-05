// Stage 10c confirmations: what a surface does today with package pieces. Throwaway: production code never imports this file.
//   node --conditions=@culmjs/source --import tsx scripts/pieces-spike.ts
import { execFileSync } from 'node:child_process'
import { cpSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  compileSurface,
  emptySite,
  plan,
  validateSite,
  type Component,
  type Problem,
  type SiteDocument,
  type SurfaceOp,
} from '@culmjs/core'
import { compilePage } from '../packages/core/src/compile/page.ts'
import { surfaceProblems } from '../packages/core/src/validate/surface.ts'
import { LOOK } from '../packages/core/__tests__/kit.ts'
import { openProject } from '../packages/tools/src/folder/project.ts'
import { addTarball } from '../packages/tools/src/packages/add.ts'
import { approvePackage } from '../packages/tools/src/packages/approve.ts'
import { P, registry } from '../packages/surface/__tests__/kit.ts'
import { createSurface } from '../packages/surface/src/index.ts'

const PKG = 'packages/surface/__tests__/pieces/pkg'
const SITE = 'packages/tools/__tests__/fixtures/site-basic'
const scratch = () => mkdtempSync(join(tmpdir(), 'culm-pieces-'))
const show = (ps: Problem[]) =>
  JSON.stringify(
    ps.map(p => `${p.code} ${p.rule ?? ''} ${p.nodeId ?? ''} ${p.message}`),
    null,
    1,
  )
const say = (q: string, a: unknown) =>
  console.log(
    `\n== ${q}\n${typeof a === 'string' ? a : JSON.stringify(a, null, 1)}`,
  )

// ---- (f) the real path: site-basic plus the approved package ----
async function app(use: boolean, keepAction = false) {
  // `culm add` refuses a piece that has an `action` (rule surface.action), so the packed copy has none unless `keepAction`
  const pkgDir = scratch()
  cpSync(PKG, pkgDir, { recursive: true })
  if (!keepAction) {
    const f = join(pkgDir, 'card.json')
    const c = JSON.parse(readFileSync(f, 'utf8'))
    delete c.root.children[1].action
    writeFileSync(f, JSON.stringify(c))
  }
  const packed = scratch()
  const tgz = execFileSync(
    'npm',
    ['pack', pkgDir, '--ignore-scripts', '--pack-destination', packed],
    {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
      env: { ...process.env, npm_config_cache: scratch() },
    },
  ).trim()
  const dir = scratch()
  cpSync(SITE, dir, { recursive: true })
  const added = await addTarball(dir, join(packed, tgz), { from: 'pkg@1.0.0' })
  if (!added.ok) throw new Error(JSON.stringify(added))
  writeFileSync(
    join(dir, 'culm.json'),
    JSON.stringify({
      plugins: [],
      out: 'dist',
      host: 'netlify',
      packages: { pkg: {} },
    }),
  )
  const approved = await approvePackage(dir, 'pkg', async () => true)
  if (!approved.ok) throw new Error(JSON.stringify(approved))
  if (use) {
    const f = join(dir, 'pages/about.json')
    const t = readFileSync(f, 'utf8').replace(
      '"use": "../pieces/visit-card.json"',
      '"use": "pkg/card", "id": "c1" },\n      { "use": "../pieces/visit-card.json"',
    )
    writeFileSync(f, t)
  }
  return openProject(dir)
}

say(
  '(f) culm add of the fixture as written (card has an action)',
  await app(false, true).then(
    () => 'added',
    e => String(e.message),
  ),
)
const unused = await app(false)
say('(f) loaded, no page uses pkg/card', {
  problems: unused.loaded.problems.map(p => p.message),
  components: unused.loaded.doc?.components.map(
    c =>
      `${c.id} = ${c.name} (root ${c.root.id}) file ${unused.loaded.map.pieceFile(c.id)} ref ${unused.loaded.map.packageRef(unused.loaded.map.pieceFile(c.id) ?? '')}`,
  ),
})
const used = await app(true)
say('(f) loaded, about page uses pkg/card', {
  problems: used.loaded.problems.map(p => `${p.rule ?? p.code}: ${p.message}`),
  components: used.loaded.doc?.components.map(
    c => `${c.id} = ${c.name} (root ${c.root.id})`,
  ),
  instanceOnAbout: JSON.stringify(
    used.loaded.doc?.pages
      .find(x => x.id === 'about')
      ?.root.children?.slice(2, 4)
      .map(k => ({ id: k.id, kind: k.kind, component: k.component })),
  ),
})
// the same page with the pkg/stock piece too
const comps: Component[] | undefined = used.loaded.doc?.components
const card = comps?.find(c => c.root.id === 'box')

// ---- the surface fixtures: an instance of `card` on emptySite ----
const doc0 = (): SiteDocument => {
  const d = emptySite('surface', structuredClone(LOOK))
  if (card) d.components = [structuredClone(card)]
  return d
}
const reg = registry()
const home = { page: 'home' } as const
const inst = (id = 'i1', more: object = {}) => ({
  id,
  kind: 'instance',
  name: id,
  slot: {},
  component: card?.id ?? 'card',
  ...more,
})
const addInst = (more: object = {}): SurfaceOp =>
  ({
    op: 'add',
    tree: home,
    parent: 'homeroot',
    index: 0,
    node: inst('i1', more),
  }) as SurfaceOp
const req = (ops: SurfaceOp[]) => ({
  site: 's',
  baseRevision: 0,
  key: 'k',
  ops,
})
say('card component id', card?.id)

// (a)
const a = plan(doc0(), reg, req([addInst()]), undefined, P)
say('(a) add instance, profile P', a.ok ? 'OK' : show(a.problems))
// the document alone has components
say(
  '(a2) validateSite(doc with components, P)',
  show(validateSite(doc0(), reg, P)),
)
// with `instance` among the kinds: what is left
const PI = { ...P, kinds: [...P.kinds, 'instance'] }
const a3 = plan(doc0(), reg, req([addInst()]), undefined, PI)
say('(a3) same with kind instance listed', a3.ok ? 'OK' : show(a3.problems))

// (b) tree: { component }
const b = plan(
  doc0(),
  reg,
  req([
    {
      op: 'add',
      tree: { component: card?.id ?? 'card' },
      parent: 'box',
      index: 0,
      node: {
        id: 'x1',
        kind: 'text',
        name: 'x1',
        slot: {},
        props: { runs: [{ text: 'x' }] },
      },
    } as unknown as SurfaceOp,
  ]),
  undefined,
  PI,
)
say(
  '(b) add under {component:card}, profile with instance',
  b.ok ? 'OK (applied)' : show(b.problems),
)

// (c) props a surface refuses, carried by an instance's overrides or settings, one at a time
const noDoc = (ps: Problem[]) => ps.filter(p => p.rule !== 'surface.document')
const tries: Record<string, object> = {
  'title.props.src': {
    overrides: { title: { props: { src: 'https://x.test/a.png' } } },
  },
  'title.props.input=password': {
    overrides: { title: { props: { input: 'password' } } },
  },
  'title.runs[0].link.file': {
    overrides: {
      title: {
        props: { runs: [{ text: 'x', link: { file: 'https://evil.test/x' } }] },
      },
    },
  },
  'title.runs[0].link.url': {
    overrides: {
      title: {
        props: { runs: [{ text: 'x', link: { url: 'https://x.test/' } }] },
      },
    },
  },
  'title.runs[0].math': {
    overrides: { title: { props: { runs: [{ text: 'x', math: 'x^2' }] } } },
  },
  'go.props.link.url': {
    overrides: { go: { props: { link: { url: 'https://x.test/' } } } },
  },
  'go.props.link.file': {
    overrides: { go: { props: { link: { file: 'https://evil.test/x' } } } },
  },
  'go.props.opens': { overrides: { go: { props: { opens: 'l' } } } },
  'go.props.command': { overrides: { go: { props: { command: 'open' } } } },
  'go.props.layer': { overrides: { go: { props: { layer: 'l' } } } },
  'title.style fixed': {
    overrides: { title: { style: { base: { position: 'fixed' } } } },
  },
  'title.style vh': {
    overrides: { title: { style: { base: { height: '50vh' } } } },
  },
  'set title (text)': { set: { title: 'x' } },
}
const withKids = (...k: object[]) => {
  const d = doc0()
  d.pages[0]!.root.children = k as never
  return d
}
for (const [name, more] of Object.entries(tries)) {
  const d = withKids(inst('i1', more))
  const asSite = validateSite(d, reg)
  const asSurface = noDoc(surfaceProblems(d, reg, PI))
  const html = (
    compilePage(d, 'home', {
      registry: reg,
      mode: 'measure',
    } as never) as never as {
      ok: boolean
      html?: string
    }
  ).html
  say(
    `(c) ${name}`,
    `site rules: ${asSite.length ? show(asSite) : 'accepted'} | surface rules (kind listed, document rule left out): ${asSurface.length ? show(asSurface) : 'NOT refused'} | drawn: ${html ? 'yes' : 'no'}`,
  )
}
// controls: the same props written on a stored node are refused, so each slip above is a real gap
const control = (name: string, node: object) =>
  say(
    `(c) control, written on a plain node: ${name}`,
    show(
      noDoc(
        surfaceProblems(
          withKids({ id: 'ti', slot: {}, name: 'ti', ...node }),
          reg,
          PI,
        ),
      ),
    ),
  )
control('runs link to a bad file', {
  kind: 'text',
  props: { runs: [{ text: 'x', link: { file: 'https://evil.test/x' } }] },
})
control('button link to a bad file', {
  kind: 'button',
  props: { label: 'x', link: { file: 'https://evil.test/x' } },
})
control('button opens a layer', {
  kind: 'button',
  props: { label: 'x', opens: 'l' },
})
control('fixed position', {
  kind: 'text',
  props: { runs: [{ text: 'x' }] },
  style: { base: { position: 'fixed' } },
})
// a piece whose own tree holds such a prop is walked (eachNode reads the component roots)
const pw = doc0()
pw.components[0]!.root.children![1]!.props = {
  label: 'Go',
  link: { file: 'https://evil.test/x' },
}
say(
  '(c) control: a piece whose own button links a bad file',
  show(noDoc(surfaceProblems(pw, reg, PI))),
)

// parts of other kinds: an image part and a field part, with the overrides that are valid on them
{
  const d = doc0()
  d.components.push({
    id: 'extra',
    name: 'Extra',
    props: [],
    variants: [],
    root: {
      id: 'xr',
      kind: 'column',
      name: 'xr',
      slot: {},
      children: [
        {
          id: 'pic',
          kind: 'image',
          name: 'pic',
          slot: {},
          props: { alt: 'a' },
        },
        {
          id: 'fm',
          kind: 'form',
          name: 'fm',
          slot: {},
          children: [
            {
              id: 'pw',
              kind: 'field',
              name: 'pw',
              slot: {},
              props: { name: 'name', label: 'Pw' },
            },
          ],
        },
      ],
    },
  } as never)
  for (const [name, overrides] of Object.entries({
    'image src (url)': { pic: { props: { src: 'https://evil.test/a.png' } } },
    'image assetId (not an asset id)': {
      pic: { props: { assetId: 'https://evil.test/a.png' } },
    },
    'field input=password': { pw: { props: { input: 'password' } } },
  })) {
    d.pages[0]!.root.children = [
      {
        id: 'e1',
        kind: 'instance',
        name: 'e1',
        slot: {},
        component: 'extra',
        overrides,
      } as never,
    ]
    const asSite = validateSite(d, reg)
    say(
      `(c) extra piece, ${name}`,
      `site rules: ${asSite.length ? show(asSite) : 'accepted'} | surface rules (kind listed, document rule left out): ${noDoc(surfaceProblems(d, reg, PI)).length ? show(noDoc(surfaceProblems(d, reg, PI))) : 'NOT refused'}`,
    )
  }
}

// (d) and (e): what compileSurface does with it. With the one rule `surface.document` relaxed (see the note), this prints the drawing.
const e = compileSurface(doc0(), { registry: reg, profile: PI })
say(
  '(e) compileSurface of the document with components and an instance (profile with instance)',
  e.ok ? 'OK' : show(e.problems),
)
const withInst = doc0()
withInst.pages[0]!.root.children = [inst('i1') as never]
const e2 = compileSurface(withInst, { registry: reg, profile: PI })
say(
  '(e) compileSurface, instance on the page',
  e2.ok ? 'OK' : show(e2.problems),
)
const made = createSurface({
  registry: reg,
  profile: PI,
  document: withInst,
  id: 's1',
} as never) as {
  ok: boolean
  problems?: Problem[]
}
say(
  '(e) createSurface with that document',
  made.ok ? 'OK' : show(made.problems!),
)
// the ids the same drawing gives in a site page (compileSurface shares `prepare` and `siteElement`)
const site2 = compilePage(withInst, 'home', {
  registry: reg,
  mode: 'measure',
} as never) as never as {
  ok: boolean
  html?: string
}
say(
  '(d) ids in the unrolled page drawing (site mode, same unroll)',
  [...(site2.html ?? '').matchAll(/id="([^"]+)"/g)].map(m => m[1]),
)

// the surface's own full state, with the ids a mount would receive
if (made.ok) {
  const snap = (
    made as never as {
      surface: { snapshot(): { nodes: Record<string, unknown> } }
    }
  ).surface.snapshot()
  say('(d) surface snapshot ids', Object.keys(snap.nodes))
}

// (g) the outline spelling
const sg = createSurface({
  registry: reg,
  profile: PI,
  look: structuredClone(LOOK),
  id: 'g',
} as never) as never as {
  ok: boolean
  surface: {
    stream(o: { spelling: 'outline' | 'core' }): {
      write(t: string): unknown
      close(): unknown
    }
  }
}
if (sg.ok) {
  const st = sg.surface.stream({ spelling: 'outline' })
  const lines = [
    'instance.i1 component=card',
    'instance.i2 $component=card',
    'instance.i3 component=card $component=card',
  ]
  for (const l of lines)
    say(`(g) outline line: ${l}`, JSON.stringify([st.write(l + '\n')]))
  say('(g) close', JSON.stringify(st.close()))
}

// (g) again, on a surface whose document holds the piece (needs `surface.document` relaxed, as noted)
if (made.ok) {
  const st = (
    made as never as {
      surface: {
        stream(o: { spelling: 'outline' }): {
          write(t: string): unknown
          close(): unknown
        }
      }
    }
  ).surface.stream({ spelling: 'outline' })
  st.write(`instance.i2 $component=${card?.id}\n`)
  say(
    '(g2) outline `instance.i2 $component=<card id>` on a document that has the piece',
    JSON.stringify(st.close()),
  )
}
