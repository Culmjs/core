/**
 * Every setting that only a site has, and the settings of forms and lists a surface has too, each put where a surface may meet it: added by a
 * patch, on a line of a stream, in the first document, in a piece and in a use of a piece. The client leaves out code only a site
 * runs, so `scripts/__tests__/build-client.spec.ts` holds its answers to those of the source.
 */
import {
  API_VERSION,
  type createRegistry,
  ICONS,
  type Node,
  type Plugin,
  type SurfaceOp,
} from '@culmjs/core'
import { LOOK } from '../../core/__tests__/kit.ts'
import { defaultSiteStyles } from '../../core/src/style/siteStyles.ts'
import {
  n,
  SURFACE_PLUGIN as SURFACE,
  surfaceDoc,
} from '../../core/__tests__/surfaceKit.ts'
import { type createSurface } from '../src/index.ts'
import { NOTES_PLUGIN, P, TRIP } from './kit.ts'

/** `says` is a refusal's rule, `taken` that a surface takes it; neither where that hangs on the way it comes. */
type Probe = { node: Node; says?: string; taken?: true }

const btn = (more: object = {}, props: object = {}, id = 'x') =>
  n(id, 'button', { props: { label: 'Go', ...props }, ...more })
const box = (more: object = {}, props: object = {}) =>
  n('x', 'box', { props, children: [words('in')], ...more })
const words = (id: string, runs: object[] = [{ text: 'Reed' }]) =>
  n(id, 'text', { props: { runs } })
const field = (props: object = {}, more: object = {}, id = 'x') =>
  n(id, 'field', {
    props: { name: 'name', label: 'Who', key: 'who', ...props },
    ...more,
  })
const inForm = (...children: Node[]) => n('form', 'form', { children })
const on = (what: object, event = 'click') => ({
  on: [{ on: event, do: what }],
})
const list = (more: object = {}, props: object = {}, row: object = {}) =>
  n('l', 'list', {
    props,
    repeat: { source: 'tasks' },
    children: [
      n('row', 'box', {
        children: [
          words('title', [
            { text: '', bind: { from: 'item', field: 'title' } },
          ]),
        ],
        ...row,
      }),
    ],
    ...more,
  })
const beside = (...children: Node[]) => n('both', 'column', { children })
const options = ['a', 'b'].map(value => ({ value, label: value }))
const state = (more: object = {}) => [
  { name: 'pick', values: ['a', 'b'], initial: 'a', ...more },
]
const when = (is: object, decl: object = { opacity: 0.5 }) => ({
  style: { when: [{ ...is, decl }] },
})
const SAY = { name: 'say', description: 'Say.' }
const live = { source: 'feed', load: 'view' }
const math = '<math><mi>x</mi></math>'

const PX = (n: number) => ({ n, unit: 'px' })
const FADE = { what: 'opacity', ms: 200, ease: 'smooth' }
const OPENING = { ...FADE, what: 'all', opening: true }
const SHADE = { x: 0, y: 2, blur: 6, color: 'ink' }
/** Styles a surface takes, by the kind they are put on: each a layer, or some that go together. */
const STYLES: Record<string, Record<string, object>> = {
  box: {
    size: {
      base: {
        width: PX(200),
        minWidth: PX(100),
        maxWidth: PX(300),
        height: PX(90),
        minHeight: PX(20),
        maxHeight: PX(200),
      },
    },
    aspect: { base: { aspect: 1.5 } },
    room: { base: { padding: [1, 2, 3, 4], margin: { step: 'm' } } },
    border: {
      base: {
        border: { width: 2, style: 'dashed', color: 'ink', sides: ['top'] },
      },
    },
    paint: {
      base: {
        bg: 'brand',
        color: 'bg',
        bgClip: 'padding',
        radius: [1, 2, 3, 4],
      },
    },
    shadow: { base: { shadow: 'soft' } },
    shadows: { base: { shadow: [{ ...SHADE, spread: 1 }] } },
    gradient: {
      base: {
        gradient: {
          angle: 45,
          shape: 'radial',
          at: 'top',
          stops: [
            { color: 'brand', at: 0 },
            { color: 'ink', at: 100, alpha: 0.5 },
          ],
        },
      },
    },
    look: { base: { surface: 'card' } },
    filters: {
      base: {
        blur: 2,
        opacity: 0.5,
        filter: { grayscale: 0.5 },
        backdropBlur: 4,
        blend: 'multiply',
      },
    },
    cut: { base: { cut: { shape: 'notch', size: 8 } } },
    clip: { base: { clip: 'pill' } },
    mask: { base: { mask: { edge: 'radial', strength: 40 } } },
    fade: { base: { fade: 'end' } },
    grain: { base: { grain: 0.4 } },
    pulse: { base: { pulse: { kind: 'ping', ms: 900 } } },
    animate: { base: { animate: 'spin' } },
    place: {
      base: { position: 'absolute', inset: { left: PX(4), top: PX(2) }, z: 2 },
    },
    turned: {
      base: {
        move: { x: PX(4), y: PX(2) },
        rotate: 5,
        scale: 1.1,
        skew: { x: 2, y: 0 },
        origin: 'top-left',
      },
    },
    flip: { base: { flip: { x: true } } },
    scrolls: {
      base: {
        overflow: 'scroll-x',
        snap: true,
        scrollbar: 'thin',
        scrollPadding: 8,
        overscroll: 'contain',
      },
    },
    'edges fade': { base: { overflow: 'scroll-x', edgeFade: true } },
    'pinned below': { base: { sticky: 'top' } },
    columns: {
      base: {
        textColumns: { count: 2, gap: 8, rule: { width: 1, color: 'ink' } },
      },
    },
    links: {
      base: {
        links: { color: 'brand', underline: false, hover: { underline: true } },
      },
    },
    transition: { base: { transition: FADE }, hover: { opacity: 0.5 } },
    'in the dark': {
      dark: { bg: 'ink' },
      hover: { bg: 'brand' },
      darkHover: { bg: 'bg' },
      focusWithin: { bg: 'brand' },
    },
  },
  column: {
    flow: {
      base: {
        gap: 8,
        direction: 'row',
        wrap: true,
        justify: 'between',
        align: 'center',
      },
    },
    'at a width': {
      base: { queryWidth: true },
      tablet: { gap: 2 },
      md: { gap: 3 },
      sm: { gap: 4 },
      phone: { hidden: true },
    },
    'of what is in it': { has: [{ child: 'text', decl: { gap: 6 } }] },
  },
  text: {
    letters: {
      base: {
        font: 'sys:serif',
        size: 20,
        weight: 700,
        lineHeight: 1.2,
        letterSpacing: 0.1,
        italic: true,
        upper: true,
        textAlign: 'center',
      },
    },
    lines: {
      base: {
        underline: true,
        strike: true,
        underlineColor: 'brand',
        underlineOffset: 2,
      },
    },
    figures: { base: { figures: 'tabular', smallCaps: true, nowrap: true } },
    'a fluid size': { base: { fluidSize: { min: 16, max: 40, vw: 4 } } },
    'the width': { base: { fitWidth: true } },
    shade: { base: { textShadow: SHADE } },
    stroke: { base: { textStroke: { width: 1, color: 'ink' } } },
    fill: { base: { textFill: { from: 'brand', to: 'ink', angle: 90 } } },
    shimmer: { base: { animate: 'shimmer' } },
    clamp: { base: { clampLines: 2, balance: true } },
    'a drop cap': {
      base: {
        dropCap: { lines: 3, color: 'brand' },
        indent: 1,
        hyphens: 'auto',
      },
    },
    label: { base: { label: true } },
  },
  button: {
    states: {
      hover: { bg: 'ink' },
      pressed: { opacity: 0.8 },
      focus: { outline: { color: 'brand', width: 2, offset: 2 } },
      darkFocus: { outline: { color: 'ink' } },
      disabled: { opacity: 0.4 },
    },
    pointer: { base: { cursor: 'help' } },
    'grows on hover': {
      base: { transition: { ...FADE, what: 'transform' } },
      hover: { scale: 1.1 },
    },
  },
  field: {
    control: {
      base: {
        input: { bg: 'bg', color: 'ink', border: 'brand', radius: 4, size: 18 },
        placeholder: 'ink',
        colorScheme: 'dark',
        fieldSizing: 'content',
      },
      invalid: { color: 'brand' },
      focus: { outline: { color: 'brand' } },
    },
  },
}
/** `style` on a node of that kind, with `props`. */
const styled = (kind: string, style: object, props: object = {}): Node =>
  ({
    box: () => box({ style }, props),
    column: () => n('x', 'column', { style, children: [words('in')] }),
    text: () => ({ ...words('x'), style }),
    button: () => btn({ style }, props),
    field: () => inForm(field(props, { style })),
  })[kind]!() as Node

const NODES: Record<string, Probe> = {
  // what a surface takes and draws otherwise than a page does
  'a button that sends a value': {
    node: btn({ action: { ...SAY, value: 'yes' } }),
    taken: true,
  },
  'two buttons that set a state': {
    node: n('x', 'row', {
      state: state(),
      children: ['a', 'b'].map(to =>
        btn(on({ set: 'pick', to }), {}, `to${to}`),
      ),
    }),
    taken: true,
  },
  'a click that scrolls to a field': {
    node: beside(btn(on({ scrollTo: 'who' })), inForm(field({}, {}, 'who'))),
    taken: true,
  },
  'a message that starts with a new line': {
    node: inForm(field({ name: 'message', value: '\nReed' })),
    taken: true,
  },
  'a picture that writes an email': {
    node: n('x', 'image', {
      props: { assetId: 'pic', alt: 'a', link: { email: 'a@e.org' } },
    }),
    taken: true,
  },
  'an icon that writes an email': {
    node: n('x', 'icon', {
      props: { name: 'star', label: 'Write', link: { email: 'a@e.org' } },
    }),
    taken: true,
  },
  'a button that goes to the top': {
    node: btn({}, { link: { url: '#top' } }),
    taken: true,
  },
  'a code text in a language': {
    node: n('x', 'text', {
      props: { level: 'code', language: 'js', runs: [{ text: 'let a' }] },
    }),
    taken: true,
  },
  'a select a browser may fill': {
    node: inForm(
      field({
        input: 'select',
        autocomplete: 'country',
        options,
      }),
    ),
    taken: true,
  },
  'a message a browser may fill': {
    node: inForm(field({ name: 'message', autocomplete: 'street-address' })),
    taken: true,
  },
  'a details that slides open': {
    node: n('x', 'details', {
      props: { summary: 'More' },
      style: { base: { transition: OPENING } },
      children: [words('in')],
    }),
    taken: true,
  },
  'a box that a state shows': {
    node: n('holder', 'column', {
      state: [{ name: 'lit', values: 'on-off', initial: 'off' }],
      children: [
        btn(on({ toggle: 'lit' }), {}, 'y'),
        box({
          style: {
            base: {
              hidden: true,
              opacity: 0,
              transition: { ...FADE, opening: true },
            },
            when: [
              { state: 'lit', is: 'on', decl: { hidden: false, opacity: 1 } },
            ],
          },
        }),
      ],
    }),
    taken: true,
  },
  ...Object.fromEntries(
    ['button', 'field'].map(kind => [
      `a ${kind} that is off, with a hover`,
      {
        node: styled(
          kind,
          { hover: { opacity: 0.5 }, disabled: { opacity: 0.2 } },
          { disabled: true },
        ),
        taken: true as const,
      },
    ]),
  ),
  ...Object.fromEntries(
    Object.entries(STYLES).flatMap(([kind, styles]) =>
      Object.entries(styles).map(([what, style]) => [
        `style of a ${kind}: ${what}`,
        { node: styled(kind, style), taken: true as const },
      ]),
    ),
  ),
  // live data
  'live, bare': { node: box({ live: 'x' }), says: 'surface.backend' },
  live: { node: box({ live }), says: 'surface.backend' },
  'live with all of it': {
    node: n('x', 'form', {
      live: {
        source: 'feed',
        load: 'submit',
        rows: 'items',
        send: { a: { value: 'v' }, b: { field: 'who' }, c: { text: 'x' } },
        then: [{ store: 'v', field: 'f' }, { goTo: 'home' }, { close: true }],
        else: [
          { status: 401, clear: 'v' },
          { show: 'pick', is: 'b' },
        ],
      },
      children: [field({}, {}, 'who'), btn({}, {}, 'send')],
    }),
    says: 'surface.backend',
  },
  'live with nothing right': {
    node: box({
      live: { load: { every: 1 }, send: [], then: {}, else: [1], more: 1 },
    }),
    says: 'surface.backend',
  },
  'a live list': {
    node: list({ live, repeat: { source: 'tasks', sort: { field: 'id' } } }),
    says: 'surface.backend',
  },
  // triggers on values, live data and lists
  ...Object.fromEntries(
    Object.entries({
      'value to': { value: 'v', to: 'a' },
      'value by': { value: 'v', by: 1 },
      'value from': { value: 'v', from: 'who' },
      'value from a row': { value: 'v', to: { from: 'item', field: 'title' } },
      clear: { clear: 'v' },
      load: { load: 'x' },
      copy: { copy: 'address' },
      scheme: { scheme: 'dark' },
      filter: { filter: 'l' },
      'filter by a field': { filter: 'l', field: 'title', is: 'a' },
      sort: { sort: 'l', field: 'title' },
      more: { more: 'l' },
      turn: { turn: 'l', by: 1 },
      progress: { progress: 'page' },
      'nothing known': { constructor: 1 },
    }).flatMap(([what, d]) => [
      [
        `on click: ${what}`,
        {
          node: beside(btn(on(d)), list()),
          ...(what !== 'nothing known' && { says: 'surface.trigger' }),
        },
      ],
      [
        `on change: ${what}`,
        {
          node: beside(inForm(field({}, on(d, 'change'))), list()),
          ...(what !== 'nothing known' && { says: 'surface.trigger' }),
        },
      ],
    ]),
  ),
  // what a click may do, by another event: a surface has clicks alone
  ...Object.fromEntries(
    Object.entries({
      set: { set: 'pick', to: 'b' },
      toggle: { toggle: 'lit' },
      step: { step: 'pick', by: 1, over: ['a', 'b'] },
      goTo: { goTo: { url: 'https://e.org' } },
      scrollTo: { scrollTo: 'l' },
      play: { play: 'l' },
      pause: { pause: 'l' },
    }).flatMap(([what, d]) =>
      ['click', 'hover', 'change', 'submit', 'enter-view', 'leave-view'].map(
        event => {
          const does = on(d, event)
          const node =
            event === 'change'
              ? inForm(field({}, does))
              : event === 'submit'
                ? n('x', 'form', { children: [field({}, {}, 'who')], ...does })
                : event === 'click'
                  ? btn(does)
                  : box(does)
          return [
            `${what} on ${event}`,
            {
              node: n('holder', 'column', {
                state: [
                  ...state(),
                  { name: 'lit', values: ['off', 'on'], initial: 'off' },
                ],
                children: [node, list()],
              }),
              ...(event !== 'click' && { says: 'surface.trigger' }),
            },
          ]
        },
      ),
    ),
  ),
  'on click: value from a row, in a row': {
    node: list(
      {},
      {},
      {
        children: [
          btn(on({ value: 'v', to: { from: 'item', field: 'title' } })),
        ],
      },
    ),
    says: 'surface.trigger',
  },
  'a scroll': {
    node: box(on({ progress: 'page' }, 'scroll')),
    says: 'surface.trigger',
  },
  // layers
  'opens a layer': {
    node: beside(
      btn({}, { opens: 'pop', command: 'toggle-popover' }),
      n('pop', 'box', { props: { layer: 'popover-auto' } }),
    ),
    says: 'surface.overlay',
  },
  'opens and closes by a trigger': {
    node: beside(
      btn(on({ open: 'pop' })),
      n('pop', 'box', {
        props: { layer: 'dialog', closedBy: 'any' },
        children: [
          n('shut', 'button', {
            props: { label: 'Close' },
            ...on({ close: 'pop' }),
          }),
        ],
      }),
    ),
    says: 'surface.overlay',
  },
  'a layer open on load': {
    node: box({}, { layer: 'popover-manual', open: true }),
    says: 'surface.overlay',
  },
  'an anchored style': {
    node: box({ style: { base: { anchor: { side: 'bottom' } } } }),
    says: 'surface.overlay',
  },
  // styles of a whole page: the pointer, scrolling, the header and the footer
  ...Object.fromEntries(
    Object.entries({
      reveal: [true, 'INVALID_NODE'],
      side: [240, 'INVALID_NODE'],
      appearAfter: [20, 'surface.trigger'],
      spotlight: [
        { color: 'brand', size: 200, strength: 0.5 },
        'surface.cursor',
      ],
      follow: [{ lag: 0.5 }, 'surface.cursor'],
      pin: ['bottom', 'surface.overlay'],
      position: ['fixed', 'surface.overlay'],
      unitHover: [{ yPx: -8 }, 'surface.motion'],
      pulse: [{ kind: 'ping', ms: 1000 }],
      animate: ['spin'],
    } as Record<string, [unknown, string?]>).map(([k, [v, says]]) => [
      `the style ${k}`,
      { node: box({ style: { base: { [k]: v } } }), says },
    ]),
  ),
  // what a text may say, some of it for a page alone
  ...Object.fromEntries(
    Object.entries({
      print: { print: { hidden: true } },
      'print, shown': { base: { hidden: true }, print: { hidden: false } },
      'print, dressed': {
        base: { bg: 'brand', rotate: 4 },
        hover: { bg: 'line' },
        md: { scale: 1.1 },
        print: { bg: 'bg', color: 'ink', scale: 1, letterSpacing: 0.1 },
      },
      'print, with what it has no use for': { print: { cursor: 'pointer' } },
      dropCap: { base: { dropCap: { lines: 3, color: 'brand' } } },
      'dropCap on hover': { hover: { dropCap: { lines: 3 } } },
      'dropCap in a fitted line': {
        base: { dropCap: { lines: 3 }, fitWidth: true },
      },
      hangQuotes: { base: { hangQuotes: true } },
      'hangQuotes in the middle': {
        base: { hangQuotes: true, textAlign: 'center' },
      },
      fitWidth: { base: { fitWidth: true } },
      'fitWidth, spaced': {
        base: { fitWidth: true, letterSpacing: 0.1 },
        phone: { letterSpacing: 0 },
      },
      'fitWidth, sized': { base: { fitWidth: true }, phone: { size: 20 } },
      textColumns: {
        base: {
          textColumns: { count: 2, gap: 8, rule: { width: 1, color: 'line' } },
        },
      },
      'whole and across': { base: { keepWhole: true, spanColumns: true } },
      indent: { base: { indent: 1.5, hyphens: 'auto', figures: 'tabular' } },
      links: {
        base: { links: { color: 'inherit', hover: { underline: true } } },
      },
      'a large size': { base: { size: 600 } },
      'too large a size': { base: { size: 601 } },
      scroll: { base: { overflow: 'scroll', snap: true, clampLines: 2 } },
    }).map(([what, style]) => [
      `a text with ${what}`,
      {
        node: n('x', 'text', {
          props: {
            level: 'h1',
            runs: [
              { text: '“REED grows' },
              { text: ' here', link: { url: 'https://e.org' } },
            ],
          },
          style,
        } as never),
      },
    ]),
  ),
  'a fitted button': {
    node: btn({ style: { base: { fitWidth: true } } }),
  },
  ...Object.fromEntries(
    ['text', 'button', 'box', 'menu'].map(kind => [
      `the open page marked on a ${kind}`,
      {
        node: n('x', kind as Node['kind'], {
          props: {
            current: 'auto',
            ...(kind === 'text' && {
              runs: [{ text: 'a', link: { url: '#l' } }],
            }),
            ...(kind === 'button' && {
              label: 'Go',
              link: { url: 'https://e.org' },
            }),
          },
        }),
        ...(kind !== 'menu' && { says: 'surface.current' }),
      },
    ]),
  ),
  ...Object.fromEntries(
    Object.entries({
      autoplay: { autoplay: true, muted: true },
      'autoplay, with sound': { autoplay: true, controls: false },
      playing: { autoplay: true, muted: true, playing: 'pick' },
      'playing alone': { playing: 'pick' },
    }).map(([what, props]) => [
      `a film with ${what}`,
      {
        node: n('holder', 'box', {
          state: state(),
          children: [n('x', 'video', { props: { assetId: 'pic', ...props } })],
        }),
        says: 'surface.trigger',
      },
    ]),
  ),
  ...Object.fromEntries(
    Object.entries({
      'a list of motions': [
        { on: 'load', steps: [{ target: 'self', from: { opacity: 0 } }] },
        { on: 'hover', steps: [{ target: 'self', from: { yPx: 4 } }] },
      ],
      'split words': {
        on: 'load',
        steps: [{ target: 'words', from: { color: 'brand' }, mask: true }],
      },
      'a line to follow': {
        on: 'scroll',
        pinPx: 200,
        steps: [{ target: 'self', path: 'l', from: { along: 0 } }],
      },
    }).map(([what, motion]) => [
      `a text with ${what}`,
      {
        node: n('x', 'text', {
          props: { runs: [{ text: 'Reed' }] },
          motion,
        } as never),
        says: 'surface.motion',
      },
    ]),
  ),
  ...Object.fromEntries(
    ['phone', 'sm', 'md', 'tablet', 'never', 'x'].flatMap(foldOn => [
      [
        `a menu that folds on ${foldOn}`,
        {
          node: n('x', 'menu', {
            props: {
              foldOn,
              toggle: 'icon',
            },
          }),
        },
      ],
      [
        `a details that folds on ${foldOn}`,
        {
          node: n('x', 'details', {
            props: { summary: 'More', foldOn, marker: 'plus' },
            children: [words('in')],
          }),
        },
      ],
    ]),
  ),
  'a link that opens a layer on hover': {
    node: beside(
      btn(
        {},
        { link: { url: 'https://e.org' }, opens: 'pop', openOn: 'hover' },
      ),
      n('pop', 'box', {
        props: { layer: 'popover-auto' },
        children: [words('in')],
      }),
    ),
  },
  'a side with its fold': {
    node: box({ style: { base: { side: { width: 200, foldOn: 'md' } } } }),
  },
  // tools, findings and motion
  tool: {
    node: btn({ tool: { name: 'go', description: 'Go.' } }),
    says: 'surface.tool',
  },
  // the checks of its own questions are a site's: here the tool itself is what is wrong
  ...Object.fromEntries(
    Object.entries({
      text: 'x',
      none: [],
      null: null,
      'odd entries': [
        null,
        3,
        { key: 7 },
        { key: 'a', label: 'A', input: 'x' },
      ],
    }).map(([what, fields]) => [
      `tool with fields, ${what}`,
      {
        node: btn({
          tool: { name: 'go', description: 'Go.', fields } as never,
        }),
        says: 'surface.tool',
      },
    ]),
  ),
  acts: {
    node: box({
      acts: [{ name: 'go', description: 'Go.', set: 'pick', to: 'a' }],
    }),
    says: 'surface.tool',
  },
  accept: {
    node: box({ accept: { overlap: 'On purpose.' } }),
    says: 'surface.accept',
  },
  'accept, bare': { node: box({ accept: 'x' }), says: 'surface.accept' },
  motion: {
    node: box({
      motion: {
        trigger: 'enter-view',
        steps: [
          {
            target: 'self',
            from: { opacity: 0 },
            to: { opacity: 1 },
            durationMs: 400,
            ease: 'ease-out',
          },
        ],
      },
    }),
    says: 'surface.motion',
  },
  // kinds and props of a page
  embed: {
    node: n('x', 'embed', {
      props: { provider: 'youtube', id: 'dQw4w9WgXcQ' },
    }),
    says: 'surface.embed',
  },
  math: { node: words('x', [{ math }]), says: 'surface.math' },
  'math that is no math': {
    node: words('x', [{ math: '<script>' }]),
    says: 'surface.math',
  },
  'a count of a list': {
    node: beside(
      words('x', [
        { text: '', bind: { from: 'list', list: 'l', field: 'shown' } },
      ]),
      list(),
    ),
    says: 'surface.backend',
  },
  'a searched list': {
    node: beside(
      field({ input: 'search' }),
      list({}, { search: { field: 'x' } }),
    ),
    says: 'surface.trigger',
  },
  ...Object.fromEntries(
    ['pages', 'languages', 'breadcrumb', 'groups', 'next', 'page', 'nope'].map(
      which => [
        `a menu of ${which}`,
        { node: n('x', 'menu', { props: { which } }) },
      ],
    ),
  ),
  ...Object.fromEntries(
    Object.entries({
      tag: 'a b',
      chunk: 3,
      showFirst: true,
      announce: true,
      alert: true,
      keys: 'arrows',
      labelledBy: 'in',
      sorted: 'asc',
      tip: 'Words',
    }).map(([k, v]) => [`the prop ${k}`, { node: box({}, { [k]: v }) }]),
  ),
  'a sorted header cell': {
    node: n('x', 'table', {
      props: { header: true },
      children: [
        n('r', 'table-row', {
          children: [
            n('c', 'table-cell', {
              props: { sorted: { value: 'v', asc: 'a', desc: 'd' } },
              children: [words('w')],
            }),
          ],
        }),
      ],
    }),
  },
  'a button that says done and busy': {
    node: btn({}, { done: 'Done', busy: 'Wait' }),
    says: 'surface.trigger',
  },
  'filled by the page script': {
    node: box({ each: 'tasks' }),
    says: 'surface.backend',
  },
  // forms: consent, dates, values, fields bound to a value or a row
  'a required box that starts ticked': {
    node: inForm(field({ input: 'checkbox', required: true, checked: true })),
    says: 'surface.consent',
  },
  'a required box bound to a value': {
    node: inForm(
      field(
        { input: 'checkbox', required: true },
        {
          bind: { checked: { from: 'value', field: 'v' } },
        },
      ),
    ),
    says: 'surface.consent',
  },
  'a box that starts ticked': {
    node: inForm(field({ input: 'checkbox', checked: true })),
  },
  'two fields of one key': {
    node: n('form', 'form', {
      children: [field({}, {}, 'one'), field({ name: 'email' }, {}, 'two')],
    }),
    says: 'INVALID_NODE',
  },
  'a key that is no name': {
    node: inForm(field({ key: 'Not a name' })),
    says: 'INVALID_NODE',
  },
  'a text field bound to a value': {
    node: inForm(field({}, { bind: { value: { from: 'value', field: 'v' } } })),
    says: 'UNKNOWN_SOURCE',
  },
  'a field bound to a row': {
    node: list(
      {},
      {},
      {
        children: [
          field(
            {},
            { action: SAY, bind: { value: { from: 'item', field: 'title' } } },
          ),
        ],
      },
    ),
  },
  'a tick bound to a row': {
    node: list(
      { repeat: { source: 'jobs' } },
      {},
      {
        children: [
          field(
            { input: 'checkbox' },
            {
              action: SAY,
              bind: { checked: { from: 'item', field: 'done' } },
            },
          ),
        ],
      },
    ),
  },
  'choices with groups': {
    node: inForm(
      field({
        input: 'select',
        value: 'b',
        options: options.map(o => ({ ...o, group: 'All' })),
      }),
    ),
  },
  'a choice that is none': {
    node: inForm(field({ input: 'radio', value: 'z', options })),
  },
  'a date of today': {
    node: inForm(field({ input: 'date', min: 'today', days: ['mon'] })),
    says: 'surface.trigger',
  },
  'a date with a calendar': {
    node: inForm(field({ input: 'date', calendar: 'persian' })),
    says: 'surface.trigger',
  },
  password: {
    node: inForm(field({ input: 'password' })),
    says: 'surface.password',
  },
  'a post name': { node: inForm(field({ post: 'who' })), says: 'surface.post' },
  'words of a field': {
    node: inForm(field({ autocomplete: 'tel', input: 'tel', required: true })),
  },
  // states that follow a field, or last
  'a state that follows a field': {
    node: n('holder', 'box', {
      state: state({ follows: 'who' }),
      children: [
        inForm(field({ input: 'select', options }, {}, 'who')),
        n('p', 'box', when({ state: 'pick', is: 'b' }, { hidden: true })),
      ],
    }),
    says: 'surface.trigger',
  },
  'a state that lasts': {
    node: box({ state: state({ lasts: 4000 }) }),
    says: 'surface.trigger',
  },
  'a step that needs the fields right': {
    node: n('holder', 'box', {
      state: state(),
      children: [
        inForm(
          field({}, {}, 'who'),
          btn(on({ step: 'pick', by: 1, over: ['a', 'b'], valid: true })),
        ),
      ],
    }),
  },
  'a state set by a button, with props in when': {
    node: n('holder', 'box', {
      state: state(),
      children: [
        n('x', 'button', {
          props: { label: 'Go' },
          ...on({ set: 'pick', to: 'b' }),
          style: {
            when: [{ state: 'pick', is: 'b', props: { disabled: true } }],
          },
        }),
      ],
    }),
    says: 'surface.trigger',
  },
  ...Object.fromEntries(
    ['disabled', 'current', 'label', 'nope'].map(k => [
      `when a field of the row holds: ${k}`,
      {
        node: list(
          {},
          {},
          {
            children: [
              btn({
                style: {
                  when: [
                    { state: 'item.title', is: 'a', props: { [k]: true } },
                  ],
                },
              }),
            ],
          },
        ),
      },
    ]),
  ),
  'when a field of the row holds': {
    node: list({}, {}, when({ state: 'item.title', is: 'Reed' })),
  },
  'when a field the row lacks holds': {
    node: list({}, {}, when({ state: 'item.nope', is: 'a' })),
    says: 'INVALID_NODE',
  },
  'when a site value holds': {
    node: box(when({ state: 'site.v', is: 'a' })),
    says: 'INVALID_NODE',
  },
  'a button switched by a row': {
    node: list(
      { repeat: { source: 'jobs' } },
      {},
      {
        children: [
          btn({
            action: SAY,
            bind: { disabled: { from: 'item', field: 'done' } },
          }),
        ],
      },
    ),
  },
  'words of a row in every binding': {
    node: list(
      {},
      {},
      {
        children: [
          n('x', 'image', {
            props: { assetId: 'pic', alt: 'a' },
            bind: {
              alt: { from: 'item', field: 'title' },
            },
          }),
          btn(
            {
              action: SAY,
              bind: {
                label: { from: 'item', field: 'title' },
                tip: { from: 'item', field: 'title' },
              },
            },
            {},
            'y',
          ),
        ],
      },
    ),
  },
  // lists
  ...Object.fromEntries(
    Object.entries({
      sorted: { sort: { field: 'title', dir: 'desc' } },
      filtered: { filter: { field: 'title', is: 'Reed' } },
      grouped: { group: { field: 'title' } },
      'cut short': { max: 1, skip: 1 },
      'of no source': { source: 'nope' },
      'without a key': { source: 'loose' },
    }).map(([what, more]) => [
      `a list ${what}`,
      { node: list({ repeat: { source: 'tasks', ...more } }) },
    ]),
  ),
  'a list in groups': {
    node: n('l', 'list', {
      repeat: { source: 'jobs', group: { field: 'title' } },
      children: [
        n('row', 'box', {
          children: [
            words('title', [
              { text: '', bind: { from: 'item', field: 'label' } },
            ]),
          ],
        }),
      ],
    }),
  },
  'when a field that is true or a number holds': {
    node: list(
      { repeat: { source: 'jobs', sort: { field: 'cost', dir: 'asc' } } },
      {},
      {
        style: {
          when: [
            { state: 'item.done', is: true, decl: { opacity: 0.5 } },
            { state: 'item.cost', is: 3, decl: { hidden: true } },
          ],
        },
      },
    ),
  },
  'a row with an action': {
    node: list(
      {},
      {},
      {
        children: [
          btn({ action: { name: 'move', description: 'Move.', moves: 'row' } }),
          btn({ action: { name: 'open', description: 'Open.' } }, {}, 'y'),
        ],
      },
    ),
  },
  'a chart with every way to be wrong': {
    node: n('x', 'shape', {
      props: {
        geometry: {
          type: 'chart',
          chart: 'donut',
          series: [{ values: [1, 2] }],
          format: { currency: 'EUR' },
          min: 5,
          max: 1,
        },
      },
    }),
  },
  'a chart with a format': {
    node: n('x', 'shape', {
      props: {
        geometry: {
          type: 'chart',
          chart: 'bar',
          series: [{ values: [1200, 3400] }],
          labels: ['a', 'b'],
          format: { currency: 'EUR' },
        },
      },
    }),
  },
  // an island of the page, and one of a plug-in with settings
  'an island the profile lists': {
    node: n('x', 'island', {
      props: { island: 'map', settings: { places: 'louvre', zoom: 13 } },
      children: [words('mf')],
    }),
  },
  'an island with wrong settings': {
    node: n('x', 'island', {
      props: { island: 'map', settings: { zoom: 99, nope: 1 }, run: 'view' },
      children: [words('mf')],
    }),
  },
  'an island nobody has': {
    node: n('x', 'island', { props: { island: 'nope' } }),
    says: 'surface.island',
  },
}
/** Rows with a field of each type. */
const JOBS: Plugin = {
  name: 'jobs',
  version: 1,
  api: [API_VERSION],
  runs: ['build'],
  trust: 'declarative',
  sources: [
    {
      name: 'jobs',
      fields: { id: 'text', title: 'text', done: 'boolean', cost: 'number' },
      sample: [],
      key: 'id',
    },
  ],
}
const WAYS = ['patch', 'stream', 'document', 'piece', 'use'] as const
type Way = (typeof WAYS)[number]
export const PROBES = Object.entries(NODES).flatMap(([name, probe]) =>
  WAYS.map(way => ({ ...probe, way, name: `${name}, by ${way}` })),
)

const KINDS = [...P.kinds, 'icon', 'menu', 'free']
const data = {
  rows: {
    tasks: [
      { id: '1', title: 'Reed' },
      { id: '2', title: 'Ash' },
    ],
    jobs: [
      { id: '1', title: 'Reed', done: true, cost: 1200 },
      { id: '2', title: 'Ash', done: false, cost: 3 },
    ],
  },
}
const add = (node: object) =>
  ({
    op: 'add',
    tree: { page: 'home' },
    parent: 'homeroot',
    index: 0,
    node,
  }) as SurfaceOp
/** The part the probe is about: `x`, or the whole of it. */
const partOf = (w: Node): Node =>
  [w, ...(w.children ?? []).map(partOf)].find(k => k.id === 'x') ?? w
/** The same node without what the probe sets. */
const plain = (w: Node): Node => {
  const { kind, id, props, children } = w
  const keep = {
    button: ['label'],
    field: ['name', 'label', 'key', 'input', 'options'],
    text: ['runs'],
    details: ['summary'],
  }[kind as string]
  return n(id, kind, {
    ...(keep && {
      props:
        kind === 'text'
          ? { runs: [{ text: 'x' }] }
          : Object.fromEntries(
              Object.entries(props ?? {}).filter(([k]) => keep.includes(k)),
            ),
    }),
    ...(kind === 'shape' && { props: { geometry: { type: 'rect' } } }),
    ...(w.repeat && { repeat: { source: 'tasks' } }),
    ...(children && { children: children.map(plain) }),
  })
}

export type Makes = {
  createSurface: typeof createSurface
  createRegistry: typeof createRegistry
}
/** What a surface answers to one probe: every message, and what it draws. */
export function ask(m: Makes, { node, way }: { node: Node; way: Way }) {
  const registry = m.createRegistry()
  registry.use(SURFACE)
  registry.use(NOTES_PLUGIN)
  registry.use(TRIP)
  registry.use(JOBS)
  const piece = way === 'piece' || way === 'use'
  const part = partOf(node)
  const { id } = part
  const over = Object.fromEntries(
    Object.entries(part).filter(
      ([k]) => !['id', 'kind', 'name', 'slot', 'children'].includes(k),
    ),
  )
  const use = n('u', 'instance', {
    component: 'card',
    ...(way === 'use' && { overrides: { [id]: over } }),
  })
  const made = m.createSurface({
    registry,
    id: 's',
    data,
    // a client has no drawings of its own, and a picture with no address is not drawn
    icons: { star: ICONS.star },
    links: { page: (s: string) => s, file: (f: string) => `/f/${f}` },
    profile: {
      ...P,
      kinds: KINDS,
      islands: ['map'],
      ...(piece && { pieces: ['card'] }),
    },
    ...(piece && {
      pieces: [
        {
          id: 'card',
          name: 'Card',
          root: n('root', 'column', {
            children: [way === 'use' ? plain(node) : node],
          }),
          props: [],
          variants: [],
        },
      ],
    }),
    ...(way === 'document' || piece
      ? { document: surfaceDoc(piece ? use : node) }
      : { look: structuredClone(LOOK) }),
  } as never)
  if (!made.ok) return { ok: false, problems: made.problems }
  const { surface } = made
  if (way === 'stream') {
    const s = surface.stream()
    const { lines } = s.write(`${JSON.stringify(add(node))}\n`)
    return { ok: lines.every(l => l.ok), lines, drawn: surface.snapshot() }
  }
  const did = way === 'patch' ? surface.apply([add(node)]) : undefined
  return {
    ok: did?.ok ?? true,
    notices: made.notices,
    did,
    actions: surface.snapshot().actions,
    drawn: surface.snapshot(),
  }
}

/** What a site sets outside its blocks, on the page or on the document, and every operation on a surface that holds `x`. */
type Change = (d: Record<string, unknown>) => object
const page =
  (more: object): Change =>
  d => ({
    ...d,
    pages: [{ ...(d.pages as object[])[0], ...more }],
  })
const site =
  (more: object): Change =>
  d => ({
    ...d,
    ...more,
  })
export const WHOLE: Record<
  string,
  { set: Change } | { op: object; taken?: boolean }
> = {
  each: { set: page({ each: { source: 'tasks' } }) },
  'each of no source': { set: page({ each: { source: 'nope' } }) },
  lang: { set: page({ lang: 'fa' }) },
  cache: { set: page({ cache: 60 }) },
  jsonLd: { set: page({ jsonLd: { '@type': 'Thing' } }) },
  translationOf: { set: page({ translationOf: 'home' }) },
  notFound: { set: page({ notFound: true }) },
  backends: {
    set: site({ backends: [{ name: 'api', origin: 'https://api.test' }] }),
  },
  values: {
    set: site({
      values: [{ name: 'v', type: 'text', initial: '', keep: 'tab' }],
    }),
  },
  liveSources: {
    set: site({ liveSources: [{ name: 'feed', backend: 'api', path: '/a' }] }),
  },
  navigation: { set: site({ navigation: 'swap' }) },
  languages: { set: site({ languages: [{ code: 'fa' }] }) },
  'a language that reads right to left': {
    set: doc => {
      const [{ root }] = doc.pages as [{ root: Node }]
      root.children![0]!.style = {
        base: {
          margin: [1, 2, 3, 4],
          borderLeft: { width: 2, color: 'ink' },
          gradient: {
            angle: 45,
            stops: [
              { color: 'brand', at: 0 },
              { color: 'ink', at: 100 },
            ],
          },
          align: 'start',
        },
      } as never
      // a chart writes its numbers as the language does
      root.children!.push({
        ...NODES['a chart with a format']!.node,
        id: 'chart',
      })
      return {
        ...doc,
        languages: [{ code: 'fa', dir: 'rtl', labels: { menu: 'Menu fa' } }],
      } as never
    },
  },
  customEffects: {
    set: site({
      customEffects: [
        {
          name: 'fog',
          source: 'vec4 shade(vec2 uv){ return vec4(1.0); }',
          settings: {},
        },
      ],
    }),
  },
  print: { set: site({ print: true }) },
  hideEmails: { set: site({ hideEmails: false }) },
  centreMaxWidth: { set: site({ centreMaxWidth: 'all' }) },
  'styles of links and texts': {
    set: site({
      styles: {
        ...defaultSiteStyles(LOOK),
        text: [
          {
            id: 'title',
            name: 'Title',
            decl: { fluidSize: { min: 20, max: 500 } },
          },
        ],
        links: { color: 'inherit', hover: { color: 'brand' } },
      },
    }),
  },
  redirects: { set: site({ redirects: [{ from: '/a', to: '/' }] }) },
  ...Object.fromEntries(
    Object.entries({
      setProps: { id: 'x', props: { label: 'On' } },
      setText: { id: 't', text: 'Ash' },
      setStyle: { id: 'x', layer: 'base', decl: { opacity: 0.5 } },
      move: { id: 'x', parent: 'homeroot', index: 0 },
      remove: { id: 'x' },
      setAction: { id: 'x', action: SAY },
      insertBlock: {
        block: 'plainform',
        look: 'default',
        parent: 'homeroot',
        index: 0,
      },
      setBlockSetting: { id: 'x', key: 'a', value: 1 },
      replace: {
        id: 'x',
        node: { kind: 'text', props: { runs: [{ text: 'Ash' }] } },
      },
      setStates: { id: 'x', state: state() },
      bindData: {
        id: 't',
        bind: { tip: { from: 'data', source: 'tasks', field: 'title' } },
      },
      reset: { id: 'x' },
      setLive: { id: 'x', live },
      setMotion: { id: 'x', motion: { effect: 'fade' } },
      setTool: { id: 'x', tool: SAY },
      setValues: { values: [] },
      addPage: { page: { id: 'p2' } },
      setRequired: { id: 'x', required: false },
      detach: { id: 'x' },
      nope: {},
    }).map(([op, more]) => [
      `the operation ${op}`,
      { op: { op, tree: { page: 'home' }, ...more } },
    ]),
  ),
  // the same three where a surface takes them
  ...Object.fromEntries(
    Object.entries({
      'setBlockSetting of a heading': {
        op: 'setBlockSetting',
        id: 'note',
        key: 'heading',
        value: 'Dune',
      },
      'bindData of rows': {
        op: 'bindData',
        id: 'l',
        repeat: { source: 'tasks', max: 1 },
      },
      'bindData of a tip': {
        op: 'bindData',
        id: 'title',
        bind: { tip: { from: 'item', field: 'title' } },
      },
      'reset of a field': { op: 'reset', id: 'who' },
      'reset of a form': { op: 'reset', id: 'form' },
    }).map(([name, op]) => [
      name,
      { op: { tree: { page: 'home' }, ...op }, taken: true },
    ]),
  ),
}
/** What a surface answers to one of them. */
export function askWhole(m: Makes, what: (typeof WHOLE)[string]) {
  const registry = m.createRegistry()
  registry.use(SURFACE)
  registry.use(NOTES_PLUGIN)
  const taken = 'taken' in what
  const document = surfaceDoc(
    btn({ style: { base: { maxWidth: { n: 200, unit: 'px' } } } }),
    n('t', 'text', {
      props: {
        textStyle: 'title',
        runs: [{ text: 'Reed', link: { url: 'https://e.org' } }],
      },
    }),
    ...(taken
      ? [
          n('note', 'column', {
            origin: { block: 'note', version: 1, look: 'default' },
            children: [
              n('note.h', 'text', { props: { runs: [{ text: 'Heading' }] } }),
            ],
          }),
          list(),
          inForm(field({}, {}, 'who')),
        ]
      : []),
  )
  const made = m.createSurface({
    registry,
    id: 's',
    data,
    profile: { ...P, kinds: KINDS },
    document: 'set' in what ? what.set(document as never) : document,
  } as never)
  if (!made.ok || 'set' in what)
    return made.ok
      ? { ok: true, drawn: made.surface.snapshot() }
      : { ok: false, problems: made.problems }
  const did = made.surface.apply([what.op as SurfaceOp])
  return { ok: did.ok, did, drawn: made.surface.snapshot() }
}
