import { HOST_LIMITS, KINDS, SCHEMA_VERSION, TOOL_NAME } from '@culmjs/core'
import type { BlockDef, KindSpec, Registry } from '@culmjs/core'
import { descriptorPattern } from '../shared.ts'

type Schema = Record<string, unknown>

const ref = (name: string): Schema => ({
  $ref: `#/$defs/${encodeURIComponent(name.replace(/~/g, '~0').replace(/\//g, '~1'))}`,
})
const str: Schema = { type: 'string' }
const STYLE_LAYERS = ['base', 'tablet', 'phone', 'hover', 'dark']
const ID = '^[a-z0-9]{1,20}$'

export const shaderSchema = (folder: boolean): Schema => {
  const number = { type: 'number' }
  const source = folder ? 'sourceFile' : 'source'
  const declaration = (properties: Schema) => ({
    type: 'object',
    properties,
    required: Object.keys(properties),
    additionalProperties: false,
  })
  return declaration({
    name: { type: 'string', pattern: '^[a-z][a-z0-9_]{0,31}$' },
    settings: {
      type: 'object',
      maxProperties: 16,
      additionalProperties: {
        oneOf: [
          declaration({
            type: { const: 'number' },
            min: number,
            max: number,
            default: number,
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

// The node keys every kind shares. Open on purpose: the schema never refuses what validateSite accepts.
const NODE_KEYS: Record<string, Schema> = {
  id: str,
  name: str,
  slot: { type: 'object' },
  children: { type: 'array', items: ref('node') },
  repeat: { type: 'object' },
  bind: { type: 'object' },
  showIf: { type: 'object' },
  showIfAny: { type: 'array' },
  hide: { type: 'object' },
  locked: { type: 'boolean' },
  origin: { type: 'object' },
  placement: { type: 'object' },
  component: str,
  set: { type: 'object' },
  overrides: { type: 'object' },
  state: { type: 'array' },
  on: { type: 'array' },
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
      then: { type: 'array', items: { type: 'object' } },
      else: { type: 'array', items: { type: 'object' } },
    },
    required: ['source', 'load'],
    additionalProperties: false,
  },
  motion: {
    type: 'object',
    description:
      'A trigger with steps, a registered preset, or a GPU effect on enter-view.',
    properties: {
      trigger: { anyOf: [str, { type: 'object' }] },
      steps: { type: 'array', items: { type: 'object' } },
      effect: str,
      gpu: str,
      poster: str,
      settings: { type: 'object' },
      pinPx: { type: 'number' },
      scrollFallback: { const: 'timeline' },
      repeat: { const: 'loop' },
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
  },
  required: { type: 'boolean' },
  tool: {
    type: 'object',
    properties: {
      name: { type: 'string', pattern: TOOL_NAME.source, maxLength: 128 },
      description: str,
      confirm: { const: 'visitor' },
      returns: { const: 'text' },
    },
    required: ['name', 'description'],
    additionalProperties: false,
  },
  acts: { type: 'array', items: str },
}

const propSchema = (f: KindSpec['props'][string]): Schema =>
  f.type === 'number'
    ? { type: 'number' }
    : f.type === 'switch'
      ? { type: 'boolean' }
      : f.type === 'select' && f.options
        ? { enum: [...f.options] }
        : f.type === 'record'
          ? { type: 'object' }
          : f.type === 'track'
            ? { enum: [true, 'page'] }
            : ['text', 'textarea', 'url', 'date', 'id', 'asset'].includes(
                  f.type,
                )
              ? str
              : {}

function kindDef(kind: string, spec: KindSpec): Schema {
  const decl = (): Schema => ({
    type: 'object',
    properties: Object.fromEntries(spec.styles.map(k => [k, {}])),
  })
  const layers = [...new Set([...STYLE_LAYERS, ...spec.states])]
  return {
    description: spec.label,
    type: 'object',
    properties: {
      kind: { const: kind },
      props: {
        type: 'object',
        properties: Object.fromEntries(
          Object.entries(spec.props).map(([k, f]) => [k, propSchema(f)]),
        ),
      },
      style: {
        type: 'object',
        properties: {
          ...Object.fromEntries(layers.map(l => [l, decl()])),
          when: {
            type: 'array',
            items: {
              type: 'object',
              properties: { decl: decl() },
            },
          },
        },
      },
    },
  }
}

function settingSchema(s: BlockDef['settings'][number]): Schema {
  if (s.type === 'number') return { type: 'number' }
  if (s.type === 'switch') return { type: 'boolean' }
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
 * One known place it is stricter than the loader: `site` refuses a file with `root`, `fields`, `looks`, `plugins` or `out`, which the loader
 * ignores in site.json. Without it a broken page, piece, data or block file would match `site` under the root `anyOf`
 * and no error would show.
 */
export function authoringSchema(registry: Registry): Record<string, unknown> {
  const kinds = new Map<string, KindSpec>([
    ...Object.entries(KINDS),
    ...registry.kinds(),
  ])
  const blocks = registry.blocks()
  const defs: Record<string, Schema> = {
    site: {
      type: 'object',
      properties: {
        $schema: str,
        schemaVersion: { const: SCHEMA_VERSION },
        name: str,
        look: { type: 'object' },
        styles: { type: 'object' },
        fonts: { type: 'array', items: str },
        centreMaxWidth: { type: 'boolean' },
        languages: {
          type: 'array',
          items: {
            type: 'object',
            properties: { code: str, dir: { const: 'rtl' } },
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
        navigation: { const: 'swap' },
        agents: {
          type: 'object',
          properties: { tools: { const: true } },
          required: ['tools'],
          additionalProperties: false,
        },
        pages: { type: 'array', items: str },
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
          'packages',
          'sourceFile',
          'settings',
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
          properties: { gpu: { type: 'boolean' }, llms: { type: 'boolean' } },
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
        // the icon every page names: a file under assets/
        favicon: {
          type: 'string',
          pattern: '^assets/[^?#%]+\\.(?:ico|svg|png)$',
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
        navLabel: { type: 'string', minLength: 1, maxLength: 60 },
        root: ref('node'),
      },
      required: ['root'],
    },
    piece: {
      type: 'object',
      properties: {
        $schema: str,
        id: { type: 'string', pattern: ID },
        name: str,
        settings: { type: 'array', items: { type: 'object' } },
        variants: { type: 'array', items: { type: 'object' } },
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
    fieldType,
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
  for (const [k, spec] of kinds) defs[`kind.${k}`] = kindDef(k, spec)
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
    ].map(ref),
    $defs: defs,
  }
}
