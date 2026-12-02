import type { SurfaceView } from './mount.js'
import type { Patch, PatchElement } from './types.ts'

// stub: takes no parameters until the mount is written; assignable to the declared mountSurface
export function mountSurface(): SurfaceView {
  throw new Error('Not built yet.')
}

// the lists are only for tests until the mount reads them; `@__PURE__` lets the bundle drop what mountSurface does not use
const words = (s: string): ReadonlySet<string> => new Set(s.split(' '))

/** The tags the compiler writes for a surface, lower case. */
export const TAGS: ReadonlySet<string> = /* @__PURE__ */ words(
  'a article aside br button circle code defs details div ellipse feblend fecolormatrix fecomposite fegaussianblur feturbulence filter form g h1 h2 h3 h4 h5 h6 hr img input label li line lineargradient main marker mask nav ol p path polygon pre radialgradient rect section span stop summary svg table tbody td text textarea textpath th tr ul video',
)
/** The attribute names the compiler writes, exactly. */
export const ATTRS: ReadonlySet<string> = /* @__PURE__ */ words(
  'alt aria-controls aria-current aria-description aria-hidden aria-label aria-labelledby aria-selected basefrequency class colspan controls cx cy d data-a data-id data-key data-tip download fill height href id in in2 loop marker-end markerHeight markerWidth mask maskUnits maxlength method mode muted name numoctaves offset open operator orient placeholder playsinline points poster preserveAspectRatio r refX refY required result role rows rx ry seed src startoffset stddeviation stroke stroke-linecap stroke-linejoin stroke-width style text-anchor type values viewBox width x x1 x2 y y1 y2',
)
/** `data-s-<state name>` (STATE_NAME is /^[a-z0-9-]{1,32}$/): author-chosen, so a pattern. */
export const STATE_ATTR = /^data-s-[a-z0-9-]+$/
/** What the compiler writes in lower case, and what the SVG parser names it. */
export const SVG_CASE: Readonly<Record<string, string>> = {
  lineargradient: 'linearGradient',
  radialgradient: 'radialGradient',
  textpath: 'textPath',
  fegaussianblur: 'feGaussianBlur',
  feturbulence: 'feTurbulence',
  fecolormatrix: 'feColorMatrix',
  fecomposite: 'feComposite',
  feblend: 'feBlend',
  stddeviation: 'stdDeviation',
  basefrequency: 'baseFrequency',
  numoctaves: 'numOctaves',
  startoffset: 'startOffset',
}
/** The attributes that hold an address. */
export const ADDRESS = ['href', 'src', 'poster'] as const

/** A copy of core's `urlOk` (`packages/core/src/document/rules.ts`). */
export function urlOk(v: string): boolean {
  return (
    ![...v].some(ch => ch.charCodeAt(0) < 32 || ch === '\x7f') &&
    !v.includes('\\') &&
    /^(https?:|mailto:|#|\/(?!\/))/i.test(v)
  )
}

const plain = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' &&
  v !== null &&
  (Object.getPrototypeOf(v) === Object.prototype ||
    Object.getPrototypeOf(v) === null)
/** A RangeError from very deep nesting becomes the patch's own error. */
const deep = (e: unknown) =>
  e instanceof RangeError ? new Error('The patch is nested too deeply.') : e
const bad = (why: string): never => {
  throw new Error(`The patch ${why}.`)
}

function checkElement(e: unknown): void {
  if (
    !plain(e) ||
    typeof e.tag !== 'string' ||
    !plain(e.attrs) ||
    !Array.isArray(e.content)
  )
    return bad('is malformed: an element is not { tag, attrs, content }')
  if (!TAGS.has(e.tag)) bad(`holds a tag that is not allowed: ${e.tag}`)
  for (const [name, v] of Object.entries(e.attrs)) {
    if (typeof v !== 'string')
      bad(`is malformed: the value of ${name} is not text`)
    if (!ATTRS.has(name) && !STATE_ATTR.test(name))
      bad(`holds an attribute that is not allowed: ${name}`)
    // the compiler writes `name` only on `details`, every `id` with a dash (`w-...`) and `method` only as `dialog`; none may clobber a DOM property
    if (name === 'name' && e.tag !== 'details')
      bad(`holds an attribute that is not allowed: ${name}`)
    if (
      (name === 'id' && !(v as string).includes('-')) ||
      (name === 'method' && v !== 'dialog')
    )
      bad(`holds a value that is not allowed: ${name}`)
    if ((ADDRESS as readonly string[]).includes(name) && !urlOk(v as string))
      bad(`holds an address that is not allowed: ${name}`)
  }
  for (const c of e.content) {
    if (typeof c === 'string') continue
    if (plain(c) && !('tag' in c) && typeof c.id === 'string') continue
    checkElement(c)
  }
}

/** Throws an Error whose message starts "The patch " when `p` is not a patch or holds a tag, attribute name or address outside the lists. */
export function checkPatch(p: unknown): asserts p is Patch {
  const int = Number.isSafeInteger
  if (
    !plain(p) ||
    typeof p.surface !== 'string' ||
    !p.surface ||
    !int(p.from) ||
    !int(p.v) ||
    (p.from as number) < 0 ||
    (p.from as number) > (p.v as number) ||
    (p.css !== undefined && typeof p.css !== 'string') ||
    (p.fonts !== undefined && typeof p.fonts !== 'string') ||
    !plain(p.nodes)
  )
    bad('is malformed')
  try {
    for (const e of Object.values((p as Patch).nodes)) checkElement(e)
  } catch (e) {
    throw deep(e)
  }
}

/** The entries after `patch`, in tree order from '': a full state (`from` 0) replaces `held`; a partial one is laid over it. Ids are read with `Object.hasOwn`. Throws on a missing '' or a missing, repeated or circular reference. Ids nothing reaches are left out. */
export function mergeEntries(
  patch: Patch,
  held: ReadonlyMap<string, PatchElement>,
): Map<string, PatchElement> {
  const find = (id: string) =>
    Object.hasOwn(patch.nodes, id)
      ? patch.nodes[id]
      : patch.from === 0
        ? undefined
        : held.get(id)
  const out = new Map<string, PatchElement>()
  const path = new Set<string>()
  const visit = (id: string) => {
    if (path.has(id)) bad(`has a circular reference at "${id}"`)
    if (out.has(id)) bad(`lists "${id}" twice`)
    const e = find(id)
    if (!e)
      bad(id === '' ? 'has no root entry' : `is missing the entry "${id}"`)
    out.set(id, e!)
    path.add(id)
    const walk = (x: PatchElement) => {
      for (const c of x.content)
        if (typeof c === 'string') continue
        else if ('tag' in c) walk(c)
        else visit(c.id)
    }
    walk(e!)
    path.delete(id)
  }
  try {
    visit('')
  } catch (e) {
    throw deep(e)
  }
  return out
}

/** Design "The patch" table. */
export function verdict(
  patch: Patch,
  shown: { surface: string; v: number } | undefined,
): 'apply' | 'ignore' | 'missed' {
  if (patch.from === 0)
    return !shown || patch.surface !== shown.surface || patch.v >= shown.v
      ? 'apply'
      : 'ignore'
  if (!shown || patch.surface !== shown.surface || patch.from > shown.v)
    return 'missed'
  return patch.from < shown.v ? 'ignore' : 'apply'
}

/** `node` is the `data-id` before the first `~`; `row` the UTF-8 text of the `k<hex>` segment, if any. */
export function nodeOf(dataId: string): { node: string; row?: string } {
  const [node, ...rest] = dataId.split('~') as [string, ...string[]]
  for (const s of rest) {
    const hex = /^k((?:[0-9a-f]{2})*)$/.exec(s)?.[1]
    if (hex !== undefined)
      try {
        return {
          node,
          row: new TextDecoder('utf-8', { fatal: true }).decode(
            Uint8Array.from(hex.match(/../g) ?? [], h => parseInt(h, 16)),
          ),
        }
      } catch {
        return { node } // not UTF-8: no row
      }
  }
  return { node }
}

/** `type` is the input's `type` attribute, `null` for a textarea. A number input gives a number, an empty one undefined (left out); everything else the text. */
export function typedValue(
  type: string | null,
  value: string,
): string | number | undefined {
  if (type !== 'number') return value
  const x = Number(value)
  return value === '' || !Number.isFinite(x) ? undefined : x
}
