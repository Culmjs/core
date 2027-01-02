import { BESIDE, takesPx } from '../folder/short.ts'
import {
  BAND_REFUSED,
  CHECK_IDS,
  NEVER_ACCEPTED,
  DARK_STATE_STYLES,
  DISABLED_STYLES,
  DECL_SCHEMAS,
  declSchemas,
  HOST_LIMITS,
  KINDS,
  LOOK_FAMILIES,
  SCHEMA_VERSION,
  STROKE_CAPS,
  STROKE_JOINS,
  STROKE_VECTOR_EFFECTS,
  TOOL_NAME,
  CODE_PARTS,
} from '@culmjs/core'
import type { BlockDef, Decl, KindSpec, Registry } from '@culmjs/core'
import {
  PLACEMENT_EDGES,
  PLACEMENT_MODES,
} from '@culmjs/core/internal/projection'
import { descriptorPattern } from '../shared.ts'
import { MD_TEXT } from '../folder/markdown.ts'
import { UMAMI_PATH, UMAMI_WEBSITE, VENDOR_IDS } from '../folder/trackers.ts'

type Schema = Record<string, unknown>

/** The props a `when` entry may change, by kind (core/document/whenProps.ts). */
const WHEN_PROPS: Record<string, string[]> = {
  button: ['disabled', 'current', 'label'],
  field: ['disabled'],
  text: ['current', 'runs'],
}

const ref = (name: string): Schema => ({
  $ref: `#/$defs/${encodeURIComponent(name.replace(/~/g, '~0').replace(/\//g, '~1'))}`,
})
const str: Schema = { type: 'string' }
/** A language's label: the validator's text of 1 to 60 characters. */
const label: Schema = { type: 'string', minLength: 1, maxLength: 60 }
const num: Schema = { type: 'number' }
const bool: Schema = { type: 'boolean' }
const scalar: Schema = { anyOf: [str, num, bool] }
/** An object of exactly these keys, all of them required. */
const declaration = (properties: Schema): Schema => ({
  type: 'object',
  properties,
  required: Object.keys(properties),
  additionalProperties: false,
})
const STYLE_LAYERS = [
  'base',
  'tablet',
  'md',
  'sm',
  'phone',
  'hover',
  'dark',
  'darkHover',
  'print',
]
const ID = '^[a-z0-9]{1,20}$'

export const shaderSchema = (folder: boolean): Schema => {
  const source = folder ? 'sourceFile' : 'source'
  return declaration({
    name: { type: 'string', pattern: '^[a-z][a-z0-9_]{0,31}$' },
    settings: {
      type: 'object',
      maxProperties: 16,
      additionalProperties: {
        oneOf: [
          declaration({
            type: { const: 'number' },
            min: num,
            max: num,
            default: num,
          }),
          declaration({
            type: { const: 'color' },
            default: { type: 'string', pattern: '^#[0-9a-fA-F]{6}$' },
          }),
        ],
      },
    },
    [source]: folder
      ? { type: 'string', pattern: '^[a-z][a-z0-9_]{0,31}\\.frag$' }
      : str,
  })
}

// Where a list or a binding reads from (core's `Ref`).
const refTo = (from: Schema): Schema => ({
  type: 'object',
  properties: {
    from,
    field: { type: 'string', minLength: 1 },
    outer: { type: 'integer', minimum: 0, maximum: 63 },
  },
  required: ['from', 'field'],
  additionalProperties: false,
})

// `filter` and `exclude` of a list that repeats
const rowTest: Schema = {
  type: 'object',
  properties: {
    field: str,
    is: scalar,
    of: ref('ref'),
  },
  required: ['field', 'is'],
  additionalProperties: false,
}
const way: Schema = { enum: ['asc', 'desc'] }
const repeat: Schema = {
  type: 'object',
  properties: {
    source: { anyOf: [str, refTo({ const: 'item' })] },
    filter: rowTest,
    exclude: rowTest,
    sort: declaration({ field: str, dir: way }),
    max: { type: 'integer', minimum: 1 },
    skip: { type: 'integer', minimum: 0 },
    group: {
      type: 'object',
      properties: { field: str, dir: way },
      required: ['field'],
      additionalProperties: false,
    },
    marker: {
      enum: [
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
      ],
    },
  },
  required: ['source'],
  additionalProperties: false,
}

// a link, a run of a text, a place in the parent: what core's `linkBad`, `listBad`, `slotBad` and `checkPlacement` read
const link: Schema = {
  description:
    'Exactly one of { page: "/about" }, { url: "https://…" }, { email: "name@example.org" } or { file: "<file id>" }.',
  anyOf: ['page', 'url', 'email', 'file'].map(k => declaration({ [k]: str })),
}
// a file also takes the short spellings of `folder/short.ts`
const google: Schema = {
  type: 'string',
  pattern: '^google:.*\\S',
  description: 'A Google family the site holds in its fonts.',
}
const shortLink: Schema = { anyOf: [ref('link'), str] }
const declSchema = (k: string): Schema =>
  !Object.hasOwn(DECL_SCHEMAS, k)
    ? {}
    : takesPx(k)
      ? { anyOf: [ref(`style.${k}`), num] }
      : k === 'font'
        ? { anyOf: [ref('style.font'), google] }
        : ref(`style.${k}`)

const RUN_STYLES = [
  'weight',
  'italic',
  'underline',
  'upper',
  'color',
  'size',
  'font',
  'letterSpacing',
  'bg',
  'radius',
  'strike',
  'baseline',
  'figures',
  'smallCaps',
  'underlineColor',
  'underlineOffset',
  'nowrap',
]
const run: Schema = {
  description:
    'Words, { text, link?, bind?, bindHref?, style?, code?, lang? }, or a line break, { br: true }.',
  anyOf: [
    declaration({ br: { const: true } }),
    {
      type: 'object',
      properties: {
        text: str,
        link: shortLink,
        bind: {
          anyOf: [
            ref('ref'),
            // how many rows of a list show, or how many it has
            declaration({
              from: { const: 'list' },
              list: str,
              field: { enum: ['shown', 'total'] },
            }),
          ],
        },
        bindHref: ref('ref'),
        style: {
          type: 'object',
          properties: Object.fromEntries(
            RUN_STYLES.map(k => [k, declSchema(k)]),
          ),
          additionalProperties: false,
        },
        math: str,
        dark: str,
        code: { const: true },
        lang: str,
      },
      anyOf: [{ required: ['text'] }, { required: ['math'] }],
      additionalProperties: false,
    },
  ],
}
const box = { x: num, y: num, w: num, h: num }
const freeBox: Schema = {
  type: 'object',
  properties: { ...box, z: num },
  required: ['x', 'y', 'w', 'h', 'z'],
  additionalProperties: false,
}
const slot: Schema = {
  type: 'object',
  description:
    'Its place in the parent: { grow, basis, align } in a row or column, { cols, rows } in a grid, { x, y, w, h, z, tablet, phone } in a free layout, { x, y, w, h } in a group of shapes. A child of a piece use may add into, the key of the slot setting it goes in.',
  properties: {
    grow: { type: 'number', minimum: 0, maximum: 12 },
    basis: ref('style.width'),
    align: { enum: ['start', 'center', 'end', 'stretch'] },
    cols: { type: 'integer', minimum: 1, maximum: 12 },
    rows: { type: 'integer', minimum: 1, maximum: 6 },
    ...box,
    z: num,
    tablet: freeBox,
    phone: freeBox,
    into: str,
  },
  additionalProperties: false,
}
const offset: Schema = { type: 'number', minimum: -2000, maximum: 2000 }
const placed = {
  mode: { enum: [...PLACEMENT_MODES] },
  x: offset,
  y: offset,
  from: { enum: [...PLACEMENT_EDGES] },
}
const placement: Schema = {
  type: 'object',
  properties: {
    ...placed,
    ...Object.fromEntries(
      ['tablet', 'phone'].map(l => [
        l,
        { type: 'object', properties: placed, additionalProperties: false },
      ]),
    ),
  },
  required: ['mode'],
  additionalProperties: false,
}
const word: Schema = { type: 'string', pattern: '^[a-z0-9-]{1,32}$' }
const states: Schema = {
  type: 'array',
  description:
    'The states the block holds, each with the values it may have and the one it starts at.',
  maxItems: 8,
  items: {
    type: 'object',
    properties: {
      name: word,
      values: {
        anyOf: [
          { const: 'on-off' },
          { type: 'array', minItems: 2, maxItems: 16, items: word },
        ],
      },
      initial: word,
      follows: str,
      lasts: { type: 'integer', minimum: 3000, maximum: 60000 },
    },
    required: ['name', 'values', 'initial'],
    additionalProperties: false,
  },
}
const range = (minimum: number, maximum: number): Schema => ({
  type: 'number',
  minimum,
  maximum,
})
const ms = (minimum: number, maximum: number): Schema => ({
  type: 'integer',
  minimum,
  maximum,
})
const frame: Schema = {
  type: 'object',
  properties: {
    opacity: range(0, 1),
    xPx: range(-2000, 2000),
    yPx: range(-2000, 2000),
    xPercent: range(-200, 200),
    yPercent: range(-200, 200),
    scale: range(0, 8),
    scaleX: range(0, 8),
    scaleY: range(0, 8),
    rotateDeg: range(-360, 360),
    draw: range(0, 1),
    blur: range(0, 100),
    clipTop: range(0, 100),
    clipRight: range(0, 100),
    clipBottom: range(0, 100),
    clipLeft: range(0, 100),
    along: range(0, 1),
    color: DECL_SCHEMAS.color,
    bg: DECL_SCHEMAS.bg,
  },
  additionalProperties: false,
}
const motionStep: Schema = {
  type: 'object',
  properties: {
    target: {
      anyOf: [
        { enum: ['self', 'children', 'lines', 'words', 'letters', 'path'] },
        {
          type: 'object',
          properties: { id: str, part: { enum: ['path', 'children'] } },
          required: ['id'],
          additionalProperties: false,
        },
      ],
    },
    path: str,
    from: frame,
    to: frame,
    durationMs: ms(1, 10000),
    with: { const: 'previous' },
    delayMs: ms(0, 10000),
    staggerMs: ms(0, 1000),
    ease: {
      anyOf: [
        {
          enum: [
            'linear',
            'ease-out',
            'expo-out',
            'smooth',
            'out',
            'in-out',
            'spring',
            'sine',
            'ease',
          ],
        },
        {
          type: 'array',
          prefixItems: [range(0, 1), range(-2, 3), range(0, 1), range(-2, 3)],
          minItems: 4,
          maxItems: 4,
        },
      ],
    },
    mask: bool,
  },
  required: ['target', 'from', 'to', 'durationMs'],
  additionalProperties: false,
}
const motion: Schema = {
  type: 'object',
  description:
    'A trigger with steps, a registered preset, or a GPU effect on enter-view.',
  properties: {
    trigger: { anyOf: [str, { type: 'object' }] },
    steps: { type: 'array', minItems: 1, maxItems: 64, items: motionStep },
    effect: str,
    gpu: str,
    poster: str,
    settings: { type: 'object' },
    pinPx: { type: 'number' },
    startPercent: { type: 'number', minimum: 0, maximum: 100 },
    endPercent: { type: 'number', minimum: 0, maximum: 100 },
    scrollFallback: { const: 'timeline' },
    repeat: { const: 'loop' },
    physical: { const: true },
    host: { const: true },
  },
  required: ['trigger'],
  oneOf: [
    { required: ['steps'] },
    { required: ['effect'] },
    { required: ['gpu'] },
  ],
  if: { required: ['gpu'] },
  then: {
    properties: {
      trigger: { const: 'enter-view' },
      gpu: str,
      poster: {
        type: 'string',
        pattern: '^[A-Za-z0-9][A-Za-z0-9_.-]{0,199}$',
      },
      settings: {
        type: 'object',
        additionalProperties: {
          anyOf: [
            { type: 'number' },
            { type: 'string', pattern: '^#[a-fA-F0-9]{6}$' },
          ],
        },
      },
    },
    additionalProperties: false,
  },
  else: {
    properties: {
      settings: { type: 'object', additionalProperties: { type: 'number' } },
    },
  },
}
// the type alone is held to a list: each type reads its own keys, and the build names a wrong one
const geometry: Schema = {
  type: 'object',
  properties: {
    type: {
      enum: [
        'rect',
        'ellipse',
        'polygon',
        'star',
        'line',
        'blob',
        'path',
        'group',
        'scene',
        'curve',
        'arc',
        'wave',
        'chart',
        'diagram',
        'contours',
        'stamp',
      ],
    },
    view: { type: 'array', minItems: 2, maxItems: 2, items: num },
    chart: { enum: ['bar', 'line', 'area', 'spark', 'donut'] },
    series: {
      type: 'array',
      items: {
        type: 'object',
        properties: { name: str, values: { type: 'array', items: num } },
        required: ['values'],
      },
    },
    labels: { type: 'array', items: str },
    min: num,
    max: num,
    format: {
      ...declaration({
        currency: { type: 'string', pattern: '^[A-Z]{3}$' },
        unit: { type: 'string', minLength: 1, maxLength: 12 },
      }),
      required: [],
      minProperties: 1,
    },
    dir: { enum: ['ltr', 'rtl', 'LR', 'TB'] },
    phone: declaration({
      view: { type: 'array', minItems: 2, maxItems: 2, items: num },
    }),
  },
  required: ['type'],
}
const strokeOf = (color: Schema): Schema => ({
  type: 'object',
  properties: {
    color,
    width: range(0, 200),
    dash: {
      type: 'array',
      items: range(0, 1000),
      minItems: 2,
      maxItems: 2,
    },
    cap: { enum: [...STROKE_CAPS] },
    join: { enum: [...STROKE_JOINS] },
    vectorEffect: { enum: [...STROKE_VECTOR_EFFECTS] },
  },
  required: ['color', 'width'],
  additionalProperties: false,
})
const stroke: Schema = strokeOf({
  anyOf: [ref('style.color'), { const: 'currentColor' }],
})
const markStroke: Schema = strokeOf(ref('style.color'))
// one thing a use of a piece may change
const pieceSetting: Schema = {
  type: 'object',
  properties: {
    key: str,
    label: str,
    type: {
      enum: [
        'text',
        'image',
        'link',
        'toggle',
        'choice',
        'slot',
        'color',
        'number',
      ],
    },
    part: str,
    field: {
      enum: [
        'text',
        'label',
        'alt',
        'fallback',
        'summary',
        'icon',
        'opens',
        'link',
        'asset',
        'color',
        'background',
        'fontSize',
        'gap',
        'padding',
        'limit',
        'hidden',
      ],
    },
    setting: {
      ...str,
      description: 'In place of field: a setting of the piece that part uses.',
    },
    run: { type: 'integer', minimum: 0 },
    options: { type: 'array', items: str },
    default: {},
  },
  required: ['key', 'label', 'type'],
  additionalProperties: false,
}

// a trigger's `do`: one shape for each action, as validation reads it
const step: Schema = { enum: [1, -1] }
const actions: Schema[] = [
  {
    ...declaration({ set: str, to: str, valid: { const: true } }),
    required: ['set', 'to'],
  },
  declaration({ toggle: str }),
  {
    ...declaration({
      step: str,
      by: step,
      over: { type: 'array', items: str },
      valid: { const: true },
    }),
    required: ['step', 'by', 'over'],
  },
  declaration({
    goTo: {
      anyOf: ['page', 'url', 'email', 'file'].map(k =>
        declaration({ [k]: str }),
      ),
    },
  }),
  ...[
    'scrollTo',
    'open',
    'close',
    'play',
    'pause',
    'clear',
    'load',
    'copy',
    'progress',
    'more',
  ].map(verb => declaration({ [verb]: str })),
  declaration({
    value: str,
    to: { anyOf: [scalar, refTo({ const: 'item' })] },
  }),
  declaration({ value: str, from: str }),
  declaration({ value: str, by: step }),
  declaration({ turn: str, by: step }),
  {
    ...declaration({
      filter: str,
      field: { anyOf: [str, { type: 'array', items: str }] },
      is: scalar,
      bound: { enum: ['min', 'max'] },
    }),
    required: ['filter'],
  },
  {
    ...declaration({ sort: str, field: str, dir: { enum: ['asc', 'desc'] } }),
    required: ['sort'],
  },
  declaration({ scheme: { enum: ['light', 'dark', 'auto', 'toggle'] } }),
]
// a live node's reply; one in `else` may name the one status it runs for
const replies = (more: Record<string, Schema> = {}): Schema[] => [
  // a whole record: each site value, and the field of the answer it keeps
  declaration({
    store: {
      type: 'object',
      minProperties: 1,
      maxProperties: 32,
      additionalProperties: str,
    },
  }),
  ...[
    { store: str, field: str },
    { clear: str },
    { show: str, is: str },
    { close: { const: true } },
    { goTo: str },
  ].map(p => ({
    ...declaration({ ...p, ...more }),
    required: Object.keys(p),
  })),
]
const trigger = declaration({
  on: {
    enum: [
      'click',
      'hover',
      'enter-view',
      'leave-view',
      'submit',
      'scroll',
      'change',
    ],
  },
  do: { anyOf: actions },
})

// a look (core's `checkLook`) and a site's own styles (`checkSiteStyles`); a folder may write only some lists of `styles`
const hex: Schema = { type: 'string', pattern: '^#[0-9a-fA-F]{6}$' }
const words = (...values: string[]): Schema => ({ enum: values })
const whole = (minimum: number, maximum: number): Schema => ({
  type: 'integer',
  minimum,
  maximum,
})
const siteHex: Schema = {
  type: 'string',
  pattern: '^#[0-9a-fA-F]{6}([0-9a-fA-F]{2})?$',
}
const look: Schema = {
  type: 'object',
  properties: {
    id: str,
    name: str,
    family: { enum: [...LOOK_FAMILIES] },
    brand: hex,
    ink: hex,
    bg: hex,
    accent: hex,
    darkBg: hex,
    darkInk: hex,
    darkBrand: hex,
    headingFont: DECL_SCHEMAS.font,
    bodyFont: DECL_SCHEMAS.font,
    labelFont: DECL_SCHEMAS.font,
    corners: { type: 'number', minimum: 0, maximum: 200 },
    dark: words('light', 'dark', 'auto'),
    custom: { const: true },
    edge: {
      type: 'object',
      properties: { width: { enum: [1, 2, 3] }, color: hex },
      required: ['width'],
      additionalProperties: false,
    },
    shadow: words(
      'soft',
      'hard',
      'inflated',
      'glow',
      'pixel',
      'bevel',
      'press',
      'gloss',
      'glitch',
    ),
    texture: words(
      'dots',
      'grain',
      'ruled',
      'scanlines',
      'wash',
      'chrome',
      'linen',
      'halftone',
      'grid',
      'graph',
      'margin',
      'stars',
      'waves',
      'horizon',
      'sky',
      'aurora',
      'spotlight',
      'stripes',
    ),
    textureStrength: whole(2, 30),
    labelCase: words('caps'),
    typeScale: words('compact', 'large', 'poster'),
    buttonShape: words('pill'),
    headingCase: words('caps'),
    fontSmoothing: words('antialiased'),
    headingWeight: { ...whole(100, 900), multipleOf: 100 },
    headingTracking: { type: 'number', minimum: -0.1, maximum: 0.3 },
    // values for a plug-in's colours and shadows, by its ids (no names)
    styles: {
      type: 'object',
      properties: {
        colors: {
          type: 'array',
          maxItems: 32,
          items: {
            type: 'object',
            properties: {
              id: { type: 'string', pattern: '^[a-z0-9-]{1,32}$' },
              value: siteHex,
              darkValue: siteHex,
            },
            required: ['id', 'value'],
            additionalProperties: false,
          },
        },
        shadows: {
          type: 'array',
          maxItems: 32,
          items: {
            type: 'object',
            properties: {
              id: { type: 'string', pattern: '^[a-z0-9-]{1,32}$' },
              value: ref('style.shadow'),
            },
            required: ['id', 'value'],
            additionalProperties: false,
          },
        },
      },
      additionalProperties: false,
    },
  },
}

const named = (properties: Schema): Schema => ({
  type: 'array',
  maxItems: 32,
  items: {
    type: 'object',
    properties: {
      id: { type: 'string', pattern: '^[a-z0-9-]{1,32}$' },
      name: { type: 'string', minLength: 1, maxLength: 40 },
      ...properties,
    },
  },
})
const styles: Schema = {
  type: 'object',
  properties: {
    colors: named({ value: siteHex, darkValue: siteHex }),
    text: named({
      decl: {
        type: 'object',
        properties: Object.fromEntries(
          [
            'font',
            'size',
            'fluidSize',
            'weight',
            'lineHeight',
            'letterSpacing',
            'upper',
            'color',
          ].map(k => [k, ref(`style.${k}`)]),
        ),
        additionalProperties: false,
      },
    }),
    shadows: named({ value: ref('style.shadow') }),
    space: {
      type: 'object',
      additionalProperties: { type: 'number', minimum: 0, maximum: 200 },
    },
    links: ref('style.links'),
    motion: { const: 'off' },
    textRange: {
      type: 'object',
      properties: {
        min: whole(1, 400),
        max: whole(1, 400),
        displayMax: whole(1, 600),
      },
      required: ['min', 'max'],
      additionalProperties: false,
    },
    code: {
      type: 'object',
      properties: Object.fromEntries(
        CODE_PARTS.map(k => [k, ref('style.color')]),
      ),
      additionalProperties: false,
    },
  },
}

// The node keys every kind shares. Open on purpose: the schema never refuses what validateSite accepts.
const NODE_KEYS: Record<string, Schema> = {
  id: str,
  name: str,
  slot,
  children: { type: 'array', items: ref('node') },
  repeat,
  each: str,
  bind: { type: 'object', additionalProperties: ref('ref') },
  showIf: ref('ref'),
  showIfAny: { type: 'array', minItems: 1, maxItems: 8, items: ref('ref') },
  hide: {
    type: 'object',
    properties: Object.fromEntries(
      ['desktop', 'tablet', 'phone'].map(l => [l, { const: true }]),
    ),
    additionalProperties: false,
  },
  locked: { type: 'boolean' },
  accept: {
    description:
      'Findings of culm check this block keeps on purpose, by name, each with the reason. The page does not show it.',
    type: 'object',
    propertyNames: {
      enum: CHECK_IDS.filter(x => !NEVER_ACCEPTED[x]),
    },
    additionalProperties: { type: 'string', minLength: 1, maxLength: 200 },
  },
  origin: { type: 'object' },
  placement,
  component: str,
  set: { type: 'object' },
  overrides: { type: 'object' },
  state: states,
  on: { type: 'array', maxItems: 8, items: trigger },
  live: {
    type: 'object',
    description:
      'Fetches from a live source in the browser: { source, load, send?, rows?, then?, else? }.',
    properties: {
      source: str,
      load: {
        anyOf: [
          { enum: ['view', 'enter-view', 'trigger', 'submit'] },
          {
            type: 'object',
            properties: {
              every: { type: 'number', minimum: 5, maximum: 86400 },
            },
            required: ['every'],
            additionalProperties: false,
          },
        ],
      },
      send: { type: 'object' },
      rows: str,
      then: { type: 'array', maxItems: 8, items: { anyOf: replies() } },
      else: {
        type: 'array',
        maxItems: 8,
        items: {
          anyOf: replies({
            status: {
              anyOf: [
                { const: 0 },
                { type: 'integer', minimum: 300, maximum: 599 },
              ],
            },
          }),
        },
      },
    },
    required: ['source', 'load'],
    additionalProperties: false,
  },
  motion: {
    // a list is told apart by its type, so a wrong motion is named by its own fault
    if: { type: 'array' },
    then: { type: 'array', minItems: 1, maxItems: 4, items: motion },
    else: motion,
  },
  required: { type: 'boolean' },
  tool: {
    type: 'object',
    properties: {
      name: { type: 'string', pattern: TOOL_NAME.source, maxLength: 128 },
      description: str,
      confirm: { const: 'visitor' },
      returns: {
        anyOf: [
          { const: 'text' },
          {
            type: 'array',
            items: str,
            minItems: 1,
            maxItems: 8,
            uniqueItems: true,
          },
        ],
      },
      fields: {
        type: 'array',
        minItems: 1,
        maxItems: 12,
        items: {
          type: 'object',
          properties: {
            key: str,
            label: str,
            description: str,
            input: {
              enum: [
                'text',
                'email',
                'number',
                'date',
                'time',
                'select',
                'switch',
              ],
            },
            required: bool,
            options: {
              type: 'array',
              items: {
                type: 'object',
                properties: { value: str, label: str, group: str },
                required: ['value', 'label'],
                additionalProperties: false,
              },
            },
            min: { type: ['number', 'string'] },
            max: { type: ['number', 'string'] },
            step: num,
          },
          required: ['key', 'label'],
          additionalProperties: false,
        },
      },
    },
    required: ['name', 'description'],
    additionalProperties: false,
  },
  acts: {
    type: 'array',
    items: {
      anyOf: [
        str,
        {
          type: 'object',
          properties: {
            act: str,
            name: { type: 'string', pattern: TOOL_NAME.source, maxLength: 128 },
            description: str,
            when: declaration({ state: str, is: str }),
          },
          required: ['act'],
          additionalProperties: false,
        },
      ],
    },
  },
}

const propSchema = (f: KindSpec['props'][string]): Schema =>
  f.type === 'number'
    ? num
    : f.type === 'switch'
      ? f.or
        ? { enum: [true, false, ...f.or] }
        : bool
      : f.type === 'select' && f.options
        ? { enum: [...f.options] }
        : f.type === 'record'
          ? { type: 'object' }
          : f.type === 'track'
            ? { enum: [true, 'page'] }
            : f.type === 'options'
              ? {
                  type: 'array',
                  items: {
                    type: 'object',
                    properties: { value: str, label: str, group: str },
                    required: ['value', 'label'],
                  },
                }
              : f.type === 'order'
                ? {
                    anyOf: [
                      { enum: ['asc', 'desc'] },
                      {
                        ...declaration({ value: str, asc: str, desc: str }),
                        required: ['value'],
                      },
                    ],
                  }
                : f.type === 'days'
                  ? {
                      type: 'array',
                      minItems: 1,
                      maxItems: 6,
                      items: { enum: [...f.options!] },
                    }
                  : f.type === 'bound' || f.type === 'scalar'
                    ? {
                        anyOf: [
                          num,
                          str,
                          ...(f.type === 'scalar'
                            ? [
                                {
                                  type: 'array',
                                  minItems: 2,
                                  maxItems: 10,
                                  items: num,
                                },
                              ]
                            : []),
                        ],
                      }
                    : [
                          'text',
                          'textarea',
                          'url',
                          'date',
                          'id',
                          'asset',
                        ].includes(f.type)
                      ? str
                      : f.type === 'link'
                        ? shortLink
                        : f.type === 'geometry' || f.type === 'stroke'
                          ? ref(f.type)
                          : f.type === 'marks'
                            ? {
                                type: 'array',
                                maxItems: 64,
                                items: {
                                  type: 'object',
                                  properties: { stroke: ref('markStroke') },
                                },
                              }
                            : f.type === 'addresses'
                              ? { anyOf: [str, { type: 'array', items: str }] }
                              : f.type === 'levels'
                                ? { type: 'array', items: whole(2, 6) }
                                : f.type === 'search'
                                  ? {
                                      type: 'object',
                                      properties: {
                                        field: str,
                                        max: whole(1, 50),
                                        under: {
                                          anyOf: [
                                            str,
                                            { type: 'array', items: str },
                                          ],
                                        },
                                        keys: {
                                          type: 'array',
                                          items: { enum: ['/', 'mod+k'] },
                                        },
                                      },
                                      required: ['field'],
                                      additionalProperties: false,
                                    }
                                  : {}

// one definition for each kind, which every layer of it names
const declDef = (spec: KindSpec, paintOnly = false): Schema => ({
  type: 'object',
  properties: Object.fromEntries(
    spec.styles.map(k => [
      k,
      // a mark's size resizes the control: the layers that paint only take its colour
      paintOnly && k === 'mark' ? ref('style.mark.color') : declSchema(k),
    ]),
  ),
})

// the layers that take a short list (the dark state layers paint only, and `darkFocus` an outline; `disabled` paint and opacity), so their definition names those keys and no other
const listedDeclDef = (
  spec: KindSpec,
  allowed: (k: keyof Decl) => boolean,
  paintOnly = true,
): Schema => ({
  ...declDef({ ...spec, styles: spec.styles.filter(allowed) }, paintOnly),
  additionalProperties: false,
})
const darkDeclDef = (spec: KindSpec, outline: boolean): Schema =>
  listedDeclDef(
    spec,
    k => DARK_STATE_STYLES.includes(k) || (outline && k === 'outline'),
  )

function kindDef(kind: string, spec: KindSpec): Schema {
  const decl = ref(`decl.${kind}`)
  const layers = [
    ...new Set([
      ...STYLE_LAYERS,
      ...spec.states,
      ...(spec.states.includes('focus') ? ['darkFocus'] : []),
      ...(spec.role === 'container' ? ['focusWithin'] : []),
    ]),
  ]
  const props = Object.fromEntries(
    Object.entries(spec.props).map(([k, f]) => [
      k,
      k === 'runs' && f.type === 'list'
        ? { type: 'array', items: ref('run') }
        : propSchema(f),
    ]),
  )
  const styles: Schema = {
    ...Object.fromEntries(
      layers.map(l => [
        l,
        l === 'darkHover' ||
        l === 'darkFocus' ||
        l === 'focusWithin' ||
        l === 'disabled' ||
        l === 'md' ||
        l === 'sm'
          ? ref(`decl.${kind}.${l}`)
          : decl,
      ]),
    ),
    when: {
      type: 'array',
      items: {
        type: 'object',
        // an entry's own layers take what the layers of their names take
        properties: {
          state: str,
          is: scalar,
          decl,
          hover: decl,
          dark: decl,
          darkHover: ref(`decl.${kind}.darkHover`),
          props: {
            type: 'object',
            additionalProperties: false,
            properties: Object.fromEntries(
              (WHEN_PROPS[kind] ?? []).map(k => [k, props[k]]),
            ),
          },
        },
      },
    },
    // width layers that follow the nearest block above with `queryWidth`, and layers that follow the siblings and children of the block
    atWidth: {
      type: 'array',
      maxItems: 4,
      items: {
        type: 'object',
        properties: {
          min: { type: 'integer', minimum: 120, maximum: 2000 },
          decl: ref(`decl.${kind}.atWidth`),
        },
      },
    },
    has: {
      type: 'array',
      maxItems: 8,
      items: {
        type: 'object',
        properties: {
          child: str,
          before: str,
          after: str,
          decl,
        },
      },
    },
  }
  const plain = Object.fromEntries(spec.styles.map(k => [k, declSchema(k)]))
  /** The two of one name side by side: a layer and a switch, a layer and the focal point. */
  const either = (a: Schema, b: Schema): Schema =>
    Object.fromEntries(
      [...new Set([...Object.keys(a), ...Object.keys(b)])].map(k => [
        k,
        Object.hasOwn(a, k) && Object.hasOwn(b, k)
          ? { anyOf: [a[k], b[k]] }
          : (a[k] ?? b[k]),
      ]),
    )
  const short = Object.fromEntries(
    Object.entries(
      either(
        {
          ...props,
          ...(Object.hasOwn(props, 'runs') && { text: str }),
          ...(kind === 'shape' && { chart: { type: 'object' } }),
        },
        Object.fromEntries(
          BESIDE.flatMap(k =>
            Object.hasOwn(styles, k) ? [[k, styles[k]]] : [],
          ),
        ),
      ),
    ).filter(([k]) => !Object.hasOwn(NODE_KEYS, k)),
  )
  return {
    description:
      kind === 'row'
        ? `${spec.label}. At 600 px and narrower it becomes a column: write "phone": { "direction": "row" } in style to keep it a row. A nav or a breadcrumb wraps instead, and a site with centreMaxWidth keeps its rows.`
        : spec.label,
    type: 'object',
    properties: {
      kind: { const: kind },
      props: { type: 'object', properties: props },
      style: { type: 'object', properties: either(styles, plain) },
      ...short,
    },
  }
}

function settingSchema(s: BlockDef['settings'][number]): Schema {
  if (s.type === 'number') return num
  if (s.type === 'switch') return bool
  if (s.type === 'select' && Array.isArray(s.options))
    return { enum: s.options.map(o => o?.value) }
  if (s.type === 'text' || s.type === 'textarea') return str
  return {}
}

function shortDef(b: BlockDef): Schema {
  return {
    description: b.guide ?? b.name,
    type: 'object',
    properties: {
      block: { const: b.id },
      // the loader falls back to the first look for a look that is not text
      look: {
        anyOf: [{ enum: b.looks.map(l => l.id) }, { not: { type: 'string' } }],
      },
      id: str,
      ...Object.fromEntries(
        (Array.isArray(b.settings) ? b.settings : [])
          .filter(
            s =>
              typeof s?.key === 'string' &&
              !['block', 'look', 'id'].includes(s.key),
          )
          .map(s => [s.key, { description: s.label, ...settingSchema(s) }]),
      ),
    },
    required: ['block'],
    additionalProperties: false,
  }
}

const fieldType: Schema = {
  anyOf: [
    { enum: ['text', 'number', 'boolean', 'list'] },
    {
      type: 'object',
      properties: {
        rows: { type: 'object', additionalProperties: ref('fieldType') },
      },
      required: ['rows'],
    },
  ],
}

/**
 * One JSON Schema (draft 2020-12) of the folder authoring format: site.json, a page, a piece, a block file and a data file.
 * It is open wherever the loader is open, has no depth or count limit, and holds no reference between nodes.
 * One known place it is stricter than the loader: `site` refuses a file with `root`, `fields`, `looks`, `plugins`, `out`, `budget`, `size` or `load`, which the loader
 * ignores in site.json. Without it a broken page, piece, data or block file would match `site` under the root `anyOf`
 * and no error would show.
 */
export function authoringSchema(registry: Registry): Record<string, unknown> {
  const kinds = new Map<string, KindSpec>([
    ...Object.entries(KINDS),
    ...registry.kinds(),
  ])
  const blocks = registry.blocks()
  const cache: Schema = {
    anyOf: [
      { type: 'boolean' },
      { type: 'integer', minimum: 1, maximum: 31536000 },
    ],
  }
  const defs: Record<string, Schema> = {
    site: {
      type: 'object',
      properties: {
        $schema: str,
        schemaVersion: { const: SCHEMA_VERSION },
        name: str,
        look,
        styles,
        fonts: { type: 'array', items: str },
        centreMaxWidth: { enum: [true, false, 'all'] },
        languages: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              code: str,
              name: { type: 'string', minLength: 1, maxLength: 40 },
              dir: { const: 'rtl' },
              overrides: {
                description:
                  'What this language changes in the header and the footer, by the id of a block there, or "<use>.<part>".',
                type: 'object',
                maxProperties: 100,
                additionalProperties: {
                  type: 'object',
                  properties: {
                    text: str,
                    props: { type: 'object' },
                    style: { type: 'object' },
                    hide: NODE_KEYS.hide,
                    set: { type: 'object' },
                  },
                  additionalProperties: false,
                },
              },
              labels: {
                type: 'object',
                properties: {
                  siteMenu: label,
                  footerMenu: label,
                  menu: label,
                  languages: label,
                  breadcrumb: label,
                  pages: label,
                  onThisPage: label,
                  previous: label,
                  next: label,
                  searchCount: label,
                  searchNone: label,
                  searchFailed: label,
                  skip: label,
                  trap: label,
                  missing: label,
                  wrong: label,
                  wrongDay: label,
                  consent: label,
                  consentText: { ...label, maxLength: 200 },
                  accept: label,
                  decline: label,
                },
                additionalProperties: false,
              },
            },
            required: ['code'],
          },
        },
        backends: {
          type: 'array',
          maxItems: 8,
          items: {
            type: 'object',
            properties: { name: str, url: str, reports: { const: true } },
            required: ['name', 'url'],
            additionalProperties: false,
          },
        },
        origins: {
          type: 'object',
          properties: { img: { type: 'array', maxItems: 16, items: str } },
          additionalProperties: false,
        },
        values: {
          type: 'array',
          maxItems: 32,
          items: {
            type: 'object',
            properties: {
              name: str,
              type: { enum: ['text', 'number', 'boolean'] },
              initial: { type: ['string', 'number', 'boolean'] },
              keep: { enum: ['view', 'tab', 'visits'] },
              query: { type: 'string', pattern: '^[A-Za-z0-9_-]{1,32}$' },
              pattern: { type: 'string', minLength: 1, maxLength: 200 },
              secret: {
                type: 'object',
                properties: { backend: str },
                required: ['backend'],
                additionalProperties: false,
              },
            },
            required: ['name', 'type', 'initial', 'keep'],
            additionalProperties: false,
          },
        },
        liveSources: {
          type: 'array',
          maxItems: 32,
          items: {
            type: 'object',
            properties: {
              name: str,
              backend: str,
              path: str,
              method: { enum: ['GET', 'POST'] },
              cookies: { const: true },
            },
            required: ['name', 'backend', 'path'],
            additionalProperties: false,
          },
        },
        grants: {
          type: 'array',
          maxItems: 64,
          items: {
            type: 'object',
            properties: { island: str, source: str },
            required: ['island', 'source'],
            additionalProperties: false,
          },
        },
        navigation: { enum: ['swap', 'prefetch'] },
        cache,
        dnsPrefetch: { type: 'boolean' },
        hideEmails: { type: 'boolean' },
        print: { type: 'boolean' },
        url: {
          type: 'string',
          pattern: '^https://[^/?#@\\s]+$',
          description:
            'Where the site is published, as "https://example.org". With it each page names its full address and the build writes sitemap.xml.',
        },
        redirects: {
          type: 'object',
          maxProperties: 1000,
          additionalProperties: { type: 'string', pattern: '^(/|https://)' },
          description:
            'Old addresses, each with its new one: "/guide/setup": "/guide/install". The new one is a page, with or without a #section, or an https: address.',
        },
        agents: {
          type: 'object',
          properties: { tools: { const: true } },
          required: ['tools'],
          additionalProperties: false,
        },
        pages: {
          type: 'array',
          items: str,
          description:
            'The page files in pages/, in the order of the site: .json, or .md for a page written in Markdown.',
        },
        markdown: {
          type: 'object',
          description:
            'How the Markdown pages are drawn. Every key is optional.',
          properties: {
            layout: {
              type: 'string',
              description:
                'A piece with a slot for the words of the page: "pieces/doc.json".',
            },
            code: {
              type: 'string',
              description:
                'A piece with a slot for the code; its text setting "title" takes the title of the fence.',
            },
            callout: {
              type: 'string',
              description:
                'A piece with a slot for the words; its settings "type" (note, tip, important, warning, caution) and "title" are filled.',
            },
            tab: {
              type: 'string',
              description:
                'A piece that is a button with a text setting "label".',
            },
            text: {
              type: 'object',
              description: 'The text style of each part, by its id.',
              properties: Object.fromEntries(MD_TEXT.map(k => [k, str])),
              additionalProperties: false,
            },
          },
          additionalProperties: false,
        },
        customEffects: {
          type: 'array',
          maxItems: 32,
          uniqueItems: true,
          items: { type: 'string', pattern: descriptorPattern },
        },
        header: ref('node'),
        footer: ref('node'),
      },
      // what tells a site from the other four shapes, so a broken page is not read as a site
      not: {
        anyOf: [
          'root',
          'fields',
          'looks',
          'plugins',
          'out',
          'host',
          'images',
          'features',
          'limits',
          'favicon',
          'forms',
          'analytics',
          'head',
          'packages',
          'sourceFile',
          'settings',
          'budget',
          'size',
          'load',
        ].map(k => ({
          required: [k],
        })),
      },
    },
    culm: {
      type: 'object',
      properties: {
        $schema: str,
        plugins: { type: 'array', items: str },
        out: str,
        host: {
          enum: [
            'netlify',
            'cloudflare',
            'vercel',
            'firebase',
            'github-pages',
            'other',
          ],
        },
        images: {
          type: 'object',
          properties: {
            provider: { enum: ['gemini', 'openai', 'higgsfield', 'http'] },
            model: str,
            endpoint: str,
          },
        },
        features: {
          type: 'object',
          properties: {
            gpu: { type: 'boolean' },
            llms: { type: 'boolean' },
            feed: {
              type: 'object',
              description:
                'Writes feed.xml, one item for each row of a data source; the texts name fields of the row, as in "/articles/{slug}".',
              properties: {
                source: str,
                title: str,
                link: str,
                description: str,
                date: str,
              },
              required: ['source', 'title', 'link'],
              additionalProperties: false,
            },
          },
          additionalProperties: false,
        },
        // the ceilings a site may move: the CSS of a page, in bytes, or false for none; its nesting depth; its app scripts, in bytes
        limits: {
          type: 'object',
          properties: {
            css: { anyOf: [{ type: 'integer', minimum: 1 }, { const: false }] },
            depth: {
              type: 'integer',
              minimum: HOST_LIMITS.depth.from,
              maximum: HOST_LIMITS.depth.to,
            },
            appScripts: {
              type: 'integer',
              minimum: HOST_LIMITS.appScripts.from,
              maximum: HOST_LIMITS.appScripts.to,
            },
          },
          additionalProperties: false,
        },
        // the icon every page names: a file under assets/ (no backslash, control chars, or dot/empty segments)
        favicon: {
          type: 'string',
          pattern: '^assets/[^?#%\\\\\\x00-\\x1f\\x7f]+\\.(?:ico|svg|png)$',
          not: { pattern: '(?:^|/)\\.{1,2}(?:/|$)|//' },
        },
        // where each static form posts to, by its formId (the reader judges the address again)
        forms: {
          type: 'object',
          additionalProperties: {
            anyOf: [
              { type: 'string', pattern: '^(?:https?://|/(?!/))' },
              {
                type: 'object',
                properties: {
                  to: { type: 'string', pattern: '^(?:https?://|/(?!/))' },
                  passwords: { type: 'boolean' },
                },
                required: ['to'],
                additionalProperties: false,
              },
            ],
          },
        },
        // the trackers a person names: written by hand, never by an operation; `widenPolicy` is the opt-in `vendors` needs
        analytics: {
          type: 'object',
          properties: {
            plausible: {
              type: 'object',
              properties: {
                domain: { type: 'string' },
                api: { type: 'string' },
              },
              required: ['domain'],
              additionalProperties: false,
            },
            umami: {
              type: 'object',
              properties: {
                website: { type: 'string', pattern: UMAMI_WEBSITE.source },
                api: { type: 'string' },
                path: {
                  type: 'string',
                  maxLength: 64,
                  pattern: UMAMI_PATH.source,
                },
              },
              required: ['website'],
              additionalProperties: false,
            },
            vendors: {
              type: 'object',
              properties: Object.fromEntries(
                Object.entries(VENDOR_IDS).map(([k, v]) => [
                  k,
                  { type: 'string', pattern: v.pattern.source },
                ]),
              ),
              additionalProperties: false,
            },
            widenPolicy: { type: 'boolean' },
            consent: { enum: ['ask', 'none'] },
          },
          additionalProperties: false,
        },
        // verification tags for every page's head (name: 1–100 safe chars, never "viewport"; content: 1–500 single-line chars)
        head: {
          type: 'array',
          maxItems: 20,
          items: {
            type: 'object',
            properties: {
              meta: {
                type: 'object',
                properties: {
                  name: {
                    type: 'string',
                    minLength: 1,
                    maxLength: 100,
                    pattern: '^[A-Za-z0-9._:-]{1,100}$',
                    not: { pattern: '^[Vv][Ii][Ee][Ww][Pp][Oo][Rr][Tt]$' },
                  },
                  content: {
                    type: 'string',
                    minLength: 1,
                    maxLength: 500,
                    pattern: '^[^\\x00-\\x1f\\x7f]+$',
                  },
                },
                required: ['name', 'content'],
                additionalProperties: false,
              },
            },
            required: ['meta'],
            additionalProperties: false,
          },
        },
        // a person's word on agents; `tools` is the key of the same name in site.json, never here
        agents: {
          type: 'object',
          properties: { mayTurnToolsOn: { type: 'boolean' }, tools: false },
        },
        // what a person says of each package in culm.lock.json: written by hand, never by an operation
        packages: {
          type: 'object',
          additionalProperties: {
            type: 'object',
            properties: {
              trusted: { const: true },
              sources: {
                type: 'object',
                additionalProperties: {
                  type: 'string',
                  pattern: '^[a-z][a-zA-Z0-9]{0,31}$',
                },
              },
            },
            additionalProperties: false,
          },
        },
      },
      // what tells culm.json from the others, so a broken page is not read as one
      anyOf: [
        { required: ['plugins'] },
        { required: ['out'] },
        { required: ['host'] },
        { required: ['images'] },
        { required: ['features'] },
        { required: ['limits'] },
        { required: ['favicon'] },
        { required: ['forms'] },
        { required: ['analytics'] },
        { required: ['head'] },
        { required: ['packages'] },
        // site.json has `agents` too: here it tells culm.json only where no key of a site is
        {
          required: ['agents'],
          not: {
            anyOf: ['name', 'look', 'pages', 'header', 'footer'].map(k => ({
              required: [k],
            })),
          },
        },
      ],
    },
    page: {
      type: 'object',
      properties: {
        $schema: str,
        id: { type: 'string', pattern: ID },
        title: str,
        slug: str,
        on: { type: 'boolean' },
        inMenu: { type: 'boolean' },
        inFooter: { type: 'boolean' },
        icon: str,
        navLabel: label,
        group: label,
        search: { type: 'boolean' },
        cache,
        dnsPrefetch: { type: 'boolean' },
        description: {
          type: 'string',
          minLength: 1,
          maxLength: 300,
          description:
            'What the page is about, for search engines and share cards.',
        },
        image: {
          type: 'string',
          minLength: 1,
          maxLength: 2000,
          description:
            "The picture of the page's share card: a file in assets/ or an https address.",
        },
        jsonLd: {
          anyOf: [
            { type: 'object' },
            {
              type: 'array',
              minItems: 1,
              maxItems: 20,
              items: { type: 'object' },
            },
          ],
        },
        each: {
          type: 'string',
          description:
            'A data source: one page is built for each of its rows, and slug, title, description, image and jsonLd may name fields of the row, as in "/articles/{slug}".',
        },
        lang: {
          type: 'string',
          description:
            "The language the page is written in: a code of the site's languages.",
        },
        translationOf: {
          type: 'string',
          description: 'The id of the page this one is a translation of.',
        },
        titleOnly: {
          const: true,
          description:
            'The browser title is the page title alone, without the site name.',
        },
        notFound: {
          const: true,
          description:
            'The page for an address the site does not have, written to 404.html.',
        },
        root: ref('node'),
        // a page has neither, so a piece that is wrong in one does not pass as a page
        settings: false,
        variants: false,
      },
      required: ['root'],
    },
    piece: {
      type: 'object',
      properties: {
        $schema: str,
        id: { type: 'string', pattern: ID },
        name: str,
        settings: { type: 'array', items: pieceSetting },
        variants: {
          type: 'array',
          items: declaration({
            when: { type: 'object', additionalProperties: str },
            patch: { type: 'object', additionalProperties: { type: 'object' } },
          }),
        },
        root: ref('node'),
      },
      required: ['root'],
    },
    block: {
      type: 'object',
      properties: {
        $schema: str,
        id: { type: 'string', pattern: ID },
        version: { type: 'integer', minimum: 1 },
        name: str,
        category: str,
        guide: { type: 'string', maxLength: 500 },
        looks: {
          type: 'array',
          minItems: 1,
          items: {
            type: 'object',
            properties: { id: str, name: str, tree: ref('node') },
            required: ['id', 'tree'],
          },
        },
        settings: { type: 'array', items: { type: 'object' } },
      },
      required: ['id', 'version', 'name', 'category', 'looks', 'settings'],
    },
    data: {
      type: 'object',
      properties: {
        $schema: str,
        guide: str,
        fields: { type: 'object', additionalProperties: ref('fieldType') },
        rows: { type: 'array', items: { type: 'object' } },
      },
      required: ['fields'],
    },
    // islands/<name>.json: what folder/islands.ts reads (the loader judges the rest); its name is the file's, and so is its module unless it names the one of @culmjs/surface
    island: {
      type: 'object',
      properties: {
        $schema: str,
        module: {
          description:
            'A surface in the page, in place of a module in islands/<name>.js; it takes one source and no budget.',
          const: '@culmjs/surface/page',
        },
        budget: { type: 'integer', minimum: 1 },
        size: {
          type: 'object',
          properties: { w: num, h: num, maxH: num },
          required: ['h'],
        },
        load: { enum: ['now', 'idle', 'visible', 'interact'] },
        settings: { type: 'array', items: { type: 'object' } },
        sources: { type: 'array', items: str },
        persistent: bool,
        keep: bool,
        fetch: str,
        creates: {
          type: 'array',
          items: { enum: ['layer', 'form', 'table', 'quote'] },
        },
        guide: str,
        acts: { type: 'array', items: { type: 'object' } },
      },
      required: ['size', 'load'],
      anyOf: [{ required: ['budget'] }, { required: ['module'] }],
    },
    fieldType,
    link,
    run,
    geometry,
    stroke,
    markStroke,
    ref: refTo({ enum: ['item', 'site', 'value'] }),
    customEffect: shaderSchema(true),
    use: {
      description:
        'A piece placed here; every other key is a value for one of its settings.',
      type: 'object',
      properties: {
        use: { type: 'string', minLength: 1 },
        id: str,
        // a piece may declare a setting called name, of any type; the schema cannot see the piece
        name: {
          description:
            'The name of the node, or the piece setting called name.',
        },
        slot: NODE_KEYS.slot,
        placement: NODE_KEYS.placement,
        hide: NODE_KEYS.hide,
        showIf: NODE_KEYS.showIf,
        showIfAny: NODE_KEYS.showIfAny,
        locked: NODE_KEYS.locked,
        overrides: NODE_KEYS.overrides,
        bind: NODE_KEYS.bind,
        children: NODE_KEYS.children,
      },
      required: ['use'],
    },
    shortForm: blocks.length
      ? {
          type: 'object',
          properties: { block: { enum: blocks.map(b => b.id) } },
          required: ['block'],
          allOf: blocks.map(b => ({
            if: { properties: { block: { const: b.id } }, required: ['block'] },
            then: ref(`short.${b.id}`),
          })),
        }
      : { not: {} }, // no block is registered, so no short form is valid
    plainNode: {
      type: 'object',
      properties: {
        kind: { type: 'string', enum: [...kinds.keys()] },
        ...NODE_KEYS,
      },
      required: ['kind'],
      allOf: [...kinds.keys()].map(k => ({
        if: { properties: { kind: { const: k } }, required: ['kind'] },
        then: ref(`kind.${k}`),
      })),
    },
    // the loader reads "block" first, then "use", then "kind"
    node: {
      type: 'object',
      if: { required: ['block'] },
      then: ref('shortForm'),
      else: {
        if: { required: ['use'] },
        then: ref('use'),
        else: ref('plainNode'),
      },
    },
  }
  for (const [k, schema] of Object.entries(declSchemas()))
    defs[`style.${k}`] = schema
  // a weight in a file is typed by hand, so its step of 100 is held here too
  defs['style.weight'] = { ...(DECL_SCHEMAS.weight as Schema), multipleOf: 100 }
  // the colour of a mark alone: what a dark layer of a state and the disabled layer take of it
  defs['style.mark.color'] = {
    ...(DECL_SCHEMAS.mark as Schema),
    properties: {
      color: (DECL_SCHEMAS.mark as { properties: Schema }).properties.color,
    },
  }
  for (const [k, spec] of kinds) {
    defs[`kind.${k}`] = kindDef(k, spec)
    defs[`decl.${k}`] = declDef(spec)
    for (const band of ['md', 'sm'])
      // a band sizes as tablet and phone do, so its mark takes a size
      defs[`decl.${k}.${band}`] = listedDeclDef(
        spec,
        d => !BAND_REFUSED.includes(d),
        false,
      )
    // an entry stacks nothing, and lays out as a band does
    defs[`decl.${k}.atWidth`] = listedDeclDef(spec, d => d !== 'z', false)
    defs[`decl.${k}.darkHover`] = darkDeclDef(spec, false)
    if (spec.role === 'container')
      defs[`decl.${k}.focusWithin`] = darkDeclDef(spec, false)
    if (spec.states.includes('focus'))
      defs[`decl.${k}.darkFocus`] = darkDeclDef(spec, true)
    if (spec.states.includes('disabled'))
      defs[`decl.${k}.disabled`] = listedDeclDef(spec, k =>
        DISABLED_STYLES.includes(k),
      )
  }
  for (const b of blocks) defs[`short.${b.id}`] = shortDef(b)
  return {
    $schema: 'https://json-schema.org/draft/2020-12/schema',
    title: 'Culm authoring format',
    anyOf: [
      'site',
      'culm',
      'page',
      'piece',
      'block',
      'data',
      'customEffect',
      'island',
    ].map(ref),
    $defs: defs,
  }
}
