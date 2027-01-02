import { nameOk } from './app.ts'
import { isObj } from './rules.ts'

/** The island's own name of an act a page offers: the entry itself, or its `act`. */
export const actName = (a: unknown): unknown => (isObj(a) ? a.act : a)

/** What a field is: one of its four names (its label default, textarea, email type, length limit); never its `post` or `key`. */
export const fieldRole = ({ name }: Record<string, unknown>) =>
  name === 'email' || name === 'message' || name === 'subject' ? name : 'name'

/** Whether a field is drawn as a textarea: a message that names no input, or text. */
export const isTextarea = (p: Record<string, unknown>) =>
  fieldRole(p) === 'message' && (p.input === undefined || p.input === 'text')

/** The name a field posts under: its `post` name when it has a valid one, else its role. Its `key` does not count (it names the field for a live form's `send`). */
export const postedName = (p: Record<string, unknown>): string =>
  nameOk(p.post) ? p.post : fieldRole(p)

/** A field row matches on `name` and `input` (absent: any); a setting row on `setting`, the type of an island setting. */
export type InputRow = {
  name?: string
  input?: string
  setting?: string
  type: 'string' | 'number' | 'boolean' | 'refused'
}

/** Read top to bottom, first match wins. A field takes no row that has a `setting`. A setting type with no row cannot be an input. */
export const INPUT_TABLE: readonly InputRow[] = [
  { input: 'password', type: 'refused' },
  { input: 'file', type: 'refused' },
  { input: 'number', type: 'number' },
  { input: 'range', type: 'number' },
  { input: 'checkbox', type: 'boolean' },
  { input: 'switch', type: 'boolean' },
  { name: 'message', type: 'string' },
  { type: 'string' },
  { setting: 'number', type: 'number' },
  { setting: 'switch', type: 'boolean' },
  { setting: 'select', type: 'string' },
  { setting: 'text', type: 'string' },
  { setting: 'textarea', type: 'string' },
  { setting: 'color', type: 'string' },
  { setting: 'asset', type: 'string' },
  // `link` has no row: its value is an object.
]

/** The schema type of a field, from its props. The catch-all row means there is always one. */
export const fieldType = (props: Record<string, unknown>) =>
  // a range with several handles has no single value a call could give
  Array.isArray(props.value)
    ? 'refused'
    : INPUT_TABLE.find(
        r =>
          !r.setting &&
          (r.name === undefined || r.name === fieldRole(props)) &&
          (r.input === undefined || r.input === props.input),
      )!.type

/** The schema type of an island setting type; undefined: it cannot be an input. */
export const settingType = (type: string) =>
  INPUT_TABLE.find(r => r.setting === type)?.type

/** The DOM event that asks an island to run an act. */
export const ACT_EVENT = 'culm-act'

/** Culm's grammar for the name of a tool or act. */
export const TOOL_NAME = /^[A-Za-z0-9_.-]{1,128}$/

export const TOOL_NAME_RULE =
  'A tool name is 1 to 128 characters from A-Z, a-z, 0-9, _, - and the full stop.'

/** A type check first: `test` alone turns `null` into a name. */
export const isToolName = (v: unknown): boolean =>
  typeof v === 'string' && TOOL_NAME.test(v)

export const isPlainText = (s: string): boolean => !/[<>]/.test(s)

/** Not a description a tool or act may have: empty, blank or markup. */
export const textBad = (v: unknown) =>
  typeof v !== 'string' || !v.trim() || !isPlainText(v)
