import test, { after } from 'node:test'
import assert from 'node:assert/strict'
import {
  lstat,
  mkdir,
  readdir,
  readFile,
  rm,
  symlink,
  writeFile,
} from 'node:fs/promises'
import { join } from 'node:path'
import { copyFixture } from '../fixtures.ts'
import { startFake } from '../fakeSources.ts'
import { main } from '../../src/cli/main.ts'

const fake = await startFake()
after(() => fake.close())

async function run(cwd: string, ...args: string[]) {
  let out = ''
  let err = ''
  const code = await main(args, {
    cwd,
    out: s => void (out += s),
    err: s => void (err += s),
    fetch: { hosts: fake.hosts },
  })
  return { code, out, err }
}
const ls = (dir: string, p: string) =>
  readdir(join(dir, p)).then(
    f => f.sort(),
    () => [],
  )

test('culm add font: the family and its licence are in fonts/, the site then builds with it, and a second run fetches nothing', async () => {
  const dir = await copyFixture('site-basic')
  const site = join(dir, 'site.json')
  const text = await readFile(site, 'utf8')
  // the site names the font first, which is when an author looks for the command
  await writeFile(
    site,
    text
      .replace('"sys:serif", "sys:sans"', '"up:lato", "sys:sans"')
      .replace('"headingFont": "sys:serif"', '"headingFont": "up:lato"'),
  )
  const before = await run(dir, 'build')
  assert.equal(before.code, 1)
  assert.match(before.err, /"up:lato" is not held.*culm add font/)

  const r = await run(dir, 'add', 'font', 'Lato', '--weights', '400,900')
  assert.equal(r.code, 0, r.err)
  assert.match(
    r.out,
    /^Added to fonts\/lato: Lato 400, 900 \(OFL-1\.1\)\.\n.*"up:lato"/,
  )
  assert.deepEqual(await ls(dir, 'fonts/lato'), [
    '400.woff2',
    '900.woff2',
    'LICENSE',
    'font.json',
  ])
  const built = await run(dir, 'build')
  assert.equal(built.code, 0, built.err)

  fake.hits.length = 0
  const again = await run(dir, 'add', 'font', 'google:Lato', '--weights', '400')
  assert.equal(again.code, 0, again.err)
  assert.match(again.out, /^fonts\/lato already holds Lato 400, 900/)
  assert.deepEqual(fake.hits, [])
})

test('culm add font works while site.json still names the family as {google}, and reads --italic', async () => {
  const dir = await copyFixture('site-basic')
  const site = join(dir, 'site.json')
  await writeFile(
    site,
    (await readFile(site, 'utf8')).replace(
      '"sys:serif", "sys:sans"',
      '{ "google": "Roboto Slab" }',
    ),
  )
  assert.match((await run(dir, 'build')).err, /culm add font "<Family>"/)
  const r = await run(dir, 'add', 'font', 'Roboto Slab', '--italic')
  assert.equal(r.code, 0, r.err)
  assert.match(r.out, /Roboto Slab 400-700, 400-700 italic/)
})

test('culm add icon: several icons of two sets, each set with its licence', async () => {
  const dir = await copyFixture('site-basic')
  const site = join(dir, 'site.json')
  await writeFile(
    site,
    (await readFile(site, 'utf8')).replace(
      '"children": [',
      '"children": [{ "id": "cam", "kind": "icon", "props": { "name": "lucide:camera" } },',
    ),
  )
  // written by hand and not held: the build says what to run
  const bare = await run(dir, 'build')
  assert.equal(bare.code, 0, bare.err)
  assert.match(bare.err, /not held in .*culm add icon lucide:camera/)
  const r = await run(dir, 'add', 'icon', 'lucide:camera', 'tabler:home')
  assert.equal(r.code, 0, r.err)
  assert.match(r.out, /lucide:camera, tabler:home/)
  assert.doesNotMatch((await run(dir, 'build')).err, /not held/)
  assert.deepEqual(await ls(dir, 'assets/icons/lucide'), [
    'LICENSE',
    'camera.svg',
  ])
  assert.deepEqual(await ls(dir, 'assets/icons/tabler'), [
    'LICENSE',
    'home.svg',
  ])
})

test('culm add font and icon refuse with a reason, exit 1, and write nothing', async () => {
  const dir = await copyFixture('site-basic')
  for (const [args, why] of [
    [['font', 'Nope'], /Could not fetch the font "Nope"/],
    [['font', 'Lato', '--weights', '4oo'], /weights must be 1 to 9 numbers/],
    [['font', 'Lato!'], /google must be a family name/],
    [['icon', 'camera'], /"camera" is not an icon name; write <set>:<name>/],
    [['icon', 'lucide:nope'], /lucide:nope is not in the set/],
    [['icon', 'lucide:photo'], /is an alias; .*points at, lucide:camera/],
    [['icon', 'bad:thing'], /licensed GPL-3\.0/],
  ] as const) {
    const r = await run(dir, 'add', ...args)
    assert.equal(r.code, 1, args.join(' '))
    assert.match(r.err, why)
    assert.equal(r.out, '')
  }
  assert.deepEqual(await ls(dir, 'fonts'), [])
  assert.deepEqual(await ls(dir, 'assets/icons/lucide'), [])
})

test('a hostile font or icon name is refused before anything is asked for or written, and is shown escaped', async () => {
  const dir = await copyFixture('site-basic')
  fake.hits.length = 0
  for (const name of [
    'Lato"; id; "',
    'Lato$(id)',
    '../../Lato',
    'google:../Lato',
    'Lato\n',
    'Lato&family=Lora',
    'L'.repeat(65),
  ]) {
    const r = await run(dir, 'add', 'font', name)
    assert.equal(r.code, 1, name)
    assert.match(r.err, /google must be a family name/)
    assert.ok(!r.err.includes(name))
  }
  for (const name of [
    'a:b; id',
    'lucide:../../x',
    '../x:y',
    'lucide:camera\n',
    'a:\u001b[2J',
    `a:${'b'.repeat(500)}`,
  ]) {
    const r = await run(dir, 'add', 'icon', 'lucide:camera', name)
    assert.equal(r.code, 1, name)
    assert.match(r.err, /is not an icon name/)
    assert.ok(r.err.length < 300)
    assert.doesNotMatch(r.err.trimEnd(), /[\x00-\x1f]/)
  }
  assert.deepEqual(fake.hits, [])
  assert.deepEqual(await ls(dir, 'fonts'), [])
  // in site.json: the build refuses it, and no message holds it
  const site = join(dir, 'site.json')
  await writeFile(
    site,
    (await readFile(site, 'utf8')).replace('"sys:serif"', '"up:x; id"'),
  )
  const built = await run(dir, 'build')
  assert.equal(built.code, 1)
  assert.doesNotMatch(built.err, /; id/)
})

test('culm add icon keeps a file a person made or linked, and takes the one a write at the same time stored', async () => {
  const dir = await copyFixture('site-basic')
  const add = () => run(dir, 'add', 'icon', 'lucide:camera')
  assert.equal((await add()).code, 0)
  const set = join(dir, 'assets/icons/lucide')
  const svg = join(set, 'camera.svg')
  const own = await readFile(svg, 'utf8')
  const mine = own.replace('<svg', '<svg fill="#f00"')
  const refused = async () => {
    const r = await add()
    assert.equal(r.code, 1, r.out)
    assert.match(
      r.err,
      /assets\/icons\/lucide\/camera\.svg is there and .* move or delete it/,
    )
  }
  // one Culm cannot draw
  await writeFile(svg, mine)
  await refused()
  assert.equal(await readFile(svg, 'utf8'), mine)
  // one it could, in a set with no licence
  const drawn = own.replace(/d="[^"]*"/, 'd="M1 1h2"')
  assert.notEqual(drawn, own)
  await writeFile(svg, drawn)
  await rm(join(set, 'LICENSE'))
  // refused again the second time: a LICENSE written by the first would make the drawing the set's
  await refused()
  await refused()
  assert.equal(await readFile(svg, 'utf8'), drawn)
  assert.deepEqual(await ls(dir, 'assets/icons/lucide'), ['camera.svg'])
  // nor is another set of the same command
  assert.equal(
    (await run(dir, 'add', 'icon', 'tabler:home', 'lucide:camera')).code,
    1,
  )
  assert.deepEqual(await ls(dir, 'assets/icons/tabler'), [])
  // a link, whose target is not touched either
  const target = join(dir, 'mine.svg')
  await writeFile(target, mine)
  await rm(svg)
  await symlink(target, svg)
  await refused()
  assert.ok((await lstat(svg)).isSymbolicLink())
  assert.equal(await readFile(target, 'utf8'), mine)
  // the set's own bytes are no person's change: only the licence was missing
  await rm(svg)
  await writeFile(svg, own)
  assert.equal((await add()).code, 0)
})

test('culm add icon does not say "Held" beside a LICENSE that is a link to nothing or to outside assets/', async () => {
  const dir = await copyFixture('site-basic')
  const set = join(dir, 'assets/icons/lucide')
  await mkdir(set, { recursive: true })
  for (const [target, why] of [
    [join(dir, 'gone'), /its target cannot be read/],
    [join(dir, 'site.json'), /leaves assets\//],
  ] as const) {
    await symlink(target, join(set, 'LICENSE'))
    const r = await run(dir, 'add', 'icon', 'lucide:camera')
    assert.equal(r.code, 1, r.out)
    assert.match(
      r.err,
      /assets\/icons\/lucide\/LICENSE is there and is not used/,
    )
    assert.match(r.err, why)
    assert.deepEqual(await ls(dir, 'assets/icons/lucide'), ['LICENSE'])
    await rm(join(set, 'LICENSE'))
  }
})

test('culm add font keeps a font.json it cannot read or that is a link', async () => {
  const dir = await copyFixture('site-basic')
  const at = join(dir, 'fonts/lato')
  await mkdir(at, { recursive: true })
  await writeFile(join(at, 'font.json'), '{ "family": "Lato", ')
  const r = await run(dir, 'add', 'font', 'Lato')
  assert.equal(r.code, 1)
  assert.match(r.err, /fonts\/lato\/font\.json is there and is not a font/)
  assert.equal(
    await readFile(join(at, 'font.json'), 'utf8'),
    '{ "family": "Lato", ',
  )
  assert.deepEqual(await ls(dir, 'fonts/lato'), ['font.json'])

  await rm(at, { recursive: true })
  assert.equal(
    (await run(dir, 'add', 'font', 'Lato', '--weights', '400')).code,
    0,
  )
  const target = join(dir, 'mine.json')
  await writeFile(target, await readFile(join(at, 'font.json')))
  await rm(join(at, 'font.json'))
  await symlink(target, join(at, 'font.json'))
  const linked = await run(dir, 'add', 'font', 'Lato', '--weights', '900')
  assert.equal(linked.code, 1)
  assert.match(linked.err, /font\.json is there and is a link/)
  assert.ok((await lstat(join(at, 'font.json'))).isSymbolicLink())
})

test('culm add font names the weights the family lacks, and says "already holds" only when nothing changed', async () => {
  const dir = await copyFixture('site-basic')
  const add = (weights: string) =>
    run(dir, 'add', 'font', 'Lora', '--weights', weights)
  const first = await add('400,900')
  assert.equal(first.code, 0, first.err)
  assert.match(first.out, /^Added to fonts\/lora.*\n.*Lora has no 900:/)
  const again = await add('400')
  assert.match(again.out, /^fonts\/lora already holds/)
  assert.doesNotMatch(again.out, /has no/)
  assert.match((await add('900')).out, /already holds.*\n.*Lora has no 900:/)
})

test('a family named like a member of every object is looked for like any other', async () => {
  const dir = await copyFixture('site-basic')
  const r = await run(dir, 'add', 'font', 'constructor')
  assert.equal(r.code, 1)
  assert.match(r.err, /Google Fonts answered 400/)
})

test('culm add font and icon: wrong usage is exit 2', async () => {
  const dir = await copyFixture('site-basic')
  for (const [args, why] of [
    [['add', 'font'], /takes one family/],
    [['add', 'font', 'Roboto', 'Slab'], /in quotes/],
    [['add', 'icon'], /one or more names/],
    [['add', 'icon', 'lucide:camera', '--italic'], /for culm add font/],
    [['add', 'shop@1.0.0', '--weights', '400'], /for culm add font/],
    [['add', 'shop@1.0.0', 'more'], /culm add takes 1 argument/],
  ] as const) {
    const r = await run(dir, ...args)
    assert.equal(r.code, 2, args.join(' '))
    assert.match(r.err, why)
  }
})
