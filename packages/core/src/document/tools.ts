/** The name a field posts under. */
export const postedName = ({ name }: Record<string, unknown>) =>
  name === 'email' || name === 'message' || name === 'subject' ? name : 'name'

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
  { name: 'message', type: 'string' },
  { input: 'number', type: 'number' },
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

export const isPlainText = (s: string): boolean => !/[<>]/.test(s)
