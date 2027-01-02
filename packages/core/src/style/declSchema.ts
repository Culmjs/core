// The JSON Schema of each style value. Kept apart from PROPS so a client bundle that checks styles does not carry it.
// A schema may be looser than the property's `check` (a rule across fields), never stricter.
import type { Decl } from '../document/index.ts'
import { WIDTH_LAYERS } from '../document/layers.ts'
import {
  ANCHOR_ALIGNS,
  ANCHOR_SIDES,
  INSET_SIDES,
  ANCHOR_WIDTHS,
  ASSET_RE,
  COLOR_NAMES,
  CORNERS,
  EASES,
  FILTERS,
  FONT_RE,
  MAX_TEXT,
  NAME_RE,
  OFFSET_RANGE,
  POINTS,
  PROPS,
  SHADOWS,
  SIDES,
  SIZE_RANGE,
  SPACE_STEPS,
  STYLE_ID_RE,
  TRANSITIONS,
} from './decl.ts'

type Schema = Record<string, unknown>
type Range = readonly [number, number]

const num = (minimum: number, maximum: number): Schema => ({
  type: 'number',
  minimum,
  maximum,
})
const oneOf = (values: readonly unknown[]): Schema => ({ enum: [...values] })
const matches = (re: RegExp): Schema => ({
  type: 'string',
  pattern: re.source,
})
const obj = (
  properties: Record<string, Schema>,
  required = Object.keys(properties),
): Schema => ({
  type: 'object',
  properties,
  required,
  additionalProperties: false,
})
/** An object of optional keys, at least one of them. */
const some = (properties: Record<string, Schema>): Schema => ({
  ...obj(properties, []),
  minProperties: 1,
})
const list = (
  items: Schema,
  minItems: number,
  maxItems = minItems,
): Schema => ({
  type: 'array',
  items,
  minItems,
  maxItems,
})
const any = (...anyOf: Schema[]): Schema => ({ anyOf })
const bool: Schema = { type: 'boolean' }
/** The words a `forms` text lists after "one of", up to the colon of a note. */
const word = (k: keyof Decl): Schema =>
  oneOf(PROPS[k].forms.slice('one of '.length).split(':')[0]!.split(', '))

const colorRef = obj({ style: matches(STYLE_ID_RE) })
const color = any(
  oneOf(COLOR_NAMES),
  matches(/^#[0-9a-fA-F]{6}([0-9a-fA-F]{2})?$/),
  colorRef,
  obj({ style: matches(STYLE_ID_RE), alpha: num(0, 1) }),
  obj({
    mix: {
      type: 'array',
      prefixItems: [colorRef, colorRef, num(0, 100)],
      minItems: 3,
      maxItems: 3,
    },
  }),
)
/** `{ n, unit }`, each unit with its own range. */
const lengths = (ranges: Record<string, Range>): Schema[] =>
  Object.entries(ranges).map(([unit, [lo, hi]]) =>
    obj({ n: num(lo, hi), unit: { const: unit } }),
  )
const size = any(oneOf(['fit', 'fill']), ...lengths(SIZE_RANGE))
const maxSize = any(
  oneOf(['fit', 'fill', 'none']),
  obj({ fillLess: { ...num(0, 2000), type: 'integer' } }),
  ...lengths(SIZE_RANGE),
)
const offset = any(...lengths(OFFSET_RANGE))
const trackSide = any(oneOf(['fit']), ...lengths(SIZE_RANGE))
const track = any(
  oneOf(['fit']),
  obj({ fr: num(0.1, 12) }),
  obj({ min: trackSide, max: trackSide }),
  ...lengths({ px: SIZE_RANGE.px, '%': SIZE_RANGE['%'] }),
)
const space = (lo: number, hi: number): Schema[] => [
  num(lo, hi),
  obj({ step: oneOf(SPACE_STEPS) }),
  obj({ n: num(lo < 0 ? -100 : 0, 100), unit: { const: '%' } }),
]
const spaceBox = (lo: number, hi: number) =>
  any(...space(lo, hi), list(any(...space(lo, hi)), 4))
const box4 = (hi: number) => [num(0, hi), list(num(0, hi), 4)]

const borderParts = {
  width: num(0, 64),
  color,
  style: oneOf(['solid', 'dashed', 'dotted', 'double']),
}
const sideBorder = obj(borderParts, ['width', 'color'])
const shadowParts = {
  x: num(-100, 100),
  y: num(-100, 100),
  blur: num(0, 200),
  spread: num(-100, 100),
  color,
}
const shadowLayer = any(obj({ style: matches(STYLE_ID_RE) }), obj(shadowParts))
const textFillParts = {
  from: color,
  to: color,
  angle: num(0, 360),
  fromAlpha: num(0, 1),
  toAlpha: num(0, 1),
}
const flipParts = { x: bool, y: bool, blur: num(0, 20) }

/** The value each style property takes, as JSON Schema. A property of `Decl` with none fails the type check. */
export const DECL_SCHEMAS = {
  width: size,
  minWidth: size,
  maxWidth: maxSize,
  height: size,
  minHeight: size,
  maxHeight: maxSize,
  aspect: num(0.25, 4),
  padding: spaceBox(0, 400),
  margin: spaceBox(-400, 400),
  place: word('place'),
  gap: any(...space(0, 200)),
  rowGap: any(...space(0, 200)),
  direction: word('direction'),
  wrap: bool,
  justify: word('justify'),
  align: word('align'),
  bg: color,
  backdrop: any(color, oneOf(['none'])),
  anchor: obj(
    {
      side: oneOf(ANCHOR_SIDES),
      align: oneOf(ANCHOR_ALIGNS),
      gap: num(0, 64),
      width: oneOf(ANCHOR_WIDTHS),
    },
    ['side'],
  ),
  bgImage: matches(ASSET_RE),
  bgClip: word('bgClip'),
  color,
  surface: word('surface'),
  border: obj(
    {
      ...borderParts,
      sides: { ...list(oneOf(SIDES), 1, 4), uniqueItems: true },
    },
    ['width', 'color'],
  ),
  borderTop: sideBorder,
  borderRight: sideBorder,
  borderBottom: sideBorder,
  borderLeft: sideBorder,
  borderWidth: any(...box4(64)),
  borderColor: color,
  radius: any(
    ...box4(999),
    obj({ n: any(...box4(100)), unit: { const: '%' } }),
  ),
  input: some({
    bg: color,
    color,
    border: color,
    radius: num(0, 999),
    width: { ...num(4, 640), type: 'integer' },
    height: { ...num(4, 96), type: 'integer' },
    size: num(8, 240),
    weight: { ...num(100, 900), multipleOf: 100 },
  }),
  legend: some({
    size: num(8, 240),
    weight: num(100, 900),
    color,
    font: matches(FONT_RE),
    lineHeight: num(0.8, 4),
    letterSpacing: num(-0.1, 0.5),
  }),
  placeholder: color,
  colorScheme: oneOf(['light', 'dark', 'normal']),
  fieldSizing: oneOf(['content']),
  resize: oneOf(['none', 'vertical']),
  appearance: oneOf(['none']),
  mark: some({ color, size: num(4, 64) }),
  gradient: obj(
    {
      angle: num(0, 360),
      stops: list(
        obj({ color, at: num(0, 100), alpha: num(0, 1) }, ['color', 'at']),
        2,
        4,
      ),
      shape: oneOf(['linear', 'radial']),
      at: oneOf(Object.keys(POINTS)),
    },
    ['angle', 'stops'],
  ),
  blur: num(0, 40),
  shadow: any(
    oneOf(Object.keys(SHADOWS)),
    shadowLayer,
    list(shadowLayer, 1, 4),
  ),
  outline: any(
    oneOf(['none']),
    obj({ color, width: num(1, 64), offset: num(-100, 100) }, ['color']),
  ),
  summary: some({
    padding: spaceBox(0, 400),
    radius: any(
      ...box4(999),
      obj({ n: any(...box4(100)), unit: { const: '%' } }),
    ),
    bg: color,
    color,
    underline: bool,
    shadow: any(
      oneOf(Object.keys(SHADOWS)),
      shadowLayer,
      list(shadowLayer, 1, 4),
    ),
    gap: any(...space(0, 200)),
    transition: obj(
      {
        // a summary has no transform, opacity or size to change
        what: oneOf(['colour', 'paint', 'all']),
        ms: num(0, 2000),
        ease: oneOf(Object.keys(EASES)),
        delay: num(0, 2000),
      },
      ['what', 'ms', 'ease'],
    ),
  }),
  markerColor: color,
  iconSize: num(4, 128),
  // A whole number or a step is only bounded here (also weight, order, z, textStroke.width and the like): `check` takes a
  // computed value a hair off one (0.57 * 100), which `type: 'integer'` and `multipleOf` refuse.
  opacity: num(0, 1),
  label: { const: true },
  arrow: { const: true },
  font: matches(FONT_RE),
  size: num(8, MAX_TEXT),
  weight: num(100, 900),
  lineHeight: num(0.8, 4),
  letterSpacing: num(-0.1, 0.5),
  italic: bool,
  underline: bool,
  strike: bool,
  underlineColor: color,
  underlineOffset: num(0, 20),
  baseline: word('baseline'),
  figures: word('figures'),
  smallCaps: bool,
  nowrap: bool,
  textShadow: obj({
    x: num(-50, 50),
    y: num(-50, 50),
    blur: num(0, 100),
    color,
  }),
  textStroke: obj(
    {
      width: num(0.5, 4),
      color,
      hollow: bool,
    },
    ['width', 'color'],
  ),
  textFill: obj(textFillParts, ['from', 'to', 'angle']),
  fitWidth: bool,
  queryWidth: { const: true },
  upper: bool,
  textAlign: word('textAlign'),
  order: num(-50, 50),
  float: word('float'),
  sticky: { const: 'top' },
  pin: word('pin'),
  overflow: word('overflow'),
  snap: bool,
  scrollbar: word('scrollbar'),
  scrollbarGutter: word('scrollbarGutter'),
  scrollPadding: num(0, 200),
  overscroll: word('overscroll'),
  edgeFade: bool,
  hidden: bool,
  position: word('position'),
  inset: some(Object.fromEntries(INSET_SIDES.map(side => [side, offset]))),
  z: num(-10, 100),
  move: obj({ x: offset, y: offset, physical: { const: true } }, ['x', 'y']),
  rotate: num(-360, 360),
  scale: num(0.1, 3),
  skew: obj({ x: num(-45, 45), y: num(-45, 45) }),
  flip: {
    ...obj(flipParts, []),
    anyOf: ['x', 'y'].map(k => ({
      type: 'object',
      properties: { [k]: { const: true } },
      required: [k],
    })),
  },
  origin: word('origin'),
  columns: list(track, 1, 12),
  rows: list(track, 1, 24),
  areas: list(
    list(
      {
        type: 'string',
        pattern: `^\\.$|${NAME_RE.source}`,
      },
      1,
      12,
    ),
    1,
    12,
  ),
  filter: some(
    Object.fromEntries(
      Object.entries(FILTERS).map(([k, [lo, hi]]) => [k, num(lo, hi)]),
    ),
  ),
  backdropBlur: num(0, 40),
  blend: word('blend'),
  clip: word('clip'),
  fade: word('fade'),
  mask: obj({
    edge: oneOf(['top', 'right', 'bottom', 'left', 'radial']),
    strength: num(5, 100),
  }),
  cut: obj(
    {
      shape: oneOf(['chamfer', 'notch']),
      size: num(2, 200),
      corners: { ...list(oneOf(CORNERS), 1, 4), uniqueItems: true },
    },
    ['shape', 'size'],
  ),
  appearAfter: num(10, 400),
  fluidSize: obj(
    { min: num(8, MAX_TEXT), max: num(8, MAX_TEXT), vw: num(0, 100) },
    ['min', 'max'],
  ),
  textColumns: any(
    num(1, 4),
    obj({ count: num(1, 4), gap: any(...space(0, 200)), rule: sideBorder }, [
      'count',
    ]),
  ),
  keepWhole: { const: true },
  spanColumns: { const: true },
  dropCap: any(
    { const: 'none' },
    obj({ lines: num(2, 6), color, font: matches(FONT_RE) }, ['lines']),
  ),
  hangQuotes: bool,
  overflowWrap: word('overflowWrap'),
  preWrap: bool,
  indent: num(0, 8),
  hyphens: word('hyphens'),
  clampLines: num(1, 10),
  truncate: bool,
  balance: bool,
  grain: num(0, 1),
  pulse: obj({ kind: oneOf(['ping', 'beat']), ms: num(600, 4000) }),
  spotlight: obj({ size: num(40, 1600), color, strength: num(0.05, 1) }),
  reveal: bool,
  side: any(
    num(160, 480),
    obj({ width: num(160, 480), foldOn: oneOf(WIDTH_LAYERS) }),
  ),
  follow: some({
    x: num(-200, 200),
    y: num(-200, 200),
    rotate: num(-180, 180),
    scale: num(-0.9, 2),
    lag: num(0, 1),
  }),
  transition: obj(
    {
      what: oneOf(Object.keys(TRANSITIONS)),
      ms: num(0, 2000),
      ease: oneOf(Object.keys(EASES)),
      delay: num(0, 2000),
      opening: { const: true },
    },
    ['what', 'ms', 'ease'],
  ),
  animate: oneOf(['pulse', 'spin', 'shimmer']),
  fit: word('fit'),
  focus: obj({ x: num(0, 100), y: num(0, 100) }),
  links: some({
    color: any({ const: 'inherit' }, color),
    underline: bool,
    hover: some({ color: any({ const: 'inherit' }, color), underline: bool }),
  }),
  linkHover: some({
    bg: color,
    color,
    radius: num(0, 999),
    underline: bool,
    pill: bool,
    lift: num(-12, 12),
    ms: num(0, 1000),
  }),
  unitHover: obj({ yPx: num(-40, 40), color }, ['yPx']),
  cursor: word('cursor'),
  userSelect: word('userSelect'),
  pointerEvents: word('pointerEvents'),
} satisfies Record<keyof Decl, Schema>

/** Each property's value schema, described by the words and the example a refusal shows. */
export function declSchemas(): Record<keyof Decl, Record<string, unknown>> {
  const out = {} as Record<keyof Decl, Schema>
  for (const k of Object.keys(DECL_SCHEMAS) as (keyof Decl)[]) {
    const { forms, example } = PROPS[k]
    out[k] = { ...DECL_SCHEMAS[k], description: forms, examples: [example] }
  }
  return out
}
