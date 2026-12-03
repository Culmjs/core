import { catalogue } from '@culmjs/core'
import type { Problem, Registry, SurfaceProfile } from '@culmjs/core'
import { STREAM_OPS } from './stream.ts'

/** Goes up whenever the structure of the text changes. */
export const DESCRIBE_VERSION = 1
const MAX_TEXT = 6000

/** Each a rule about the order of lines, for the writer. */
export const ORDER_RULES: readonly string[] = [
  "A form with an action must arrive with its submit button in the same add: put the button, a button with no action, trigger or link, not inside repeated rows or show conditions, in the form's children. A button added to the form later comes too late, and the form is refused.",
  'A list must arrive with its row, at least one child, in the same add. An empty list is refused.',
  'A field can only be added inside a form that is already there.',
  'A node whose add was refused is not in the page: every later line that names it as a parent or target is refused, and every later index in the same parent is one too high.',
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

/** One example line per op, none with a `tree`; the block lines use `block`'s first look and `key`. */
const examples = (block: string, look: string, key: string): string[] =>
  [
    {
      op: 'add',
      parent: 'homeroot',
      index: 0,
      node: { id: 'h1', kind: 'text', props: { runs: [{ text: 'Hello' }] } },
    },
    { op: 'setProps', id: 'h1', props: { level: 'h2' } },
    { op: 'setText', id: 'h1', text: 'Welcome' },
    { op: 'setStyle', id: 'h1', layer: 'base', decl: { color: 'brand' } },
    { op: 'move', id: 'h1', parent: 'homeroot', index: 1 },
    { op: 'remove', id: 'h1' },
    { op: 'insertBlock', parent: 'homeroot', index: 0, block, look, id: 'b1' },
    { op: 'setBlockSetting', id: 'b1', key, value: 'Hi' },
    {
      op: 'setAction',
      id: 'f',
      action: { name: 'contact', description: 'Send a message' },
    },
  ].map(o => JSON.stringify(o))

/** The text a product gives its model so that it writes valid op lines for a surface with this profile. */
export function describeSurface(
  registry: Registry,
  profile: SurfaceProfile,
):
  | { ok: true; text: string; version: number }
  | { ok: false; problems: Problem[] } {
  const kinds = allRows(registry, { what: 'kinds' })
  if ('problems' in kinds) return { ok: false, problems: kinds.problems }
  const kindLines = kinds.rows.filter(
    (r): r is string =>
      typeof r === 'string' && profile.kinds.includes(r.split('(')[0]!),
  )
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
  // the example sets a text setting, whose value 'Hi' every such setting takes
  const shown =
    blocks.find(b => b.settings.some(t => t.endsWith(':text'))) ?? blocks[0]
  const key = shown?.settings.find(t => t.endsWith(':text'))?.split(':')[0]
  const lines = [
    `Culm surface description, version ${DESCRIBE_VERSION}.`,
    '',
    'Write one op per line, each a JSON object, one of:',
    ...examples(
      shown?.name ?? 'block',
      shown?.looks[0] ?? 'default',
      key ?? 'key',
    ),
    '',
    'Give every node you add an id of 1 to 20 lower-case letters or digits (`^[a-z0-9]{1,20}$`).',
    '',
    'Order rules:',
    ...ORDER_RULES.map((r, i) => `${i + 1}. ${r}`),
    '',
    'Kinds you may add, with their settings (props):',
    ...kindLines.map(k => `- ${k}`),
    '',
    'Blocks you may insert, with their looks and settings:',
    ...(blocks.length
      ? blocks.map(
          b =>
            `- ${b.name} (looks: ${b.looks.join(', ')}): ${b.settings.join(', ') || 'no settings'}`,
        )
      : ['- none']),
    '',
    `Ceilings: at most ${profile.elements} elements, ${profile.depth} levels deep, ${STREAM_OPS} ops in one stream.`,
  ]
  const text = lines.join('\n')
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
  return { ok: true, text, version: DESCRIBE_VERSION }
}
