import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { copyFixture } from '../fixtures.ts'
import { PICTURE_FILES } from '../fixtures/pictures.ts'
import { edit } from '../cuj/kit.ts'
import { buildSite } from '../../src/build/bundle.ts'
import { media } from '../../src/folder/files.ts'
import { imageSize } from '../../src/folder/imageSize.ts'
import { openProject } from '../../src/folder/project.ts'
import { mediaPictures } from '../../src/shared.ts'

test('the size of each kind of picture is read from its header; a file cut anywhere or of another kind gives none', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'culm-size-'))
  try {
    for (const [name, { base64, width, height }] of Object.entries(
      PICTURE_FILES,
    )) {
      const file = join(dir, name)
      const bytes = Buffer.from(base64, 'base64')
      await writeFile(file, bytes)
      assert.deepEqual(await imageSize(file), { width, height }, name)
      for (let n = 0; n < bytes.length; n += 3) {
        await writeFile(file, bytes.subarray(0, n))
        const size = await imageSize(file)
        // past its header a cut file still has its size
        if (size) assert.deepEqual(size, { width, height }, `${name} ${n}`)
      }
      await writeFile(file, Buffer.alloc(64, 0xff))
      assert.equal(await imageSize(file), undefined)
    }
    await writeFile(join(dir, 'a.svg'), '<svg width="4" height="4"/>')
    assert.equal(await imageSize(join(dir, 'a.svg')), undefined)
    assert.equal(await imageSize(join(dir, 'none.png')), undefined)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

test('a smaller copy beside a picture is offered with it: its own width counts, and it has the same shape and extension', () => {
  const at = (path: string, width: number, height: number) => ({
    path: `assets/${path}`,
    width,
    height,
  })
  const found = mediaPictures([
    at('in/my photo.jpg', 1600, 901),
    at('in/my photo-800w.jpg', 800, 451),
    at('in/my photo-400w.jpg', 420, 237),
    at('in/my photo-300w.jpg', 300, 300),
    at('in/my photo-2000w.jpg', 2000, 1126),
    at('in/my photo-600w.png', 600, 338),
    at('my photo-500w.jpg', 500, 282),
    { path: 'assets/a.svg' },
    { path: 'fonts/a/x.png', width: 1, height: 1 },
  ])
  const p = found.get('/assets/in/my%20photo.jpg')
  assert.deepEqual(p, {
    width: 1600,
    height: 901,
    srcset:
      '/assets/in/my%20photo-400w.jpg 420w, /assets/in/my%20photo-800w.jpg 800w, /assets/in/my%20photo.jpg 1600w',
  })
  assert.equal(found.get('/assets/in/my photo.jpg'), p)
  assert.equal(found.get('/assets/in/my%20photo-800w.jpg')!.srcset, undefined)
  assert.ok(![...found.keys()].some(k => /svg|fonts/.test(k)))
})

test('a build writes the size it read into the page and not into the manifest', async () => {
  const dir = await copyFixture('site-basic')
  const { base64 } = PICTURE_FILES['a.png']!
  await mkdir(join(dir, 'assets'))
  await writeFile(join(dir, 'assets/a.png'), Buffer.from(base64, 'base64'))
  await edit(dir, 'pages/about.json', ['root', 'children', 0], {
    id: 'pic',
    kind: 'image',
    props: { assetId: 'a.png', alt: 'A' },
  })
  const r = await buildSite(await openProject(dir))
  assert.ok(r.ok, JSON.stringify(!r.ok && r.problems))
  assert.match(
    await readFile(join(r.out, 'about/index.html'), 'utf8'),
    /<img[^>]* width="13" height="7"/,
  )
  assert.doesNotMatch(JSON.stringify(r.manifest), /"(width|height)"/)
  const { path, width, height } = (await media(dir)).hashes[0]!
  assert.deepEqual([path, width, height], ['assets/a.png', 13, 7])
})
