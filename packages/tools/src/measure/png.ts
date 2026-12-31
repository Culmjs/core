import { inflateSync } from 'node:zlib'

export type Image = { width: number; height: number; rgba: Uint8Array }

/** Decodes the PNGs Chrome writes: 8-bit RGB or RGBA, not interlaced. Anything else throws. */
export function decodePng(png: Uint8Array): Image {
  const b = Buffer.from(png)
  if (
    b.length < 8 ||
    b.readUInt32BE(0) !== 0x89504e47 ||
    b.readUInt32BE(4) !== 0x0d0a1a0a
  )
    throw new Error('Not a PNG.')
  let width = 0
  let height = 0
  let channels = 0
  let sawIhdr = false
  const idat: Buffer[] = []
  for (let p = 8; p < b.length;) {
    if (p + 8 > b.length) throw new Error('Truncated PNG chunk.')
    const len = b.readUInt32BE(p)
    if (p + 12 + len > b.length) throw new Error('Truncated PNG chunk.')
    const type = b.toString('latin1', p + 4, p + 8)
    const data = b.subarray(p + 8, p + 8 + len)
    if (type === 'IHDR') {
      if (sawIhdr || len !== 13) throw new Error('Invalid PNG header.')
      width = data.readUInt32BE(0)
      height = data.readUInt32BE(4)
      if (width === 0 || height === 0 || width * height > 100_000_000)
        throw new Error('Invalid PNG dimensions.')
      const [depth, color, comp, filter, interlace] = data.subarray(8, 13)
      if (
        depth !== 8 ||
        (color !== 2 && color !== 6) ||
        comp !== 0 ||
        filter !== 0 ||
        interlace !== 0
      )
        throw new Error(
          'Only 8-bit RGB and RGBA PNGs that are not interlaced are read.',
        )
      channels = color === 6 ? 4 : 3
      sawIhdr = true
    } else if (type === 'IDAT') idat.push(data)
    else if (type === 'IEND') break
    p += 12 + len
  }
  if (!sawIhdr) throw new Error('Missing PNG header.')
  const stride = width * channels
  const expected = height * (stride + 1)
  const raw = inflateSync(Buffer.concat(idat), { maxOutputLength: expected })
  if (raw.length < expected) throw new Error('Truncated PNG pixel data.')
  // undone in place: a row needs only the one above it, undone already
  for (let y = 0; y < height; y++) {
    const at = y * (stride + 1)
    const kind = raw[at]!
    if (kind > 4) throw new Error(`Row ${y} has the unknown filter ${kind}.`)
    if (!kind) continue
    const from = at + 1
    const up = stride + 1
    for (let i = from; i < from + stride; i++) {
      const a = i - from >= channels ? raw[i - channels]! : 0
      const b = y ? raw[i - up]! : 0
      const c = y && i - from >= channels ? raw[i - up - channels]! : 0
      raw[i] =
        raw[i]! +
        (kind === 1
          ? a
          : kind === 2
            ? b
            : kind === 3
              ? (a + b) >> 1
              : paeth(a, b, c))
    }
  }
  const rgba = new Uint8Array(width * height * 4)
  for (let y = 0, o = 0; y < height; y++)
    for (
      let x = 0, i = y * (stride + 1) + 1;
      x < width;
      x++, i += channels, o += 4
    ) {
      rgba[o] = raw[i]!
      rgba[o + 1] = raw[i + 1]!
      rgba[o + 2] = raw[i + 2]!
      rgba[o + 3] = channels === 4 ? raw[i + 3]! : 255
    }
  return { width, height, rgba }
}

const paeth = (a: number, b: number, c: number) => {
  const p = a + b - c
  const [pa, pb, pc] = [Math.abs(p - a), Math.abs(p - b), Math.abs(p - c)]
  return pa <= pb && pa <= pc ? a : pb <= pc ? b : c
}
