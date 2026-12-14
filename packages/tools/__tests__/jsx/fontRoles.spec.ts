import test from 'node:test'
import assert from 'node:assert/strict'
import { createRegistry, emptySite } from '@culmjs/core'
import { LOOK, STYLES } from '../../src/cli/blank.ts'
import { buildRequest } from '../../src/jsx/batch.ts'
import { buildWrite } from '../../src/jsx/write.ts'

type Fonts = { op: string; fonts: unknown[] }
const setFonts = (r: ReturnType<typeof buildWrite>) =>
  r.ok ? (r.ops.find(o => o.op === 'setFonts') as Fonts | undefined) : undefined

test("a title preset's weight is asked of the heading family, which it follows", () => {
  const doc = {
    ...emptySite('Ada', LOOK),
    styles: {
      ...STYLES,
      text: [
        ...STYLES.text,
        { id: 'title', name: 'Title', decl: { weight: 900 as const } },
      ],
    },
  }
  const r = buildWrite(
    doc,
    createRegistry(),
    {
      page: 'home',
      jsx: '<Site fonts={{ heading: "google:Lora", body: "google:Lato" }} /><Text>Hi</Text>',
    },
    { fetchFonts: true },
  )
  assert.ok(r.ok, JSON.stringify(r))
  const weights = (family: string) =>
    (
      setFonts(r)!.fonts.find(
        f => (f as { google?: string }).google === family,
      ) as { weights: number[] }
    ).weights
  assert.ok(weights('Lora').includes(900), `${weights('Lora')}`)
  assert.ok(!weights('Lato').includes(900), `${weights('Lato')}`)
})

test('a font a node of the same write uses stays in the list when the theme moves off it', () => {
  const doc = {
    ...emptySite('Ada', { ...LOOK, headingFont: 'up:roboto-slab' as const }),
    styles: STYLES,
    fonts: ['up:roboto-slab' as const],
  }
  const r = buildWrite(
    doc,
    createRegistry(),
    {
      page: 'home',
      jsx: '<Site fonts={{ heading: "google:Lato" }} /><Text style={{ font: "up:roboto-slab" }}>Hi</Text>',
    },
    { fetchFonts: true },
  )
  assert.ok(r.ok, JSON.stringify(r))
  assert.ok(setFonts(r)!.fonts.includes('up:roboto-slab'))
})

test('a font a later edit of the same batch uses stays in the list when an earlier theme edit moves off it', () => {
  const doc = {
    ...emptySite('Ada', { ...LOOK, headingFont: 'up:roboto-slab' as const }),
    styles: STYLES,
    fonts: ['up:roboto-slab' as const],
  }
  const r = buildRequest(
    doc,
    createRegistry(),
    {
      page: 'home',
      ops: [
        { op: 'theme', value: { headingFont: 'sys:sans' } },
        {
          op: 'insert',
          node: { kind: 'text', text: 'Hi', style: { font: 'up:roboto-slab' } },
        },
      ],
    },
    { convert: true, fetchFonts: true },
  )
  assert.ok(r.ok, JSON.stringify(r))
  const op = r.ops.find(o => o.op === 'setFonts') as Fonts | undefined
  assert.ok(op?.fonts.includes('up:roboto-slab'), JSON.stringify(op))
})

test("a preset that keeps its own font has its weight asked of that font's family", () => {
  const doc = {
    ...emptySite('Ada', LOOK),
    styles: {
      ...STYLES,
      text: [
        ...STYLES.text,
        {
          id: 'title',
          name: 'Title',
          decl: { font: 'up:lato' as const, weight: 900 as const },
        },
      ],
    },
  }
  const r = buildWrite(
    doc,
    createRegistry(),
    {
      page: 'home',
      jsx: '<Site fonts={{ body: "google:Lato" }} /><Text>Hi</Text>',
    },
    { fetchFonts: true },
  )
  assert.ok(r.ok, JSON.stringify(r))
  const lato = setFonts(r)!.fonts.find(
    f => (f as { google?: string }).google === 'Lato',
  ) as { weights: number[] }
  assert.ok(lato.weights.includes(900), `${lato.weights}`)
})

test('eyebrow and meta presets take labelFont', () => {
  const doc = {
    ...emptySite('Ada', LOOK),
    styles: {
      ...STYLES,
      text: [
        ...STYLES.text,
        { id: 'meta', name: 'Meta', decl: { size: 12 as const } },
      ],
    },
  }
  const r = buildWrite(
    doc,
    createRegistry(),
    {
      page: 'home',
      jsx: '<Text>Hi</Text>',
      theme: { labelFont: 'google:Lato' },
    },
    { convert: true, fetchFonts: true },
  )
  assert.ok(r.ok, JSON.stringify(r))
  const text = (
    r.ops.find(o => o.op === 'setSiteStyles') as {
      styles: { text: { id: string; decl: { font?: string } }[] }
    }
  ).styles.text
  const font = (id: string) => text.find(t => t.id === id)?.decl.font
  assert.equal(font('eyebrow'), 'up:lato')
  assert.equal(font('meta'), 'up:lato')
  assert.notEqual(font('body'), 'up:lato')
})

test('eyebrow and meta follow bodyFont when the theme has no labelFont', () => {
  const doc = {
    ...emptySite('Ada', LOOK),
    styles: {
      ...STYLES,
      text: STYLES.text.map(t => ({
        ...t,
        decl: { ...t.decl, font: 'sys:serif' as const },
      })),
    },
  }
  const r = buildWrite(
    doc,
    createRegistry(),
    { page: 'home', jsx: '<Text>Hi</Text>', theme: { bodyFont: 'sys:sans' } },
    { convert: true },
  )
  assert.ok(r.ok, JSON.stringify(r))
  const text = (
    r.ops.find(o => o.op === 'setSiteStyles') as {
      styles: { text: { id: string; decl: { font?: string } }[] }
    }
  ).styles.text
  const font = (id: string) => text.find(t => t.id === id)?.decl.font
  assert.equal(font('eyebrow'), 'sys:sans')
  assert.equal(font('body'), 'sys:sans')
  assert.equal(font('h1'), 'sys:serif')
})

test('applying a shipped plugin look seeds setFonts from the shipped look and drops orphaned up: fonts', () => {
  const reg = createRegistry()
  reg.use({
    name: 'kit',
    version: 1,
    api: [2],
    runs: ['build'],
    trust: 'declarative',
    styles: { namespace: 'kit' },
    looks: [
      {
        id: 'kit-paper',
        name: 'Paper',
        family: 'Editorial',
        brand: '#224488',
        ink: '#111111',
        bg: '#faf8f4',
        headingFont: 'cat:lora',
        bodyFont: 'cat:inter',
        labelFont: 'sys:mono',
        corners: 6,
        dark: 'auto',
      },
    ],
  })
  const doc = {
    ...emptySite('Ada', {
      ...LOOK,
      headingFont: 'up:old-heading' as const,
      bodyFont: 'up:old-body' as const,
      labelFont: 'up:old-label' as const,
    }),
    styles: {
      ...STYLES,
      text: STYLES.text.map(t => ({
        ...t,
        decl: { ...t.decl, font: 'sys:sans' as const },
      })),
    },
    fonts: ['up:old-heading', 'up:old-body', 'up:old-label'] as const,
  }
  const r = buildWrite(
    doc as never,
    reg,
    { page: 'home', jsx: '<Site look={{ id: "kit-paper" }} /><Text>Hi</Text>' },
    { fetchFonts: true },
  )
  assert.ok(r.ok, JSON.stringify(r))
  const fonts = setFonts(r)
  assert.ok(fonts, 'setFonts emitted for shipped look')
  assert.ok(fonts.fonts.includes('cat:lora'))
  assert.ok(fonts.fonts.includes('cat:inter'))
  assert.ok(fonts.fonts.includes('sys:mono'))
  assert.ok(!fonts.fonts.includes('up:old-heading'))
  assert.ok(!fonts.fonts.includes('up:old-body'))
  assert.ok(!fonts.fonts.includes('up:old-label'))

  // Overriding one role still seeds the other shipped fonts and drops orphaned up: fonts
  const r2 = buildWrite(
    doc as never,
    reg,
    {
      page: 'home',
      jsx: '<Site look={{ id: "kit-paper" }} fonts={{ heading: "google:Lato" }} /><Text>Hi</Text>',
    },
    { fetchFonts: true },
  )
  assert.ok(r2.ok, JSON.stringify(r2))
  const fonts2 = setFonts(r2)!
  assert.ok(
    fonts2.fonts.some(f => (f as { google?: string }).google === 'Lato'),
  )
  assert.ok(fonts2.fonts.includes('cat:inter'))
  assert.ok(fonts2.fonts.includes('sys:mono'))
  assert.ok(!fonts2.fonts.includes('up:old-body'))
  assert.ok(!fonts2.fonts.includes('up:old-label'))
})
