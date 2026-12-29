// JSX elements <-> Culm nodes. `want` builds the tree the JSX describes, `emit` writes a node back as JSX, `reconcile` turns the
// difference between a tree and a want into core operations (add, remove, move, setProps, setStyle ...). Nothing here writes; core `apply` does.
import {
  KINDS,
  kindSpec,
  LAYER_NAMES,
  type KindSpec,
  type Node,
  type Registry,
} from '@culmjs/core'
import { ID_RE } from '../shared.ts'
import { JsxError, linkOf, type El, type Loc } from './parse.ts'
import { STYLE_ALIASES, type Warning } from './normalise.ts'

type Obj = Record<string, unknown>
const isObj = (v: unknown): v is Obj =>
  typeof v === 'object' && v !== null && !Array.isArray(v)

/** Attributes that are about the node, not its settings. A setting with one of these names (an embed's `id`) goes in `props={{...}}`. */
const LAYERS: Record<string, string> = {
  style: 'base',
  tablet: 'tablet',
  phone: 'phone',
  hover: 'hover',
  dark: 'dark',
}
/** The layers that need `states={{...}}`: every one the document has that has no attribute of its own. */
export const STATE_LAYERS: string[] = LAYER_NAMES.filter(
  k => !Object.values(LAYERS).includes(k),
)
/** The style keys that hold a list of entries, which `states` carries beside the layers: a state's `when`, a container's `atWidth` and a block's `has`. */
export const STYLE_LISTS = ['when', 'atWidth', 'has']
/** The declarations of a `when` entry. */
export const WHEN_PARTS = ['decl', 'hover', 'dark', 'darkHover'] as const
/** The lists an operation writes whole, and what a page write that leaves one out is told: a person's width rules are not lost by saying nothing. */
export const WHOLE_LISTS = ['atWidth', 'has'] as const
export const listSaid = (k: string, id: string) =>
  `"${id}" has ${k} and this write leaves it out. Write the list again to keep it, or ${k}: [] to remove it.`
const EXTRAS = [
  'slot',
  'placement',
  'hide',
  'repeat',
  'each',
  'bind',
  'showIf',
  'showIfAny',
  'state',
  'on',
  'motion',
  'live',
  'tool',
]
const RESERVED = new Set([
  'id',
  'nodeName',
  'keep',
  'props',
  'states',
  ...Object.keys(LAYERS),
  ...EXTRAS,
])
/** Written only by inserting a block; never shown, never set. */
const MARKS = ['sample', 'chrome']

const specOf = (kind: string, registry?: Registry): KindSpec | undefined =>
  kindSpec(kind, registry?.kinds()) ?? KINDS[kind as keyof typeof KINDS]

export const kindOf = (
  name: string,
  registry?: Registry,
): string | undefined => {
  const k = name.replace(/([a-z0-9])([A-Z])/g, '$1-$2').toLowerCase()
  return specOf(k, registry) && k !== 'instance' ? k : undefined
}
export const nameOf = (kind: string) =>
  kind
    .split('-')
    .map(s => s[0]!.toUpperCase() + s.slice(1))
    .join('')
const kindWord = (name: string) =>
  name.replace(/(?!^)[A-Z]/g, c => `-${c}`).toLowerCase()
/** A message about elements and attributes, in the words of an author who wrote JSON nodes. */
export const inJson = (message: string) =>
  message
    .replace(/(\w+)=\{(\{.*?\}|\[.*?\]|\d+)\}/g, '$1:$2')
    .replace(/\{\{(.*?)\}\}/g, '{$1}')
    .replace(/\b(type|input|name)="/g, '$1:"')
    .replace(
      /<([A-Z]\w*) ([^<>]*)>/g,
      (_, name: string, rest: string) => `{kind:"${kindWord(name)}",${rest}}`,
    )
    .replace(/<([A-Z]\w*)>/g, (_, name: string) => `"${kindWord(name)}"`)
/** `accept` lets `culm check` pass a finding, so no write takes it. As a text it is the attribute of an HTML input, which no field has. */
export const NO_ACCEPT =
  'accept is what only a person writes, in the file of the page, about a finding they looked at: ask them, or change the block so that the finding goes.'
export const ELEMENTS = Object.keys(KINDS)
  .filter(k => k !== 'instance')
  .map(nameOf)

export type Want = {
  id?: string
  kind: string
  name?: string
  keep?: boolean
  props: Obj
  layers: Obj
  extras: Obj
  children: Want[]
  at: Loc
  path: string
}

const need = (
  a: { value: unknown; at: Loc },
  name: string,
  ok: boolean,
  what: string,
) => {
  if (!ok) throw new JsxError(`${name} must be ${what}.`, a.at)
}

/** Names an author brings from HTML and other kits, and the Culm element each stands for. */
const ELEMENT_ALIASES: Record<string, [string, Obj?]> = {
  Div: ['column'],
  Section: ['column'],
  Container: ['column'],
  Stack: ['column'],
  VStack: ['column'],
  Article: ['column'],
  Main: ['column'],
  HStack: ['row'],
  Flex: ['row'],
  P: ['text', { level: 'p' }],
  Paragraph: ['text', { level: 'p' }],
  Span: ['text', { level: 'span' }],
  Label: ['text', { level: 'p' }],
  Heading: ['text', { level: 'h2' }],
  H1: ['text', { level: 'h1' }],
  H2: ['text', { level: 'h2' }],
  H3: ['text', { level: 'h3' }],
  H4: ['text', { level: 'h4' }],
  H5: ['text', { level: 'h5' }],
  H6: ['text', { level: 'h6' }],
  Img: ['image'],
  Hr: ['divider'],
}

export function want(
  el: El,
  index: number,
  parent: string,
  errs: JsxError[],
  warns: Warning[] = [],
  registry?: Registry,
  convert = false,
): Want | undefined {
  const alias = Object.hasOwn(ELEMENT_ALIASES, el.name)
    ? ELEMENT_ALIASES[el.name]
    : undefined
  const kind = kindOf(el.name, registry) ?? alias?.[0]
  const path =
    el.sourcePath ?? `${parent ? `${parent} > ` : ''}${el.name}[${index}]`
  const say = (message: string, at: Loc = el.at, lost?: true) =>
    warns.push({
      ...(lost && { lost }),
      message: `${path}: ${message}`,
      jsx: { path, line: at.line, column: at.col },
    })
  if (kind && alias && !kindOf(el.name, registry))
    say(`<${el.name}> is not a Culm element; used as <${nameOf(kind)}>`)
  if (!kind) {
    errs.push(
      new JsxError(
        el.sourcePath
          ? `Unknown kind "${kindWord(el.name)}". Kinds: ${ELEMENTS.map(kindWord).join(', ')}.`
          : `Unknown element <${el.name}>. Elements: ${ELEMENTS.join(', ')}, and <Site> first.`,
        el.at,
        path,
      ),
    )
    el.children.forEach((c, i) =>
      want(c, i, path, errs, warns, registry, convert),
    )
    return undefined
  }
  const spec = specOf(kind, registry)!
  const w: Want = {
    kind,
    props: { ...alias?.[1] },
    layers: {},
    extras: {},
    children: [],
    at: el.at,
    path,
  }
  for (const [name, a] of el.attrs) {
    try {
      attribute(w, el, spec, name, a, say, convert)
    } catch (e) {
      if (!(e instanceof JsxError)) throw e
      errs.push(new JsxError(e.message, e.at, path))
    }
  }
  try {
    words(w, el, kind)
  } catch (e) {
    if (!(e instanceof JsxError)) throw e
    errs.push(new JsxError(e.message, e.at, path))
  }
  w.children = el.children.flatMap((c, i) => {
    const x = want(c, i, path, errs, warns, registry, convert)
    return x ? [x] : []
  })
  return w
}

function words(w: Want, el: El, kind: string) {
  const text =
    el.parts ?? (el.text !== undefined ? [{ text: el.text }] : undefined)
  if (!text) return
  const key = kind === 'text' ? 'runs' : kind === 'button' ? 'label' : ''
  if (!key)
    throw new JsxError(`<${el.name}> holds no text; put it in a <Text>.`, el.at)
  if (key in w.props)
    throw new JsxError(
      `<${el.name}> has ${key} and text${el.sourcePath ? '' : ' between the tags'}; give one.`,
      el.at,
    )
  if (key === 'label' && el.parts)
    throw new JsxError('A <Button> label has no line break or marks.', el.at)
  w.props[key] = key === 'runs' ? text : el.text
}

function attribute(
  w: Want,
  el: El,
  spec: KindSpec,
  name: string,
  a: { value: unknown; at: Loc },
  say: (message: string, at?: Loc, lost?: true) => void,
  convert = false,
) {
  const v = a.value
  const notSetting = (k: string, more = '') =>
    say(
      `"${k}" is not a setting of <${el.name}> (its settings: ${Object.keys(spec.props).join(', ') || 'none'})${more}`,
      a.at,
      true,
    )
  const noAccept = (x: unknown) =>
    typeof x !== 'string'
      ? say(NO_ACCEPT, a.at, true)
      : notSetting(
          'accept',
          w.kind === 'field'
            ? '. No field takes a file: link to a service that does'
            : '',
        )
  /** A layer may come in parts (`style` and a style written as an attribute, `states` and `open`): they add up, and nothing is given twice. */
  const put = (layer: string, x: unknown) => {
    const had = w.layers[layer]
    if (had === undefined) w.layers[layer] = x
    else {
      const twice =
        isObj(had) && isObj(x)
          ? Object.keys(x).find(k => Object.hasOwn(had, k))
          : ''
      if (twice !== undefined)
        throw new JsxError(
          `<${el.name}> has ${layer === 'base' ? 'style' : layer}${twice && `.${twice}`} twice; give one.`,
          a.at,
        )
      w.layers[layer] = { ...(had as Obj), ...(x as Obj) }
    }
  }
  if (name === 'id') {
    need(a, 'id', typeof v === 'string', 'a text')
    w.id = v as string
  } else if (name === 'nodeName') {
    need(a, name, typeof v === 'string', 'a text')
    w.name = v as string
  } else if (name === 'keep') {
    need(a, name, typeof v === 'boolean', 'true or false')
    w.keep = v as boolean
  } else if (Object.hasOwn(LAYERS, name)) {
    need(a, name, isObj(v), 'an object: {{ ... }}')
    put(LAYERS[name]!, v)
  } else if (name === 'states') {
    need(a, name, isObj(v), 'an object: {{ pressed: {...} }}')
    for (const [k, x] of Object.entries(v as Obj)) {
      if (STYLE_LISTS.includes(k))
        need(
          a,
          `states.${k}`,
          Array.isArray(x) && x.every(isObj),
          'a list of objects',
        )
      else if (STATE_LAYERS.includes(k))
        need(a, `states.${k}`, isObj(x), 'an object')
      else
        throw new JsxError(
          `states has no "${k}". It has: ${STATE_LAYERS.join(', ')}, ${STYLE_LISTS.join(', ')}.`,
          a.at,
        )
      put(k, x)
    }
  } else if (STATE_LAYERS.includes(name) && isObj(v)) {
    // written beside `style`, as `hover` and `dark` are; a name that is a setting too (`disabled`, `current`) is the layer only as an object
    put(name, v)
  } else if (STYLE_LISTS.includes(name)) {
    need(a, name, Array.isArray(v) && v.every(isObj), 'a list of objects')
    put(name, v)
  } else if (name === 'props') {
    need(a, name, isObj(v), 'an object')
    const { accept, ...props } = v as Obj
    if (accept === undefined || Object.hasOwn(spec.props, 'accept'))
      Object.assign(w.props, v)
    else {
      Object.assign(w.props, props)
      noAccept(accept)
    }
  } else if (
    convert &&
    name === 'origin' &&
    isObj(v) &&
    typeof v.block === 'string'
  )
    // the block tag a read shows on a section: the server writes it when a block is inserted, so a copy of it is dropped
    say(
      'origin is the block tag the server writes; it was dropped (a transform origin is style.origin)',
      a.at,
    )
  else if (EXTRAS.includes(name)) w.extras[name] = v
  else if (name === 'href' && Object.hasOwn(spec.props, 'link'))
    w.props.link = v
  else if (w.kind === 'image' && (name === 'generate' || name === 'aspect'))
    w.props[name] = v
  else if (
    w.kind === 'shape' &&
    [
      'scene',
      'curve',
      'arc',
      'wave',
      'chart',
      'diagram',
      'contours',
      'stamp',
    ].includes(name)
  )
    w.props[name] = v
  else if (Object.hasOwn(spec.props, name)) w.props[name] = v
  else if (name === 'accept') noAccept(v)
  else if (name === 'name' && typeof v === 'string') {
    w.name = v
    say("name is the node's name; written nodeName", a.at)
  } else if (name === 'required' && typeof v === 'boolean') {
    w.keep = v
    say('required is written keep', a.at)
  } else if (el.name === 'Field' && name === 'type' && typeof v === 'string') {
    // an input's type names the field: email, message (textarea) or name
    const types: Record<string, string> = {
      email: 'email',
      textarea: 'message',
      text: 'name',
    }
    const n = Object.hasOwn(types, v) ? types[v] : undefined
    // a field with a name of its own keeps it, and takes the type as its input
    const named = el.attrs.has('name')
    const input = (named && v === 'email') || v === 'tel'
    if (input) w.props.input ??= v
    else if (n && !named) w.props.name = n
    const done = input
      ? `set input="${v}"`
      : named && v === 'text'
        ? 'a field is one already'
        : n && !named
          ? `set name="${n}"`
          : undefined
    say(
      `type="${v}" is not a setting of <Field>; ${done ?? 'write input="..." or name="..."'}`,
      a.at,
      done ? undefined : true,
    )
  } else if (/^on[A-Z]|^dangerouslySetInnerHTML$/.test(name))
    throw new JsxError(
      `"${name}" would run code, and a Culm page has none. Use on={[...]} for actions, or link on a <Button>.`,
      a.at,
    )
  else if (
    (spec.styles as string[]).includes(
      Object.hasOwn(STYLE_ALIASES, name) ? STYLE_ALIASES[name]! : name,
    ) ||
    Object.hasOwn(STYLE_ALIASES, name)
  ) {
    put('base', { [name]: v })
    say(`${name} is a style; written in style={{...}}`, a.at)
  } else notSetting(name)
}

/** The node an `add` operation takes; `deep` false leaves the children to later operations (when some of them are existing nodes to move in). */
export function toNew(w: Want, deep = true): Obj {
  const n: Obj = { kind: w.kind }
  if (w.id !== undefined) n.id = w.id
  if (w.name !== undefined) n.name = w.name
  if (w.keep !== undefined) n.required = w.keep
  if (Object.keys(w.props).length) n.props = w.props
  // an empty list is how a write says a block has none
  const style = Object.entries(w.layers).filter(
    ([k, v]) => !(STYLE_LISTS.includes(k) && (v as unknown[]).length === 0),
  )
  if (style.length) n.style = Object.fromEntries(style)
  Object.assign(n, w.extras)
  if (deep && w.children.length) n.children = w.children.map(c => toNew(c))
  return n
}

// ---- emit

/** A value as the literal the parser reads back: `{ a: 1, "b-c": [2, "x"] }`. */
const lit = (v: unknown): string =>
  Array.isArray(v)
    ? `[${v.map(lit).join(', ')}]`
    : isObj(v)
      ? Object.keys(v).length
        ? `{ ${Object.entries(v)
            .filter(([, x]) => x !== undefined)
            .map(
              ([k, x]) =>
                `${/^[A-Za-z_]\w*$/.test(k) ? k : JSON.stringify(k)}: ${lit(x)}`,
            )
            .join(', ')} }`
        : '{}'
      : (JSON.stringify(v) ?? 'null')
const attr = (k: string, v: unknown) =>
  v === true
    ? k
    : typeof v === 'string'
      ? `${k}=${JSON.stringify(v)}`
      : `${k}={${lit(v)}}`
/** Runs that are only plain words and line breaks, as the text between tags (`a<br />b`); else undefined. */
const wordsOf = (runs: unknown[]): string | undefined => {
  const out: string[] = []
  for (const [i, r] of runs.entries()) {
    if (!isObj(r)) return undefined
    const k = Object.keys(r).join()
    if (k === 'br' && r.br === true) out.push('<br />')
    else if (k === 'text' && typeof r.text === 'string' && plainText(r.text)) {
      if (
        typeof runs[i - 1] === 'object' &&
        isObj(runs[i - 1]) &&
        'text' in (runs[i - 1] as Obj)
      )
        return undefined // two texts in a row would read back as one
      out.push(r.text)
    } else return undefined
  }
  return out.length ? out.join('') : undefined
}
const plainText = (s: string) => s !== '' && !/[<>{}&\\\n]| {2}|^ | $/.test(s)

/** The `href` that reads back as this link, or undefined (a file link, or a value that would read back as another link kind). */
const hrefOf = (l: unknown): string | undefined => {
  if (!isObj(l) || Object.keys(l).length !== 1) return undefined
  const href =
    typeof l.page === 'string'
      ? l.page
      : typeof l.email === 'string'
        ? `mailto:${l.email}`
        : typeof l.url === 'string'
          ? l.url
          : undefined
  return href !== undefined && canon(linkOf(href)) === canon(l)
    ? href
    : undefined
}
const SHORT: [Obj, string][] = [
  [{ weight: 700 }, 'b'],
  [{ italic: true }, 'i'],
  [{ underline: true }, 'u'],
  [{ strike: true }, 's'],
]
/**
 * Runs that hold marks (a style or a link), as words and marks between the tags: `Hi <b>there</b> <a href="/x">link</a>`; else undefined.
 * Each run is one piece, so the reader gets the same runs back: a word is written plain only where no space would be trimmed and no
 * neighbour would join it, else as `{"..."}`.
 */
const marksOf = (runs: unknown[]): string | undefined => {
  const out: string[] = []
  const last = runs.length - 1
  for (const [i, r] of runs.entries()) {
    if (!isObj(r)) return undefined
    if (r.br === true && Object.keys(r).length === 1) {
      out.push('<br />')
      continue
    }
    if (typeof r.text !== 'string' || r.text === '') return undefined
    if (
      Object.keys(r).some(
        k => !['text', 'style', 'link', 'code', 'lang'].includes(k),
      )
    )
      return undefined
    const style =
      isObj(r.style) && Object.keys(r.style).length ? r.style : undefined
    if (r.style !== undefined && !style) return undefined
    const href = r.link === undefined ? undefined : hrefOf(r.link)
    if (r.link !== undefined && href === undefined) return undefined
    const prev = runs[i - 1] as Obj | undefined
    const next = runs[i + 1] as Obj | undefined
    const plain =
      /^[^<>{}&\\\n]+$/.test(r.text) &&
      !/ {2}/.test(r.text) &&
      !(r.text.startsWith(' ') && (i === 0 || prev?.br === true)) &&
      !(r.text.endsWith(' ') && (i === last || next?.br === true)) &&
      // a plain word right after a plain word would read back as one
      !(
        !style &&
        !href &&
        !r.code &&
        !r.lang &&
        prev &&
        !prev.style &&
        !prev.link &&
        !prev.code &&
        !prev.lang &&
        'text' in prev
      )
    const word = plain ? r.text : `{${JSON.stringify(r.text)}}`
    if (r.code !== undefined && r.code !== true) return undefined
    if (r.lang !== undefined && typeof r.lang !== 'string') return undefined
    const inner = r.code && href ? `<code>${word}</code>` : word
    if (!style && !href && !r.code && !r.lang) {
      out.push(word)
      continue
    }
    const short =
      !href && !r.code && SHORT.find(([s]) => canon(s) === canon(style))
    const tag = href ? 'a' : r.code ? 'code' : short ? short[1] : 'span'
    const at = [
      href ? `href=${JSON.stringify(href)}` : '',
      r.lang ? `lang=${JSON.stringify(r.lang)}` : '',
      style && !short ? attr('style', style) : '',
    ].filter(Boolean)
    out.push(`<${tag}${at.map(x => ` ${x}`).join('')}>${inner}</${tag}>`)
  }
  return out.length ? out.join('') : undefined
}

export function emit(n: Node, ind = '', registry?: Registry): string {
  const spec = specOf(n.kind, registry)
  if (!spec || n.kind === 'instance')
    throw new Error(`a ${n.kind} cannot be shown as JSX`)
  const attrs = [attr('id', n.id)]
  if (n.name !== spec.label) attrs.push(attr('nodeName', n.name))
  if (n.required !== undefined) attrs.push(attr('keep', n.required))
  let text: string | undefined
  const held: Obj = {}
  for (const [k, v] of Object.entries(n.props ?? {})) {
    if (MARKS.includes(k) || v === undefined) continue
    const words =
      k === 'runs' && Array.isArray(v)
        ? (wordsOf(v) ??
          ((v as unknown[]).some(r => isObj(r) && ('style' in r || 'link' in r))
            ? marksOf(v)
            : undefined))
        : undefined
    if (words !== undefined) text = words
    else if (RESERVED.has(k)) held[k] = v
    else attrs.push(attr(k, v))
  }
  if (Object.keys(held).length) attrs.push(attr('props', held))
  const s = n.style ?? {}
  for (const [a, layer] of Object.entries(LAYERS))
    if (s[layer as 'base']) attrs.push(attr(a, s[layer as 'base']))
  const states: Obj = {}
  for (const k of [...STATE_LAYERS, ...STYLE_LISTS])
    if (s[k as 'open']) states[k] = s[k as 'open']
  if (Object.keys(states).length) attrs.push(attr('states', states))
  for (const k of EXTRAS) {
    const v = (n as unknown as Obj)[k]
    if (
      v !== undefined &&
      !(k === 'slot' && isObj(v) && !Object.keys(v).length)
    )
      attrs.push(attr(k, v))
  }
  const name = nameOf(n.kind)
  const head = `${ind}<${name} ${attrs.join(' ')}`
  const open =
    head.length > 100
      ? `${ind}<${name}\n${attrs.map(a => `${ind}  ${a}`).join('\n')}\n${ind}`
      : head
  const kids = n.children ?? []
  if (!kids.length && text === undefined)
    return `${open}${head.length > 100 ? '' : ' '}/>`
  if (text !== undefined && !kids.length) return `${open}>${text}</${name}>`
  return `${open}>\n${kids.map(c => emit(c, `${ind}  `, registry)).join('\n')}\n${ind}</${name}>`
}

// ---- reconcile

export type Entry = {
  op: Obj
  want?: Want
  /** Index in write.ops when an ordered JSON edit produced this core operation. */
  editIndex?: number
  editPath?: string
}
export const canon = (v: unknown): string =>
  JSON.stringify(v, (_k, x: unknown) =>
    isObj(x)
      ? Object.fromEntries(
          Object.entries(x).sort(([a], [b]) => (a < b ? -1 : 1)),
        )
      : x,
  ) ?? 'u'

/** The keys of `to` that differ from `from`, and null for those only `from` has. */
function delta(from: Obj, to: Obj): Obj {
  const out: Obj = {}
  for (const k of Object.keys(to))
    if (canon(to[k]) !== canon(from[k])) out[k] = to[k]
  for (const k of Object.keys(from)) if (!(k in to)) out[k] = null
  return out
}
const some = (o: Obj) => Object.keys(o).length > 0

/**
 * The `setStyle` operations that make the `when` list of a block into `to`, in its order, since a later entry wins. An operation finds an entry by its state
 * and value, changes it where it is, adds one that is not there last, and removes one with nothing left. So a list whose order they cannot give is cleared
 * from the first entry that differs and added again, and one that names a state and value twice can only be kept as it is.
 */
function updateWhen(
  from: Obj[],
  to: Obj[],
  set: (when: Obj, change: Obj) => void,
  say: (message: string) => void,
) {
  if (canon(from) === canon(to)) return
  const key = (e: Obj) => canon([e.state, e.is])
  const twice = to.find((e, i) => to.findIndex(x => key(x) === key(e)) < i)
  if (twice)
    return say(
      `when names the state "${twice.state as string}" being "${twice.is as string}" twice: write one entry for each state and value.`,
    )
  const all = [...WHEN_PARTS, 'props'] as const
  const parts = (e: Obj) => all.filter(p => some((e[p] as Obj) ?? {}))
  // an entry that sets nothing draws nothing, and no operation can store one
  const kept = to.filter(e => parts(e).length)
  const among = (list: Obj[], e: Obj) => list.find(x => key(x) === key(e))
  const left = [
    ...from.filter(e => among(kept, e)),
    ...kept.filter(e => !among(from, e)),
  ]
  const inPlace = canon(left.map(key)) === canon(kept.map(key))
  const pairs = new Set(from.map(key)).size < from.length
  const first = pairs
    ? 0
    : from.findIndex((e, i) => !kept[i] || key(e) !== key(kept[i]))
  const gone = inPlace ? from.filter(e => !among(kept, e)) : from.slice(first)
  const at = (e: Obj, part: string) => ({
    state: e.state,
    is: e.is,
    ...(part !== 'decl' && part !== 'props' && { layer: part }),
  })
  const field = (part: string) => (part === 'props' ? 'props' : 'decl')
  for (const e of gone) {
    const held = parts(e)
    for (const part of held.length ? held : ['decl'])
      set(at(e, part), {
        [field(part)]: Object.fromEntries(
          Object.keys((e[part] as Obj) ?? {}).map(k => [k, null]),
        ),
      })
  }
  for (const e of kept) {
    const was = gone.includes(among(from, e)!) ? undefined : among(from, e)
    const changes = all
      .map(part => ({
        part,
        decl: delta((was?.[part] as Obj) ?? {}, (e[part] as Obj) ?? {}),
      }))
      .filter(x => some(x.decl))
    // what sets something goes before what only clears, so the entry never passes through empty and keeps its place
    const sets = (x: { decl: Obj }) =>
      Object.values(x.decl).some(v => v !== null)
    for (const { part, decl } of [
      ...changes.filter(sets),
      ...changes.filter(x => !sets(x)),
    ])
      set(at(e, part), { [field(part)]: decl })
  }
}

/** Refuses a want that says nothing of a list the block has. */
const keepLists = (o: Node, w: Want, errs: JsxError[]) => {
  for (const k of WHOLE_LISTS)
    if (o.style?.[k]?.length && !w.layers[k])
      errs.push(new JsxError(listSaid(k, o.id), w.at, w.path))
}

function update(
  tree: unknown,
  o: Node,
  w: Want,
  out: Entry[],
  errs: JsxError[],
  /** It has a new parent or its parent changes kind, so the slot is written again whatever it was. */
  reslot = false,
) {
  const at = { tree, id: o.id }
  const push = (op: Obj) => out.push({ op: { ...op, ...at }, want: w })
  const oldProps = Object.fromEntries(
    Object.entries(o.props ?? {}).filter(([k]) => !MARKS.includes(k)),
  )
  const props = delta(oldProps, w.props)
  const rename = w.name !== undefined && w.name !== o.name
  if (some(props) || rename)
    push({ op: 'setProps', props, ...(rename ? { name: w.name } : {}) })
  const s = (o.style ?? {}) as Obj
  for (const L of LAYER_NAMES) {
    const decl = delta((s[L] as Obj) ?? {}, (w.layers[L] as Obj) ?? {})
    if (some(decl)) push({ op: 'setStyle', layer: L, decl })
  }
  keepLists(o, w, errs)
  for (const k of WHOLE_LISTS)
    if (w.layers[k] && canon(s[k] ?? []) !== canon(w.layers[k]))
      push({ op: 'setStyle', layer: k, list: w.layers[k] })
  updateWhen(
    (s.when as Obj[] | undefined) ?? [],
    (w.layers.when as Obj[] | undefined) ?? [],
    (when, change) => push({ op: 'setStyle', layer: { when }, ...change }),
    said => errs.push(new JsxError(said, w.at, w.path)),
  )
  const x = o as unknown as Obj
  const slot =
    (reslot && w.extras.slot) ||
    canon(o.slot ?? {}) !== canon(w.extras.slot ?? {})
      ? { slot: w.extras.slot ?? {} }
      : {}
  const placement =
    canon(x.placement) !== canon(w.extras.placement)
      ? { placement: w.extras.placement ?? null }
      : {}
  if (some(slot) || some(placement))
    push({ op: 'setSlot', ...slot, ...placement })
  for (const l of ['desktop', 'tablet', 'phone']) {
    const was = ((o.hide as Obj | undefined)?.[l] ?? false) === true
    const now = ((w.extras.hide as Obj | undefined)?.[l] ?? false) === true
    if (was !== now) push({ op: 'setHidden', layout: l, hidden: now })
  }
  for (const [opName, keys] of [
    ['bindData', ['repeat', 'each', 'bind', 'showIf', 'showIfAny']],
    ['setStates', ['state', 'on']],
    ['setMotion', ['motion']],
    ['setLive', ['live']],
    ['setTool', ['tool']],
  ] as const) {
    const d: Obj = {}
    for (const k of keys)
      if (canon(x[k]) !== canon(w.extras[k])) d[k] = w.extras[k] ?? null
    if (some(d)) push({ op: opName, ...d })
  }
  if (w.keep !== undefined && w.keep !== o.required)
    push({ op: 'setRequired', required: w.keep })
}

/** The operations that put a want of another kind in the place of `o`, which keeps its id. What it holds is written by the operations after them. */
function swap(tree: unknown, o: Node, w: Want, out: Entry[], errs: JsxError[]) {
  const at = { tree, id: o.id }
  keepLists(o, w, errs)
  // released first: a block that must stay cannot change its kind
  if (w.keep === false && o.required !== false)
    out.push({ op: { op: 'setRequired', required: false, ...at }, want: w })
  const node = toNew(w, false)
  delete node.id
  delete node.required
  node.slot ??= {}
  // a page names a block of another kind by this id: nobody said it is the one that accepts a finding
  if (o.accept) node.accept = null
  out.push({ op: { op: 'replace', ...at, node }, want: w })
  if (w.keep || (w.keep === false && ['form', 'field'].includes(w.kind)))
    out.push({ op: { op: 'setRequired', required: w.keep, ...at }, want: w })
}

/** The first words of a want's own text, or of the first text below it: what its readable id is made of. */
function idWords(w: Want): string[] {
  const own = Array.isArray(w.props.runs)
    ? (w.props.runs as Obj[])
        .map(r => (typeof r.text === 'string' ? r.text : ''))
        .join(' ')
    : [
        w.props.label,
        w.props.alt,
        w.props.placeholder,
        w.props.summary,
        w.props.name,
        w.props.which,
      ].find(x => typeof x === 'string' && x !== '')
  const t = typeof own === 'string' ? own : ''
  const out =
    t
      .toLowerCase()
      .normalize('NFKD')
      .match(/[a-z0-9]+/g) ?? []
  if (out.length) return out
  for (const c of w.children) {
    const x = idWords(c)
    if (x.length) return x
  }
  return []
}

export type Plan = {
  entries: Entry[]
  byId: Map<string, Want>
  kinds: Map<string, string>
}
/** The wants whose id could not be kept, with the id they gave. */
type Renamed = { from: string; want: Want }[]

/**
 * The operations that make the children of `root` into `wants`.
 * A want that names an existing node of the tree by `id` keeps that node, wherever it was: it is moved under its new
 * parent when that differs, and only what differs in it is changed, or the block is replaced when its kind differs. Every other want is added, with a fresh id when it names none
 * or one it cannot have, except a dotted id `partSaid` refuses (an optional part of a block), which is an error at the want. Nodes nothing names are removed, last; so a required node can be re-parented into a new layout.
 */
export function reconcile(
  tree: unknown,
  root: Node,
  wants: Want[],
  used: Set<string>,
  errs: JsxError[] = [],
  /** The refusal for a given dotted id that would be stored under a new id, or undefined when it may be. */
  partSaid?: (id: string) => string | undefined,
): Plan & { renamed: Renamed; kept: Set<string> } {
  const old = new Map<string, Node>()
  const oldParent = new Map<string, string>()
  const index = (n: Node) => {
    old.set(n.id, n)
    for (const c of n.children ?? []) {
      oldParent.set(c.id, n.id)
      index(c)
    }
  }
  index(root)
  // who keeps which node, and under which new parent
  const claimed = new Map<Want, Node>()
  const taken = new Set<string>()
  const twins = (id: string, kind: string, ws: Want[] = wants): number =>
    ws.reduce(
      (n, w) =>
        n + +(w.id === id && w.kind === kind) + twins(id, kind, w.children),
      0,
    )
  const walkW = (ws: Want[]) => {
    for (const w of ws) {
      const m = w.id === undefined ? undefined : old.get(w.id)
      if (
        m &&
        m.kind === w.kind &&
        m.id !== root.id &&
        !taken.has(m.id) &&
        // JSX cannot write `accept`: of two blocks written as one that accepts a finding, neither is sure to be it
        !(m.accept && twins(m.id, m.kind) > 1)
      ) {
        claimed.set(w, m)
        taken.add(m.id)
      }
    }
    for (const w of ws) {
      if (w.id !== undefined && !claimed.has(w)) used.add(w.id) // given and free: an add may keep it
      walkW(w.children)
    }
  }
  walkW(wants)
  // a want of another kind takes the place of the block with its id, once every block of the same kind has its own
  const swapped = new Set<Want>()
  const swaps = (ws: Want[]) => {
    for (const w of ws) {
      const m = w.id === undefined ? undefined : old.get(w.id)
      if (m && !claimed.has(w) && m.id !== root.id && !taken.has(m.id)) {
        claimed.set(w, m)
        taken.add(m.id)
        swapped.add(w)
      }
      swaps(w.children)
    }
  }
  swaps(wants)
  const hasClaimed = (w: Want): boolean =>
    w.children.some(c => claimed.has(c) || hasClaimed(c))
  const kept = new Set(taken)
  const below = (n: Node): boolean =>
    (n.children ?? []).some(c => kept.has(c.id) || below(c))

  const entries: Entry[] = []
  const tail: Entry[] = []
  // 1. removals that lose nothing kept; 3. (at the end) the containers whose kept nodes were moved out
  // a leaf cannot hold, even for a moment, what the write moves out of the block it replaces: that waits at the end of the tree
  const emptied: Node[] = []
  for (const w of swapped)
    if (KINDS[w.kind as 'text']?.role === 'leaf' && below(claimed.get(w)!))
      emptied.push(claimed.get(w)!)
  const sweep = (n: Node, whole = emptied.includes(n)) => {
    for (const c of n.children ?? []) {
      if (kept.has(c.id)) sweep(c)
      else if (!below(c)) entries.push({ op: { op: 'remove', tree, id: c.id } })
      else {
        sweep(c, whole)
        // what is left in a leaf-to-be goes before it changes, with all that is in it
        if (!whole) tail.push({ op: { op: 'remove', tree, id: c.id } })
      }
    }
  }
  sweep(root)
  // ids: a want that is added keeps its own id only if it is a valid id nothing in the tree has; else one read from its kind and words (a refused part's too, so the rest is still checked).
  // The ids of nodes this write removes are free again, so writing the same page twice gives the same ids.
  const reusable = new Set<string>()
  const freed = (n: Node) => {
    reusable.add(n.id)
    n.children?.forEach(freed)
  }
  for (const e of entries) freed(old.get(e.op.id as string)!)
  // an id a block further on gives is not free for one that gives none
  const given = new Set<string>()
  const gives = (ws: Want[]) => {
    for (const w of ws) {
      if (w.id !== undefined) given.add(w.id)
      gives(w.children)
    }
  }
  gives(wants)
  const free = (id: string) =>
    !given.has(id) && (!used.has(id) || reusable.has(id))
  const byId = new Map<string, Want>()
  const seen = new Set<string>()
  // the number to try next for a base: every lower one is taken and stays taken, so a thousand nodes with the same words are not a million tries
  const nextK = new Map<string, number>()
  const readable = (w: Want) => {
    const head =
      w.kind === 'text' && /^h[1-6]$/.test(String(w.props.level))
        ? String(w.props.level)
        : w.kind.replace(/-/g, '')
    const words = idWords(w).slice(0, 3).join('')
    const base = (head + words).slice(0, 17)
    let id = base
    let k = nextK.get(base) ?? 2
    for (; !free(id) || seen.has(id); k++)
      id = base.slice(0, 20 - String(k).length) + k
    nextK.set(base, k)
    return id
  }
  const renamed: Renamed = []
  const idsOf = (ws: Want[]) => {
    for (const w of ws) {
      const m = claimed.get(w)
      if (m) w.id = m.id
      else if (
        w.id === undefined ||
        !ID_RE.test(w.id) ||
        // the id of a block this write removes first is free: a block written as another kind keeps it
        (old.has(w.id) && !reusable.has(w.id)) ||
        seen.has(w.id)
      ) {
        // a block's part is known to its setting by its dotted id only: a copy under a new id would be a stranger to it
        const said = w.id?.includes('.') ? partSaid?.(w.id) : undefined
        if (said) errs.push(new JsxError(said, w.at, w.path))
        const from = w.id
        if (from !== undefined && !said) renamed.push({ from, want: w })
        w.id = readable(w)
      }
      seen.add(w.id!)
      used.add(w.id!)
      byId.set(w.id!, w)
      idsOf(w.children)
    }
  }
  idsOf(wants)
  // the children of each parent as they are now, kept up to date as nodes move
  const real = new Map<string, string[]>()
  const at = new Map(oldParent)
  const gone = new Set(entries.map(e => e.op.id as string))
  const listOf = (id: string) => {
    let l = real.get(id)
    if (!l) {
      l = (old.get(id)?.children ?? [])
        .map(c => c.id)
        .filter(x => !gone.has(x) && at.get(x) === id)
      real.set(id, l)
    }
    return l
  }
  // the blocks whose kind changes, and those a move brings to another parent: their children, and they, are given another slot
  const reslotted = new Set<string>()
  const moved = new Set<string>()
  for (const n of emptied) {
    const wait = listOf(root.id)
    const out = (c: Node): void => {
      if (!kept.has(c.id)) return c.children?.forEach(out)
      const from = at.get(c.id)!
      if (from === root.id) return
      const list = listOf(from)
      list.splice(list.indexOf(c.id), 1)
      const op = { op: 'move', tree, id: c.id, parent: root.id }
      entries.push({ op: { ...op, index: wait.length } })
      wait.push(c.id)
      moved.add(c.id)
      at.set(c.id, root.id)
    }
    for (const c of n.children ?? []) {
      out(c)
      if (kept.has(c.id) || gone.has(c.id)) continue
      entries.push({ op: { op: 'remove', tree, id: c.id } })
      gone.add(c.id)
    }
  }
  const place = (parent: string, ws: Want[]) => {
    const list = listOf(parent)
    const stay = new Set(ws.flatMap(w => (claimed.has(w) ? [w.id!] : [])))
    let prev: string | undefined
    for (const w of ws) {
      const m = claimed.get(w)
      const after = () => (prev === undefined ? 0 : list.indexOf(prev) + 1)
      if (!m) {
        const to = after()
        list.splice(to, 0, w.id!)
        at.set(w.id!, parent)
        // a new block starts empty, also under an id a removed one had
        real.set(w.id!, [])
        const deep = !hasClaimed(w)
        const node = toNew(w, deep)
        entries.push({
          op: { op: 'add', tree, parent, index: to, node },
          want: w,
        })
        if (!deep) place(w.id!, w.children)
      } else {
        const cur = list.indexOf(m.id)
        const p0 = prev === undefined ? -1 : list.indexOf(prev)
        const inOrder =
          cur > p0 && !list.slice(p0 + 1, cur).some(x => stay.has(x))
        if (!inOrder) {
          const src = cur >= 0 ? list : listOf(at.get(m.id)!)
          src.splice(src.indexOf(m.id), 1)
          const to = after()
          list.splice(to, 0, m.id)
          if (at.get(m.id) !== parent) moved.add(m.id)
          at.set(m.id, parent)
          entries.push({
            op: { op: 'move', tree, id: m.id, parent, index: to },
            want: w,
          })
        }
        if (swapped.has(w)) swap(tree, m, w, entries, errs)
        else
          update(
            tree,
            m,
            w,
            entries,
            errs,
            reslotted.has(parent) || moved.has(m.id),
          )
        if (swapped.has(w)) reslotted.add(m.id)
        place(m.id, w.children)
      }
      prev = w.id
    }
  }
  place(root.id, wants)
  entries.push(...tail)
  const kinds = new Map([...old].map(([id, n]) => [id, n.kind]))
  return { entries, byId, kinds, renamed, kept }
}
