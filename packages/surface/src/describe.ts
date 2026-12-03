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

/** Why an op has no example line: the profile has nothing for it to name. */
const none = (ops: string, why: string) => `${ops}: no example, ${why}.`

/**
 * One example line per op, none with a `tree`, each only when the profile has what it names: an op whose kind or block the
 * profile lacks gets a plain sentence instead, so no line shown is one the surface refuses.
 */
function examples(profile: SurfaceProfile, blocks: Block[]): string[] {
  const has = (k: string) => profile.kinds.includes(k)
  const json = (o: object) => JSON.stringify(o)
  const text = has('text')
  const form = has('form') && has('button')
  // a block with a text setting, so setBlockSetting can show a value every such setting takes
  // shortcut: a block is shown only when the profile has `text`, the kind most blocks hold; a block built of other kinds the profile lacks can still be refused, upgrade by trial-applying the line
  const usable = text ? blocks : []
  const keyed = usable.find(b => b.settings.some(t => t.endsWith(':text')))
  const shown = keyed ?? usable.find(b => b.looks.length)
  const key = keyed?.settings.find(t => t.endsWith(':text'))?.split(':')[0]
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
    ...(shown
      ? [
          json({
            op: 'insertBlock',
            parent: 'homeroot',
            index: 0,
            block: shown.name,
            look: shown.looks[0],
            id: 'b1',
          }),
        ]
      : [none('insertBlock', 'this profile has no block you can insert')]),
    ...(keyed && key
      ? [json({ op: 'setBlockSetting', id: 'b1', key, value: 'Hi' })]
      : [
          none(
            'setBlockSetting',
            'this profile has no block with a text setting',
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
  const lines = [
    `Culm surface description, version ${DESCRIBE_VERSION}.`,
    '',
    'Write one op per line, each a JSON object, one of: add, setProps, setText, setStyle, move, remove, insertBlock, setBlockSetting, setAction. Examples:',
    ...examples(profile, blocks),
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
