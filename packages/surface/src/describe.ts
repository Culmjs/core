import { catalogue } from '@culmjs/core'
import type {
  Look,
  Problem,
  Registry,
  SurfaceOp,
  SurfaceProfile,
} from '@culmjs/core'
import { createSurface, kindProblems } from './create.ts'
import { openOutline } from './outline.ts'
import { STREAM_OPS } from './stream.ts'
import type { StreamOptions } from './types.ts'

/** Goes up whenever the structure of the text changes. */
export const DESCRIBE_VERSION = 2
/** The same for the outline text: each spelling's text has its own version, so a change to one leaves the other's alone. */
export const OUTLINE_VERSION = 2
const MAX_TEXT = 6000

/** Each a rule about the order of lines, for the writer. */
export const ORDER_RULES: readonly string[] = [
  "A form with an action must arrive with its submit button in the same add: put the button, a button with no action, trigger or link, not inside repeated rows or show conditions, in the form's children. A button added to the form later comes too late, and the form is refused.",
  'A list must arrive with its row, at least one child, in the same add. An empty list is refused.',
  'A field can only be added inside a form that is already there.',
  'A node whose add was refused is not in the page: every later line that names it as a parent or target is refused, and every later index in the same parent is one too high.',
]

/** Each a rule about the settings and the size of the output. A button's `command` and `opens` are refused on a surface (checked in describe.spec.ts). */
export const WRITING_RULES: readonly string[] = [
  "A button takes no `command` or `opens` setting. Give it a `label`, and a `link` if it goes somewhere; a form sends it through the form's action.",
  'A link setting is an object, never a bare string: {"url":"/about"} or {"url":"https://example.com"}.',
  'Write a section as one add: give a container its `children`, so each child needs no op, parent or index of its own. Keep one add to one section, because a refused add loses its whole subtree.',
]

/** The `options` of a select or a radio field, as the text shows them. */
export const OPTIONS_EXAMPLE = [{ value: 'a', label: 'A' }]

/** ORDER_RULES for the outline spelling. */
export const OUTLINE_ORDER_RULES: readonly string[] = [
  "A form with an action must arrive with its submit button in the same section: put the button, a button with no action, trigger or link, not inside repeated rows or show conditions, on a line below the form. The form's !action travels in the same add.",
  'A list must arrive with its row, at least one line below it. An empty list is refused.',
  'A field can only be added inside a form: on a line below the form, or with ^form on a form that is already there.',
  'A top-level line and the lines below it are one section, sent when the next top-level line, op line or the end arrives: it is applied one line late. A node whose section was refused is not in the page: every later line that names it is refused.',
]

/** WRITING_RULES for the outline spelling. */
export const OUTLINE_WRITING_RULES: readonly string[] = [
  "A button takes no `command` or `opens` setting. Its text is its label; give it link= if it goes somewhere; a form sends it through the form's action.",
  'A link setting is an object, never a bare string: link={"url":"/about"} or link={"url":"https://example.com"}.',
  'Write a section as one top-level line with its children on the lines below it, so no child needs a parent or index of its own. Keep a section small, because a refused section loses its whole subtree.',
  'Write one visible string as one text node: "09:00 Stand-up" is one line, not two.',
]

type Rows = { ok: true; rows: unknown[]; cursor?: string }
type Query = { what: 'kinds' | 'blocks'; id?: string }

/** Every row of a catalogue query, following the cursor; a refusal is returned as it is. */
function allRows(
  registry: Registry,
  query: Query,
): { rows: unknown[] } | { problems: Problem[] } {
  const rows: unknown[] = []
  let cursor: string | undefined
  do {
    const r = catalogue(registry, { ...query, cursor }) as
      Rows | { ok: false; problems: Problem[] }
    if (!r.ok) return { problems: r.problems }
    rows.push(...r.rows)
    cursor = r.cursor
  } while (cursor)
  return { rows }
}

type Block = { name: string; looks: string[]; settings: string[] }

/** Settings a surface refuses (`surface.overlay`, `surface.src`), or that a working use of needs state the text does not teach (`tabs`), or a page script (a row, column, box or list's `keys`, see `left`). `closedBy` goes with `layer`. */
const REFUSED = new Set([
  'layer',
  'closedBy',
  'opens',
  'command',
  'tabs',
  'src',
])
/** The settings of a `field` the text leaves out: a surface refuses `post` (`surface.post`), `autocomplete` is a site's only, and it takes the others (the text is full); a plug-in kind keeps its own of these names. */
const CONTROL = new Set([
  'post',
  'value',
  'icon',
  'hint',
  'error',
  'autocomplete',
])
/** The choices of a core setting the text leaves out, by kind and key: a surface refuses a password (`surface.password`); it takes the others (the text is full). */
const NO_CHOICE: Record<string, readonly string[]> = {
  'field.input': ['password', 'tel'],
  'menu.foldOn': ['sm', 'md', 'tablet'],
  'details.foldOn': ['sm', 'md', 'tablet'],
}
/** The kinds a surface refuses wherever they are (`surface.kind`). */
const NO_KIND = new Set(['island', 'embed'])
/** The kinds whose `disabled` the text leaves out; a plug-in kind keeps its own. */
const DISABLED_LEFT = new Set([
  'field',
  'button',
  'text',
  'row',
  'column',
  'box',
  'grid',
])
/** Whether the text leaves a setting of a kind out: `open` goes with `layer`, which the same kinds hold; a text's `dir` is a site's only, which a surface refuses (`surface.dir`); a details' `summaryIcon`, a row, column or box's `link`, a block's `alert` and a form's `validate` (a site's page only), a button's `current` and `type` (and its `openOn`, which a surface refuses, as it does a video's `autoplay` and `playing`) and the `disabled` of a field, a button, a text or a block are not taught (a surface takes them, the text does not say so). */
const left = (key: string, keys: string[], kind: string) =>
  REFUSED.has(key) ||
  (kind === 'text' && key === 'dir') ||
  (kind === 'details' && key === 'summaryIcon') ||
  (['row', 'column', 'box'].includes(kind) && key === 'link') ||
  (['row', 'column', 'box', 'grid'].includes(kind) && key === 'alert') ||
  (kind === 'form' && key === 'validate') ||
  (['row', 'column', 'box', 'list'].includes(kind) && key === 'keys') ||
  (kind === 'button' && ['current', 'type', 'openOn'].includes(key)) ||
  (kind === 'video' && ['autoplay', 'playing'].includes(key)) ||
  (key === 'disabled' && DISABLED_LEFT.has(kind)) ||
  (kind === 'field' && key === 'rows') ||
  (kind === 'field' && CONTROL.has(key)) ||
  (key === 'open' && keys.includes('layer'))

/** The styles the text teaches: [who, key, value]; describe.spec.ts applies each on a surface. */
export const STYLE_EXAMPLES: readonly (readonly [string, string, unknown])[] = [
  ['text', 'color', 'ink'],
  ['text', 'size', 16],
  ['text', 'weight', 700],
  ['text', 'font', 'sys:serif'],
  ['text', 'textAlign', 'center'],
  ['any block', 'padding', 16],
  ['any block', 'bg', 'brand'],
  ['any block', 'radius', 8],
  ['any block', 'border', { width: 1, color: 'line' }],
  ['any block', 'shadow', 'soft'],
  ['any block', 'width', 'fill'],
  ['a row or column', 'gap', 16],
  ['a row or column', 'justify', 'between'],
  ['a row or column', 'align', 'center'],
]
const COLOURS =
  'Colours: brand, ink, bg, muted, line, accent, on-accent, deep, on-deep, accentSoft, or "#rrggbb".'

/** The styles line in one spelling. */
function stylesLine(outline: boolean): string {
  const who = [...new Set(STYLE_EXAMPLES.map(e => e[0]))]
  const part = (w: string) => {
    const mine = STYLE_EXAMPLES.filter(e => e[0] === w)
    return `on ${w} ${
      outline
        ? mine
            .map(([, k, v]) =>
              typeof v === 'string' && /^[A-Za-z][\w:-]*$/.test(v)
                ? `${k}=${v}`
                : `${k}=${JSON.stringify(v)}`,
            )
            .join(' ')
        : JSON.stringify(Object.fromEntries(mine.map(([, k, v]) => [k, v])))
    }`
  }
  return `Styles (${outline ? '| key=value' : 'setStyle decl, or a node\'s "style":{"base":{...}}'}): ${who.map(part).join('; ')}. ${COLOURS}`
}

/** The data line in one spelling, from at most 8 of the registry's sources. */
function dataLine(registry: Registry, outline: boolean): string {
  // not the catalogue's rows: they shorten long names, and the writer copies these
  const sources = registry
    .sources()
    .slice(0, 8)
    .map(
      s =>
        `${s.name} (${s.key ? `key ${s.key}; ` : ''}${Object.keys(s.fields ?? {}).join(', ')})`,
    )
  const repeat = outline
    ? 'list $repeat={"source":"<source>"} with one box below it'
    : 'the list node takes "repeat":{"source":"<source>"} and has one box child'
  const show = outline
    ? 'text runs=[{"text":"","bind":{"from":"item","field":"<field>"}}]'
    : 'a text node with "runs":[{"text":"","bind":{"from":"item","field":"<field>"}}]'
  return `Data: a list repeats its one child for each row of a source: ${repeat}; in that box, ${show} shows a field. A row that holds a field, an action, details or a state needs a source with a key. Sources: ${sources.join(', ')}`
}

/** Why an op has no example line: the profile has nothing for it to name. */
const none = (ops: string, why: string) => `${ops}: no example, ${why}.`

/** Any look does: it decides no op's acceptance. */
const TRIAL_LOOK: Look = {
  id: 'plain',
  name: 'Plain',
  family: 'Minimal',
  brand: '#2255aa',
  ink: '#111111',
  bg: '#ffffff',
  headingFont: 'sys:serif',
  bodyFont: 'sys:sans',
  corners: 4,
  dark: 'auto',
}

/**
 * The first block, in profile order, whose insert (and, with `key`, setting) a throwaway surface for this registry and
 * profile accepts; blocks with a text setting are tried first, so both lines can be shown.
 */
function trial(
  registry: Registry,
  profile: SurfaceProfile,
  blocks: Block[],
): { insert: SurfaceOp; set?: SurfaceOp } | undefined {
  const insert = (b: Block): SurfaceOp => ({
    op: 'insertBlock',
    tree: { page: 'home' },
    parent: 'homeroot',
    index: 0,
    block: b.name,
    look: b.looks[0]!,
    id: 'b1',
  })
  const trialProfile = profile.pieces
    ? { ...profile, pieces: undefined }
    : profile
  const accepts = (ops: SurfaceOp[]) => {
    const made = createSurface({
      registry,
      profile: trialProfile,
      look: TRIAL_LOOK,
    })
    return made.ok && ops.every(op => made.surface.apply([op]).ok)
  }
  const usable = blocks.filter(b => b.looks.length)
  for (const b of usable)
    for (const t of b.settings.filter(t => t.endsWith(':text'))) {
      const set: SurfaceOp = {
        op: 'setBlockSetting',
        tree: { page: 'home' },
        id: 'b1',
        key: t.split(':')[0]!,
        value: 'Hi',
      }
      if (accepts([insert(b), set])) return { insert: insert(b), set }
    }
  const only = usable.find(b => accepts([insert(b)]))
  return only && { insert: insert(only) }
}

/** An op as one line: the `tree` every op of a trial carries is left off. */
const line = (o: SurfaceOp) =>
  JSON.stringify(o, (k, v: unknown) => (k === 'tree' ? undefined : v))

/**
 * One example line per op, none with a `tree`, each only when the profile has what it names: an op whose kind or block the
 * profile lacks gets a plain sentence instead. The block lines are tried on a throwaway surface; the rest rely on the
 * profile having `text`, or `form` and `button`.
 */
function examples(
  registry: Registry,
  profile: SurfaceProfile,
  blocks: Block[],
): string[] {
  const has = (k: string) => profile.kinds.includes(k)
  const json = (o: object) => JSON.stringify(o)
  const text = has('text')
  const form = has('form') && has('button')
  const block = trial(registry, profile, blocks)
  return [
    json({
      op: 'add',
      parent: 'homeroot',
      index: 0,
      node: text
        ? { id: 'h1', kind: 'text', props: { runs: [{ text: 'Hello' }] } }
        : { id: 'h1', kind: 'column' },
    }),
    ...(text
      ? [
          json({ op: 'setProps', id: 'h1', props: { level: 'h2' } }),
          json({ op: 'setText', id: 'h1', text: 'Welcome' }),
        ]
      : [none('setProps, setText', 'this profile has no text kind')]),
    json({ op: 'setStyle', id: 'h1', layer: 'base', decl: { color: 'brand' } }),
    json({ op: 'move', id: 'h1', parent: 'homeroot', index: 0 }),
    json({ op: 'remove', id: 'h1' }),
    ...(block
      ? [line(block.insert)]
      : [none('insertBlock', 'this profile has no block you can insert')]),
    ...(block?.set
      ? [line(block.set)]
      : [
          none(
            'setBlockSetting',
            'this profile has no block with a text setting you can set',
          ),
        ]),
    ...(form
      ? [
          json({
            op: 'add',
            parent: 'homeroot',
            index: 0,
            node: {
              id: 'f1',
              kind: 'form',
              children: [
                { id: 'f1b', kind: 'button', props: { label: 'Send' } },
              ],
            },
          }),
          json({
            op: 'setAction',
            id: 'f1',
            action: { name: 'contact', description: 'Send a message' },
          }),
        ]
      : [none('setAction', 'this profile has no form and button')]),
  ]
}

/**
 * Example sections in the outline spelling, each printed only when a throwaway surface accepts every op it makes; the
 * kept ones are tried again until all pass, since a dropped one can change what a later one names.
 */
function outlineExamples(
  registry: Registry,
  profile: SurfaceProfile,
  blocks: Block[],
): string[] {
  const has = (k: string) => profile.kinds.includes(k)
  const tried = trial(registry, profile, blocks)
  const block = tried?.insert as { block: string; look: string } | undefined
  const set = tried?.set as { key: string } | undefined
  const ifs = (ok: boolean, ...lines: string[][]) => (ok ? lines : [])
  let sections: string[][] = [
    ...ifs(has('text'), ['# Welcome'], ['text.title Hello']),
    ...ifs(has('text'), ['~title level=h2'], ['=title Hello again']),
    ['*title color=brand'],
    ['>title homeroot 0'],
    ['-title'],
    ...ifs(
      has('form') && has('button'),
      [
        'form.f !contact="Send a message"',
        ...(has('field')
          ? [' field key=email name=email input=email required Email']
          : []),
        ' button Send',
      ],
      ['!f contact="Send it"'],
    ),
    [
      'column.card | color=brand',
      ...(has('text')
        ? [' ## Team', ' text | weight=700 "twelve dollars a month"']
        : []),
      ...(has('button') ? [' button link={"url":"/pricing"} See plans'] : []),
    ],
    ...ifs(block !== undefined, [`&${block?.block}.b1 ${block?.look}`]),
    ...ifs(set !== undefined, [`%b1 ${set?.key}=Hi`]),
  ]
  const trialProfile = profile.pieces
    ? { ...profile, pieces: undefined }
    : profile
  for (;;) {
    const made = createSurface({
      registry,
      profile: trialProfile,
      look: TRIAL_LOOK,
    })
    if (!made.ok) return []
    const s = openOutline(
      made.surface.stream(),
      made.surface.state,
      profile.blocks,
      profile.kinds,
    )
    const results = [
      ...s.write(sections.flat().join('\n') + '\n').lines,
      ...s.close().lines,
    ]
    let first = 1
    const kept = sections.filter(lines => {
      const mine = results.filter(
        r => r.line >= first && r.line < first + lines.length,
      )
      first += lines.length
      return mine.length > 0 && mine.every(r => r.ok)
    })
    if (kept.length === sections.length) return kept.flat()
    sections = kept
  }
}

/** The text a product gives its model so that it writes valid op lines for a surface with this profile, in the spelling its stream reads. */
export function describeSurface(
  registry: Registry,
  profile: SurfaceProfile,
  options: StreamOptions = {},
):
  | { ok: true; text: string; version: number }
  | { ok: false; problems: Problem[] } {
  const unknown = kindProblems(profile.kinds, registry)
  if (unknown.length) return { ok: false, problems: unknown }
  const kinds = allRows(registry, { what: 'kinds' })
  if ('problems' in kinds) return { ok: false, problems: kinds.problems }
  const kindLines = kinds.rows
    .filter(
      (r): r is string =>
        typeof r === 'string' &&
        profile.kinds.includes(r.split('(')[0]!) &&
        !NO_KIND.has(r.split('(')[0]!),
    )
    .map(l => {
      const at = l.indexOf(': ')
      if (at < 0) return l
      const keys = l.slice(at + 2).split(', ')
      const kept = keys.filter(k => !left(k, keys, l.split('(')[0]!))
      return kept.length
        ? `${l.slice(0, at)}: ${kept
            // the shape of a choice, where the setting is named: a model cannot guess it
            .map(k =>
              k === 'options' ? `${k} ${JSON.stringify(OPTIONS_EXAMPLE)}` : k,
            )
            .join(', ')}`
        : l.slice(0, at)
    })
  // the settings that take one of a few values: a model cannot guess these (a field's name, a button's choices)
  const choices: string[] = []
  for (const k of kindLines.map(l => l.split('(')[0]!)) {
    const d = catalogue(registry, { what: 'kinds', id: k }) as {
      ok: boolean
      rows?: { key: string; type: string; options?: string[] }[]
    }
    const rows = d.ok ? (d.rows ?? []) : []
    const keys = rows.map(r => r.key)
    for (const r of rows) {
      const options = r.options?.filter(
        o => !NO_CHOICE[`${k}.${r.key}`]?.includes(o),
      )
      if (
        r.type === 'select' &&
        options &&
        // the kinds of control are more than any other list, and a form cannot be written without them
        (options.length <= 7 || (k === 'field' && r.key === 'input')) &&
        !left(r.key, keys, k)
      )
        choices.push(`- ${k}.${r.key}: ${options.join(', ')}`)
    }
  }
  const list = allRows(registry, { what: 'blocks' })
  if ('problems' in list) return { ok: false, problems: list.problems }
  const blocks: Block[] = []
  for (const r of list.rows as { block: string; looks: string[] }[]) {
    if (!profile.blocks.includes(r.block)) continue
    const detail = allRows(registry, { what: 'blocks', id: r.block })
    if ('problems' in detail) return { ok: false, problems: detail.problems }
    blocks.push({
      name: r.block,
      looks: r.looks,
      settings: (detail.rows as { key: string; type: string }[]).map(
        s => `${s.key}:${s.type}`,
      ),
    })
  }
  const outline = options.spelling === 'outline'
  if (!outline && options.spelling !== undefined && options.spelling !== 'core')
    throw new TypeError(
      `A spelling is 'core' or 'outline', not ${JSON.stringify(options.spelling)}.`,
    )
  const version = outline ? OUTLINE_VERSION : DESCRIBE_VERSION
  const head = outline
    ? [
        `Culm surface description, outline spelling, version ${OUTLINE_VERSION}.`,
        '',
        'Write the page as an outline: one line per node, its children on the lines below it, one space deeper per level. Write only outline lines: no prose before or after them, and no code fences. Examples:',
        ...outlineExamples(registry, profile, blocks),
        '',
        'A node line is kind.id settings... Text.',
        '- .id is optional: give one only to a node a later line names, 1 to 20 lower-case letters or digits. A node without one is n<k>: k counts the n ids already on the page (the highest k there) plus every node and block line you wrote before it, plus one, so n1, n2, ... on an empty page; never write an id of n and digits yourself.',
        '- A setting is key=value (a word, "text" or JSON) or a bare key for true; h1 to h6 on a text node is its level.',
        '- The text is last on the line: the words of a text node, the label of a button or field, the summary of details, the alt of an image, the name of an icon. Write it bare when it starts with A to Z, a digit or $, else in "quotes".',
        '- # Title to ###### Title is a heading; a line that is only text is a text node.',
        '- !name="description" gives the node an action; | key=value ... after the settings and before the text styles it; ^parent or ^parent:index puts a top-level line elsewhere than the end of the page.',
        'Other lines: ~id key=value (settings), =id Text (text), *id key=value (style), >id parent index (move), -id (remove), &block.id look (insert a block), %id key=value (block setting), !id name="description" (action). A line that starts with { is one op as JSON.',
        '',
        'Order rules:',
        ...OUTLINE_ORDER_RULES.map((r, i) => `${i + 1}. ${r}`),
        '',
        'Writing rules:',
        ...OUTLINE_WRITING_RULES.map((r, i) => `${i + 1}. ${r}`),
      ]
    : [
        `Culm surface description, version ${DESCRIBE_VERSION}.`,
        '',
        'Write one op per line, each a JSON object, one of: add, setProps, setText, setStyle, move, remove, insertBlock, setBlockSetting, setAction. Examples:',
        ...examples(registry, profile, blocks),
        '',
        'Give every node you add an id of 1 to 20 lower-case letters or digits (`^[a-z0-9]{1,20}$`).',
        '',
        'Order rules:',
        ...ORDER_RULES.map((r, i) => `${i + 1}. ${r}`),
        '',
        'Writing rules:',
        ...WRITING_RULES.map((r, i) => `${i + 1}. ${r}`),
      ]
  const sources =
    profile.kinds.includes('list') && registry.sources().length > 0
  const build = (withData: boolean, withStyles: boolean) =>
    [
      ...head,
      '',
      'Kinds you may add, with their settings (props):',
      ...kindLines.map(k => `- ${k}`),
      '',
      ...(choices.length ? ['Values of some settings:', ...choices, ''] : []),
      ...(withStyles ? [stylesLine(outline), ''] : []),
      ...(withData ? [dataLine(registry, outline), ''] : []),
      'Blocks you may insert, with their looks and settings:',
      ...(blocks.length
        ? blocks.map(
            b =>
              `- ${b.name} (looks: ${b.looks.join(', ')}): ${b.settings.join(', ') || 'no settings'}`,
          )
        : ['- none']),
      '',
      `Ceilings: at most ${profile.elements} elements, ${profile.depth} levels deep, ${STREAM_OPS} ops in one stream.`,
    ].join('\n')
  // a profile that fit before the styles and data lines still does: the data line goes first, then the styles line
  const text =
    [build(sources, true), build(false, true), build(false, false)].find(
      t => t.length <= MAX_TEXT,
    ) ?? build(false, false)
  if (text.length > MAX_TEXT)
    return {
      ok: false,
      problems: [
        {
          code: 'RESOURCE_LIMIT_EXCEEDED',
          path: 'profile',
          message: `The description is longer than ${MAX_TEXT} characters; list fewer kinds or blocks.`,
          measured: text.length,
          limit: MAX_TEXT,
        },
      ],
    }
  return { ok: true, text, version }
}
