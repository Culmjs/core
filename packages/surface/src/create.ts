import { compileSurface, emptySite, KINDS, walk } from '@culmjs/core'
import type {
  Component,
  Data,
  Links,
  Look,
  Node,
  Problem,
  Registry,
  SiteDocument,
  SiteFonts,
  SiteIcons,
  SurfaceActionInfo,
  SurfaceOp,
  SurfaceProfile,
} from '@culmjs/core'
import {
  canonicalJson,
  MAX_OPS,
  planSurface,
  reworded,
} from '@culmjs/core/internal/projection'
import { changed, cssEdits, entries, forMounts, isState } from './patch.ts'
import { nodeOf } from './nodeOf.ts'
import { openStream } from './stream.ts'
import type {
  Patch,
  PatchElement,
  StreamOptions,
  SurfaceStream,
} from './types.ts'

export type SurfaceOptions = {
  registry: Registry
  profile: SurfaceProfile
  data?: Data
  links?: Links
  icons?: SiteIcons
  fonts?: SiteFonts
  fontBase?: string
  /** The components the profile's `pieces` name, by id. A stored document never holds them: pass them again on restore. */
  pieces?: Component[]
  /** Called with the answer of every change that was accepted, after it is kept: not for a refusal, nor for a retry with the same key. */
  onChange?: (change: Extract<Changed, { ok: true }>) => void
  /** For tests only. */
  id?: string
} & (
  | { look: Look; document?: never; revision?: never }
  | { document: SiteDocument; revision?: number; look?: never }
)

/** An op whose `tree` may be left out: a surface has one. */
type HomeOp = SurfaceOp extends infer O
  ? O extends { tree: unknown }
    ? Omit<O, 'tree'> & Partial<Pick<O, 'tree'>>
    : O
  : never

/** What is drawn, counted as the profile's ceilings count it: an icon is its svg and each of its paths. */
type Size = { elements: number; depth: number }

/** What is drawn as a system font or not at all, for want of a font or an icon in the options. Each is told once in the life of a surface, and refuses nothing. */
type Notices = { notices?: Problem[] }

export type Changed =
  | ({ ok: true; revision: number; patch: Patch } & Size & Notices)
  | { ok: false; problems: Problem[] }

export type Surface = {
  readonly page: { tree: { page: 'home' }; root: 'homeroot' }
  readonly id: string
  /** The document's revision. */
  readonly revision: number
  /** The drawn state: it also goes up when only the rows, the layout or the scheme changed. */
  readonly v: number
  apply(
    ops: HomeOp[],
    options?: { baseRevision?: number; key?: string },
  ): Changed
  setData(data: Data): Changed
  /** Redraws the surface for another layout of the profile. The revision stays. */
  setLayout(layout: SurfaceProfile['layout']): Changed
  /** Light, dark, or the system's, from now on. The document's own look is left as it is. */
  setScheme(scheme: Look['dark']): Changed
  /** A full state: its `css` is the whole text. */
  snapshot(): Patch
  /** What its forms, buttons, fields and states report, in tree order: one entry for a node, whatever it repeats. */
  actions(): SurfaceActionInfo[]
  state(): { document: SiteDocument; revision: number } & Size
  /** Ops as lines of text, each applied as it ends. The client entry has the core spelling only: it throws for `outline`. */
  stream(options?: StreamOptions): SurfaceStream
}

/** The most elements a profile may allow, measured in __browser__/time.spec.ts. */
const MAX_ELEMENTS = 1500
const MAX_DATA_CHARS = 1_000_000

/** The most a refusal holds: what is refused may be sent back to a model, and the input that was refused is not trusted to be small. */
const MAX_PROBLEMS = 50
const MAX_ANSWER_CHARS = 32_000

/** A refusal of its own: copies of the first problems, cut to a size, and on the last how many more there are. */
const refused = (problems: Problem[]) => {
  const out: Problem[] = []
  let size = 0
  for (const p of problems) {
    const copy = {
      ...p,
      message: p.message.slice(0, 2000),
      ...(p.nodeId !== undefined && { nodeId: p.nodeId.slice(0, 200) }),
      ...(p.path !== undefined && { path: p.path.slice(0, 200) }),
      ...(p.allowed && { allowed: p.allowed.slice(0, 200) }),
    }
    size += JSON.stringify(copy).length
    if (out.length && (out.length === MAX_PROBLEMS || size > MAX_ANSWER_CHARS))
      break
    out.push(copy)
  }
  const more = problems.length - out.length
  if (more)
    out.at(-1)!.message +=
      ` (${more} more ${more === 1 ? 'problem is' : 'problems are'} not listed.)`
  return { ok: false as const, problems: out }
}
const invalid = (message: string, path?: string): Problem => ({
  code: 'INVALID_DOCUMENT',
  message,
  ...(path !== undefined && { path }),
})
const rejected = (
  code: Problem['code'],
  path: string,
  message: string,
  more?: Partial<Problem>,
) => refused([{ code, path, message, ...more }])

const thrown = (e: unknown) => {
  let why = 'unknown error'
  try {
    // a thrown value can itself throw when read or printed
    why = `${e instanceof Error ? e.message : String(e)}`.slice(0, 300)
  } catch {}
  return refused([invalid(`The surface could not be compiled: ${why}`)])
}

/** The kinds a profile lists that do not exist, and the ones that can hold nothing because the kinds they hold are not listed. */
export function kindProblems(kinds: unknown[], registry: Registry): Problem[] {
  const extra = registry.kinds()
  const spec = (k: string) =>
    Object.hasOwn(KINDS, k) ? KINDS[k as keyof typeof KINDS] : extra.get(k)
  const lacks = (k: string): string[] => {
    const s = spec(k)
    const inner = s?.role === 'container' ? s.children?.kinds : undefined
    return inner?.length && !inner.some(x => kinds.includes(x))
      ? [inner[0]!, ...lacks(inner[0]!)]
      : []
  }
  return kinds.flatMap((k, i): Problem[] => {
    const path = `profile.kinds.${i}`
    if (typeof k !== 'string' || !spec(k))
      return [
        {
          ...invalid(
            `The profile lists "${String(k).slice(0, 40)}", which is not a kind. Write one of the allowed kinds, or remove it.`,
            path,
          ),
          allowed: [...Object.keys(KINDS), ...extra.keys()].filter(
            x => !['embed', 'island', 'instance'].includes(x),
          ),
        },
      ]
    const lacking = lacks(k)
    return lacking.length
      ? [
          invalid(
            `The profile lists ${k} without ${lacking.join(' and ')}, so every ${k} with content would be refused. Add ${lacking.join(' and ')} to kinds, or remove ${k}.`,
            path,
          ),
        ]
      : []
  })
}

/** What `compileSurface` does not check: the lists of strings and the layout are its own. */
function profileProblems(p: unknown, registry: Registry): Problem[] {
  const top = registry.limits.depth - 4
  const { kinds, elements, depth } = (p ?? {}) as Partial<SurfaceProfile>
  const upTo = (v: unknown, max: number) =>
    Number.isInteger(v) && (v as number) >= 1 && (v as number) <= max
  return Array.isArray(kinds) &&
    kinds.includes('column') &&
    upTo(elements, MAX_ELEMENTS) &&
    upTo(depth, top)
    ? kindProblems(kinds, registry)
    : [
        invalid(
          `A surface profile lists the kind column and has whole numbers elements (1 to ${MAX_ELEMENTS}) and depth (1 to ${top}).`,
          'profile',
        ),
      ]
}

function blockProblems(doc: SiteDocument, profile: SurfaceProfile): Problem[] {
  const out: Problem[] = []
  walk(doc.pages[0]!.root, w => {
    if (w.origin && !profile.blocks.includes(w.origin.block))
      out.push({
        code: 'POLICY_VIOLATION',
        rule: 'surface.block',
        nodeId: w.id,
        path: 'origin.block',
        message: `A surface cannot have a block its profile does not list. ${profile.blocks.length ? 'Use one of the allowed blocks.' : 'It lists none, so remove this node.'}`,
        allowed: profile.blocks.slice(0, 50),
      })
  })
  return out
}

/** The first node past the depth, with a sentence that names it; nothing when the depth is inside a piece. */
function tooDeep(root: Node, limit: number): Partial<Problem> {
  const depths = new Map<Node, number>()
  let found: Node | undefined
  walk(root, (w, p) => {
    depths.set(w, (p ? depths.get(p)! : 0) + 1)
    if (depths.get(w)! > limit) found ??= w
  })
  return found
    ? {
        nodeId: found.id,
        message: `depth is ${limit + 1} at "${found.id}", the profile's ceiling is ${limit}: put it in a block higher up.`,
      }
    : {}
}

const isPlain = (v: unknown): v is object =>
  typeof v === 'object' && v !== null && !Array.isArray(v)

/** The shape of `Data`, asked of parsed JSON. */
const isData = (v: unknown): v is Data => {
  if (!isPlain(v)) return false
  const { rows, values } = v as Partial<Data>
  return (
    isPlain(rows) &&
    Object.values(rows).every(Array.isArray) &&
    (values === undefined || isPlain(values))
  )
}

/** Rows as the plain JSON they are, so no later change or getter of the caller's reaches a compile. */
function readData(
  data: unknown,
): { ok: true; data: Data | undefined } | ReturnType<typeof refused> {
  if (data === undefined) return { ok: true, data }
  const bad = refused([invalid('The data must be plain JSON.', 'data')])
  try {
    const text: string | undefined = JSON.stringify(data)
    if (text === undefined) return bad
    if (text.length > MAX_DATA_CHARS)
      return refused([
        {
          code: 'RESOURCE_LIMIT_EXCEEDED',
          path: 'data',
          measured: text.length,
          limit: MAX_DATA_CHARS,
          message: `The data is longer than ${MAX_DATA_CHARS} characters of JSON.`,
        },
      ])
    const parsed: unknown = JSON.parse(text)
    return isData(parsed)
      ? { ok: true, data: parsed }
      : refused([
          invalid(
            'The data must be { rows: { <source>: [ ... ] } }, with values, if given, an object.',
            'data',
          ),
        ])
  } catch {
    return bad
  }
}

/** Whether an element holds something a person can change: a field, a form, a details, a state or the place of its row. */
const changes = (e: PatchElement) =>
  /^(label|fieldset|form|details)$/.test(e.tag) ||
  Object.keys(e.attrs).some(n => n === 'data-move' || isState(n))

const listeners = new WeakMap<Surface, (patch: Patch) => void>()
/** The patches of a surface as they are made, beside the product's own `onChange`; one listener at a time. */
export const listen = (surface: Surface, f: (patch: Patch) => void) => {
  listeners.set(surface, f)
  // one that stops late leaves the listener after it
  return () => {
    if (listeners.get(surface) === f) listeners.delete(surface)
  }
}

/** With visitors nobody knows it is all that opens a surface, so it is no shorter than a session's. */
const randomId = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(16)), b =>
    b.toString(16).padStart(2, '0'),
  ).join('')

export function createSurface(
  options: SurfaceOptions,
):
  | ({ ok: true; surface: Surface } & Notices)
  | { ok: false; problems: Problem[] } {
  try {
    const { registry, links, fontBase, look, id, onChange } = options
    if (onChange !== undefined && typeof onChange !== 'function')
      return refused([invalid('onChange must be a function.', 'onChange')])
    const icons =
      options.icons === undefined ? undefined : structuredClone(options.icons)
    let fonts: SiteFonts | undefined
    try {
      fonts = structuredClone(options.fonts)
    } catch {
      return refused([
        invalid(
          'The fonts cannot be copied. Pass each one as its font.json holds it: plain data, with no function in it.',
          'fonts',
        ),
      ])
    }
    // `setLayout` replaces it; every read goes through `draw` or `apply`
    let profile = structuredClone(options.profile)
    // `setScheme` sets it, over the look's own
    let scheme: Look['dark'] | undefined
    const wrongProfile = profileProblems(profile, registry)
    if (wrongProfile.length) return refused(wrongProfile)

    if (id !== undefined && (typeof id !== 'string' || !id))
      return refused([invalid('An id is a non-empty text.', 'id')])
    const given = options.document
    if ((look === undefined) === (given === undefined))
      return refused([invalid('Give a look or a document, not both.', 'look')])
    if (given === undefined && options.revision !== undefined)
      return refused([
        invalid('A revision goes with a document, not a look.', 'revision'),
      ])
    const revision = options.revision === undefined ? 0 : options.revision
    if (
      !Number.isSafeInteger(revision) ||
      revision < 0 ||
      Object.is(revision, -0)
    )
      return refused([
        invalid('A revision is a whole number, 0 or more.', 'revision'),
      ])
    if (
      given !== undefined &&
      (!Array.isArray(given.components) || given.components.length)
    )
      return refused([
        {
          code: 'POLICY_VIOLATION',
          rule: 'surface.document',
          path: 'document.components',
          message:
            'A surface document cannot have components; pass them as pieces.',
        },
      ])
    // the pieces the profile names; held apart from the document
    const supplied = options.pieces ?? []
    if (
      !Array.isArray(supplied) ||
      supplied.some(c => !isPlain(c) || typeof c.id !== 'string' || !c.id)
    )
      return refused([
        invalid('Pieces must be a list of components.', 'pieces'),
      ])
    const ids = supplied.map(c => c.id)
    if (new Set(ids).size !== ids.length)
      return refused([invalid('Two pieces have one id.', 'pieces')])
    const wanted: unknown = profile.pieces ?? []
    const lacking = Array.isArray(wanted)
      ? wanted.filter(w => !ids.includes(w))
      : []
    if (lacking.length)
      return refused([
        invalid(
          `The profile names pieces that were not supplied: ${lacking.join(', ')}.`,
          'profile.pieces',
        ),
      ])
    const pieces = structuredClone(
      supplied.filter(c => Array.isArray(wanted) && wanted.includes(c.id)),
    )
    /** The document as `plan` and `compileSurface` see it. */
    const withPieces = (doc: SiteDocument): SiteDocument => ({
      ...doc,
      components: pieces,
    })
    const document =
      given === undefined
        ? emptySite('surface', structuredClone(look!))
        : structuredClone(given)

    const read = readData(options.data)
    if (!read.ok) return read

    /** A document compiled and held to the profile: nothing is kept unless this passes. */
    const draw = (
      doc: SiteDocument,
      rows: Data | undefined,
      using = profile,
      dark = scheme,
    ) => {
      // first: it refuses a `blocks` that is not a list of texts before anything reads it
      const lit = dark ? { ...doc, look: { ...doc.look, dark } } : doc
      /** Each question to the product's links, and its answer. */
      const asked: [() => unknown, unknown][] = []
      const ask = <T>(question: () => T) => {
        const answer = question()
        asked.push([question, answer])
        return answer
      }
      const plugins = registry.plugins().length
      const compiled = compileSurface(withPieces(lit), {
        registry,
        profile: using,
        data: rows,
        links: links && {
          page: slug => ask(() => links.page(slug)),
          file: id => ask(() => links.file(id)),
        },
        icons,
        fonts,
        fontBase,
      })
      if (!compiled.ok) return refused(compiled.problems)
      const unlisted = blockProblems(doc, using)
      if (unlisted.length) return refused(unlisted)
      const over = (['elements', 'depth'] as const)
        .filter(k => compiled[k] > using[k])
        .map((k): Problem => ({
          code: 'RESOURCE_LIMIT_EXCEEDED',
          path: k,
          measured: compiled[k],
          limit: using[k],
          message: `${k} is ${compiled[k]}, the profile's ceiling is ${using[k]}`,
          ...(k === 'depth' && tooDeep(doc.pages[0]!.root, using.depth)),
        }))
      if (over.length) return refused(over)
      return {
        ok: true as const,
        nodes: entries(compiled.tree),
        css: compiled.css,
        fonts: compiled.fonts,
        actions: compiled.actions,
        size: { elements: compiled.elements, depth: compiled.depth },
        notices: compiled.notices,
        asked,
        plugins,
      }
    }

    const drawn = draw(document, read.data)
    if (!drawn.ok) return drawn
    const surfaceId = id ?? randomId()
    const held = {
      document,
      revision,
      rows: read.data,
      drawn,
      v: 1,
      resets: {} as Record<string, number>,
      /** One more for each change that was kept: a retry keeps none. */
      told: 0,
    }
    const heard = new Set<string>()
    /** The notices of a state that is kept, less those told before. */
    const notices = (of: typeof drawn): Notices => {
      const fresh = of.notices.filter(n => {
        // two boxes may have the same words; a font or an icon is told once, wherever it is
        const key = `${n.rule ? n.nodeId : ''} ${n.path} ${n.message}`
        return !heard.has(key) && heard.add(key)
      })
      return fresh.length ? { notices: refused(fresh).problems } : {}
    }
    /** The drawn state with the new words in it, when `doc` differs from the document held in the words of one plain text and what the product gives to a compile is as it was. */
    const reword = (doc: SiteDocument): typeof drawn | undefined => {
      const { drawn, document } = held
      const words = reworded(withPieces(document), doc)
      const text = words && drawn.nodes.get(words.id)
      if (
        !text ||
        registry.plugins().length !== drawn.plugins ||
        // the functions of a plug-in may read the words
        registry.rules().length ||
        registry.kinds().size
      )
        return undefined
      const e = JSON.parse(text) as PatchElement
      if (e.content.length !== 1 || e.content[0] !== words.from)
        return undefined
      try {
        if (!drawn.asked.every(([question, was]) => question() === was))
          return undefined
      } catch {
        // the compile says what was thrown
        return undefined
      }
      const nodes = new Map(drawn.nodes)
      nodes.set(words.id, JSON.stringify({ ...e, content: [words.to] }))
      return { ...drawn, nodes }
    }
    /** What the `reset`s of a batch put back in the state it drew, or why one cannot. */
    const toReset = (
      ops: SurfaceOp[],
      doc: SiteDocument,
      next: typeof drawn,
    ) => {
      const ids: string[] = []
      for (const [i, op] of ops.entries()) {
        if (op.op !== 'reset') continue
        const { id, row } = op
        const drawnAs = [...next.nodes.keys()].filter(
          k => nodeOf(k).node === id,
        )
        const at = drawnAs.filter(
          k => row === undefined || nodeOf(k).row === row,
        )
        let known = drawnAs.length > 0
        // a block that is hidden now, or repeats over no rows, holds nothing to put back
        if (!known) walk(doc.pages[0]!.root, w => void (known ||= w.id === id))
        const no = (path: string, message: string) =>
          rejected('INVALID_OPERATION', path, message, {
            nodeId: id,
            op: i,
          })
        if (!known) return no('id', `No node "${id.slice(0, 200)}".`)
        if (row !== undefined && !at.length)
          return no(
            'row',
            `"${id.slice(0, 200)}" has no row "${row.slice(0, 200)}".`,
          )
        if (
          at.some(k => !changes(JSON.parse(next.nodes.get(k)!) as PatchElement))
        )
          return no(
            'id',
            `reset needs a field, a form, a details, a block with a state or a button that moves its row: "${id.slice(0, 200)}" holds nothing a person can change.`,
          )
        ids.push(...at)
      }
      return { ok: true as const, ids }
    }
    /** The latest accepted caller's key; the result as text, so each replay is a fresh copy. */
    let latest: { key: string; request: string; result: string } | undefined

    // `draw` calls the product's code: a change made from inside another would be overwritten by it
    let busy = false
    const alone = (name: string, change: () => Changed): Changed => {
      if (busy)
        return refused([
          {
            code: 'INVALID_OPERATION',
            message: `${name} cannot be called while a change is being applied.`,
          },
        ])
      busy = true
      const last = held.told
      let made: Changed
      try {
        made = change()
      } catch (e) {
        return thrown(e)
      } finally {
        busy = false
      }
      // after `busy`: it may make a change of its own
      if (made.ok && held.told !== last) {
        listeners.get(surface)?.(structuredClone(made.patch))
        try {
          onChange?.(made)
        } catch (e) {
          queueMicrotask(() => {
            throw e
          })
        }
      }
      return made
    }

    /** What takes the drawn state to `next`. */
    const patchTo = (
      next: typeof drawn,
      revision = held.revision,
      ids: string[] = [],
    ): Patch => {
      const nodes = changed(held.drawn.nodes, next.nodes)
      const css = next.css !== held.drawn.css
      const fonts = next.fonts !== held.drawn.fonts
      const actions =
        JSON.stringify(next.actions) !== JSON.stringify(held.drawn.actions)
      const moved =
        css || fonts || actions || ids.length || Object.keys(nodes).length
      const v = moved ? held.v + 1 : held.v
      return {
        surface: surfaceId,
        from: held.v,
        v,
        revision,
        ...(css && { css: cssEdits(held.drawn.css, next.css) }),
        ...(fonts && { fonts: next.fonts }),
        ...(actions && { actions: structuredClone(next.actions) }),
        ...(ids.length && { reset: Object.fromEntries(ids.map(k => [k, v])) }),
        ...forMounts(nodes),
      }
    }

    const apply: Surface['apply'] = (ops, options = {}) =>
      alone('apply', () => {
        let key: string | undefined
        let baseRevision: number | undefined
        try {
          ;({ key, baseRevision } = options)
        } catch {
          return rejected(
            'INVALID_OPERATION',
            'options',
            'The options cannot be read.',
          )
        }
        if (
          key !== undefined &&
          (typeof key !== 'string' || !key || key.length > 200)
        )
          return rejected(
            'INVALID_OPERATION',
            'key',
            'key must be a text of 1 to 200 characters.',
          )
        if (baseRevision !== undefined && !Number.isInteger(baseRevision))
          return rejected(
            'INVALID_OPERATION',
            'baseRevision',
            'baseRevision must be a whole number.',
          )
        // plan's own cap, asked first so a longer list is never written out
        if (Array.isArray(ops) && ops.length > MAX_OPS)
          return rejected(
            'RESOURCE_LIMIT_EXCEEDED',
            'ops',
            `At most ${MAX_OPS} operations in one batch.`,
            { measured: ops.length, limit: MAX_OPS },
          )
        let request: string
        try {
          request = canonicalJson({ baseRevision, ops })
        } catch {
          return rejected(
            'INVALID_OPERATION',
            'ops',
            'The request cannot be written as JSON.',
          )
        }
        // before the revision: a retry of an accepted batch is not stale
        if (key !== undefined && key === latest?.key)
          return request === latest.request
            ? (JSON.parse(latest.result) as Changed)
            : rejected(
                'KEY_CONFLICT',
                'key',
                'This key was used for other content; use another key.',
              )
        if (baseRevision !== undefined && baseRevision !== held.revision)
          return rejected(
            'REVISION_CONFLICT',
            'baseRevision',
            `The surface is at revision ${held.revision}, not ${baseRevision}.`,
          )
        // `createSurface` would refuse to restore an unsafe revision
        if (!Number.isSafeInteger(held.revision + 1))
          return rejected(
            'RESOURCE_LIMIT_EXCEEDED',
            'revision',
            'The surface is at the highest revision it can have.',
            { measured: held.revision + 1, limit: Number.MAX_SAFE_INTEGER },
          )
        // parsed from the request, so what is planned and kept shares nothing with the caller
        const parsed = (JSON.parse(request) as { ops: SurfaceOp[] }).ops
        // a surface has one tree, so an op need not name it
        if (Array.isArray(parsed))
          for (const op of parsed)
            if (isPlain(op) && !Object.hasOwn(op, 'tree'))
              (op as { tree: unknown }).tree = { page: 'home' }
        let quick: typeof drawn | undefined
        const planned = planSurface(
          withPieces(held.document),
          registry,
          {
            site: 'surface',
            key: 'surface',
            baseRevision: held.revision,
            ops: parsed,
          },
          undefined,
          profile,
          doc => !!(quick = reword(doc)),
        )
        if (!planned.ok)
          return refused(
            planned.problems.map(p =>
              // core offers every block there is; this surface takes those of its profile
              p.code === 'UNKNOWN_BLOCK' && p.message.startsWith('No block ')
                ? {
                    ...p,
                    allowed: p.allowed?.filter(b => profile.blocks.includes(b)),
                  }
                : p,
            ),
          )
        // a piece is never held: the product passes it again
        const doc = { ...planned.doc, components: [] }
        const next = quick ?? draw(doc, held.rows)
        if (!next.ok) return next

        const revision = held.revision + 1
        const reset = toReset(parsed, doc, next)
        if (!reset.ok) return reset
        const patch = patchTo(next, revision, reset.ids)
        const result: Changed = {
          ok: true,
          revision,
          patch,
          ...next.size,
          ...notices(next),
        }
        const record =
          key === undefined
            ? latest
            : { key, request, result: JSON.stringify(result) }
        // every check passed: keep it
        Object.assign(held, {
          told: held.told + 1,
          document: doc,
          revision: result.revision,
          drawn: next,
          v: patch.v,
          resets: patch.reset
            ? {
                // those of blocks that went long ago are let go (docs/app/surfaces.md says what a page that far behind keeps)
                ...Object.fromEntries(
                  Object.entries(held.resets).filter(
                    ([k, v]) => next.nodes.has(k) || v > patch.v - 1000,
                  ),
                ),
                ...patch.reset,
              }
            : held.resets,
        })
        latest = record
        return result
      })

    const setData: Surface['setData'] = data =>
      alone('setData', () => {
        // `readData` lets `undefined` through for creation; here it would drop every row
        const read = readData(data ?? null)
        if (!read.ok) return read
        const next = draw(held.document, read.data)
        if (!next.ok) return next
        const patch = patchTo(next)
        Object.assign(held, {
          told: held.told + 1,
          rows: read.data,
          drawn: next,
          v: patch.v,
        })
        // the stored result's patch is of the rows before: a replay of it would draw them again
        latest = undefined
        return {
          ok: true,
          revision: held.revision,
          patch,
          ...next.size,
          ...notices(next),
        }
      })
    const setLayout: Surface['setLayout'] = layout =>
      alone('setLayout', () => {
        if (!(['desktop', 'tablet', 'phone'] as unknown[]).includes(layout))
          return rejected(
            'INVALID_OPERATION',
            'layout',
            'A layout is desktop, tablet or phone.',
          )
        const next = { ...profile, layout }
        const drawnNext = draw(held.document, held.rows, next)
        if (!drawnNext.ok) return drawnNext
        const patch = patchTo(drawnNext)
        profile = next
        Object.assign(held, {
          told: held.told + 1,
          drawn: drawnNext,
          v: patch.v,
        })
        // the stored result's patch is of the layout before
        latest = undefined
        return {
          ok: true,
          revision: held.revision,
          patch,
          ...drawnNext.size,
          ...notices(drawnNext),
        }
      })
    const setScheme: Surface['setScheme'] = to =>
      alone('setScheme', () => {
        if (!(['light', 'dark', 'auto'] as unknown[]).includes(to))
          return rejected(
            'INVALID_OPERATION',
            'scheme',
            'A scheme is light, dark or auto.',
          )
        const next = draw(held.document, held.rows, profile, to)
        if (!next.ok) return next
        const patch = patchTo(next)
        scheme = to
        Object.assign(held, { told: held.told + 1, drawn: next, v: patch.v })
        // the stored result's patch is of the scheme before
        latest = undefined
        return {
          ok: true,
          revision: held.revision,
          patch,
          ...next.size,
          ...notices(next),
        }
      })
    const surface: Surface = {
      page: { tree: { page: 'home' }, root: 'homeroot' },
      id: surfaceId,
      get revision() {
        return held.revision
      },
      get v() {
        return held.v
      },
      apply,
      setData,
      setLayout,
      setScheme,
      snapshot: () => {
        const reset = Object.entries(held.resets).filter(([k]) =>
          held.drawn.nodes.has(k),
        )
        return {
          surface: surfaceId,
          from: 0,
          v: held.v,
          revision: held.revision,
          css: held.drawn.css,
          fonts: held.drawn.fonts,
          ...(held.drawn.actions.length && {
            actions: structuredClone(held.drawn.actions),
          }),
          ...(reset.length && { reset: Object.fromEntries(reset) }),
          ...forMounts(changed(new Map(), held.drawn.nodes)),
        }
      },
      actions: () => structuredClone(held.drawn.actions),
      state: () => ({
        document: structuredClone(held.document),
        revision: held.revision,
        ...held.drawn.size,
      }),
      stream: (options = {}) => {
        // the Node entry swaps this stream for one that reads outlines; client.js leaves the decoder out
        if (options.spelling === undefined || options.spelling === 'core')
          return openStream(apply)
        if (options.spelling === 'outline')
          throw new TypeError(
            'The outline spelling is not available in the client entry; use @culmjs/surface.',
          )
        throw new TypeError(
          `A stream's spelling is 'core' or 'outline', not ${JSON.stringify(options.spelling)}.`,
        )
      },
    }
    return { ok: true, surface, ...notices(drawn) }
  } catch (e) {
    return thrown(e)
  }
}
