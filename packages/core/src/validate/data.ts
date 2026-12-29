import { type Code, type KindSpec, type SiteValue } from '../document/index.ts'
import { canRepeat, KINDS, MAX_ROWS } from '../document/kinds.ts'
import { isObj, UNSAFE_FIELDS } from '../document/rules.ts'
import { type FieldType } from '../registry/index.ts'
import {
  choices,
  isInt,
  isNum,
  isStr,
  oneOf,
  only,
  type Ctx,
  type Entry,
  type Obj,
  type Refs,
  type Schema,
} from './common.ts'
import { bindable, bindAllowed, bindsShow } from './components.ts'

export const MARKERS = [
  'none',
  'disc',
  'circle',
  'square',
  'decimal',
  'decimal-leading-zero',
  'lower-roman',
  'upper-roman',
  'lower-alpha',
  'persian',
  'arabic-indic',
]

export const scalar = (t: unknown): t is 'text' | 'number' | 'boolean' =>
  t === 'text' || t === 'number' || t === 'boolean'

/**
 * What a reference reaches: the field's type, 'site' for a value the caller supplies (or a site value), 'secret' for a secret site value,
 * 'shape' for a reference that is not well formed, undefined for a field or value that is not there. Without `values`, a site value
 * is judged by its shape only.
 */
export function lookup(
  ref: unknown,
  items: readonly Schema[],
  values?: ReadonlyMap<string, SiteValue>,
): FieldType | 'site' | 'secret' | 'shape' | undefined {
  if (
    !isObj(ref) ||
    !only(ref, ['from', 'field', 'outer']) ||
    typeof ref.field !== 'string' ||
    !ref.field
  )
    return 'shape'
  if (ref.from === 'item') {
    const outer = ref.outer === undefined ? 0 : ref.outer
    if (!isInt(outer, 0, 63)) return 'shape'
    const r = items[outer]
    return r && Object.hasOwn(r, ref.field) ? r[ref.field] : undefined
  }
  if (ref.from === 'value' && ref.outer === undefined) {
    if (!values) return 'site'
    const v = values.get(ref.field)
    return v ? (v.secret ? 'secret' : 'site') : undefined
  }
  return ref.from === 'site' &&
    ref.outer === undefined &&
    ref.field.length <= 100 &&
    !UNSAFE_FIELDS.includes(ref.field)
    ? 'site'
    : 'shape'
}

export const refsFor = (
  items: readonly Schema[],
  values?: ReadonlyMap<string, SiteValue>,
): Refs =>
  Object.assign(
    (r: unknown) => {
      const t = lookup(r, items, values)
      return t === 'shape'
        ? 'shape'
        : t === undefined
          ? 'unknown'
          : t === 'secret'
            ? 'secret'
            : 'ok'
    },
    {
      missing: (r: unknown) => {
        const { from, field, outer } = r as Obj
        if (from !== 'item') return `The site has no value ${choices([field])}.`
        const row = items[(outer as number | undefined) ?? 0]
        if (!row && items.length)
          return `There is no row ${String(outer)} levels out from here. ${items.length > 1 ? `Write "outer" from 0 to ${items.length - 1}, where 0 is the nearest row, or remove it.` : 'Remove "outer".'}`
        if (!row)
          return `There is no row here to read ${choices([field])} from: put the node inside a list that repeats a source.`
        const names = Object.keys(row)
        return `The row has no field ${choices([field])}; it has ${names.slice(0, 20).join(', ')}${names.length > 20 ? ` and ${names.length - 20} more` : ''}.`
      },
    },
  )

/** What a run that shows a field looks like, for the refusals of one that does not. */
export const RUN_BIND =
  'A run shows a field with {"text":"","bind":{"from":"item","field":"<field>"}}.'

/** The row a repeat reads: a registered source's fields, or the collection of the enclosing row. With `grouped`, a group's own row. */
export function rowOf(
  c: Ctx,
  repeat: Obj,
  items: readonly Schema[],
  grouped: boolean,
): Schema | undefined {
  const s = repeat.source
  let row: Schema | undefined
  if (typeof s === 'string') row = c.reg.source(s)?.fields
  else if (isObj(s) && s.from === 'item') {
    const t = lookup(s, items)
    row = isObj(t) ? (t as { rows: Schema }).rows : undefined
  }
  if (!row || !grouped || !repeat.group) return row
  const g = repeat.group
  const f =
    isObj(g) && typeof g.field === 'string' && Object.hasOwn(row, g.field)
      ? row[g.field]
      : undefined
  return scalar(f)
    ? { label: 'text', key: f, count: 'number', items: { rows: row } }
    : undefined
}

/** The type a repeat's filter compares: a field's own, or text for a list of plain values, which a row passes when the list holds the value. */
export const filterType = (row: Schema, field: unknown) => {
  const f =
    typeof field === 'string' && Object.hasOwn(row, field)
      ? row[field]
      : undefined
  return scalar(f) ? f : f === 'list' ? 'text' : undefined
}

const a = (t: unknown) =>
  t === 'boolean' ? 'true or false' : t === 'number' ? 'a number' : 'a text'
/** Why a `when` layer on a field of the row is wrong, or undefined: no row here, no such field, or a value of another type. */
export function rowWhenBad(
  items: readonly Schema[],
  state: string,
  is: unknown,
): string | undefined {
  const row = items[0]
  if (!row)
    return 'Its style reacts to a field of a row, and this block is in no row: put it inside a list that repeats a source.'
  const field = state.slice(5)
  const type = filterType(row, field)
  if (!type)
    return `Its style reacts to "${state.slice(0, 40)}", a field ${Object.hasOwn(row, field) ? 'that holds rows and is compared with nothing' : 'the row does not have'}. The row has ${choices(Object.keys(row).filter(k => filterType(row, k)))}.`
  // a list may hold numbers as well as texts
  if (
    typeof is === (type === 'text' ? 'string' : type) ||
    (row[field] === 'list' && typeof is === 'number')
  )
    return undefined
  return `The field "${field.slice(0, 40)}" is ${a(type)}, so \`is\` is ${a(type)} too.`
}

export function checkData(
  c: Ctx,
  e: Entry,
  spec: KindSpec,
  refs: Refs,
  say: (message: string, path?: string, code?: Code) => void,
) {
  const { w } = e
  // A show condition is decided when the page is written: a site value changes afterwards, so it cannot gate a node.
  const noValue = (r: unknown, what: string, path: string) => {
    if (!(isObj(r) && r.from === 'value')) return true
    say(
      `${what} reads a site value, which changes after the page is written. Use a when layer on site.<name> with hidden instead.`,
      path,
    )
    return false
  }
  const ref = (r: unknown, what: string, path: string, secretOk = false) => {
    if (secretOk && !noValue(r, what, path)) return false
    const k = refs(r)
    if (k === 'shape') say(`${what} is not a reference to a field.`, path)
    else if (k === 'unknown')
      say(
        `${what} points at a field that no source here provides. ${refs.missing?.(r) ?? ''}`.trimEnd(),
        path,
        'UNKNOWN_SOURCE',
      )
    else if (k === 'secret' && !secretOk)
      say(
        `${what} reads a secret value, which a page never shows.`,
        path,
        'POLICY_VIOLATION',
      )
    return k === 'ok' || (k === 'secret' && secretOk)
  }
  if (w.repeat !== undefined) checkRepeat(c, e, spec, ref, say)
  if (w.each !== undefined) {
    if (typeof w.each !== 'string' || !c.reg.source(w.each))
      say(
        `Source "${String(w.each).slice(0, 40)}" is not registered.`,
        'each',
        'UNKNOWN_SOURCE',
      )
    if (!isObj(w.props) || w.props.layer === undefined)
      say(
        'each fills a dialog or popover from the row that opened it: give this block a layer, or repeat the source in a list.',
        'each',
      )
    for (let a = e.parent; a; a = a.parent)
      if (a.w.repeat !== undefined) {
        say(
          'each fills one layer for every row, so the layer sits outside the list: move it out, or remove each and give each row its own.',
          'each',
        )
        break
      } else if (a.w.each !== undefined) {
        // the outer sheet fills every field in it from its own row
        say(
          'each fills this layer from one row, and it sits inside a layer that each fills from another: move it out.',
          'each',
        )
        break
      }
  }
  if (w.bind !== undefined) {
    if (!isObj(w.bind)) say('Its data bindings are not an object.', 'bind')
    else
      for (const [k, r] of Object.entries(w.bind)) {
        if (!bindAllowed(c, w, spec, k))
          say(bindBad(c, w, spec, k), `bind.${k}`)
        else if (w.kind === 'field' && fieldBindBad(c, e, k, r))
          say(fieldBindBad(c, e, k, r)!, `bind.${k}`)
        else if (ref(r, `Its binding for "${k}"`, `bind.${k}`)) {
          // a use's show-or-hide property becomes the part's show condition; a secret is already refused above
          if (bindsShow(c, w, k))
            noValue(r, `Its binding for "${k}"`, `bind.${k}`)
          else if (
            w.kind === 'button' &&
            ['pressed', 'current', 'disabled'].includes(k) &&
            !['boolean', 'site'].includes(lookup(r, e.items) as string)
          )
            say(
              `Its binding for "${k}" needs a field that is true or false.`,
              `bind.${k}`,
            )
        }
      }
  }
  if (w.showIf !== undefined)
    ref(w.showIf, 'Its show condition', 'showIf', true)
  if (w.showIfAny !== undefined) {
    const l = w.showIfAny as unknown
    if (!Array.isArray(l) || l.length < 1 || l.length > 8)
      say('Its show-if-any list needs 1 to 8 fields.', 'showIfAny')
    else l.forEach((r, i) => ref(r, 'A show condition', `showIfAny.${i}`, true))
  }
}

/** Why a field may not start from that reference. */
function fieldBindBad(c: Ctx, { w, items }: Entry, k: string, r: unknown) {
  const p = isObj(w.props) ? w.props : {}
  const tick = p.input === 'checkbox' || p.input === 'switch'
  if (p.input === 'password') return 'A password field takes no value.'
  if (tick !== (k === 'checked'))
    return tick
      ? `A ${String(p.input)} binds "checked", not "value".`
      : 'Only a checkbox and a switch bind "checked": bind "value".'
  if (tick && p.required === true)
    return 'Only the visitor ticks a required box: remove the binding.'
  if (p[k] !== undefined)
    return `Its ${k} is written and bound: remove one of the two.`
  const to = lookup(r, items, c.app.values)
  if (to === 'secret') return 'A secret cannot fill a field.'
  const type =
    isObj(r) && r.from === 'value'
      ? c.app.values.get(String(r.field))?.type
      : to
  if (
    tick &&
    typeof type === 'string' &&
    !['boolean', 'site', 'shape'].includes(type)
  )
    return 'Its binding for "checked" needs a field that is true or false.'
}

/** What a kind, or the component of a use, may bind instead. A text binds in its runs. */
function bindBad(c: Ctx, w: Entry['w'], spec: KindSpec, k: string) {
  const said = `Its binding for "${k.slice(0, 40)}" is not allowed.`
  if (w.kind === 'text' && ['text', 'runs', 'link'].includes(k))
    return `${said} A text binds in its runs: "props": { "runs": [{ "text": "", "${k === 'link' ? 'bindHref' : 'bind'}": { "from": "item", "field": "<field>" } }] }.`
  const can = bindable(c, w, spec)
  return `${said} ${can.length ? `This ${w.kind === 'instance' ? 'component' : w.kind} binds ${choices(can)}` : `A ${w.kind === 'instance' ? 'use of this component' : w.kind} binds nothing`}.`
}

export function checkRepeat(
  c: Ctx,
  e: Entry,
  spec: KindSpec,
  ref: (r: unknown, what: string, path: string, secretOk?: boolean) => boolean,
  say: (message: string, path?: string, code?: Code) => void,
) {
  const { w } = e
  const r = w.repeat as unknown
  if (!canRepeat(spec, w.kind)) {
    const can = [
      'a list',
      'a table',
      'a grid',
      ...[...c.kinds.values()]
        .filter(k => k.repeatable && k.role === 'container')
        .map(k => `a ${k.label.toLowerCase()}`),
    ]
    return say(
      `Only ${can.slice(0, -1).join(', ')} or ${can.at(-1)} can repeat: put this block in ${KINDS.list.children!.kinds!.includes(w.kind) ? '' : 'a box, the box in '}a list, and write the repeat on the list.`,
      'repeat',
    )
  }
  if (
    !isObj(r) ||
    !only(r, [
      'source',
      'filter',
      'exclude',
      'sort',
      'max',
      'skip',
      'marker',
      'group',
    ])
  )
    return say(
      'Its repeat is not an object of "source" and, as wanted, "filter", "exclude", "sort", "max", "skip", "marker" and "group".',
      'repeat',
    )
  const s = r.source
  if (typeof s === 'string') {
    if (!c.reg.source(s))
      return say(
        `Source "${s.slice(0, 40)}" is not registered.`,
        'repeat.source',
        'UNKNOWN_SOURCE',
      )
  } else if (isObj(s) && s.from === 'item') {
    if (!ref(s, 'Its source', 'repeat.source')) return
    if (!isObj(lookup(s, e.items)))
      return say(
        'Its source is not a collection of rows.',
        'repeat.source',
        'UNKNOWN_SOURCE',
      )
  } else
    return say(
      'Its source is not the name of a data source, or { "from": "item", "field": "<a list of rows in this row>" }.',
      'repeat.source',
    )
  const row = rowOf(c, r, e.items, false)!
  const invalid = (path: string, m: string) => say(m, `repeat.${path}`)
  const fields = () => choices(Object.keys(row).filter(k => scalar(row[k])))
  if (r.max !== undefined && !isInt(r.max, 1, MAX_ROWS))
    invalid('max', `Its max is not a whole number from 1 to ${MAX_ROWS}.`)
  if (r.skip !== undefined && !isInt(r.skip, 0, MAX_ROWS))
    invalid('skip', `Its skip is not a whole number from 0 to ${MAX_ROWS}.`)
  if (r.marker !== undefined && !oneOf(r.marker, MARKERS))
    invalid('marker', `Its marker is not one of ${choices(MARKERS)}.`)
  if (r.sort !== undefined) {
    const o = r.sort
    if (
      !isObj(o) ||
      !only(o, ['field', 'dir']) ||
      !oneOf(o.dir, ['asc', 'desc'])
    )
      invalid(
        'sort',
        'Its sort is not { "field": "<field>", "dir": "asc" or "desc" }.',
      )
    else if (!(
      typeof o.field === 'string' &&
      Object.hasOwn(row, o.field) &&
      scalar(row[o.field])
    ))
      invalid(
        'sort',
        `Its sort field does not exist in this collection. It has ${fields()}.`,
      )
  }
  for (const name of ['filter', 'exclude'] as const) {
    const f = r[name]
    if (f === undefined) continue
    if (
      !isObj(f) ||
      !only(f, ['field', 'is', 'of']) ||
      !isStr(f.field) ||
      !(isStr(f.is) || typeof f.is === 'boolean' || isNum(f.is, -1e12, 1e12))
    ) {
      invalid(
        name,
        `Its ${name} is not { "field": "<field>", "is": <text, number or true/false> }.`,
      )
      continue
    }
    const type = filterType(row, f.field)
    if (!type || typeof f.is !== (type === 'text' ? 'string' : type))
      invalid(
        name,
        type
          ? `Its ${name} value is not ${type === 'text' ? 'text' : type === 'number' ? 'a number' : 'true or false'}, which the field "${f.field.slice(0, 40)}" holds.`
          : `Its ${name} names "${f.field.slice(0, 40)}", which is not a field it can compare. It has ${choices(Object.keys(row).filter(k => filterType(row, k)))}.`,
      )
    else if (f.of !== undefined)
      ref(f.of, `Its ${name} value`, `repeat.${name}.of`)
  }
  if (r.group !== undefined) {
    const g = r.group
    if (
      !isObj(g) ||
      !only(g, ['field', 'dir']) ||
      !(
        typeof g.field === 'string' &&
        Object.hasOwn(row, g.field) &&
        scalar(row[g.field])
      ) ||
      (g.dir !== undefined && !oneOf(g.dir, ['asc', 'desc']))
    )
      invalid(
        'group',
        `Its group is not { "field": "<field>", "dir"?: "asc" or "desc" } with a field of the rows: ${fields()}.`,
      )
  }
}
