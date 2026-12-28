import test, { after } from 'node:test'
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { parse } from 'jsonc-parser'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { Ajv2020 } from 'ajv/dist/2020.js'
import {
  checkLook,
  checkSiteStyles,
  compilePage,
  SCHEMA_VERSION,
} from '@culmjs/core'
import { BLANK_SITE, LOOK, STYLES } from '../../src/cli/blank.ts'
import { init } from '../../src/cli/init.ts'
import { main } from '../../src/cli/main.ts'
import { folderMcpOptions } from '../../src/mcp/folderOptions.ts'
import { createMcpServer } from '../../src/mcp/server.ts'
import { buildSite } from '../../src/build/bundle.ts'
import { openProject } from '../../src/folder/project.ts'
import { authoringSchema } from '../../src/schema/authoring.ts'

const made: string[] = []
after(async () => {
  for (const d of made) await rm(d, { recursive: true, force: true })
})
const tmp = async () => {
  const d = await mkdtemp(join(tmpdir(), 'culm-blank-spec-'))
  made.push(d)
  return d
}

test('STYLES passes checkSiteStyles and LOOK passes checkLook', () => {
  assert.deepEqual(checkSiteStyles(STYLES).problems, [])
  assert.deepEqual(checkLook(LOOK), [])
})

test('LOOK and STYLES hold their values', () => {
  assert.equal(LOOK.id, 'default')
  assert.equal(LOOK.name, 'Default')
  assert.equal(LOOK.family, 'Minimal')
  assert.equal(LOOK.brand, '#b45309')
  assert.equal(LOOK.ink, '#1c1917')
  assert.equal(LOOK.bg, '#fafaf9')
  assert.equal(LOOK.headingFont, 'sys:sans')
  assert.equal(LOOK.bodyFont, 'sys:sans')
  assert.equal(LOOK.corners, 6)
  assert.equal(LOOK.dark, 'auto')
  assert.deepEqual(
    Object.fromEntries(STYLES.colors.map(c => [c.id, c.value])),
    {
      ink: '#1c1917',
      canvas: '#fafaf9',
      brand: '#b45309',
      muted: '#57534e',
      line: '#e7e5e4',
    },
  )
  assert.deepEqual(
    Object.fromEntries(STYLES.text.map(t => [t.id, t.decl.size])),
    { eyebrow: 11, body: 17, lead: 20, h3: 24, h2: 32, h1: 48 },
  )
  assert.deepEqual(STYLES.space, {
    xs: 4,
    s: 8,
    m: 16,
    l: 24,
    xl: 40,
    '2xl': 64,
  })
  assert.deepEqual(
    STYLES.shadows.map(s => s.id),
    ['card'],
  )
  assert.deepEqual(STYLES.textRange, { min: 11, max: 96, displayMax: 240 })
  const { min, max } = STYLES.textRange!
  for (const t of STYLES.text)
    assert.ok(t.decl.size! >= min && t.decl.size! <= max, t.id)
})

test('the page of a new site has no style of its own, so a band in it reaches both edges', () => {
  const home = parse(BLANK_SITE['pages/home.json']!)
  assert.equal(home.root.style, undefined)
  assert.deepEqual(home.root.children[0].style.base.padding, [40, 16, 40, 16])
})

test('the three files of BLANK_SITE load, compile and pass the schema with no problem', async () => {
  assert.deepEqual(Object.keys(BLANK_SITE), [
    'culm.json',
    'site.json',
    'pages/home.json',
  ])
  assert.deepEqual(parse(BLANK_SITE['culm.json']!).plugins, [])
  assert.equal(parse(BLANK_SITE['culm.json']!).features.llms, true)
  assert.equal(parse(BLANK_SITE['site.json']!).schemaVersion, SCHEMA_VERSION)
  const dir = await tmp()
  for (const [file, text] of Object.entries(BLANK_SITE)) {
    await mkdir(dirname(join(dir, file)), { recursive: true })
    await writeFile(join(dir, file), text)
  }
  const p = await openProject(dir)
  assert.deepEqual(p.loaded.problems, [])
  assert.deepEqual(p.loaded.notices, [])
  const r = compilePage(p.loaded.doc!, 'home', {
    registry: p.registry,
    data: p.loaded.data,
    links: p.links,
  })
  assert.ok(r.ok, JSON.stringify(r))
  assert.deepEqual(r.problems, [])
  const check = new Ajv2020({ allErrors: true }).compile(
    JSON.parse(JSON.stringify(authoringSchema(p.registry))),
  )
  for (const [file, text] of Object.entries(BLANK_SITE))
    assert.ok(check(parse(text)), `${file}: ${JSON.stringify(check.errors)}`)
})

test('the home heading may be removed, is balanced and is 32 px on a phone', () => {
  const heading = parse(BLANK_SITE['pages/home.json']!).root.children[0]
    .children[0].children[0]
  assert.equal(heading.id, 'heading')
  // the first write of a new site replaces the page whole
  assert.equal(heading.required, undefined)
  assert.deepEqual(heading.style, {
    base: { balance: true },
    phone: { size: 32 },
  })
})

test('init writes exactly the files of BLANK_SITE', async () => {
  const dir = join(await tmp(), 'site')
  const r = await init(dir)
  assert.ok(r.ok, JSON.stringify(r))
  assert.deepEqual(
    r.files,
    [
      ...Object.keys(BLANK_SITE),
      '.gitattributes',
      '.gitignore',
      'culm.schema.json',
      'package.json',
    ].sort(),
  )
  for (const [file, text] of Object.entries(BLANK_SITE))
    assert.equal(await readFile(join(dir, file), 'utf8'), text, file)
})

test('a built blank site has llms.txt', async () => {
  const dir = join(await tmp(), 'site')
  assert.ok((await init(dir)).ok)
  const r = await buildSite(await openProject(dir))
  assert.ok(r.ok, JSON.stringify(!r.ok && r.problems))
  assert.ok(r.files.includes('llms.txt'))
})

test('a site still called "My site" is said by build and describe, and a site with a name is not', async () => {
  const dir = await tmp()
  assert.ok((await init(dir)).ok)
  const said = async () => {
    let err = ''
    const code = await main(['build'], {
      cwd: dir,
      out: () => {},
      err: s => void (err += s),
    })
    assert.equal(code, 0, err)
    const server = createMcpServer(
      await folderMcpOptions(dir, await openProject(dir)),
    )
    const [a, b] = InMemoryTransport.createLinkedPair()
    const client = new Client({ name: 'test', version: '0' })
    await Promise.all([server.connect(b), client.connect(a)])
    const r = await client.callTool({ name: 'describe', arguments: {} })
    await client.close()
    const text = (r.content as { text: string }[])[0]!.text
    return { err, hint: JSON.parse(text).nameHint as string | undefined }
  }
  const fresh = await said()
  assert.match(
    fresh.err,
    /^site\.json:\d+:\d+ The site is still called "My site"\. Its name is in page titles\. Set "name" in site\.json, or send the site op\. \(advice\)$/m,
  )
  assert.match(fresh.hint!, /^The site is still called "My site"\./)
  const file = join(dir, 'site.json')
  await writeFile(
    file,
    (await readFile(file, 'utf8')).replace('"My site",', '"Harbour Lamps",'),
  )
  const named = await said()
  assert.doesNotMatch(named.err, /still called/)
  assert.equal(named.hint, undefined)
})
