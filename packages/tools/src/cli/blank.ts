import { SCHEMA_VERSION, type Look, type SiteStyles } from '@culmjs/core'

/** The default look of a new site. */
export const LOOK: Look = {
  id: 'default',
  name: 'Default',
  family: 'Minimal',
  brand: '#b45309',
  ink: '#1c1917',
  bg: '#fafaf9',
  headingFont: 'sys:sans',
  bodyFont: 'sys:sans',
  corners: 6,
  dark: 'auto',
}

const font = 'sys:sans' as const
const text = (
  id: string,
  size: number,
  more: Partial<SiteStyles['text'][number]['decl']> = {},
) => ({
  id,
  name: id[0]!.toUpperCase() + id.slice(1),
  decl: { font, size, color: 'ink' as const, ...more },
})

export const STYLES: SiteStyles = {
  colors: [
    { id: 'ink', name: 'Ink', value: '#1c1917' },
    { id: 'canvas', name: 'Canvas', value: '#fafaf9' },
    { id: 'brand', name: 'Brand', value: '#b45309' },
    { id: 'muted', name: 'Muted', value: '#57534e' },
    { id: 'line', name: 'Line', value: '#e7e5e4' },
  ],
  text: [
    text('eyebrow', 11, {
      weight: 600,
      upper: true,
      letterSpacing: 0.12,
      color: 'muted',
    }),
    text('body', 17, { weight: 400, lineHeight: 1.6 }),
    text('lead', 20, { weight: 400, lineHeight: 1.5, color: 'muted' }),
    text('h3', 24, { weight: 600, lineHeight: 1.25 }),
    text('h2', 32, { weight: 700, lineHeight: 1.2 }),
    text('h1', 48, { weight: 700, lineHeight: 1.1 }),
  ],
  space: { xs: 4, s: 8, m: 16, l: 24, xl: 40, '2xl': 64 },
  shadows: [{ id: 'card', name: 'Card', value: 'soft' }],
  textRange: { min: 11, max: 96, displayMax: 240 },
}

/** The name of a new site, until a person or an agent gives it one. */
const NAME = 'My site'
/** What to say of a site that still has the name of a new one. */
export const nameHint = (name: string): string | undefined =>
  name === NAME
    ? `The site is still called "${NAME}". Its name is in page titles. Set "name" in site.json, or send the site op.`
    : undefined

const HEADER = {
  id: 'header',
  kind: 'column',
  name: 'Header',
  style: {
    base: {
      padding: [16, 16, 16, 16],
      align: 'center',
      border: { width: 1, color: 'line', sides: ['bottom'] },
    },
  },
  children: [
    {
      id: 'hrow',
      kind: 'row',
      name: 'Bar',
      style: {
        base: {
          width: 'fill',
          maxWidth: { n: 1100, unit: 'px' },
          align: 'center',
          justify: 'between',
          wrap: true,
          gap: 16,
        },
      },
      children: [
        {
          id: 'brand',
          kind: 'text',
          name: 'Site name',
          props: { level: 'p', runs: [{ text: NAME }] },
          style: { base: { size: 18, weight: 700, color: 'ink' } },
        },
        {
          id: 'hnav',
          kind: 'menu',
          name: 'Menu',
          props: { which: 'menu', foldOn: 'phone' },
          style: { base: { gap: 16 } },
        },
      ],
    },
  ],
}

const FOOTER = {
  id: 'footer',
  kind: 'column',
  name: 'Footer',
  style: {
    base: {
      padding: [24, 16, 24, 16],
      align: 'center',
      border: { width: 1, color: 'line', sides: ['top'] },
    },
  },
  children: [
    {
      id: 'frow',
      kind: 'row',
      name: 'Bar',
      style: {
        base: {
          width: 'fill',
          maxWidth: { n: 1100, unit: 'px' },
          align: 'center',
          justify: 'between',
          wrap: true,
          gap: 16,
        },
      },
      children: [
        {
          id: 'fnote',
          kind: 'text',
          name: 'Note',
          props: { level: 'p', runs: [{ text: `${NAME}.` }] },
          style: { base: { size: 14, color: 'muted' } },
        },
        {
          id: 'fnav',
          kind: 'menu',
          name: 'Menu',
          props: { which: 'footer' },
          style: { base: { gap: 16 } },
        },
      ],
    },
  ],
}

const HOME = {
  $schema: '../culm.schema.json',
  id: 'home',
  title: 'Home',
  slug: '/',
  on: true,
  inMenu: true,
  inFooter: false,
  icon: '',
  root: {
    id: 'homeroot',
    kind: 'column',
    name: 'Page',
    children: [
      {
        kind: 'column',
        id: 'intro',
        // the padding is here and not on the page, so a colour of this block, or a band written in its place, reaches both edges
        style: {
          base: { padding: [40, 16, 40, 16], align: 'center' },
          phone: { padding: [24, 16, 24, 16] },
        },
        children: [
          {
            kind: 'column',
            id: 'introtext',
            style: {
              base: {
                width: 'fill',
                maxWidth: { n: 1100, unit: 'px' },
                gap: 16,
              },
            },
            children: [
              {
                kind: 'text',
                id: 'heading',
                style: { base: { balance: true }, phone: { size: 32 } },
                props: {
                  level: 'h1',
                  textStyle: 'h1',
                  runs: [{ text: NAME }],
                },
              },
              {
                kind: 'text',
                id: 'lead',
                props: {
                  level: 'p',
                  textStyle: 'lead',
                  runs: [
                    {
                      text: 'Start editing pages/home.json or connect an agent via culm mcp.',
                    },
                  ],
                },
              },
            ],
          },
        ],
      },
    ],
  },
}

const json = (value: unknown) => `${JSON.stringify(value, null, 2)}\n`

/** A new site, file path to file text. */
export const BLANK_SITE: Record<string, string> = {
  'culm.json': `// The project file: the plug-ins to load and the folder \`culm build\` writes to.
{
  "$schema": "./culm.schema.json",
  "plugins": [],
  "out": "dist",
  "features": { "llms": true }
}
`,
  'site.json': `// The site: its look, its text styles, the order of its pages, and its header and footer.
${json({
  $schema: './culm.schema.json',
  schemaVersion: SCHEMA_VERSION,
  name: NAME,
  centreMaxWidth: true,
  print: true,
  look: LOOK,
  styles: STYLES,
  fonts: ['sys:sans'],
  languages: [{ code: 'en' }],
  pages: ['home.json'],
  header: HEADER,
  footer: FOOTER,
})}`,
  'pages/home.json': `// The Home page: a heading and one line under it.
${json(HOME)}`,
}
