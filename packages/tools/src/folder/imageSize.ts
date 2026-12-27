import { open } from 'node:fs/promises'

export type ImageSize = { width: number; height: number }

/** What an EXIF block says of how a browser draws the picture: which way up, its width in pixels, and its dots per inch. */
function exifOf(block: Buffer) {
  const tiff =
    block.toString('latin1', 0, 6) === 'Exif\0\0' ? block.subarray(6) : block
  const little = tiff.toString('latin1', 0, 2) === 'II'
  /** A number, or 0 where the block ends before it: a damaged value takes no other with it. */
  const num = (at: number, bytes: 2 | 4) =>
    at + bytes > tiff.length
      ? 0
      : little
        ? tiff.readUIntLE(at, bytes)
        : tiff.readUIntBE(at, bytes)
  /** The value of `tag` in the list at `ifd`: a short, or a long (which for a fraction is where it stands). */
  const value = (ifd: number, tag: number) => {
    for (let i = 0, n = num(ifd, 2); i < n; i++) {
      const at = ifd + 2 + i * 12
      if (num(at, 2) === tag) return num(at + 8, num(at + 2, 2) === 3 ? 2 : 4)
    }
    return 0
  }
  const main = num(4, 4)
  const dots = value(main, 0x011a)
  const more = value(main, 0x8769)
  return {
    turn: value(main, 0x0112) || 1,
    width: more && value(more, 0xa002),
    dpi: dots && num(dots, 4) / (num(dots + 4, 4) || 1),
  }
}

type Read = (at: number, length: number) => Promise<Buffer>

/** The most parts of a file looked at: a damaged one could have a part for every few bytes. */
const MAX_PARTS = 1000

/** The frame header of a JPEG, found by its segments' lengths: a profile or a preview before it can be long. */
async function jpeg(read: Read): Promise<ImageSize | undefined> {
  let exif: ReturnType<typeof exifOf> | undefined
  for (let at = 2, n = 0; n < MAX_PARTS; n++) {
    const head = await read(at, 9)
    if (head[0] !== 0xff) return undefined
    const kind = head[1]!
    // a fill byte before a marker
    if (kind === 0xff) {
      at++
      continue
    }
    if (kind >= 0xc0 && kind <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(kind)) {
      const [height, width] = [head.readUInt16BE(5), head.readUInt16BE(7)]
      // a file that names a finer resolution, and the smaller width it makes, is drawn at that width
      if (
        exif?.dpi &&
        exif.dpi !== 72 &&
        exif.width &&
        Math.abs((width * 72) / exif.dpi - exif.width) < 2
      )
        return undefined
      return exif && exif.turn >= 5 && exif.turn <= 8
        ? { width: height, height: width }
        : { width, height }
    }
    // the picture's data or its end, with no frame before it
    if (kind === 0xda || kind === 0xd9) return undefined
    const length = head.readUInt16BE(2)
    if (length < 2) return undefined
    if (kind === 0xe1 && !exif && length > 8) {
      const block = await read(at + 4, length - 2)
      if (block.toString('latin1', 0, 6) === 'Exif\0\0') exif = exifOf(block)
    }
    at += 2 + length
  }
  return undefined
}

/** Whether a PNG or a WebP has an EXIF block that turns it, which not every browser follows. `webp`: its parts are laid out as RIFF's. */
async function turned(read: Read, webp: boolean): Promise<boolean> {
  try {
    for (let at = webp ? 12 : 8, n = 0; n < MAX_PARTS; n++) {
      const head = await read(at, 8)
      const kind = head.toString('latin1', webp ? 0 : 4, webp ? 4 : 8)
      const length = webp ? head.readUInt32LE(4) : head.readUInt32BE(0)
      if (kind === 'EXIF' || kind === 'eXIf')
        // the turn stands at its start, before a preview that can be long
        return exifOf(await read(at + 8, Math.min(length, 65536))).turn !== 1
      at += webp ? 8 + length + (length % 2) : 12 + length
    }
  } catch {
    // the end of the file
  }
  return false
}

async function sizeIn(read: Read): Promise<ImageSize | undefined> {
  const head = await read(0, 4)
  const start = head.toString('latin1')
  if (start === '\x89PNG') {
    const b = await read(0, 24)
    return b.toString('latin1', 12, 16) === 'IHDR' &&
      !(await turned(read, false))
      ? { width: b.readUInt32BE(16), height: b.readUInt32BE(20) }
      : undefined
  }
  if (start === 'GIF8') {
    const b = await read(0, 10)
    return { width: b.readUInt16LE(6), height: b.readUInt16LE(8) }
  }
  if (start === 'RIFF') {
    const b = await read(0, 30)
    const kind = b.toString('latin1', 8, 16)
    // the flag of an EXIF block
    if (kind === 'WEBPVP8X' && b[20]! & 8 && (await turned(read, true)))
      return undefined
    if (kind === 'WEBPVP8X')
      return { width: b.readUIntLE(24, 3) + 1, height: b.readUIntLE(27, 3) + 1 }
    if (kind === 'WEBPVP8 ')
      return {
        width: b.readUInt16LE(26) & 0x3fff,
        height: b.readUInt16LE(28) & 0x3fff,
      }
    if (kind === 'WEBPVP8L' && b[20] === 0x2f) {
      const bits = b.readUInt32LE(21)
      return { width: (bits & 0x3fff) + 1, height: ((bits >> 14) & 0x3fff) + 1 }
    }
    return undefined
  }
  return head[0] === 0xff && head[1] === 0xd8 ? jpeg(read) : undefined
}

/**
 * The width and height a browser gives a PNG, GIF, WebP or JPEG file, read from its header; undefined for any other file (an SVG may have
 * no size of its own, and an AVIF keeps its size deep in its boxes), for one whose header is damaged, and for one that browsers draw at
 * different sizes or not at the size of its frame.
 */
export async function imageSize(path: string): Promise<ImageSize | undefined> {
  if (!/\.(png|gif|webp|jpe?g)$/i.test(path)) return undefined
  try {
    const file = await open(path)
    try {
      const size = await sizeIn(async (at, length) => {
        const { bytesRead, buffer } = await file.read(
          Buffer.alloc(length),
          0,
          length,
          at,
        )
        if (bytesRead < length) throw new RangeError('the file ends early')
        return buffer
      })
      return size && size.width > 0 && size.height > 0 ? size : undefined
    } finally {
      await file.close()
    }
  } catch {
    return undefined
  }
}
