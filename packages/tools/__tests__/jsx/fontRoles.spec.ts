import test from 'node:test'
import assert from 'node:assert/strict'
import { createRegistry, emptySite } from '@culmjs/core'
import { LOOK, STYLES } from '../../src/cli/blank.ts'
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
