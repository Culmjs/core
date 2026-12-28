import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { plan } from '@culmjs/core/ops'
import type { Op } from '@culmjs/core/ops'
import type { Registry, SiteDocument } from '@culmjs/core'
import { copyFixture } from '../fixtures.ts'
import { define } from '../fixtures/shader.ts'
import { derivedId } from '../../src/folder/ids.ts'
import { loadFiles, loadFolder, readProject } from '../../src/folder/load.ts'
import { parseFile } from '../../src/folder/jsonc.ts'
import { loadPlugins } from '../../src/folder/plugins.ts'
import { expandShortForm, fileEdits } from '../../src/folder/write.ts'

const FIXTURE = resolve(
  dirname(fileURLToPath(import.meta.url)),
  '../fixtures/site-basic',
)
const base = await readProject(FIXTURE)
base.set('culm.json', '{"features":{"gpu":true}}')
const { registry } = await loadPlugins(FIXTURE, base)
// The same project with version 2 of the hero block: its lead is a level 3 heading.
const v2files = new Map(base)
v2files.set(
  'blocks/hero.json',
  base
    .get('blocks/hero.json')!
    .replace('"version": 1', '"version": 2')
    .replace('"level": "p"', '"level": "h3"'),
)
const registryV2 = (await loadPlugins(FIXTURE, v2files)).registry
const first = await loadFiles(base, registry)
const doc0 = first.doc!
const cid = doc0.components[0]!.id
const allergens = derivedId('pages/menu.json', ['root', 'children', 2])
const home = { page: 'home' }
const menu = { page: 'menu' }
const about = { page: 'about' }

type Edits = ReturnType<typeof fileEdits>
async function put(dir: string, e: Edits) {
  for (const [f, t] of Object.entries(e.write)) {
    await mkdir(dirname(join(dir, f)), { recursive: true })
    await writeFile(join(dir, f), t)
  }
  for (const f of e.remove) await rm(join(dir, f))
}
/** Copies the fixture, plans the operations, writes the edits, loads again. */
async function run(
  ops: Op[],
  prep?: (dir: string) => Promise<void>,
  /** the registry the batch is planned and written with; the folder is loaded with `registry` first */
  reg: Registry = registry,
) {
  const dir = await copyFixture('site-basic')
  await prep?.(dir)
  const loaded = await loadFolder(dir, registry)
  assert.deepEqual(loaded.problems, [])
  const planned = plan(loaded.doc!, reg, {
    site: 'site',
    baseRevision: 0,
    key: 'k',
    ops,
  })
  assert.ok(planned.ok, JSON.stringify(planned))
  const edits = fileEdits(loaded.doc!, planned.doc, loaded, reg)
  assert.deepEqual(edits.problems, [])
  // culm.json is the person's: no batch writes or removes it
  assert.ok(
    ![...Object.keys(edits.write), ...edits.remove].some(
      f => f.toUpperCase().toLowerCase() === 'culm.json',
    ),
  )
  await put(dir, edits)
  const again = await loadFolder(dir, reg)
  return { dir, loaded, planned, edits, again }
}
const read = (dir: string, f: string) => readFile(join(dir, f), 'utf8')
const linesChanged = (a: string, b: string) => {
  const x = a.split('\n')
  const y = b.split('\n')
  return Math.max(
    x.filter(l => !y.includes(l)).length,
    y.filter(l => !x.includes(l)).length,
  )
}

const CASES: [name: string, ops: Op[]][] = [
  [
    'add',
    [
      {
        op: 'add',
        tree: home,
        parent: 'homeroot',
        index: 1,
        node: { kind: 'text', props: { level: 'p', runs: [{ text: 'New' }] } },
      },
    ],
  ],
  ['remove', [{ op: 'remove', tree: menu, id: 'visit2' }]],
  [
    'replace',
    [
      {
        op: 'replace',
        tree: home,
        id: 'intro',
        node: {
          kind: 'button',
          props: { label: 'New', link: { url: 'https://example.com/' } },
        },
      },
    ],
  ],
  [
    'setStyle with a list',
    [
      {
        op: 'setStyle',
        tree: home,
        id: 'homeroot',
        layer: 'has',
        list: [{ child: 'text', decl: { gap: 4 } }],
      },
    ],
  ],
  [
    'move',
    [{ op: 'move', tree: menu, id: 'cards1', parent: 'menuroot', index: 2 }],
  ],
  [
    'setProps',
    [{ op: 'setProps', tree: home, id: 'intro', props: { level: 'h2' } }],
  ],
  ['setText', [{ op: 'setText', tree: home, id: 'intro', text: 'Hello' }]],
  [
    'setStyle',
    [
      {
        op: 'setStyle',
        tree: home,
        id: 'intro',
        layer: 'base',
        decl: { size: 22 },
      },
    ],
  ],
  [
    'setHidden',
    [
      {
        op: 'setHidden',
        tree: home,
        id: 'intro',
        layout: 'phone',
        hidden: true,
      },
    ],
  ],
  ['setSlot', [{ op: 'setSlot', tree: home, id: 'intro', slot: { grow: 1 } }]],
  [
    'setRequired',
    [{ op: 'setRequired', tree: home, id: 'intro', required: true }],
  ],
  [
    'bindData',
    [
      {
        op: 'bindData',
        tree: menu,
        id: 'cards1.list',
        repeat: { source: 'menu', max: 3 },
      },
    ],
  ],
  [
    'setStates',
    [
      {
        op: 'setStates',
        tree: home,
        id: 'intro',
        state: [{ name: 'mode', values: 'on-off', initial: 'off' }],
      },
    ],
  ],
  [
    'setMotion',
    [
      {
        op: 'setMotion',
        tree: about,
        id: 'abouttitle',
        motion: { trigger: 'load', effect: 'rise' },
      },
    ],
  ],
  [
    'insertBlock',
    [
      {
        op: 'insertBlock',
        tree: home,
        parent: 'homeroot',
        index: 2,
        block: 'hero',
        look: 'plain',
        settings: { title: 'Second' },
        id: 'hero2',
      },
    ],
  ],
  [
    'setBlockSetting',
    [
      {
        op: 'setBlockSetting',
        tree: home,
        id: 'hero1',
        key: 'title',
        value: 'Warm bread',
      },
    ],
  ],
  ['updateBlock', [{ op: 'updateBlock', tree: home, id: 'hero1' }]],
  [
    'makeComponent',
    [
      {
        op: 'makeComponent',
        tree: home,
        id: 'intro',
        component: 'introc',
        name: 'Intro card',
      },
    ],
  ],
  [
    'setInstance',
    [
      { op: 'setInstance', tree: about, id: 'visit3', set: { note: 'Late' } },
      { op: 'setInstance', tree: home, id: 'visit1', set: { note: 'Early' } },
    ],
  ],
  ['detach', [{ op: 'detach', tree: menu, id: 'visit2' }]],
  [
    'removeComponent',
    [
      { op: 'detach', tree: home, id: 'visit1' },
      { op: 'detach', tree: menu, id: 'visit2' },
      { op: 'detach', tree: about, id: 'visit3' },
      { op: 'removeComponent', component: cid },
    ],
  ],
  ['addPage', [{ op: 'addPage', title: 'Contact', slug: '/contact' }]],
  ['removePage', [{ op: 'removePage', page: 'about' }]],
  [
    'setPage',
    [{ op: 'setPage', page: 'menu', title: 'Our menu', inFooter: true }],
  ],
  ['movePage', [{ op: 'movePage', page: 'about', index: 0 }]],
  [
    'setSite',
    [
      {
        op: 'setSite',
        name: 'Renamed',
        languages: [{ code: 'en' }, { code: 'fr' }],
      },
    ],
  ],
  ['setLook', [{ op: 'setLook', look: { ...doc0.look, brand: '#cc3300' } }]],
  [
    'setSiteStyles',
    [{ op: 'setSiteStyles', styles: { textRange: { min: 10, max: 90 } } }],
  ],
  ['setFonts', [{ op: 'setFonts', fonts: ['sys:sans'] }]],
  ['addCustomEffect', [define]],
]

test('the table has 30 cases, each of its own name', () => {
  assert.equal(CASES.length, 30)
  assert.equal(new Set(CASES.map(c => c[0])).size, 30)
})

// The order of `components` is not meaningful (the loader lists pieces by path order of first use), so both sides are sorted by id.
const byId = (d: SiteDocument) => ({
  ...d,
  components: [...d.components].sort((a, b) => (a.id < b.id ? -1 : 1)),
})
for (const [name, ops] of CASES)
  test(`${name}: plan, write, load again gives the planned document`, async () => {
    const r = await run(
      ops,
      undefined,
      name === 'updateBlock' ? registryV2 : registry,
    )
    if (name === 'updateBlock')
      assert.notDeepEqual(
        r.planned.doc,
        r.loaded.doc,
        'the case changes the document',
      )
    assert.deepEqual(r.again.problems, [])
    assert.deepEqual(byId(r.again.doc!), byId(r.planned.doc as SiteDocument))
  })

test('a load and write with no change returns no edits', () => {
  const e = fileEdits(doc0, doc0, first, registry)
  assert.deepEqual(e, { write: {}, remove: [], notes: [], problems: [] })
})

test('a change to one field touches one line of one file', async () => {
  const r = await run([
    { op: 'setText', tree: home, id: 'intro', text: 'Hello there' },
  ])
  assert.deepEqual(Object.keys(r.edits.write), ['pages/home.json'])
  assert.deepEqual(r.edits.remove, [])
  const was = base.get('pages/home.json')!
  const now = r.edits.write['pages/home.json']!
  assert.equal(linesChanged(was, now), 1)
  assert.ok(now.includes('"text": "Hello there"'))
})

test('an added node is written with its id; a reorder writes ids on every sibling that had a derived one', async () => {
  const a = await run([
    {
      op: 'add',
      tree: home,
      parent: 'homeroot',
      index: 1,
      node: { kind: 'text', props: { level: 'p', runs: [{ text: 'New' }] } },
    },
  ])
  const added = a.planned.ok && a.planned.created[0]!.id
  assert.ok(added)
  assert.ok(a.edits.write['pages/home.json']!.includes(`"id": "${added}"`))
  assert.ok(a.again.map.origin(home, added as string)?.written)

  const m = await run([
    { op: 'move', tree: menu, id: 'cards1', parent: 'menuroot', index: 2 },
  ])
  const text = m.edits.write['pages/menu.json']!
  assert.ok(text.includes(`"id": "${allergens}"`))
  assert.ok(m.again.map.origin(menu, allergens)?.written)
  assert.deepEqual(
    m.again.doc!.pages[1]!.root.children!.map(c => c.id),
    ['visit2', allergens, 'cards1'],
  )
})

test('changing an inner part of a short form rewrites it expanded and returns an "expanded" note naming the node', async () => {
  const r = await run([
    { op: 'setProps', tree: home, id: 'hero1.lead', props: { level: 'h3' } },
  ])
  assert.equal(r.edits.notes.length, 1)
  assert.equal(r.edits.notes[0]!.kind, 'expanded')
  assert.deepEqual(r.edits.notes[0]!.ids, ['hero1'])
  assert.equal(r.again.map.origin(home, 'hero1.lead')?.form, 'node')
  assert.equal(r.again.map.origin(home, 'hero1')?.form, 'node')
  assert.deepEqual(r.again.doc, r.planned.doc)
})

test('a change a setting of a short form can hold stays a short form', async () => {
  const r = await run([
    {
      op: 'setBlockSetting',
      tree: home,
      id: 'hero1',
      key: 'title',
      value: 'Warm bread',
    },
  ])
  assert.deepEqual(r.edits.notes, [])
  assert.equal(r.again.map.origin(home, 'hero1')?.form, 'short')
  assert.equal(
    linesChanged(
      base.get('pages/home.json')!,
      r.edits.write['pages/home.json']!,
    ),
    1,
  )
})

test('a change addressed to a component tree edits the piece file, so all three pages change', async () => {
  const r = await run([
    {
      op: 'setText',
      tree: { component: cid },
      id: 'heading',
      text: 'Come and visit',
    },
  ])
  assert.deepEqual(Object.keys(r.edits.write), ['pieces/visit-card.json'])
  assert.ok(r.edits.write['pieces/visit-card.json']!.includes('Come and visit'))
  assert.deepEqual(r.again.doc, r.planned.doc)
  const text = JSON.stringify(r.again.doc!.components[0])
  assert.ok(text.includes('Come and visit'))
})

test('setInstance edits the keys of that one use', async () => {
  const r = await run([
    { op: 'setInstance', tree: about, id: 'visit3', set: { note: 'Late' } },
  ])
  assert.deepEqual(Object.keys(r.edits.write), ['pages/about.json'])
  assert.equal(
    linesChanged(
      base.get('pages/about.json')!,
      r.edits.write['pages/about.json']!,
    ),
    1,
  )
  assert.equal(
    (r.again.doc!.pages[2]!.root.children![2] as { set?: { note?: string } })
      .set?.note,
    'Late',
  )
  const k = await run([
    { op: 'setInstance', tree: home, id: 'visit1', set: { note: 'Early' } },
  ])
  assert.ok(k.edits.write['pages/home.json']!.includes('"note": "Early"'))
})

test('cache round-trips through setPage and setSite, false included, and null removes it', async () => {
  const fileOf = async (dir: string, file: string) =>
    parseFile(await read(dir, file)).value as { cache?: unknown }
  for (const cache of [false, 60]) {
    const set = await run([
      { op: 'setPage', page: 'menu', cache },
      { op: 'setSite', cache },
    ])
    assert.equal((await fileOf(set.dir, 'pages/menu.json')).cache, cache)
    assert.equal((await fileOf(set.dir, 'site.json')).cache, cache)
    assert.equal(set.again.doc!.cache, cache)
    assert.equal(set.again.doc!.pages.find(p => p.id === 'menu')!.cache, cache)
  }
  const gone = await run(
    [
      { op: 'setPage', page: 'menu', cache: null },
      { op: 'setSite', cache: null },
    ],
    async dir => {
      for (const [file, key] of [
        ['pages/menu.json', '"id"'],
        ['site.json', '"name"'],
      ] as const) {
        const f = join(dir, file)
        const was = await readFile(f, 'utf8')
        await writeFile(f, was.replace(key, `"cache": false,\n  ${key}`))
      }
    },
  )
  for (const f of ['pages/menu.json', 'site.json'])
    assert.ok(!('cache' in (await fileOf(gone.dir, f))), f)
})

test('dnsPrefetch round-trips through setPage and setSite, false included, and null removes it', async () => {
  const fileOf = async (dir: string, file: string) =>
    parseFile(await read(dir, file)).value as { dnsPrefetch?: unknown }
  const set = await run([
    { op: 'setPage', page: 'menu', dnsPrefetch: true },
    { op: 'setSite', dnsPrefetch: false },
  ])
  assert.equal((await fileOf(set.dir, 'pages/menu.json')).dnsPrefetch, true)
  assert.equal((await fileOf(set.dir, 'site.json')).dnsPrefetch, false)
  assert.equal(set.again.doc!.dnsPrefetch, false)
  const gone = await run([{ op: 'setSite', dnsPrefetch: null }], async dir => {
    const f = join(dir, 'site.json')
    const was = await readFile(f, 'utf8')
    await writeFile(f, was.replace('"name"', '"dnsPrefetch": false,\n  "name"'))
  })
  assert.ok(!('dnsPrefetch' in (await fileOf(gone.dir, 'site.json'))))
})

test('a page group round-trips through setPage, and null removes it', async () => {
  const set = await run([{ op: 'setPage', page: 'menu', group: 'Food' }])
  assert.equal(set.again.doc!.pages.find(p => p.id === 'menu')!.group, 'Food')
  const gone = await run([{ op: 'setPage', page: 'menu', group: null }])
  assert.ok(!('group' in gone.again.doc!.pages.find(p => p.id === 'menu')!))
  const out = await run([{ op: 'setPage', page: 'menu', search: false }])
  assert.equal(out.again.doc!.pages.find(p => p.id === 'menu')!.search, false)
})

test('redirects round-trip through setSite and site.json, and null removes them', async () => {
  const redirects = { '/old.html': '/menu', '/a': 'https://x.org/' }
  const set = await run([{ op: 'setSite', redirects }])
  assert.deepEqual(set.again.doc!.redirects, redirects)
  const gone = await run([{ op: 'setSite', redirects: null }], async dir => {
    const f = join(dir, 'site.json')
    const was = await readFile(f, 'utf8')
    await writeFile(
      f,
      was.replace('"name"', '"redirects": { "/a": "/menu" },\n  "name"'),
    )
  })
  assert.doesNotMatch(await read(gone.dir, 'site.json'), /redirects/)
})

test('a page file without inMenu is not in the menu, and putting the page there writes the key', async () => {
  const silent = async (dir: string) => {
    const f = join(dir, 'pages/menu.json')
    const was = await readFile(f, 'utf8')
    await writeFile(f, was.replace(/\s*"inMenu": \w+,/, ''))
  }
  const page = (r: Awaited<ReturnType<typeof run>>) =>
    r.again.doc!.pages.find(p => p.id === 'menu')!
  const raw = async (dir: string) =>
    parseFile(await read(dir, 'pages/menu.json')).value as object
  const renamed = await run(
    [{ op: 'setPage', page: 'menu', title: 'Food' }],
    silent,
  )
  assert.equal(page(renamed).inMenu, false)
  assert.ok(!('inMenu' in (await raw(renamed.dir))))
  const put = await run([{ op: 'setPage', page: 'menu', inMenu: true }], silent)
  assert.equal(page(put).inMenu, true)
  assert.equal(((await raw(put.dir)) as { inMenu?: boolean }).inMenu, true)
})

test('print round-trips through setSite, and null removes the key', async () => {
  const site = async (dir: string) =>
    parseFile(await read(dir, 'site.json')).value as { print?: unknown }
  const set = await run([{ op: 'setSite', print: true }])
  assert.equal((await site(set.dir)).print, true)
  assert.equal(set.again.doc!.print, true)
  const gone = await run([{ op: 'setSite', print: null }], async dir => {
    const f = join(dir, 'site.json')
    const was = await readFile(f, 'utf8')
    await writeFile(f, was.replace('"name"', '"print": true,\n  "name"'))
  })
  assert.ok(!('print' in (await site(gone.dir))))
})

test('a page made from each row round-trips through setPage and the files, and null makes it one page again', async () => {
  const set = await run([
    {
      op: 'setPage',
      page: 'about',
      each: 'menu',
      slug: '/bread/{name}',
      title: '{name}',
    },
  ])
  const page = (d: SiteDocument) => d.pages.find(p => p.id === 'about')!
  assert.deepEqual(set.again.problems, [])
  assert.equal(page(set.again.doc!).each, 'menu')
  assert.equal(page(set.again.doc!).slug, '/bread/{name}')
  // the pages it is built into are never files
  assert.deepEqual(Object.keys(set.edits.write), ['pages/about.json'])
  const back = await run([
    {
      op: 'setPage',
      page: 'about',
      each: null,
      slug: '/about',
      title: 'About',
    },
  ])
  assert.ok(!('each' in page(back.again.doc!)))
})

test('what a page says of itself round-trips through setPage, setSite and the files, and null removes it', async () => {
  const about = {
    description: 'What we bake',
    image: 'share.png',
    jsonLd: { '@context': 'https://schema.org', '@type': 'Menu' },
    lang: 'fa',
    translationOf: 'about',
    titleOnly: true as const,
    notFound: true as const,
  }
  const languages = [{ code: 'en' }, { code: 'fa', name: 'فارسی' }]
  const keys = Object.keys(about)
  const fileOf = async (dir: string, file: string) =>
    parseFile(await read(dir, file)).value as Record<string, unknown>
  const picked = (o: object) =>
    Object.fromEntries(Object.entries(o).filter(([k]) => keys.includes(k)))
  const set = await run([
    { op: 'setSite', languages },
    { op: 'setPage', page: 'menu', ...about },
    { op: 'setSite', url: 'https://example.org' },
  ])
  assert.deepEqual(picked(await fileOf(set.dir, 'pages/menu.json')), about)
  assert.equal((await fileOf(set.dir, 'site.json')).url, 'https://example.org')
  assert.equal(set.again.doc!.url, 'https://example.org')
  assert.deepEqual(
    picked(set.again.doc!.pages.find(p => p.id === 'menu')!),
    about,
  )
  const gone = await run([
    { op: 'setSite', languages },
    { op: 'setPage', page: 'menu', ...about },
    {
      op: 'setPage',
      page: 'menu',
      description: null,
      image: null,
      jsonLd: null,
      lang: null,
      translationOf: null,
      titleOnly: null,
      notFound: null,
    },
    { op: 'setSite', url: 'https://example.org' },
    { op: 'setSite', url: null },
  ])
  assert.deepEqual(picked(await fileOf(gone.dir, 'pages/menu.json')), {})
  assert.ok(!('url' in (await fileOf(gone.dir, 'site.json'))))
})

test('navLabel round-trips through setPage, the file and a null that removes it', async () => {
  const fileOf = async (dir: string) =>
    parseFile(await read(dir, 'pages/menu.json')).value as { navLabel?: string }
  const pageOf = (r: Awaited<ReturnType<typeof run>>) =>
    r.again.doc!.pages.find(p => p.id === 'menu')!
  const set = await run([{ op: 'setPage', page: 'menu', navLabel: 'Eat' }])
  assert.equal((await fileOf(set.dir)).navLabel, 'Eat')
  assert.equal(pageOf(set).navLabel, 'Eat')
  const gone = await run(
    [{ op: 'setPage', page: 'menu', navLabel: null }],
    async dir => {
      const f = join(dir, 'pages/menu.json')
      await writeFile(
        f,
        (await readFile(f, 'utf8')).replace(
          '"id"',
          '"navLabel": "Eat",\n  "id"',
        ),
      )
    },
  )
  assert.ok(!('navLabel' in (await fileOf(gone.dir))))
  assert.equal(pageOf(gone).navLabel, undefined)
})

test('addPage writes pages/<slug>.json ("/a/b" -> pages/a-b.json, "/" -> pages/home.json) and adds it to the pages list; a name that exists gets -2', async () => {
  const a = await run([
    { op: 'addPage', title: 'Deep', slug: '/a/b', page: 'ab' },
  ])
  assert.ok(a.edits.write['pages/a-b.json'])
  assert.ok(a.edits.write['site.json']!.includes('"a-b.json"'))
  assert.deepEqual(a.edits.remove, [])
  assert.equal(a.again.doc!.pages.at(-1)!.id, 'ab')

  const free = async (dir: string) => {
    await rm(join(dir, 'pages/home.json'))
    const s = await read(dir, 'site.json')
    await writeFile(join(dir, 'site.json'), s.replace('"home.json", ', ''))
  }
  const h = await run(
    [{ op: 'addPage', title: 'Home', slug: '/', page: 'h2' }],
    free,
  )
  assert.ok(h.edits.write['pages/home.json'])

  const two = await run([
    { op: 'setPage', page: 'menu', slug: '/other' },
    { op: 'addPage', title: 'Menu again', slug: '/menu', page: 'm2' },
  ])
  assert.ok(two.edits.write['pages/menu-2.json'])
  assert.equal(two.again.doc!.pages.at(-1)!.slug, '/menu')
})

test('removePage removes the file and the name; movePage edits only the list', async () => {
  const r = await run([{ op: 'removePage', page: 'about' }])
  assert.deepEqual(r.edits.remove, ['pages/about.json'])
  assert.ok(!r.edits.write['site.json']!.includes('about.json'))
  assert.deepEqual(
    r.again.doc!.pages.map(p => p.id),
    ['home', 'menu'],
  )

  const m = await run([{ op: 'movePage', page: 'about', index: 0 }])
  assert.deepEqual(Object.keys(m.edits.write), ['site.json'])
  assert.deepEqual(m.edits.remove, [])
  assert.deepEqual(
    m.again.doc!.pages.map(p => p.id),
    ['about', 'home', 'menu'],
  )
})

test('makeComponent writes pieces/<component id>.json and replaces the node with a use; removeComponent removes the file', async () => {
  const r = await run([
    {
      op: 'makeComponent',
      tree: home,
      id: 'intro',
      component: 'introc',
      name: 'Intro card',
    },
  ])
  assert.ok(r.edits.write['pieces/introc.json'])
  assert.ok(
    r.edits.write['pages/home.json']!.includes(
      '"use": "../pieces/introc.json"',
    ),
  )
  assert.equal(r.again.map.origin(home, 'intro')?.form, 'use')

  const d = await run(CASES.find(c => c[0] === 'removeComponent')![1])
  assert.deepEqual(d.edits.remove, ['pieces/visit-card.json'])
  assert.equal(d.again.doc!.components.length, 0)
})

test('a new piece takes a free file name', async () => {
  let was = ''
  const r = await run(
    [
      {
        op: 'makeComponent',
        tree: home,
        id: 'intro',
        component: 'card',
        name: 'Card',
      },
    ],
    async dir => {
      const t = (await read(dir, 'pieces/visit-card.json')).replace(
        '"settings"',
        '"id": "promo",\n  "settings"',
      )
      await writeFile(join(dir, 'pieces/card.json'), t)
      await rm(join(dir, 'pieces/visit-card.json'))
      for (const f of ['home', 'menu', 'about'].map(n => `pages/${n}.json`))
        await writeFile(
          join(dir, f),
          (await read(dir, f)).replaceAll('visit-card.json', 'card.json'),
        )
      was = t
    },
  )
  assert.equal(await read(r.dir, 'pieces/card.json'), was)
  assert.ok(r.edits.write['pieces/card-2.json'])
  assert.ok(!r.edits.write['pieces/card.json'])
  assert.deepEqual(r.again.problems, [])
  assert.deepEqual(r.again.doc!.components.map(c => c.id).sort(), [
    'card',
    'promo',
  ])
})

test('comments and key order of every untouched part of an edited file are unchanged', async () => {
  const r = await run([
    { op: 'setText', tree: home, id: 'intro', text: 'Changed' },
    { op: 'setPage', page: 'home', title: 'Start' },
    {
      op: 'setStyle',
      tree: home,
      id: 'intro',
      layer: 'base',
      decl: { size: 20 },
    },
  ])
  const was = base.get('pages/home.json')!
  const now = r.edits.write['pages/home.json']!
  const comments = (t: string) =>
    t.split('\n').filter(l => l.trim().startsWith('//'))
  assert.deepEqual(comments(now), comments(was))
  const keys = (t: string) => Object.keys(parseFile(t).value as object)
  assert.deepEqual(keys(now), keys(was))
  const root = (t: string) =>
    Object.keys((parseFile(t).value as { root: object }).root)
  assert.deepEqual(root(now), root(was))
})

test('CRLF line endings are kept', async () => {
  const crlf = (t: string) => t.replace(/\n/g, '\r\n')
  const files = new Map(base)
  files.set('pages/home.json', crlf(base.get('pages/home.json')!))
  const l = await loadFiles(files, registry)
  const p = plan(l.doc!, registry, {
    site: 's',
    baseRevision: 0,
    key: 'k',
    ops: [
      {
        op: 'add',
        tree: home,
        parent: 'homeroot',
        index: 0,
        node: { kind: 'text', props: { level: 'p', runs: [{ text: 'x' }] } },
      },
    ],
  })
  assert.ok(p.ok)
  const e = fileEdits(l.doc!, p.doc, l, registry)
  const t = e.write['pages/home.json']!
  assert.ok(!/[^\r]\n/.test(t))
})

test('an edit that cannot be made is a located problem and nothing is written', () => {
  const broken = {
    ...first,
    files: first.files.map(f =>
      f.path === 'pages/home.json' ? { ...f, text: f.text + '\n}' } : f,
    ),
  }
  const p = plan(doc0, registry, {
    site: 's',
    baseRevision: 0,
    key: 'k',
    ops: [{ op: 'setText', tree: home, id: 'intro', text: 'x' }],
  })
  assert.ok(p.ok)
  const e = fileEdits(doc0, p.doc, broken, registry)
  assert.deepEqual(e.write, {})
  assert.deepEqual(e.remove, [])
  assert.equal(e.problems.length, 1)
  assert.equal(e.problems[0]!.file, 'pages/home.json')
})

test('expandShortForm rewrites one short form as nodes and leaves the rest of the file', async () => {
  const text = base.get('pages/home.json')!
  const out = expandShortForm(
    text,
    ['root', 'children', 0],
    registry,
    'pages/home.json',
  )
  assert.ok(out)
  const was = parseFile(text).value as { root: { children: unknown[] } }
  const now = parseFile(out).value as {
    root: { children: { id: string; kind: string; children: unknown[] }[] }
  }
  assert.equal(now.root.children[0]!.id, 'hero1')
  assert.equal(now.root.children[0]!.kind, 'column')
  assert.ok(now.root.children[0]!.children.length > 0)
  assert.deepEqual(now.root.children.slice(1), was.root.children.slice(1))
  assert.ok(
    out.startsWith(
      text.slice(0, text.lastIndexOf('{', text.indexOf('"block"'))),
    ),
  )
  assert.ok(
    out.endsWith(
      text.slice(text.indexOf('},\n      {\n        "id": "intro"') + 1),
    ),
  )
  const files = new Map(base)
  files.set('pages/home.json', out)
  const again = await loadFiles(files, registry)
  assert.deepEqual(again.problems, [])
  assert.deepEqual(again.doc, first.doc)
  assert.equal(
    expandShortForm(text, ['root', 'children', 1], registry),
    undefined,
  )
})

test('a node name on a use of a piece with a setting called name is a located problem, and nothing is written', async () => {
  const dir = await copyFixture('site-basic')
  const piece = base
    .get('pieces/visit-card.json')!
    .replace(
      '"settings": [',
      '"settings": [\n    { "key": "name", "label": "Name", "type": "text", "part": "heading", "field": "text" },',
    )
  await writeFile(join(dir, 'pieces/visit-card.json'), piece)
  const loaded = await loadFolder(dir, registry)
  assert.deepEqual(loaded.problems, [])
  const p = plan(loaded.doc!, registry, {
    site: 's',
    baseRevision: 0,
    key: 'k',
    ops: [
      {
        op: 'setProps',
        tree: home,
        id: 'visit1',
        props: {},
        name: 'Front card',
      },
    ],
  })
  assert.ok(p.ok, JSON.stringify(p))
  const e = fileEdits(loaded.doc!, p.doc, loaded, registry)
  assert.deepEqual(e.write, {})
  assert.equal(e.problems.length, 1)
  assert.equal(e.problems[0]!.file, 'pages/home.json')
  assert.match(e.problems[0]!.message, /setting called name/)
  // a value of that setting still goes to its key
  const q = plan(loaded.doc!, registry, {
    site: 's',
    baseRevision: 0,
    key: 'k',
    ops: [{ op: 'setInstance', tree: home, id: 'visit1', set: { name: 'Hi' } }],
  })
  assert.ok(q.ok)
  const f = fileEdits(loaded.doc!, q.doc, loaded, registry)
  assert.deepEqual(f.problems, [])
  assert.ok(f.write['pages/home.json']!.includes('"name": "Hi"'))
})

test('moving one element leaves every other sibling and every comment where it was', async () => {
  const wasMenu = base.get('pages/menu.json')!
  // to the end
  const end = await run([
    { op: 'move', tree: menu, id: 'cards1', parent: 'menuroot', index: 2 },
  ])
  const a = end.edits.write['pages/menu.json']!
  const note =
    '// This node has no written id: the loader derives one and reports a notice.'
  assert.ok(
    a.includes('{ "use": "../pieces/visit-card.json", "id": "visit2" },'),
  )
  assert.match(
    a,
    new RegExp(
      note.replace(/[/.:]/g, '\\$&') + '\\n\\s*\\{\\n\\s*"kind": "text"',
    ),
  )
  assert.equal(a.split(note).length, 2)
  // the moved element keeps its own formatting
  assert.ok(
    a.includes(
      '"block": "cards",\n        "id": "cards1",\n        "source": "menu",',
    ),
  )
  // to the front: the one with the comment moves
  const front = await run([
    { op: 'move', tree: menu, id: allergens, parent: 'menuroot', index: 0 },
  ])
  const b = front.edits.write['pages/menu.json']!
  assert.match(
    b,
    new RegExp(
      note.replace(/[/.:]/g, '\\$&') + '\\n\\s*\\{\\n\\s*"kind": "text"',
    ),
  )
  assert.ok(b.indexOf(note) < b.indexOf('"block": "cards"'))
  assert.ok(
    b.includes('{ "use": "../pieces/visit-card.json", "id": "visit2" },') ||
      b.includes('{ "use": "../pieces/visit-card.json", "id": "visit2" }'),
  )
  assert.ok(
    b.includes('"source": "menu",\n        "heading": "Today\'s bakes"'),
  )
  assert.deepEqual(front.again.doc, front.planned.doc)
  assert.equal(linesChanged(wasMenu, b) > 0, true)
})

test("swapping two siblings leaves each one's text byte for byte the same", async () => {
  const was = base.get('pages/menu.json')!
  const r = await run([
    { op: 'move', tree: menu, id: 'visit2', parent: 'menuroot', index: 0 },
  ])
  const now = r.edits.write['pages/menu.json']!
  const use = '{ "use": "../pieces/visit-card.json", "id": "visit2" }'
  assert.ok(now.includes(use + ','))
  const cards = was.slice(
    was.indexOf('{\n        "block": "cards"'),
    was.indexOf('      { "use"'),
  )
  assert.ok(now.includes(cards.trimEnd().replace(/,$/, '')))
  assert.deepEqual(r.again.doc, r.planned.doc)
})

test('a block of another kind keeps the text of the blocks in it, and the comments', async () => {
  const kid = '{ "id": "d", "kind": "text", "text": "In" } // short, on purpose'
  const block = `{
        // why this block is here
        "id": "c",
        "kind": "column", // stacked
        "children": [
          // the first of them
          ${kid.replace(' //', ', //')}
          { "kind": "text", "text": "No id" },
          { "use": "../pieces/visit-card.json", "id": "visit9" }
        ]
      },
      `
  const at = '{\n        "id": "intro"'
  const prep = async (dir: string) => {
    const f = join(dir, 'pages/home.json')
    const t = await readFile(f, 'utf8')
    assert.ok(t.includes(at))
    await writeFile(f, t.replace(at, block + at))
  }
  // a grid gives its blocks another slot, and a new name is not asked for
  for (const kind of ['row', 'grid', 'box']) {
    const node = { kind, props: kind === 'grid' ? { cols: 2 } : {} } as never
    const r = await run([{ op: 'replace', tree: home, id: 'c', node }], prep)
    const now = r.edits.write['pages/home.json']!
    assert.deepEqual(r.again.problems, [], kind)
    assert.deepEqual(r.again.doc, r.planned.doc, kind)
    for (const x of [
      '// why this block is here',
      `"kind": "${kind}", // stacked`,
      '// the first of them',
      '// short, on purpose',
      '"text": "In"',
      '"text": "No id"',
    ])
      assert.ok(now.includes(x), `${kind}: ${x}\n${now}`)
    if (kind === 'row') assert.ok(now.includes(kid.replace(' //', ', //')))
  }
})

test('an add at an index above 0 leaves the sibling before it unchanged', async () => {
  const was = base.get('pages/home.json')!
  const intro = was.slice(
    was.indexOf('{\n        "id": "intro"'),
    was.indexOf('      { "use"'),
  )
  const r = await run([
    {
      op: 'add',
      tree: home,
      parent: 'homeroot',
      index: 2,
      node: { kind: 'text', props: { level: 'p', runs: [{ text: 'New' }] } },
    },
  ])
  assert.ok(
    r.edits.write['pages/home.json']!.includes(
      intro.trimEnd().replace(/,$/, ''),
    ),
  )
  assert.ok(
    r.edits.write['pages/home.json']!.includes(
      '{ "use": "../pieces/visit-card.json", "id": "visit1" }',
    ),
  )
})

test('a moved element takes its trailing comment and the block comment above it, and a file with a byte order mark is sliced, not re-serialised', async () => {
  const note =
    '// This node has no written id: the loader derives one and reports a notice.'
  let menuText = base.get('pages/menu.json')!
  assert.ok(menuText.includes(note))
  menuText = menuText
    .replace(note, note + '\n      /* block above */')
    .replace(
      '"heading": "Today\'s bakes"\n      },',
      '"heading": "Today\'s bakes"\n      }, // card note',
    )
  const files = new Map(base)
  files.set('pages/menu.json', '\uFEFF' + menuText)
  const l = await loadFiles(files, registry)
  assert.deepEqual(l.problems, [])
  const go = async (id: string, index: number) => {
    const p = plan(l.doc!, registry, {
      site: 's',
      baseRevision: 0,
      key: 'k',
      ops: [{ op: 'move', tree: menu, id, parent: 'menuroot', index }],
    })
    assert.ok(p.ok)
    const e = fileEdits(l.doc!, p.doc, l, registry)
    assert.deepEqual(e.problems, [])
    const again = await loadFiles(
      new Map([...files, ...Object.entries(e.write)]),
      registry,
    )
    assert.deepEqual(again.doc, p.doc)
    return e.write['pages/menu.json']!
  }
  const end = await go('cards1', 2)
  assert.ok(end.startsWith('\uFEFF'))
  assert.match(end, /"heading": "Today's bakes"\n {6}\} \/\/ card note/)
  assert.equal(end.split('card note').length, 2)
  const front = await go(allergens, 0)
  assert.match(
    front,
    new RegExp(
      `${note.replace(/[/.:]/g, '\\$&')}\\n {6}/\\* block above \\*/\\n {6}\\{`,
    ),
  )
  assert.ok(
    front.indexOf('/* block above */') < front.indexOf('"block": "cards"'),
  )
  assert.equal(front.split('block above').length, 2)
})

test('an add after an element whose comma follows a block comment still gives valid JSON', async () => {
  const t = base
    .get('pages/menu.json')!
    .replace(
      '"heading": "Today\'s bakes"\n      },',
      '"heading": "Today\'s bakes"\n      } /* c */,',
    )
  const files = new Map(base)
  files.set('pages/menu.json', t)
  const l = await loadFiles(files, registry)
  assert.deepEqual(l.problems, [])
  const p = plan(l.doc!, registry, {
    site: 's',
    baseRevision: 0,
    key: 'k',
    ops: [
      {
        op: 'add',
        tree: menu,
        parent: 'menuroot',
        index: 1,
        node: { kind: 'text', props: { level: 'p', runs: [{ text: 'x' }] } },
      },
    ],
  })
  assert.ok(p.ok)
  const e = fileEdits(l.doc!, p.doc, l, registry)
  assert.deepEqual(e.problems, [])
  assert.ok(e.write['pages/menu.json']!.includes('} /* c */,'))
  const again = await loadFiles(
    new Map([...files, ...Object.entries(e.write)]),
    registry,
  )
  assert.deepEqual(again.problems, [])
  assert.deepEqual(again.doc, p.doc)
})

test('unreferenced piece files load and removeComponent deletes them; setInstance and add preserve instance fields on use', async () => {
  const files = new Map(base)
  files.set(
    'pieces/extra.json',
    '{\n  "id": "extra",\n  "name": "Extra",\n  "settings": [],\n  "root": { "id": "exbox", "kind": "box", "children": [] }\n}\n',
  )
  const l = await loadFiles(files, registry)
  assert.deepEqual(l.problems, [])
  assert.ok(l.doc!.components.some(c => c.id === 'extra'))
  const rm = plan(l.doc!, registry, {
    site: 's',
    baseRevision: 0,
    key: 'k',
    ops: [{ op: 'removeComponent', component: 'extra' }],
  })
  assert.ok(rm.ok)
  assert.deepEqual(fileEdits(l.doc!, rm.doc, l, registry).remove, [
    'pieces/extra.json',
  ])

  const mod = plan(l.doc!, registry, {
    site: 's',
    baseRevision: 0,
    key: 'k2',
    ops: [
      {
        op: 'setHidden',
        tree: home,
        id: 'visit1',
        layout: 'phone',
        hidden: true,
      },
      {
        op: 'setInstance',
        tree: home,
        id: 'visit1',
        overrides: { heading: { props: { level: 'h3' } } },
      },
    ],
  })
  assert.ok(mod.ok, JSON.stringify(mod))
  const ed = fileEdits(l.doc!, mod.doc, l, registry)
  assert.deepEqual(ed.problems, [])
  assert.match(
    ed.write['pages/home.json']!,
    /"hide":\s*\{\s*"phone":\s*true\s*\}/,
  )
  assert.match(ed.write['pages/home.json']!, /"overrides":/)
  assert.ok(!ed.write['pages/home.json']!.includes('"kind": "instance"'))
  const again = await loadFiles(
    new Map([...files, ...Object.entries(ed.write)]),
    registry,
  )
  assert.deepEqual(again.problems, [])
  assert.deepEqual(again.doc, mod.doc)
})

test('setAgents is written to site.json, read back, and taken away again', async () => {
  const { dir, again } = await run([
    { op: 'setAgents', agents: { tools: true } },
  ])
  assert.deepEqual(again.problems, [])
  assert.deepEqual(again.doc!.agents, { tools: true })
  assert.match(await read(dir, 'site.json'), /"agents"/)
  const planned = plan(again.doc!, registry, {
    site: 'site',
    baseRevision: 0,
    key: 'k2',
    ops: [{ op: 'setAgents', agents: null }],
  })
  assert.ok(planned.ok)
  const edits = fileEdits(again.doc!, planned.doc, again, registry)
  assert.deepEqual(edits.problems, [])
  await put(dir, edits)
  assert.equal((await loadFolder(dir, registry)).doc!.agents, undefined)
  assert.doesNotMatch(await read(dir, 'site.json'), /"agents"/)
})

test('a bad agents value in site.json is a located problem there, never dropped', async () => {
  const dir = await copyFixture('site-basic')
  const path = join(dir, 'site.json')
  await writeFile(
    path,
    (await read(dir, 'site.json')).replace(
      '"name": "Basic",',
      '"name": "Basic",\n  "agents": null,',
    ),
  )
  const loaded = await loadFolder(dir, registry)
  const p = loaded.problems.find(p => p.path?.startsWith('agents'))
  assert.ok(p, JSON.stringify(loaded.problems))
  assert.equal((p as { file?: string }).file, 'site.json')
})

test('a tool on a component use is refused by the writer, never dropped', async () => {
  const loaded = await loadFolder(await copyFixture('site-basic'), registry)
  const tool = { name: 'go', description: 'Go.' }
  const menuRoot = (d: SiteDocument) => d.pages.find(p => p.id === 'menu')!.root
  const held = (d: SiteDocument) =>
    menuRoot(d).children!.find(n => n.id === 'visit2')!
  const refused = (after: SiteDocument) => {
    const e = fileEdits(loaded.doc!, after, loaded, registry)
    assert.deepEqual(e.write, {})
    assert.match(
      e.problems[0]?.message ?? '',
      /piece use cannot carry a tool itself\. Write it in "overrides"/,
    )
  }
  // on a use the file already holds
  const changed = structuredClone(loaded.doc!)
  held(changed).tool = tool
  refused(changed)
  // on a use written new
  const added = structuredClone(loaded.doc!)
  menuRoot(added).children!.push({ ...held(added), id: 'visit9', tool })
  refused(added)
})

test('fileEdits sync adds and removes object keys matching Object.prototype names like constructor', async () => {
  const dir = await copyFixture('site-basic')
  const piecePath = join(dir, 'pieces/visit-card.json')
  await writeFile(
    piecePath,
    (await read(dir, 'pieces/visit-card.json')).replace(
      '"settings": [',
      '"settings": [\n    { "key": "constructor", "label": "Label", "type": "text", "part": "heading", "field": "text" },',
    ),
  )
  // 1. Adding an own `constructor` key where it did not exist
  const initial = await loadFolder(dir, registry)
  assert.deepEqual(initial.problems, [])
  const added = structuredClone(initial.doc!)
  const instAdd = added.pages
    .find(p => p.id === 'about')!
    .root.children!.find(n => n.id === 'visit3')!
  instAdd.set = { ...instAdd.set, constructor: 'hello' }
  const addEdits = fileEdits(initial.doc!, added, initial, registry)
  assert.deepEqual(addEdits.problems, [])
  assert.match(addEdits.write['pages/about.json']!, /"constructor": "hello"/)
  await put(dir, addEdits)

  // 2. Removing the own `constructor` key while another key stays
  const loaded = await loadFolder(dir, registry)
  assert.deepEqual(loaded.problems, [])
  assert.deepEqual(loaded.doc, added)
  const after = structuredClone(loaded.doc!)
  const inst = after.pages
    .find(p => p.id === 'about')!
    .root.children!.find(n => n.id === 'visit3')!
  Reflect.deleteProperty(inst.set!, 'constructor')
  const edits = fileEdits(loaded.doc!, after, loaded, registry)
  assert.deepEqual(edits.problems, [])
  assert.doesNotMatch(edits.write['pages/about.json']!, /"constructor"/)
  await put(dir, edits)
  const again = await loadFolder(dir, registry)
  assert.deepEqual(again.problems, [])
  assert.deepEqual(again.doc, after)
})

test('a copy action that names a footer node without a written id pins it', async () => {
  const target = derivedId('site.json', ['footer', 'children', 0])
  const r = await run(
    [
      {
        op: 'add',
        tree: home,
        parent: 'homeroot',
        index: 2,
        node: {
          kind: 'button',
          props: { label: 'Copy' },
          on: [{ on: 'click', do: { copy: target } }],
        },
      },
    ],
    async dir => {
      const path = join(dir, 'site.json')
      const site = await readFile(path, 'utf8')
      assert.ok(site.includes('"id": "foot",'))
      await writeFile(path, site.replace(/\n\s*"id": "foot",/, ''))
    },
  )
  assert.ok(r.edits.write['site.json']?.includes(`"id": "${target}"`))
})

test('a copy action that names an unwritten footer id is refused on load', async () => {
  const target = derivedId('site.json', ['footer', 'children', 0])
  const files = new Map(base)
  files.set(
    'site.json',
    base.get('site.json')!.replace(/\n\s*"id": "foot",/, ''),
  )
  files.set(
    'pages/menu.json',
    base
      .get('pages/menu.json')!
      .replace(
        '"name": "Page",',
        `"name": "Page",\n    "on": [{ "on": "scroll", "do": { "progress": "${target}" } }],`,
      ),
  )
  const l = await loadFiles(files, registry)
  assert.ok(
    l.problems.some(p => /no written id/.test(p.message)),
    JSON.stringify(l.problems),
  )
})
