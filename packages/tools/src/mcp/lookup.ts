import { DECL_SCHEMAS, type Registry } from '@culmjs/core'
import { catalogue } from '@culmjs/core/ops'
import { authoringSchema } from '../schema/authoring.ts'

type Obj = Record<string, unknown>
type Schema = {
  properties?: Record<string, Schema>
  enum?: unknown[]
  description?: string
  examples?: unknown[]
}

const words = { kind: 'text', text: 'Lamps from old rock' }
const press = (label: string, action: Obj) => ({
  kind: 'button',
  label,
  on: [{ on: 'click', do: action }],
})
const held = [{ name: 'more', values: 'on-off', initial: 'off' }]

/** A field in its form: one that nothing uses is refused. */
const field = (props: Obj, more: Obj = {}) => ({
  kind: 'form',
  props: { formId: 'Contact' },
  children: [
    { kind: 'field', props, ...more },
    { kind: 'button', label: 'Send', props: { type: 'submit' } },
  ],
})
const layered = (layer: string, command: string, more: Obj) => ({
  kind: 'column',
  children: [
    { kind: 'button', label: 'Sizes', props: { opens: 'sizes', command } },
    { kind: 'column', id: 'sizes', props: { layer }, ...more },
  ],
})

/** One node of each kind, as `write` takes it. */
const KIND_NODES: Record<string, Obj> = {
  free: { kind: 'free', style: { height: 200 }, children: [words] },
  box: { kind: 'box', style: { padding: 24, bg: 'line' }, children: [words] },
  row: { kind: 'row', style: { gap: 16 }, children: [words, words] },
  column: { kind: 'column', style: { gap: 16 }, children: [words] },
  grid: { kind: 'grid', cols: 3, phoneCols: 1, children: [words, words] },
  list: {
    kind: 'list',
    props: { marker: 'disc' },
    children: [{ kind: 'box', children: [words] }],
  },
  table: {
    kind: 'table',
    props: { header: true, caption: 'Prices' },
    children: [
      {
        kind: 'table-row',
        children: [
          { kind: 'table-cell', children: [{ kind: 'text', text: 'Lamp' }] },
          { kind: 'table-cell', children: [{ kind: 'text', text: '40' }] },
        ],
      },
    ],
  },
  text: { kind: 'text', level: 'h2', text: 'Lamps' },
  image: { kind: 'image', src: 'https://example.org/a.jpg', alt: 'A lamp' },
  icon: { kind: 'icon', props: { name: 'check' } },
  button: { kind: 'button', label: 'See the range', link: '#range' },
  divider: { kind: 'divider' },
  embed: { kind: 'embed', props: { provider: 'youtube', id: 'dQw4w9WgXcQ' } },
  video: {
    kind: 'video',
    props: { assetId: 'https://example.org/a.mp4', controls: true },
  },
  menu: { kind: 'menu', props: { which: 'menu', foldOn: 'phone' } },
  form: {
    kind: 'form',
    props: { formId: 'Contact' },
    children: [
      {
        kind: 'field',
        props: { name: 'email', label: 'Email', input: 'email' },
      },
      { kind: 'button', label: 'Send', props: { type: 'submit' } },
    ],
  },
  field: field({ name: 'email', label: 'Email', input: 'email' }),
  details: {
    kind: 'details',
    props: { summary: 'Delivery' },
    children: [{ kind: 'text', text: 'In three days.' }],
  },
  shape: { kind: 'shape', wave: { amp: 18, freq: 3 }, style: { height: 80 } },
}
KIND_NODES['table-row'] = KIND_NODES['table-cell'] = KIND_NODES.table!

const email = { name: 'email', label: 'Email', input: 'email' }
const heading = { kind: 'text', level: 'h2', text: 'Sizes' }
/** The nodes of the style keys that need more around them than a block of their kind. */
const PLACED: Record<string, (value: unknown) => Obj> = {
  backdrop: backdrop =>
    layered('dialog', 'show-modal', {
      style: { backdrop },
      children: [
        heading,
        {
          kind: 'button',
          label: 'Close',
          props: { opens: 'sizes', command: 'close' },
        },
      ],
    }),
  anchor: anchor =>
    layered('popover-auto', 'toggle-popover', {
      style: { anchor },
      children: [heading],
    }),
  arrow: arrow =>
    layered('popover-auto', 'toggle-popover', {
      style: { anchor: { side: 'bottom', gap: 8 } },
      children: [
        heading,
        {
          kind: 'box',
          style: { arrow, width: 10, height: 10, rotate: 45, bg: 'brand' },
        },
      ],
    }),
  input: input => field(email, { style: { input } }),
  placeholder: placeholder =>
    field({ ...email, placeholder: 'a@b.org' }, { style: { placeholder } }),
  legend: legend =>
    field(
      {
        post: 'size',
        label: 'Size',
        input: 'radio',
        options: [
          { value: 's', label: 'Small' },
          { value: 'l', label: 'Large' },
        ],
      },
      { style: { legend } },
    ),
  fieldSizing: fieldSizing =>
    field({ name: 'message', label: 'Message' }, { style: { fieldSizing } }),
  resize: resize =>
    field({ name: 'message', label: 'Message' }, { style: { resize } }),
  appearance: appearance =>
    field(
      { post: 'news', label: 'Send me news', input: 'checkbox' },
      { style: { appearance } },
    ),
  mark: mark =>
    field(
      { post: 'news', label: 'Send me news', input: 'checkbox' },
      { style: { appearance: 'none', mark } },
    ),
  outline: outline => ({ kind: 'button', label: 'Range', focus: { outline } }),
  iconSize: iconSize => ({
    kind: 'button',
    label: 'Range',
    props: { icon: 'check' },
    style: { iconSize },
  }),
  // the footer itself takes it, so it is an update of that block
  reveal: reveal => ({ op: 'update', id: 'footer', style: { reveal } }),
  follow: follow => ({
    kind: 'box',
    props: { track: true },
    children: [{ ...words, style: { follow } }],
  }),
  unitHover: unitHover => ({
    ...words,
    style: { unitHover },
    motion: {
      trigger: 'enter-view',
      steps: [
        {
          target: 'letters',
          from: { opacity: 0 },
          to: { opacity: 1 },
          durationMs: 400,
        },
      ],
    },
  }),
}
/** The style keys of the header or the footer alone: written with page "header" or "footer". */
const CHROME: Record<string, 'header' | 'footer'> = {
  side: 'header',
  reveal: 'footer',
}

/** What stands beside the style keys: a layer, a condition, a state. */
const PARTS: Record<string, [takes: string, example: Obj]> = {
  tablet: [
    'style keys for windows up to 1024 px wide',
    { ...words, style: { size: 40 }, tablet: { size: 32 } },
  ],
  md: [
    'style keys below 768 px (the reverse of the md: of Tailwind)',
    { ...words, style: { size: 40 }, md: { size: 28 } },
  ],
  sm: [
    'style keys below 640 px (the reverse of the sm: of Tailwind)',
    { ...words, style: { size: 40 }, sm: { size: 24 } },
  ],
  phone: [
    'style keys for windows up to 600 px wide',
    {
      kind: 'row',
      phone: { direction: 'column' },
      children: [words, words],
    },
  ],
  hover: [
    'style keys while the pointer is over the block; give transition for a soft change',
    {
      ...words,
      style: { transition: { what: 'colour', ms: 200, ease: 'out' } },
      hover: { color: 'brand' },
    },
  ],
  pressed: [
    'style keys while it is held down',
    { ...KIND_NODES.button, pressed: { scale: 0.97 } },
  ],
  focus: [
    'style keys while it has the keyboard focus',
    { ...KIND_NODES.button, focus: { bg: 'ink' } },
  ],
  current: [
    'style keys while it is the one shown: a tab, a menu entry, a button that is pressed',
    {
      kind: 'button',
      label: 'Monthly',
      props: { pressed: true },
      current: { bg: 'ink' },
    },
  ],
  open: [
    'style keys while a details, a dialog or a popover is open',
    { ...KIND_NODES.details, open: { bg: 'line' } },
  ],
  expanded: [
    'style keys of a button while what it opens is open',
    {
      kind: 'column',
      children: [
        {
          kind: 'button',
          label: 'Sizes',
          props: { opens: 'sizes', command: 'toggle-popover' },
          expanded: { bg: 'ink' },
        },
        {
          kind: 'column',
          id: 'sizes',
          props: { layer: 'popover-auto' },
          children: [heading],
        },
      ],
    },
  ],
  checked: [
    'style keys of a checkbox, a radio or a switch while it is ticked',
    field(
      { post: 'news', label: 'Send me news', input: 'checkbox' },
      { checked: { color: 'brand' } },
    ),
  ],
  invalid: [
    'style keys of a field while its answer is wrong',
    field(email, { invalid: { color: 'brand' } }),
  ],
  dark: [
    'style keys while the page is dark',
    { ...words, dark: { color: 'muted' } },
  ],
  darkHover: [
    'paint only, for what dark sets and a hover must still change',
    { ...words, dark: { color: 'muted' }, darkHover: { color: 'ink' } },
  ],
  darkFocus: [
    'paint only, for what dark sets and a focus must still change',
    { ...KIND_NODES.button, dark: { bg: 'ink' }, darkFocus: { bg: 'brand' } },
  ],
  focusWithin: [
    'paint only, while a control inside the block has the focus',
    { ...KIND_NODES.form, focusWithin: { bg: 'line' } },
  ],
  disabled: [
    'paint and opacity, while props.disabled is on',
    {
      kind: 'button',
      label: 'Sold out',
      props: { disabled: true },
      disabled: { opacity: 0.5 },
    },
  ],
  print: [
    '{ "hidden": true or false } when printed',
    { ...words, print: { hidden: true } },
  ],
  when: [
    'a list of { state, is, decl, hover?, dark?, darkHover? } in style: decl holds while the state (its own or of a block around it) or the site value is that value; a base style beside it is style.base',
    {
      kind: 'column',
      state: held,
      children: [
        press('More', { toggle: 'more' }),
        {
          ...words,
          style: {
            base: { hidden: true },
            when: [{ state: 'more', is: 'on', decl: { hidden: false } }],
          },
        },
      ],
    },
  ],
  atWidth: [
    'a list of 1 to 4 { min: 120 to 2000, decl }: decl holds while the nearest block above with queryWidth is at least min px wide',
    {
      kind: 'column',
      style: { queryWidth: true },
      children: [{ ...words, atWidth: [{ min: 500, decl: { size: 32 } }] }],
    },
  ],
  has: [
    'a list of { child | before | after, decl }: decl holds while the block has such a child or such a neighbour',
    {
      kind: 'column',
      has: [{ child: 'image', decl: { padding: 0 } }],
      children: [words],
    },
  ],
  state: [
    'a list of { name, values: "on-off" or 2 to 16 words, initial, follows?, lasts? } on the block that holds them; blocks inside read it with when and change it with on',
    {
      kind: 'column',
      state: [{ name: 'plan', values: ['month', 'year'], initial: 'month' }],
      children: [press('Yearly', { set: 'plan', to: 'year' }), words],
    },
  ],
  on: [
    'a list of { on: click | hover | enter-view | leave-view | submit | scroll | change, do: { set, to } | { toggle } | { step, by: 1 | -1, over: [values] } | { goTo: { page | url | email | file } } | { scrollTo: id } | { open: id } | { close: id } | { play: id } | { copy: id | "address" } | { filter | more | turn | sort: list id } | { scheme } }',
    {
      kind: 'column',
      state: held,
      children: [press('More', { toggle: 'more' })],
    },
  ],
}

/** What `describe {example:"state"}` answers: a button that changes a state, and a block with a `when` for it. */
export const stateExample = PARTS.when![1]

/** Names within two letters of `name`, or that hold it, the nearest first. */
function close(name: string, names: string[]): string[] {
  const far = (a: string, b: string) => {
    let row = [...Array(b.length + 1).keys()]
    for (const [i, c] of [...a].entries()) {
      const next = [i + 1]
      for (const [j, d] of [...b].entries())
        next.push(
          Math.min(row[j + 1]! + 1, next[j]! + 1, row[j]! + (c === d ? 0 : 1)),
        )
      row = next
    }
    return row.at(-1)!
  }
  const asked = name.toLowerCase().slice(0, 40)
  return names
    .map(n => {
      const l = n.toLowerCase()
      const holds =
        l.includes(asked) || asked.includes(l) || l.includes(asked.slice(0, 3))
      return { n, d: far(asked, l), holds }
    })
    .filter(x => x.d <= 2 || x.holds)
    .sort((a, b) => a.d - b.d)
    .slice(0, 5)
    .map(x => x.n)
}

/** One kind, or one style key, layer or part beside them: what it takes and an example that can be written as it is. */
export function lookUp(
  registry: Registry,
  what: 'kind' | 'style',
  name: string,
): { ok: true; found: Obj } | { ok: false; message: string } {
  const defs = authoringSchema(registry).$defs as Record<string, Schema>
  const kinds = Object.keys(defs)
    .filter(k => k.startsWith('kind.'))
    .map(k => k.slice(5))
  const unknown = (names: string[]) => {
    const near = close(name, names)
    return {
      ok: false as const,
      message: `There is no ${what === 'kind' ? 'kind' : 'style key'} "${name.slice(0, 40)}". ${near.length ? `Close: ${near.join(', ')}.` : `Choose ${names.slice(0, 40).join(', ')}.`}`,
    }
  }
  if (what === 'kind') {
    if (!kinds.includes(name)) return unknown(kinds)
    const row = catalogue(registry, { what: 'kinds', id: name })
    if (!('kind' in row)) return unknown(kinds)
    const { rows, states, bindable, role } = row as unknown as Obj
    return {
      ok: true,
      found: {
        kind: name,
        role,
        settings: rows,
        states,
        bindable,
        style: Object.keys(defs[`decl.${name}`]?.properties ?? {}),
        ...(KIND_NODES[name]
          ? { example: KIND_NODES[name] }
          : name === 'instance'
            ? {
                note: 'A use of a component. update {set} changes its settings; insert puts none in.',
              }
            : {}),
      },
    }
  }
  const part = Object.hasOwn(PARTS, name) ? PARTS[name] : undefined
  const key = Object.hasOwn(DECL_SCHEMAS, name)
    ? defs[`style.${name}`]
    : undefined
  if (!part && !key)
    return unknown([...Object.keys(DECL_SCHEMAS), ...Object.keys(PARTS)])
  const some = (on: string[]) =>
    on.length && on.length < kinds.length ? { kinds: on } : {}
  const asKey = () => {
    const on = kinds.filter(k => defs[`decl.${k}`]?.properties?.[name])
    const kind = ['text', 'column', 'box'].find(k => on.includes(k)) ?? on[0]!
    // a number of its own: the schema gives `weight` no example
    const value = key!.examples?.[0] ?? 700
    return {
      takes: key!.description ?? `one of ${key!.enum?.join(', ')}`,
      ...some(on),
      ...(CHROME[name] ? { page: CHROME[name] } : {}),
      example: PLACED[name]?.(value) ?? {
        ...KIND_NODES[kind],
        style: { [name]: value },
      },
    }
  }
  if (!part) return { ok: true, found: { style: name, ...asKey() } }
  return {
    ok: true,
    found: {
      style: name,
      takes: part[0],
      ...some(kinds.filter(k => defs[`kind.${k}`]!.properties?.[name])),
      example: part[1],
      // `focus` is a layer, and a key of an image too
      ...(key ? { key: asKey() } : {}),
    },
  }
}
