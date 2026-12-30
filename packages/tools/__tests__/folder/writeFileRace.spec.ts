import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import * as fs from 'node:fs'
import fsp from 'node:fs/promises'
import { syncBuiltinESMExports } from 'node:module'
import { join } from 'node:path'
import { openProject } from '../../src/folder/project.ts'
import { fileStore } from '../../src/folder/store.ts'
import { copyFixture } from '../fixtures.ts'

// a save by hand is put exactly between two steps of a write, which no timing hits every time
let target = ''
let before = () => {}
let after = () => {}
let back = () => {}
const { rename, link, copyFile } = fsp
const held = (path: unknown) => String(path).endsWith('.old')
fsp.rename = async (from, to) => {
  if (held(from) && to === target) back()
  const first = !held(from) && (from === target || to === target)
  if (first) before()
  await rename(from, to)
  if (first) after()
}
fsp.link = async (from, to) => {
  if (held(from)) back()
  await link(from, to)
}
fsp.copyFile = async (from, to, mode) => {
  if (held(from)) back()
  await copyFile(from, to, mode)
}
syncBuiltinESMExports()
const { writeFolderFile } = await import('../../src/folder/writeFile.ts')

const svg = (name: string) => `<svg><title>${name}</title></svg>`
const sha = (text: string) => createHash('sha256').update(text).digest('hex')
const noWay = () => {
  throw Object.assign(new Error('no'), { code: 'EACCES' })
}

for (const [name, text] of [
  ['a write over a file', '<svg xmlns="http://www.w3.org/2000/svg"/>\n'],
  ['a delete', null],
] as const)
  test(`${name} keeps every save by hand made between its steps`, async () => {
    const run = async (steps: {
      before?: string
      after?: string
      back?: () => void
    }) => {
      const dir = await copyFixture('site-basic')
      fs.mkdirSync(join(dir, 'assets'))
      target = join(dir, 'assets/a.svg')
      fs.writeFileSync(target, svg('old'))
      const { registry } = await openProject(dir)
      const save = (what?: string) => () => {
        if (what) fs.writeFileSync(target, svg(what))
      }
      before = save(steps.before)
      after = save(steps.after)
      back = steps.back ?? (() => {})
      const r = await writeFolderFile(dir, registry, {
        path: 'assets/a.svg',
        text,
        replaces: sha(svg('old')),
      })
      const tmp = join(dir, '.culm/tmp')
      const kept = fs.existsSync(tmp) ? fs.readdirSync(tmp).filter(held) : []
      const said = r.ok ? '' : r.problems[0]!.message
      for (const f of kept) assert.ok(said.includes(`.culm/tmp/${f}`), said)
      // Recover an interrupted first commit: the sweep must keep the file the error names.
      if (kept.length) {
        fs.mkdirSync(join(dir, '.culm/blobs'), { recursive: true })
        fs.writeFileSync(join(dir, '.culm/blobs', sha('x')), 'x')
        await fileStore(dir, registry)
      }
      return {
        ok: r.ok,
        file: fs.existsSync(target) ? fs.readFileSync(target, 'utf8') : null,
        kept: kept.map(f => fs.readFileSync(join(tmp, f), 'utf8')),
      }
    }
    assert.deepEqual(await run({}), { ok: true, file: text, kept: [] })
    assert.deepEqual(await run({ before: 'one' }), {
      ok: false,
      file: svg('one'),
      kept: [],
    })
    assert.deepEqual(await run({ before: 'one', after: 'two' }), {
      ok: false,
      file: svg('two'),
      kept: [svg('one')],
    })
    assert.deepEqual(await run({ before: 'one', back: noWay }), {
      ok: false,
      file: text,
      kept: [svg('one')],
    })
  })
