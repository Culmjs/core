import { open } from 'node:fs/promises'

export type ImageSize = { width: number; height: number }

/** Whether the orientation of a JPEG's EXIF block turns the picture on its side, as a browser draws it. */
function turned(exif: Buffer): boolean {
  if (exif.toString('latin1', 0, 6) !== 'Exif\0\0') return false
  const tiff = exif.subarray(6)
  const little = tiff.toString('latin1', 0, 2) === 'II'
  const u16 = (at: number) =>
    little ? tiff.readUInt16LE(at) : tiff.readUInt16BE(at)
  const ifd = little ? tiff.readUInt32LE(4) : tiff.readUInt32BE(4)
  for (let i = 0, n = u16(ifd); i < n; i++) {
    const at = ifd + 2 + i * 12
    if (u16(at) === 0x0112) return u16(at + 8) >= 5 && u16(at + 8) <= 8
  }
  return false
}

type Read = (at: number, length: number) => Promise<Buffer>

/** The frame header of a JPEG, found by its segments' lengths: a profile or a preview before it can be long. */
async function jpeg(read: Read): Promise<ImageSize | undefined> {
  let side = false
  for (let at = 2; ;) {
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
      return side ? { width: height, height: width } : { width, height }
    }
    // the picture's data or its end, with no frame before it
    if (kind === 0xda || kind === 0xd9) return undefined
    const length = head.readUInt16BE(2)
    if (length < 2) return undefined
    if (kind === 0xe1 && !side)
      try {
        side = turned(await read(at + 4, length - 2))
      } catch {
        // a block that cannot be read turns nothing
      }
    at += 2 + length
  }
}

async function sizeIn(read: Read): Promise<ImageSize | undefined> {
  const head = await read(0, 4)
  const start = head.toString('latin1')
  if (start === '\x89PNG') {
    const b = await read(0, 24)
    return b.toString('latin1', 12, 16) === 'IHDR'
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
 * no size of its own, and an AVIF keeps its size deep in its boxes) and for one whose header is damaged.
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
