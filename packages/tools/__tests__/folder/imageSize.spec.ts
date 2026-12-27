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

/** An EXIF block, most significant byte first, of one list of `[tag, type, value]`; a list of its own holds the picture's width. */
function exif(turn: number, dpi?: number, width = 0): Buffer {
  const b = Buffer.alloc(80)
  b.write('MM\0*', 0, 'latin1')
  b.writeUInt32BE(8, 4)
  const entry = (at: number, tag: number, type: number, value: number) => {
    b.writeUInt16BE(tag, at)
    b.writeUInt16BE(type, at + 2)
    b.writeUInt32BE(1, at + 4)
    if (type === 3) b.writeUInt16BE(value, at + 8)
    else b.writeUInt32BE(value, at + 8)
  }
  b.writeUInt16BE(dpi ? 3 : 1, 8)
  entry(10, 0x0112, 3, turn)
  if (dpi) {
    entry(22, 0x011a, 5, 50)
    entry(34, 0x8769, 4, 58)
    b.writeUInt32BE(dpi, 50)
    b.writeUInt32BE(1, 54)
    b.writeUInt16BE(1, 58)
    entry(60, 0xa002, 3, width)
  }
  return b
}

test('a picture that browsers draw at another size than its frame, or not all alike, has no size', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'culm-size-'))
  const bytes = (name: string) =>
    Buffer.from(PICTURE_FILES[name]!.base64, 'base64')
  const length = (n: number, le = false) => {
    const b = Buffer.alloc(4)
    if (le) b.writeUInt32LE(n)
    else b.writeUInt32BE(n)
    return b
  }
  const size = async (name: string, ...parts: (Buffer | string)[]) => {
    await writeFile(
      join(dir, name),
      Buffer.concat(
        parts.map(p => (typeof p === 'string' ? Buffer.from(p, 'latin1') : p)),
      ),
    )
    const s = await imageSize(join(dir, name))
    return s && [s.width, s.height]
  }
  const jpeg = (e: Buffer) => {
    const app1 = Buffer.concat([Buffer.from('Exif\0\0', 'latin1'), e])
    return [
      '\xff\xd8\xff\xe1',
      length(app1.length + 2).subarray(2),
      app1,
      bytes('plain.jpg').subarray(2),
    ]
  }
  const png = (e: Buffer, last = false) => {
    const b = bytes('a.png')
    const at = last ? b.length - 12 : 33
    return [
      b.subarray(0, at),
      length(e.length),
      'eXIf',
      e,
      length(0),
      b.subarray(at),
    ]
  }
  const webp = (e: Buffer) => {
    const b = bytes('extended.webp')
    b[20]! |= 8
    return [b, 'EXIF', length(e.length, true), e]
  }
  try {
    assert.deepEqual(await size('a.jpg', ...jpeg(exif(1))), [13, 7])
    assert.deepEqual(await size('a.jpg', ...jpeg(exif(6))), [7, 13])
    // twice the dots per inch, and half the width
    assert.equal(await size('a.jpg', ...jpeg(exif(1, 144, 7))), undefined)
    // a width that the resolution does not make changes nothing, as in a picture made smaller by a tool that kept the block
    assert.deepEqual(await size('a.jpg', ...jpeg(exif(6, 300, 4000))), [7, 13])
    assert.deepEqual(await size('a.png', ...png(exif(1))), [13, 7])
    assert.equal(await size('a.png', ...png(exif(6))), undefined)
    assert.equal(await size('a.png', ...png(exif(3), true)), undefined)
    assert.deepEqual(await size('a.webp', ...webp(exif(1))), [13, 7])
    assert.equal(await size('a.webp', ...webp(exif(6))), undefined)
    const long = Buffer.concat([exif(6), Buffer.alloc(70_000)])
    assert.equal(await size('a.webp', ...webp(long)), undefined)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

test('the reading of a damaged JPEG stops: fill bytes or empty segments without end give no size', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'culm-size-'))
  const file = join(dir, 'a.jpg')
  const plain = Buffer.from(PICTURE_FILES['plain.jpg']!.base64, 'base64')
  try {
    for (const part of ['\xff', '\xff\xe0\0\x02', '\xff\xe1\0\x02'])
      for (const [n, size] of [
        [100, { width: 13, height: 7 }],
        [2000, undefined],
      ] as const) {
        await writeFile(
          file,
          Buffer.concat([
            plain.subarray(0, 2),
            Buffer.from(part.repeat(n), 'latin1'),
            plain.subarray(2),
          ]),
        )
        assert.deepEqual(await imageSize(file), size, `${n}`)
      }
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
