import { catalogue } from '@culmjs/core'
import type {
  Look,
  Problem,
  Registry,
  SiteDocument,
  SurfaceOp,
  SurfaceProfile,
} from '@culmjs/core'
import { createSurface, kindProblems } from './create.ts'
import { openOutline } from './outline.ts'
import { STREAM_OPS } from './stream.ts'
import { TOPICS } from './topics.ts'
import type { StreamOptions } from './types.ts'

/** Goes up whenever the structure of the text changes. */
export const DESCRIBE_VERSION = 3
/** The same for the outline text: each spelling's text has its own version, so a change to one leaves the other's alone. */
export const OUTLINE_VERSION = 3
const MAX_TEXT = 6000

/** Each a rule about the order of lines, for the writer. */
export const ORDER_RULES: readonly string[] = [
  "A form with an action must arrive with its submit button in the same add: put the button, a button with no action, trigger or link, not inside repeated rows or show conditions, in the form's children. A button added to the form later comes too late, and the form is refused.",
  'A list must arrive with its row, at least one child, in the same add. An empty list is refused.',
  'A field needs a form that is already there, or an action of its own in the same add: then it may stand anywhere.',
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
  'A field needs a form, on a line below it or with ^form on one that is already there, or an !action of its own: then it may stand anywhere.',
  'A top-level line and the lines below it are one section, applied when the next one starts. Every later line that names a node of a refused section is refused.',
]

/** WRITING_RULES for the outline spelling. */
export const OUTLINE_WRITING_RULES: readonly string[] = [
  "A button takes no `command` or `opens` setting. Its text is its label; give it link= if it goes somewhere; a form sends it through the form's action.",
  'A link setting is an object, never a bare string: link={"url":"/about"} or link={"url":"https://example.com"}.',
  'Keep a section small: a refused section loses its whole subtree.',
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

/**
 * The settings of each built-in kind the main text names. Every other one a surface takes is in the text of its kind (`topic`), so
 * a setting added to a kind does not lengthen this text.
 */
const MAIN: Readonly<Record<string, string>> = {
  free: 'cols pattern tip',
  box: 'as pattern content labelledBy tip',
  row: 'as divide pattern labelledBy tip',
  column: 'as side divide pattern labelledBy tip',
  grid: 'cols tabletCols phoneCols divide tip',
  list: 'marker reversed start divide tip',
  table: 'header rowHeader caption tip',
  'table-row': '',
  'table-cell': 'span tip',
  text: 'level runs textStyle current tip',
  image: 'assetId alt fallback fit width height',
  icon: 'name link label tip',
  button: 'link label download icon iconOnly iconAfter pressed tip',
  divider: '',
  video: 'assetId poster controls loop muted',
  menu: 'which half currentMark rows numbers links icons limit viewAll viewAllLabel as drop foldOn toggle tip',
  form: 'formId tip',
  field:
    'name label description placeholder required key input options min max step checked value tip',
  details: 'name open summary marker markerMs foldOn tip',
  shape: 'geometry fill stroke marks blur grain opacity shadow fit label',
}
/** The settings of the built-in kinds a surface refuses or does nothing with, or no line can set (`sample`, `chrome`): no text names them. A plug-in kind keeps its own of these names, but for those of `NOT_PLUGIN`. */
const NOT_HERE = new Set(
  'track tag keys layer closedBy opens command openOn done busy chunk showFirst src post autocomplete dir days calendar visuallyHidden language announce autoplay playing under levels search anchor lang sample chrome shortcut fileTypes multiple'.split(
    ' ',
  ),
)
const NOT_PLUGIN = new Set([
  'layer',
  'closedBy',
  'opens',
  'command',
  'src',
  'tabs',
])
/** `open` goes with `layer`, which the same kinds hold; a details has its own. */
const taken = (kind: string, key: string, keys: string[]) =>
  !(Object.hasOwn(MAIN, kind) ? NOT_HERE : NOT_PLUGIN).has(key) &&
  !(key === 'open' && keys.includes('layer'))
const inMain = (kind: string, key: string, keys: string[]) =>
  Object.hasOwn(MAIN, kind)
    ? MAIN[kind]!.split(' ').includes(key)
    : taken(kind, key, keys)
/** The `field.input` choices the main text leaves out: a surface refuses a password and a file (`surface.password`, `surface.file`), and takes `tel` and `time`. */
const NO_INPUT = new Set(['password', 'tel', 'time', 'file'])
/** The `which` choices of a menu the texts leave out: a surface has no set of pages (`surface.menu`). */
const NO_MENU = new Set(['groups', 'next', 'page'])
/** The widths a menu or a details may fold at beside `phone`: a surface takes them, and the texts leave them out. */
const NO_FOLD = new Set(['sm', 'md', 'tablet'])
/** The containers whose `role` is Culm's, where a surface refuses `status`. */
const ROLE_KINDS = new Set(['row', 'column', 'grid', 'box'])
/** Whether a text names a choice of a setting. */
const named = (kind: string, key: string, o: string, inTopic = false) =>
  !(Object.hasOwn(MAIN, kind) && key === 'foldOn' && NO_FOLD.has(o)) &&
  !(
    kind === 'field' &&
    key === 'input' &&
    (inTopic ? o === 'password' || o === 'file' : NO_INPUT.has(o))
  ) &&
  !(ROLE_KINDS.has(kind) && key === 'role' && o === 'status') &&
  !(kind === 'menu' && key === 'which' && NO_MENU.has(o))
/** The kinds a surface refuses wherever they are (`surface.kind`). */
const NO_KIND = new Set(['island', 'embed'])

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
/** A chart in one series: the outline line and the JSON op of the main text. */
const CHART = {
  label: 'Cash',
  geometry: {
    type: 'chart',
    view: [320, 160],
    chart: 'bar',
    series: [{ values: [3, 5, 2] }],
  },
}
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
    ...(has('shape')
      ? [
          json({
            op: 'add',
            parent: 'homeroot',
            index: 0,
            node: { id: 's1', kind: 'shape', props: CHART },
          }),
        ]
      : []),
  ]
}

/**
 * The sections of an outline that a throwaway surface accepts, each only when it takes every op it makes; the kept ones are tried
 * again until all pass, since a dropped one can change what a later one names. `ops` are the same, one for each op applied.
 */
function accepted(
  registry: Registry,
  profile: SurfaceProfile,
  sections: string[][],
): { lines: string[]; ops: SurfaceOp[] } {
  const trialProfile = profile.pieces
    ? { ...profile, pieces: undefined }
    : profile
  for (;;) {
    const made = createSurface({
      registry,
      profile: trialProfile,
      look: TRIAL_LOOK,
    })
    if (!made.ok) return { lines: [], ops: [] }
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
    if (kept.length === sections.length)
      return {
        lines: kept.flat(),
        ops: results.flatMap(r => (r.ok ? [r.op] : [])),
      }
    sections = kept
  }
}

/** Example sections in the outline spelling. */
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
  return accepted(registry, profile, [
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
          ? [
              ' field key=email name=email input=email required value="a@b.co" Email',
            ]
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
    ...ifs(has('shape'), [
      `shape label="${CHART.label}" geometry=${JSON.stringify(CHART.geometry)}`,
    ]),
  ]).lines
}

type Named = Pick<SiteDocument, 'styles'>
/** The colours and text styles of a document, as many as fit in `room` characters. */
function namesLine(document: Named | undefined, room: number): string {
  const part = (what: string, ids: string[]) => {
    let kept = ids.length
    const say = () =>
      `${what}: ${ids.slice(0, kept).join(', ')}${kept < ids.length ? ` and ${ids.length - kept} more` : ''}.`
    while (kept && say().length > room / 2) kept--
    return kept ? [say()] : []
  }
  return [
    ...part(
      'Colours of this site, each as {"style":"<name>"}',
      (document?.styles?.colors ?? []).map(c => c.id),
    ),
    ...part(
      'Text styles of this site, for textStyle on a text',
      (document?.styles?.text ?? []).map(t => t.id),
    ),
  ].join(' ')
}

type Row = {
  key: string
  type: string
  options?: string[]
  hint?: string
  min?: number
  max?: number
  maxLength?: number
}
/** What a setting takes, for the types a model cannot guess from the word. */
const TAKES: Record<string, string> = {
  switch: 'true or false',
  link: '{"url":"/about"}',
  id: 'the id of a node',
  options: JSON.stringify(OPTIONS_EXAMPLE),
  list: '[{"text":"Hello "},{"text":"there","style":{"weight":700}}]',
  bound: 'a number, a date for a date, or a time for a time',
  scalar: 'a text or a number',
}
const settingLine = (kind: string, r: Row) => {
  const values = r.options?.filter(o => named(kind, r.key, o, true)).join(', ')
  const range =
    r.min !== undefined && r.max !== undefined ? `, ${r.min} to ${r.max}` : ''
  const long = r.maxLength ? `, at most ${r.maxLength} characters` : ''
  const plain = `${r.type}${range}${long}`
  // the hint says it all of a type with a form of its own, as a shape's geometry
  const takes =
    values ??
    (r.type === 'bound' && r.key === 'step'
      ? 'a number above 0: seconds for a time, days for a date'
      : TAKES[r.type]) ??
    (r.hint && !['text', 'number'].includes(r.type) ? '' : plain)
  // a surface takes no file
  const hint = r.hint?.replace(/; a file field.*/, '')
  return `- ${r.key}: ${[takes, hint].filter(Boolean).join('. ')}`
}

/** One topic: what it is about, then its examples in the spelling asked for. */
function topicText(
  name: string,
  registry: Registry,
  profile: SurfaceProfile,
  outline: boolean,
  document: Named | undefined,
): string {
  const head = `Culm surface description, ${outline ? 'outline spelling, ' : ''}version ${outline ? OUTLINE_VERSION : DESCRIBE_VERSION}, topic ${name}.`
  const topic = Object.hasOwn(TOPICS, name) ? TOPICS[name] : undefined
  if (!topic) {
    const all = allRows(registry, { what: 'kinds', id: name })
    const rows = 'rows' in all ? (all.rows as Row[]) : []
    const keys = rows.map(r => r.key)
    const lines = rows
      .filter(r => taken(name, r.key, keys))
      .map(r => settingLine(name, r))
    return [
      head,
      '',
      `Every setting of ${name}:`,
      ...(lines.length ? lines : ['- none']),
    ].join('\n')
  }
  const source = registry.sources().find(s => s.key) ?? registry.sources().at(0)
  const fields = Object.entries(source?.fields ?? {})
  const field = (fields.find(([k, t]) => t === 'text' && k !== source?.key) ??
    fields[0])?.[0]
  const word = (v: unknown) => JSON.stringify(v ?? '').slice(1, -1)
  const { lines, ops } = accepted(
    registry,
    profile,
    topic.examples.map(e =>
      e
        .replaceAll('<source>', () => word(source?.name))
        .replaceAll('<field>', () => word(field))
        .split('\n'),
    ),
  )
  const names = name === 'styles' ? namesLine(document, 4000) : ''
  return [
    head,
    '',
    ...topic.prose.map(p => `- ${p}`),
    ...(names ? [`- ${names}`] : []),
    ...(lines.length ? ['', 'Examples:'] : []),
    ...(outline ? lines : ops.map(line)),
  ].join('\n')
}

export type DescribeOptions = StreamOptions & {
  /** The text of one of `topics` in place of the main text. */
  topic?: string
  /** The site's document, or the surface's: the text names its colours and text styles. */
  document?: Named
}

/** The text a product gives its model so that it writes valid op lines for a surface with this profile, in the spelling its stream reads. */
export function describeSurface(
  registry: Registry,
  profile: SurfaceProfile,
  options: DescribeOptions = {},
):
  | {
      ok: true
      text: string
      version: number
      /** What more there is to ask for: subjects, then the kinds. */
      topics: string[]
    }
  | { ok: false; problems: Problem[] } {
  const unknown = kindProblems(profile.kinds, registry)
  if (unknown.length) return { ok: false, problems: unknown }
  const outline = options.spelling === 'outline'
  if (!outline && options.spelling !== undefined && options.spelling !== 'core')
    throw new TypeError(
      `A spelling is 'core' or 'outline', not ${JSON.stringify(options.spelling)}.`,
    )
  const version = outline ? OUTLINE_VERSION : DESCRIBE_VERSION
  const subjects = Object.keys(TOPICS).filter(
    t =>
      TOPICS[t]!.needs.every(k => profile.kinds.includes(k)) &&
      (TOPICS[t]!.oneOf?.some(k => profile.kinds.includes(k)) ?? true) &&
      (!TOPICS[t]!.rows || registry.sources().length > 0),
  )
  const topics = [
    ...subjects,
    ...profile.kinds.filter(k => !NO_KIND.has(k) && !subjects.includes(k)),
  ]
  /** The text, or why it is too long to send. */
  const sized = (text: string, path: string, fix: string) =>
    text.length > MAX_TEXT
      ? {
          ok: false as const,
          problems: [
            {
              code: 'RESOURCE_LIMIT_EXCEEDED' as const,
              path,
              message: `The description is longer than ${MAX_TEXT} characters; ${fix}.`,
              measured: text.length,
              limit: MAX_TEXT,
            },
          ],
        }
      : { ok: true as const, text, version, topics }
  const { topic, document } = options
  if (topic !== undefined)
    return topics.includes(topic)
      ? sized(
          topicText(topic, registry, profile, outline, document),
          'topic',
          'give the kind fewer settings, or shorter hints',
        )
      : {
          ok: false,
          problems: [
            {
              code: 'INVALID_OPERATION',
              path: 'topic',
              message: `This profile has no topic "${String(topic).slice(0, 40)}". Use one of the allowed topics.`,
              allowed: topics,
            },
          ],
        }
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
      const kept = keys.filter(k => inMain(l.split('(')[0]!, k, keys))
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
    const all = allRows(registry, { what: 'kinds', id: k })
    const rows = 'rows' in all ? (all.rows as Row[]) : []
    const keys = rows.map(r => r.key)
    for (const r of rows) {
      const options = r.options?.filter(o => named(k, r.key, o))
      if (
        r.type === 'select' &&
        options &&
        // the kinds of control are more than any other list, and a form cannot be written without them
        (options.length <= 7 || (k === 'field' && r.key === 'input')) &&
        // a menu's are in its topic
        k !== 'menu' &&
        inMain(k, r.key, keys)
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
  const head = outline
    ? [
        `Culm surface description, outline spelling, version ${OUTLINE_VERSION}.`,
        '',
        'Write the page as an outline: one line per node, its children below it, one space deeper per level. No prose, no code fences. Examples:',
        ...outlineExamples(registry, profile, blocks),
        '',
        'A node line is kind.id settings... Text.',
        '- .id is optional: give one only to a node a later line names, 1 to 20 lower-case letters or digits. A node without one is n1, n2, ...: one more than the highest n id on the page and the node and block lines before it. Never write such an id yourself.',
        '- A setting is key=value (a word, "text" or JSON) or a bare key for true; h1 to h6 on a text node is its level.',
        '- The text is last on the line: the words of a text node, the label of a button or field, the summary of details, the alt of an image, the name of an icon. Write it bare when it starts with A to Z, a digit or $, else in "quotes".',
        '- # Title to ###### Title is a heading; a line of only text is a text node.',
        '- !name="description" gives the node an action; | key=value ... after the settings and before the text styles it; ^parent or ^parent:index puts a top-level line elsewhere than the end of the page.',
        'Other lines: ~id key=value (settings), =id Text (text), *id key=value (style; *id @hover key=value for one layer), >id parent index (move), -id (remove), &block.id look key=value (insert a block), %id key=value (block setting), !id name="description" (action). A line that starts with { is one op as JSON.',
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
  const names = namesLine(document, 1000)
  const build = (withData: boolean, withStyles: boolean, withNames = false) =>
    [
      ...head,
      '',
      'Kinds you may add, with their settings (props):',
      ...kindLines.map(k => `- ${k}`),
      '',
      ...(choices.length ? ['Values of some settings:', ...choices, ''] : []),
      ...(withStyles
        ? [stylesLine(outline) + (withNames ? ` ${names}` : ''), '']
        : []),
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
      `Not in this text: ${subjects.join(', ')}, and all settings of a kind, by its name. Use what you need from them only when you have been given their text.`,
    ].join('\n')
  // the names go first when the text is too long, then the data line, then the styles line
  const text =
    [
      ...(names ? [build(sources, true, true)] : []),
      build(sources, true),
      build(false, true),
    ].find(t => t.length <= MAX_TEXT) ?? build(false, false)
  return sized(text, 'profile', 'list fewer kinds or blocks')
}
