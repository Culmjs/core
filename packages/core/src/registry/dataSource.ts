import { type Problem } from '../document/index.ts'
import { isObj } from '../document/rules.ts'

export type FieldType =
  'text' | 'number' | 'boolean' | 'list' | { rows: Record<string, FieldType> }
export type Row = Record<string, unknown>
export type DataSource = {
  name: string
  fields: Record<string, FieldType>
  sample: readonly Row[]
  /** A short note on what the source holds; at most 500 characters (UTF-16 code units, as `String.length` counts them). */
  guide?: string
  /** The `text` or `number` field whose value tells one row from another. */
  key?: string
}

function checkRow(
  fields: Record<string, FieldType>,
  row: unknown,
  path: string,
  out: Problem[],
): void {
  if (!isObj(row)) {
    out.push({
      code: 'INVALID_DOCUMENT',
      message: 'Row must be an object.',
      path,
    })
    return
  }
  for (const [key, value] of Object.entries(row)) {
    const at = `${path}.${key}`
    const type = Object.hasOwn(fields, key) ? fields[key] : undefined
    if (type === undefined)
      out.push({
        code: 'INVALID_DOCUMENT',
        message: `Field "${key}" is not in the source.`,
        path: at,
      })
    else if (value == null) continue
    else if (typeof type === 'object') {
      if (!Array.isArray(value))
        out.push({
          code: 'INVALID_DOCUMENT',
          message: 'Expected a list of rows.',
          path: at,
        })
      else if (!isObj(type.rows as unknown))
        out.push({
          code: 'INVALID_DOCUMENT',
          message: 'The source needs a rows object for this field.',
          path: at,
        })
      else value.forEach((r, i) => checkRow(type.rows, r, `${at}.${i}`, out))
    } else if (type === 'list') {
      if (!Array.isArray(value))
        out.push({
          code: 'INVALID_DOCUMENT',
          message: 'Expected a list.',
          path: at,
        })
    } else if (
      typeof value !== (type === 'text' ? 'string' : type) ||
      (type === 'number' && !Number.isFinite(value))
    )
      out.push({
        code: 'INVALID_DOCUMENT',
        message: `Expected ${type}.`,
        path: at,
      })
  }
}

const enc = new TextEncoder()
const KEY_BYTES = 128

/** A row key as an id part: the lower-case hex of its text's UTF-8 bytes. `undefined` for a value that cannot be one: it must be a non-empty text or a finite number of at most 128 bytes. */
export function keyHex(v: unknown): string | undefined {
  if (!(typeof v === 'string' ? v : Number.isFinite(v))) return undefined
  const bytes = enc.encode(String(v))
  if (bytes.length > KEY_BYTES) return undefined
  return Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('')
}

/** Rows against the source's declared fields. With `keys` (a surface), each row also needs its own key when the source names one. */
export function checkRows(
  source: DataSource,
  rows: unknown,
  keys = false,
): Problem[] {
  const out: Problem[] = []
  const name = isObj(source) ? source.name : undefined
  if (!isObj(source) || !isObj(source.fields as unknown))
    return [
      {
        code: 'INVALID_DOCUMENT',
        message: 'The source needs a fields object.',
        path: name,
      },
    ]
  if (!Array.isArray(rows))
    return [
      {
        code: 'INVALID_DOCUMENT',
        message: 'Rows must be a list.',
        path: source.name,
      },
    ]
  rows.forEach((row, i) =>
    checkRow(source.fields, row, `${source.name}.${i}`, out),
  )
  const key = source.key
  if (!keys || !key) return out
  const seen = new Set<string>()
  rows.forEach((row, i) => {
    if (!isObj(row)) return
    const hex = keyHex(Object.hasOwn(row, key) ? row[key] : undefined)
    if (hex === undefined || seen.has(hex))
      out.push({
        code: 'INVALID_DOCUMENT',
        rule: 'surface.rowKey',
        message:
          hex === undefined
            ? `A row key must be a non-empty text or a number of at most ${KEY_BYTES} bytes.`
            : 'Another row has the same key.',
        path: `${source.name}.${i}.${key}`,
      })
    else seen.add(hex)
  })
  return out
}
