// Read only CSS forms that map to checked Culm declarations. Unsupported
// expressions remain with the normalizer, which returns a located warning.
const length = (s: string) => {
  const m = /^(-?(?:\d+|\d*\.\d+))(px|%|vw|vh|ch)?$/i.exec(s.trim())
  return m && (m[2] || +m[1] === 0)
    ? { n: +m[1]!, unit: m[2] ? m[2].toLowerCase() : 'px' }
    : undefined
}
/** The range core takes for an offset, by unit. */
export const OFFSET: Record<string, [number, number]> = {
  px: [-2000, 2000],
  '%': [-100, 100],
  ch: [-200, 200],
  vh: [-100, 100],
  vw: [-100, 100],
}
const track = (s: string) => {
  const m = /^([\d.]+)fr$/.exec(s)
  if (m && +m[1]! >= 0.1 && +m[1]! <= 12) return { fr: +m[1]! }
  if (s === 'max-content') return 'fit'
  const v = length(s)
  return v &&
    ['px', '%'].includes(v.unit) &&
    v.n >= 0 &&
    v.n <= (v.unit === '%' ? 100 : 2000)
    ? v
    : undefined
}

/** A single CSS transform function (rotate, translate, translateX or translateY) as Culm's `rotate` and `move`. */
export function transformDecl(value: string) {
  const m = /^\s*(rotate|translate[XY]?)\(([^)]*)\)\s*$/i.exec(value)
  if (!m) return undefined
  const fn = m[1]!.toLowerCase()
  if (fn === 'rotate') {
    const r = /^\s*(-?(?:\d+|\d*\.\d+))deg\s*$/i.exec(m[2]!)
    return r && Math.abs(+r[1]!) <= 360 ? { rotate: +r[1]! } : undefined
  }
  const v = m[2]!.split(',').map(length)
  // a shift core would refuse stays a `transform`, which is dropped with a warning
  const bad = (x: ReturnType<typeof length>) =>
    !x || !(x.n >= OFFSET[x.unit]![0] && x.n <= OFFSET[x.unit]![1])
  if (v.length > (fn === 'translate' ? 2 : 1) || v.some(bad)) return undefined
  const zero = { n: 0, unit: 'px' }
  const [x, y] = fn === 'translatey' ? [zero, v[0]!] : [v[0]!, v[1] ?? zero]
  return { move: { x, y } }
}

export function layoutDecl(input: Record<string, string>) {
  const d: Record<string, unknown> = { ...input }
  const inset: Record<string, unknown> = {}
  if (!input.inset)
    for (const k of ['top', 'right', 'bottom', 'left']) {
      if (!input[k]) continue
      const v = length(input[k])
      if (v) {
        inset[k] = v
        delete d[k]
      }
    }
  if (Object.keys(inset).length) d.inset = inset
  const tracks = input['grid-template-columns']?.trim().split(/\s+/).map(track)
  if (tracks && tracks.length <= 12 && tracks.every(t => t !== undefined)) {
    d.columns = tracks
    delete d['grid-template-columns']
  }
  const tf = transformDecl(input.transform ?? '')
  if (tf) {
    Object.assign(d, tf)
    delete d.transform
  }
  const bg = input.background || input['background-image']
  const grad =
    /^linear-gradient\(\s*(?:(-?(?:\d+|\d*\.\d+))deg\s*,)?\s*(.+)\)$/i.exec(
      bg ?? '',
    )
  if (grad) {
    const parts = grad[2]!
      .split(',')
      .map(s =>
        /^\s*(#(?:[\da-f]{3}|[\da-f]{6}))(?:\s+(\d+(?:\.\d+)?)%)?\s*$/i.exec(s),
      )
    if (parts.length >= 2 && parts.length <= 4 && parts.every(Boolean)) {
      const stops = parts.map((m, i) => ({
        color: m![1],
        at:
          m![2] === undefined
            ? i === 0
              ? 0
              : i === parts.length - 1
                ? 100
                : undefined
            : +m![2],
      }))
      for (let i = 1; i < stops.length - 1; i++)
        if (stops[i]!.at === undefined) {
          const last = i - 1,
            next = stops.findIndex((s, j) => j > i && s.at !== undefined)
          stops[i]!.at =
            stops[last]!.at! +
            (stops[next]!.at! - stops[last]!.at!) / (next - last)
        }
      if (
        stops.every(
          (s, i) =>
            s.at! >= 0 && s.at! <= 100 && (!i || s.at! >= stops[i - 1]!.at!),
        )
      ) {
        d.gradient = {
          angle: ((Number(grad[1] ?? 180) % 360) + 360) % 360,
          stops,
        }
        delete d[input.background ? 'background' : 'background-image']
      }
    }
  }
  if (input.display === 'none') {
    d.hidden = true
    delete d.display
  }
  if (input['text-transform'] === 'uppercase') {
    d.upper = true
    delete d['text-transform']
  }
  if (input['white-space'] === 'nowrap') {
    d.nowrap = true
    delete d['white-space']
  }
  if (
    typeof input['z-index'] === 'string' &&
    /^-?\d+$/.test(input['z-index'].trim())
  ) {
    d.z = Number(input['z-index'].trim())
    delete d['z-index']
  }
  if (input['aspect-ratio']) {
    const m = /^([\d.]+)(?:\s*\/\s*([\d.]+))?$/.exec(input['aspect-ratio'])
    if (m && +m[1]! > 0 && Number(m[2] ?? 1) > 0) {
      d.aspect = +m[1]! / Number(m[2] ?? 1)
      delete d['aspect-ratio']
    }
  }
  return d
}
