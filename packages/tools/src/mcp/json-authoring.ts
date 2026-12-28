// Small, optional examples, returned only when requested. No registered blocks:
// each result is an ordinary editable JSON subtree for the checked writer.
import { LAYER_NAMES } from '@culmjs/core'
import { stateExample } from './lookup.ts'
import { shaderSchema } from '../schema/authoring.ts'
export const examples = {
  state: stateExample,
  display: {
    kind: 'text',
    level: 'h1',
    runs: [{ text: 'Your ' }, { text: 'headline', style: { italic: true } }],
    style: { size: 'clamp(72px, 14vw, 200px)', weight: 800 },
    phone: { size: 64 },
  },
  'phone-row': {
    kind: 'row',
    id: 'summary',
    style: { align: 'center', justify: 'between', gap: 24 },
    phone: { direction: 'column', align: 'start', gap: 12 },
    children: [
      { kind: 'text', level: 'h2', text: 'Section title' },
      { kind: 'text', text: 'Short annotation' },
    ],
  },
  figure: {
    kind: 'column',
    id: 'study',
    style: { gap: 12 },
    children: [
      {
        kind: 'shape',
        id: 'drawing',
        geometry: {
          type: 'path',
          view: [120, 72],
          d: 'M4 60 Q20 6 48 34 T116 12 L116 64 L4 64 Z',
        },
        fill: { from: 'brand', to: 'muted', angle: 35 },
        stroke: { color: 'ink', width: 2 },
        style: { width: 'fill', height: 180 },
        phone: { height: 120 },
      },
      {
        kind: 'text',
        runs: [{ text: '01 / ', style: { weight: 700 } }, { text: 'Caption' }],
        style: { font: 'sys:mono', size: 14 },
      },
    ],
  },
  group: {
    kind: 'shape',
    geometry: { type: 'group', view: [100, 60] },
    style: { width: 200, height: 120 },
    children: [
      {
        kind: 'shape',
        geometry: { type: 'ellipse' },
        fill: 'brand',
        slot: { x: 4, y: 6, w: 48, h: 48 },
      },
      {
        kind: 'shape',
        geometry: { type: 'path', view: [52, 24], d: 'M1 22 Q26 0 51 8' },
        stroke: { color: 'ink', width: 2 },
        fill: 'none',
        slot: { x: 40, y: 24, w: 52, h: 24 },
      },
    ],
  },
  motion: {
    kind: 'column',
    id: 'choreo',
    style: { gap: 24 },
    children: [
      {
        kind: 'text',
        id: 'reveal',
        level: 'h2',
        text: 'Masked reveal',
        motion: {
          trigger: 'enter-view',
          steps: [
            {
              target: 'letters',
              from: { xPercent: 105 },
              to: { xPercent: 0 },
              durationMs: 800,
              staggerMs: 42,
              ease: 'expo-out',
              mask: true,
            },
          ],
        },
      },
      {
        kind: 'box',
        id: 'pinframe',
        motion: {
          trigger: 'scroll',
          pinPx: 600,
          steps: [
            {
              target: { id: 'gauge' },
              from: { scaleX: 0 },
              to: { scaleX: 1 },
              durationMs: 1000,
            },
          ],
        },
        children: [
          {
            kind: 'column',
            style: { bg: 'accentSoft', padding: '48px 32px', gap: 16 },
            children: [
              { kind: 'text', text: 'Pinned scrub gauge' },
              {
                kind: 'box',
                id: 'gauge',
                style: {
                  width: 'fill',
                  height: 8,
                  origin: 'left',
                  bg: 'brand',
                },
              },
            ],
          },
        ],
      },
    ],
  },
  tabs: {
    kind: 'column',
    id: 'plans',
    state: [{ name: 'plan', values: ['month', 'year'], initial: 'month' }],
    style: { gap: 16 },
    children: [
      {
        kind: 'row',
        props: { tabs: 'list' },
        style: { gap: 8 },
        children: [
          {
            kind: 'button',
            label: 'Monthly',
            props: { tabs: 'tab' },
            on: [{ on: 'click', do: { set: 'plan', to: 'month' } }],
          },
          {
            kind: 'button',
            label: 'Yearly',
            props: { tabs: 'tab' },
            on: [{ on: 'click', do: { set: 'plan', to: 'year' } }],
          },
        ],
      },
      {
        kind: 'column',
        props: { tabs: 'panel' },
        style: {
          base: { hidden: true },
          when: [{ state: 'plan', is: 'month', decl: { hidden: false } }],
        },
        children: [{ kind: 'text', text: '12 euros a month' }],
      },
      {
        kind: 'column',
        props: { tabs: 'panel' },
        style: {
          base: { hidden: true },
          when: [{ state: 'plan', is: 'year', decl: { hidden: false } }],
        },
        children: [{ kind: 'text', text: '120 euros a year' }],
      },
    ],
  },
  dialog: {
    kind: 'column',
    id: 'visit',
    children: [
      {
        kind: 'button',
        label: 'Opening hours',
        props: { opens: 'hours', command: 'show-modal' },
      },
      {
        kind: 'column',
        id: 'hours',
        props: { layer: 'dialog', closedBy: 'any' },
        style: { padding: 24, gap: 16 },
        children: [
          { kind: 'text', level: 'h2', text: 'Opening hours' },
          { kind: 'text', text: 'Every day from 7 to 16.' },
          {
            kind: 'button',
            label: 'Close',
            props: { opens: 'hours', command: 'close' },
          },
        ],
      },
    ],
  },
  chart: {
    kind: 'shape',
    id: 'revchart',
    chart: {
      chart: 'area',
      legend: true,
      labels: ['Q1', 'Q2', 'Q3', 'Q4'],
      series: [{ name: 'Output', values: [28, 46, 62, 91], color: 'brand' }],
      format: { unit: ' t' },
      view: [760, 280],
      phone: { view: [360, 240] },
    },
    style: { width: 'fill' },
  },
  diagram: {
    kind: 'shape',
    id: 'arch',
    diagram: {
      dir: 'LR',
      nodes: [
        { id: 'src', label: 'Author JSON', sub: 'compact', fill: 'bg' },
        { id: 'core', label: 'Core DSL', sub: 'validate', fill: 'brand' },
        { id: 'out', label: 'Static / PNG', sub: 'checked', fill: 'deep' },
      ],
      edges: [
        ['src', 'core', 'ops'],
        ['core', 'out', 'compile'],
      ],
    },
    style: { width: 'fill', height: 180 },
  },
  poster: {
    kind: 'box',
    id: 'card',
    style: {
      width: 'fill',
      height: 'fill',
      bg: 'deep',
      color: 'on-deep',
      padding: 64,
      overflow: 'clip',
    },
    children: [
      {
        kind: 'shape',
        placement: { mode: 'behind' },
        contours: { seed: 7, bands: 12 },
        style: { width: 'fill', height: 'fill', opacity: 0.35 },
      },
      {
        kind: 'column',
        style: { gap: 16 },
        children: [
          {
            kind: 'text',
            level: 'h1',
            text: 'Field Notes 04',
            style: { size: 72, weight: 800, color: 'on-deep' },
          },
          {
            kind: 'shape',
            stamp: {
              text: 'VERIFIED · STATIC · ZERO-JS',
              center: '04',
              teeth: 24,
            },
            style: { width: 140, height: 140 },
          },
        ],
      },
    ],
  },
}
export const JSON_GUIDE =
  'Author with JSON operations. Batch related edits at one baseRevision; pass page:"header" or "footer" to edit chrome. Each insert appends one custom subtree: {op:"insert",node:{kind:"column",id:"intro",children:[{kind:"text",level:"h1",text:"Hello",style:{size:"14rem"},phone:{size:64}}]}}. Use lower-case alphanumeric ids (1–20). Build with row, column, grid (cols,phoneCols), text, button (label,link), image and shape. Style keys include bg,color,size,font,weight,gap,padding,width,align,justify; null clears a style key. {op:"replace",id,node} puts another kind of block in its place: the id stays, and so do its children unless node gives some. update also accepts set, slot, placement, hide, state and on. update also takes tool:{name,description,confirm?:"visitor",returns?:"text"} on a form, a trigger-loaded live node or a click-trigger node (null clears); name is unique on the page, 1 to 128 of A-Z a-z 0-9 _ - .; description has no < or >. A field\'s props.description describes its parameter. A person turns tools on. New sites give H1/H2 a separate display range and tight leading; override lineHeight and letterSpacing per layer. theme value.text merges text presets by id: [{id:"lead",name:"Lead",decl:{size:22,color:"ink"}}] (decl:null removes one); a text uses one with props:{textStyle:"lead"}. Compose the phone layout explicitly: stack competing copy, annotations and actions with phone:{direction:"column",align:"start"}; preserve useful horizontal pairs. A block that changes: state:[{name:"more",values:"on-off"|["a","b"],initial:"off"}] on a block around them, on:[{on:"click",do:{toggle:"more"}|{set:"more",to:"on"}}] on a button, style:{base:{hidden:true},when:[{state:"more",is:"on",decl:{hidden:false}}]} on what it shows. Look up any key with describe {style} (also a layer such as darkHover, and when, atWidth, has, state, on) and any kind with describe {kind}: each says what it takes, with an example. Visuals: shape accepts compact shorthands contours:{seed:7,bands?:10,scale?}, stamp:{text:"...",center?:"01",teeth?:24,rings?:2}, wave:{amp:18,freq:3,y?,closeBottom?}, chart:{chart:"bar"|"line"|"area"|"donut"|"spark",series:[{name?,values:[...],color?}],labels?,legend?}, diagram:{dir?:"LR"|"TB",nodes:[{id,label,sub?,fill?}],edges:[["a","b",label?]]}, curve:{points:[[x,y],...]}, arc:{cx,cy,r,start,end}, or marks:[{rect:[x,y,w,h,rx?]|circle:[cx,cy,r]|ellipse:[cx,cy,rx,ry]|line:[x1,y1,x2,y2]|wave:{amp,freq,y?}|grid:{cols,rows}|path|label,at?:[x,y],fill?,stroke?:"ink/2",repeat?:{count,step?:[dx,dy],opacity?:[from,to]}}], plus fill:{radial:[cx,cy,r],from,to} and blur/grain. For photos/AI visuals use {kind:"image",generate:"prompt...",aspect:"16:9",alt:"..."}. Call render {out,node|id,size:"og"|"square"|"poster"}. Motion accepts {trigger:"load"|"enter-view"|"hover"|"press"|"scroll"|"pointer-x",effect:"rise",settings?:{distance:24}} or {trigger,pinPx?,startPercent?,endPercent?,repeat?:"loop",physical?:true,steps:[{target:"self"|"children"|"lines"|"words"|"letters"|"path"|{id,part?:"path"|"children"},from:{...},to:{...},durationMs,delayMs?,with?:"previous",staggerMs?,ease?:"linear"|"ease-out"|"expo-out"|"in-out"|[x1,y1,x2,y2],mask?,path?:"<shape id>"}]}, or a list of 1–4 of these, with matching from/to keys (opacity,xPx,yPx,xPercent,yPercent,scale,scaleX,scaleY,rotateDeg,draw,blur,color,bg,clipTop,clipRight,clipBottom,clipLeft,along); rtl pages turn move.x, xPx, xPercent unless physical:true; pinPx (1–4000) needs trigger:"scroll" on a container with one visual child, startPercent/endPercent (0–100) are where an unpinned scroll motion runs on its way through the window, with starts a step together with the one before, mask is for split text, draw (0–1) is for stroked path shapes, clip… is the percent hidden of a side, and along (0–1) is the way along the line of path. On the last write of a batch pass measure:true (findings, new and fixed, for the pages written; every page after a header, footer, menu, theme or site change, 8 at most, the rest in skipped) and read:true (the nodes written) instead of measure and find. Update the parent ids a finding suggests. Every reply is one JSON text in content[0].text; read that, not the whole result.'
/** The compact profile's `instructions`: Codex appends `instructions` to every tool entry, so the guide itself is served once, by `describe`. It names the tools an agent searches for and does not order them. */
export const MCP_POINTER =
  'Culm site tools: build and edit a static site. describe returns the authoring guide; write commits ordered JSON ops.'
const str = { type: 'string' },
  bool = { type: 'boolean' },
  obj = { type: 'object' },
  integer = { type: 'integer', minimum: 0 }
const operation = (
  op: string,
  fields: Record<string, unknown>,
  required: string[],
) => ({
  type: 'object',
  properties: { op: { const: op }, ...fields },
  required: ['op', ...required],
  additionalProperties: false,
})
const orNull = { type: ['string', 'null'] }
const projectSchemas = (names: readonly string[]) =>
  [
    operation('limits', { css: { type: 'integer', minimum: 1 } }, ['css']),
    operation('favicon', { file: orNull }, ['file']),
    operation('file', { path: str, text: orNull, replaces: str }, [
      'path',
      'text',
    ]),
  ].filter(s => names.includes(s.properties.op.const))
const siteSchema = operation(
  'site',
  { name: str, languages: { type: 'array' } },
  [],
)
/** The one op a write of the sections profile takes. */
export const oneOpSchema = (project: readonly string[]) => ({
  type: 'array',
  minItems: 1,
  maxItems: 1,
  items: { oneOf: [siteSchema, ...projectSchemas(project)] },
})
/** The ordered operations; `site` adds the site-name op, and `project` the ops that write the project's files: `limits` and `favicon` (`culm.json`) and `file` (data and drawings), each for a server that can; `live` adds the stage 5 ones (values, live sources, `live` on a node), which a site with no live data does not need listed. `gpu` adds `addCustomEffect`, which core refuses without the capability. `blocks` adds the `use` form of `insert`, for a registry that has blocks. */
export const editSchema = (
  live: boolean,
  gpu: boolean,
  site = false,
  project: readonly string[] = [],
  blocks = false,
) => ({
  type: 'array',
  minItems: 1,
  maxItems: 32,
  items: {
    oneOf: [
      ...(gpu
        ? [
            operation('addCustomEffect', { effect: shaderSchema(false) }, [
              'effect',
            ]),
          ]
        : []),
      ...(live
        ? [
            operation('setValues', { values: { type: 'array' } }, ['values']),
            operation('setLiveSources', { sources: { type: 'array' } }, [
              'sources',
            ]),
          ]
        : []),
      operation(
        'insert',
        {
          node: {
            ...obj,
            properties: {
              motion: { type: ['object', 'array'] },
              tool: obj,
              ...(live ? { live: obj } : {}),
            },
          },
          ...(blocks ? { use: str, look: str, id: str, set: obj } : {}),
        },
        // with blocks, node or use: the writer refuses both or neither
        blocks ? [] : ['node'],
      ),
      operation(
        'update',
        {
          id: str,
          text: str,
          props: obj,
          set: obj,
          slot: obj,
          placement: { anyOf: [obj, { type: 'null' }] },
          hide: { anyOf: [obj, { type: 'null' }] },
          state: { anyOf: [{ type: 'array' }, { type: 'null' }] },
          on: { anyOf: [{ type: 'array' }, { type: 'null' }] },
          motion: { type: ['object', 'array', 'null'] },
          ...(live ? { live: { anyOf: [obj, { type: 'null' }] } } : {}),
          tool: { anyOf: [obj, { type: 'null' }] },
          style: obj,
          ...Object.fromEntries(
            LAYER_NAMES.filter(k => k !== 'base').map(k => [k, obj]),
          ),
          atWidth: { anyOf: [{ type: 'array' }, { type: 'null' }] },
          has: { anyOf: [{ type: 'array' }, { type: 'null' }] },
        },
        ['id'],
      ),
      operation('replace', { id: str, node: obj }, ['id', 'node']),
      operation('move', { id: str, parent: str, index: integer }, [
        'id',
        'index',
      ]),
      operation('remove', { id: str }, ['id']),
      operation('theme', { value: obj }, ['value']),
      ...(site ? [siteSchema] : []),
      ...projectSchemas(project),
      operation(
        'addPage',
        {
          page: str,
          title: str,
          slug: str,
          index: integer,
          on: bool,
          inMenu: bool,
          inFooter: bool,
          icon: str,
          navLabel: str,
          group: str,
          search: bool,
          cache: { anyOf: [bool, integer] },
          dnsPrefetch: bool,
          description: str,
          image: str,
          jsonLd: {},
          lang: str,
          translationOf: str,
          each: str,
          titleOnly: { const: true },
          notFound: { const: true },
        },
        ['title', 'slug'],
      ),
      operation('removePage', { page: str }, ['page']),
      operation(
        'setPage',
        {
          page: str,
          title: str,
          slug: str,
          on: bool,
          inMenu: bool,
          inFooter: bool,
          icon: str,
          navLabel: { anyOf: [str, { type: 'null' }] },
          group: { anyOf: [str, { type: 'null' }] },
          search: { anyOf: [bool, { type: 'null' }] },
          cache: { anyOf: [bool, integer, { type: 'null' }] },
          dnsPrefetch: { anyOf: [bool, { type: 'null' }] },
          description: { anyOf: [str, { type: 'null' }] },
          image: { anyOf: [str, { type: 'null' }] },
          jsonLd: {},
          lang: { anyOf: [str, { type: 'null' }] },
          translationOf: { anyOf: [str, { type: 'null' }] },
          each: { anyOf: [str, { type: 'null' }] },
          titleOnly: { enum: [true, null] },
          notFound: { enum: [true, null] },
        },
        ['page'],
      ),
    ],
  },
})
export const jsonEditSchema = editSchema(true, true)
