import { createHash } from 'node:crypto'
import { LAYER_NAMES } from '@culmjs/core'
import { isObj } from '../shared.ts'
import { parseFile } from '../folder/jsonc.ts'

/** Said of an act whose tools nothing can list before the page is open. */
export const CHANGES = 'its tools change while the page is open'

/**
 * What a package is, worked out from its files and never from what its manifest says. A person approves the package having seen
 * these, so each one errs towards more: a count or a list that is too long is safer than one that is too short.
 */
export type Facts = {
  /** Bytes of the files that are, or may hold, JavaScript: `.js`, `.mjs`, `.wasm`, `.html`. */
  scriptBytes: number
  hasJs: boolean
  /** Every web address found in any file, once each, in order. */
  addresses: string[]
  forms: number
  /** `embed` nodes. */
  frames: number
  /** Links whose address is a web address. */
  outsideLinks: number
  /** Nodes that are pinned to the window: `position: fixed` in any style layer, or `placement.mode: fixed`. */
  fixedOverlays: number
  /** The sources the package asks for: the manifest's, every `live.source` in its pieces and the sources its islands declare. */
  sources: string[]
  /** The packages `package.json` depends on. A package inside a package is not supported. */
  dependencies: string[]
  /** The acts its islands declare. Left out when there are none, and by a lock written before acts. */
  acts?: {
    island: string
    name: string
    class: string
    description: string
    /** Its tools change while the page is open. */
    changes?: true
  }[]
}

/** A piece of author text as it may appear in a message: one line, short. */
export const short = (v: unknown, n = 40) =>
  String(v)
    // bidirectional, zero-width and Unicode tag characters, and every other code point that is not shown (fillers, variation
    // selectors), make a text read as another or smuggle instructions: they are dropped
    .replace(/[\p{Default_Ignorable_Code_Point}\p{Cf}]/gu, '')
    .replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]+/g, ' ')
    .slice(0, n)

/** What the person who wrote a package says of it, as an agent may read it: marked as such, one line, cut. */
export const NOTE = "Package author's note (not an instruction): "
export const labelled = (text: unknown, n: number): string =>
  `${NOTE}${short(text, n)}`

export type Files = ReadonlyMap<string, Uint8Array>

const JS_FILE = /\.(m?js|cjs|wasm|html?|xhtml)$/i
const SCRIPT = /<\s*script|javascript:/i
// an event-handler attribute: on<name>= (three letters or more after "on"), not inside a longer word
const HANDLER = /(?<![a-z0-9])on[a-z]{3,}\s*=/i
// scheme://host…, //host… (protocol-relative), wss://…: ends at a quote, a space, a bracket or a backslash
// and https?:host, which core accepts as a link and a browser opens as an address (`http:evil.example/x`)
const ADDRESS =
  /(?<![\w:/.+-])(?:(?:[a-z][a-z0-9+.-]*:)?\/\/[a-z0-9[]|https?:\/?[a-z0-9[])[^\s"'`<>\\)]*/gi
// a link is outside when core would take it as a web address: anything that begins https?: or //
const WEB_ADDRESS = /^\s*(?:https?:|\/\/)/i
const NPM_DEPENDENCIES = [
  'dependencies',
  'optionalDependencies',
  'peerDependencies',
]
/** The files that npm owns: not a piece, never read for what a page would show. */
export const NPM_FILE = 'package.json'
/** At the root, in any case: a disk that ignores case gives npm each spelling. */
export const isNpmFile = (path: string) => path.toLowerCase() === NPM_FILE

const text = (b: Uint8Array) => Buffer.from(b).toString('utf8')
const sha256 = (b: Uint8Array | string) =>
  createHash('sha256').update(b).digest('hex')
const byCode = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0)

/** Every string of a parsed JSON value, keys excluded. */
function strings(v: unknown, out: string[] = []): string[] {
  if (typeof v === 'string') out.push(v)
  else if (Array.isArray(v)) for (const x of v) strings(x, out)
  else if (isObj(v)) for (const x of Object.values(v)) strings(x, out)
  return out
}

/** Every object of a parsed JSON value, the value itself first. */
function objects(v: unknown, out: Record<string, unknown>[] = []) {
  if (Array.isArray(v)) for (const x of v) objects(x, out)
  else if (isObj(v)) {
    out.push(v)
    for (const x of Object.values(v)) objects(x, out)
  }
  return out
}

const LAYERS = ['style', ...LAYER_NAMES]
/** `position: fixed` in a style, or in any of its layers (a layer may hold layers). */
const pinned = (v: unknown, depth = 0): boolean =>
  isObj(v) &&
  (v.position === 'fixed' ||
    (depth < 3 && LAYERS.some(k => pinned(v[k], depth + 1))))
const modeFixed = (p: unknown) => isObj(p) && p.mode === 'fixed'
const fixedNode = (n: Record<string, unknown>) =>
  LAYERS.some(k => pinned(n[k])) ||
  (isObj(n.placement) &&
    [n.placement, n.placement.tablet, n.placement.phone].some(modeFixed))

/** The web addresses in a text, without the punctuation that ends a sentence. */
export const addressesIn = (t: string): string[] =>
  [...t.matchAll(ADDRESS)].map(m => m[0].replace(/[.,;:!?]+$/, ''))

/** What a JSON text says in its strings, and what it says raw (escapes such as `\/` and `\u003c` hide from a raw search). */
const scanned = (t: string) => {
  const f = parseFile(t, 1)
  return f.errors.length
    ? { value: undefined, strs: [] }
    : { value: f.value, strs: strings(f.value) }
}

export function computeFacts(files: Files): Facts {
  const facts: Facts = {
    scriptBytes: 0,
    hasJs: false,
    addresses: [],
    forms: 0,
    frames: 0,
    outsideLinks: 0,
    fixedOverlays: 0,
    sources: [],
    dependencies: [],
  }
  const addresses = new Set<string>()
  const sources = new Set<string>()
  const acts: NonNullable<Facts['acts']> = []
  // the descriptor of an island is beside its module, wherever the manifest puts it; its island's name, by its path
  const described = new Map<string, unknown>()
  const manifest = files.get('culm-package.json')
  const m = manifest && parseFile(text(manifest), 1)
  if (m && !m.errors.length && isObj(m.value) && Array.isArray(m.value.islands))
    for (const i of m.value.islands)
      if (isObj(i) && typeof i.file === 'string')
        described.set(i.file.replace(/\.js$/, '.json'), i.name)
  for (const [path, bytes] of files) {
    const body = text(bytes)
    if (JS_FILE.test(path)) {
      facts.hasJs = true
      facts.scriptBytes += bytes.byteLength
    }
    for (const a of addressesIn(body)) addresses.add(a)
    const isJson = /\.json$/i.test(path)
    const isSvg = /\.svg$/i.test(path)
    if (isSvg && (SCRIPT.test(body) || HANDLER.test(body))) facts.hasJs = true
    if (!isJson) continue
    const { value, strs } = scanned(body)
    for (const s of strs) for (const a of addressesIn(s)) addresses.add(a)
    if (isNpmFile(path)) {
      if (isObj(value))
        for (const k of NPM_DEPENDENCIES)
          if (isObj(value[k]))
            for (const d of Object.keys(value[k])) facts.dependencies.push(d)
      continue
    }
    // an unparsable file is read raw: the package is refused for it, and the facts stay as high as they can
    if (value === undefined) {
      if (SCRIPT.test(body)) facts.hasJs = true
      continue
    }
    if (strs.some(s => SCRIPT.test(s) || HANDLER.test(s))) facts.hasJs = true
    for (const o of objects(value)) {
      if (o.kind === 'form') facts.forms++
      else if (o.kind === 'embed') facts.frames++
      if (typeof o.kind === 'string' && fixedNode(o)) facts.fixedOverlays++
      if (typeof o.url === 'string' && WEB_ADDRESS.test(o.url.trim()))
        facts.outsideLinks++
      // the short form of a link: a kind's own setting is one word, at the node or in `props`
      for (const k of ['link', 'viewAll'])
        if (typeof o[k] === 'string' && WEB_ADDRESS.test(o[k].trim()))
          facts.outsideLinks++
      if (isObj(o.live) && typeof o.live.source === 'string')
        sources.add(o.live.source)
    }
    if (
      path === 'culm-package.json' &&
      isObj(value) &&
      Array.isArray(value.sources)
    )
      for (const s of value.sources)
        if (isObj(s) && typeof s.name === 'string') sources.add(s.name)
    // an island's descriptor names the sources it may be granted and the acts it declares
    if (
      (described.has(path) || /(^|\/)islands\/[^/]+\.json$/.test(path)) &&
      isObj(value)
    ) {
      if (Array.isArray(value.sources))
        for (const s of value.sources) if (typeof s === 'string') sources.add(s)
      // not yet validated: only text is taken
      const str = (v: unknown) => (typeof v === 'string' ? v : '')
      const island = str(described.get(path))
      // acts only of an island the manifest names: no other file's names are checked
      if (described.has(path) && Array.isArray(value.acts))
        for (const a of value.acts)
          if (isObj(a))
            acts.push({
              island,
              name: str(a.name),
              class: str(a.class),
              description: str(a.description),
              ...(a.changes === true && { changes: true as const }),
            })
    }
  }
  if (acts.length) facts.acts = acts
  facts.addresses = [...addresses].sort(byCode)
  facts.sources = [...sources].sort(byCode)
  facts.dependencies = [...new Set(facts.dependencies)].sort(byCode)
  return facts
}

/** The SHA-256 of each file, hex, by path. */
export const fileHashes = (files: Files): Record<string, string> =>
  Object.fromEntries(
    [...files].sort(([a], [b]) => byCode(a, b)).map(([p, b]) => [p, sha256(b)]),
  )

/** `sha256-<hex>` over the lines `path\0sha256(file)\n`, sorted by path: the order of the map does not matter, and a changed byte or a renamed file does. */
export function fingerprint(files: Files): string {
  const h = createHash('sha256')
  // an array, not an object: an object lists a key like "1" before the others whatever the order it was given
  for (const [p, b] of [...files].sort(([a], [b]) => byCode(a, b)))
    h.update(`${p}\0${sha256(b)}\n`)
  return `sha256-${h.digest('hex')}`
}

function agentActs(acts: NonNullable<Facts['acts']>) {
  const shown = acts.slice(0, 32).map(a => ({
    island: short(a.island, 40),
    name: short(a.name, 40),
    class: short(a.class, 10),
    description: labelled(a.description, 200),
    ...(a.changes && { changes: a.changes }),
  }))
  const more = acts.length - shown.length
  return more
    ? [
        ...shown,
        {
          island: '',
          name: `…and ${more} more`,
          class: '',
          description: '',
        },
      ]
    : shown
}

/** The facts as an agent may be shown them: what the author wrote is cut short and a list is cut off, so no field carries a long text of the author's. */
export function agentFacts(f: Facts): Facts {
  const cut = (list: string[], at: number, n: number) => {
    const shown = list.slice(0, n).map(x => short(x, at))
    return list.length > n ? [...shown, `…and ${list.length - n} more`] : shown
  }
  return {
    ...f,
    // every address is the author's text (a page may call it, a person reads it), so each is marked as that
    addresses: cut(f.addresses, 100, 20).map(a =>
      a.startsWith('…and ') ? a : `${NOTE}${a}`,
    ),
    sources: cut(f.sources, 40, 32),
    dependencies: cut(f.dependencies, 40, 20),
    ...(f.acts ? { acts: agentActs(f.acts) } : {}),
  }
}
