import assert from 'node:assert/strict'
import { test } from 'node:test'
import { FONTS } from '../../src/style/index.ts'
import {
  checkSiteFont,
  fontFaceCss,
  fontFamily,
  fontKind,
  fontSlug,
  isFontRef,
  type SiteFonts,
} from '../../src/style/fonts.ts'
import { coversScript, scriptsIn, textOf } from '../../src/style/scripts.ts'
import { lookCss } from '../../src/style/look.ts'
import type { Look } from '../../src/document/index.ts'

test('30 families, each with a woff2 file', () => {
  assert.equal(Object.keys(FONTS).length, 30)
  for (const [id, f] of Object.entries(FONTS))
    for (const file of f.files)
      assert.match(file.file, /^[a-z0-9-]+\.woff2$/, id)
})

test('faces only for catalogue fonts, families with fallbacks', () => {
  const css = fontFaceCss(['cat:inter', 'sys:serif'], '/_fonts')
  assert.equal(css.match(/@font-face/g)!.length, FONTS.inter.files.length)
  assert.match(css, /src:url\(\/_fonts\/inter\.woff2\) format\("woff2"\)/)
  assert.match(css, /font-display:swap/)
  assert.equal(
    fontFamily('sys:mono'),
    'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace',
  )
  assert.match(fontFamily('cat:source-serif-4')!, /^"Source Serif 4", Georgia/)
  assert.equal(fontKind('cat:lora'), 'serif')
  assert.equal(fontKind('cat:jetbrains-mono'), 'sans')
})

test('inherited keys are not fonts', () => {
  const css = fontFaceCss(
    ['cat:constructor', 'cat:__proto__', 'cat:inter'],
    '/_fonts',
  )
  assert.equal(css.match(/@font-face/g)!.length, FONTS.inter.files.length)
  assert.equal(fontFamily('cat:toString'), undefined)
  assert.equal(fontFamily('sys:toString' as never), undefined)
  assert.equal(fontFamily('sys:constructor' as never), undefined)
  assert.equal(fontFamily('sys:evil' as never), undefined)
  assert.equal(fontKind('cat:constructor'), 'sans')
})

test('isFontRef holds cat: and up: refs to safe identifiers of at most 64 chars', () => {
  for (const ok of [
    'sys:sans',
    'sys:serif',
    'sys:mono',
    'cat:inter',
    'up:roboto-slab',
    `up:${'a'.repeat(64)}`,
  ])
    assert.equal(isFontRef(ok), true, ok)
  for (const bad of [
    'sys:toString',
    'sys:anything',
    'up:../escape',
    'up:foo;color:red',
    'up:foo bar',
    'up:',
    `up:${'a'.repeat(65)}`,
    'cat:inter;x',
    '',
    null,
  ])
    assert.equal(isFontRef(bad), false, String(bad))
})

const slab = {
  family: 'Roboto Slab',
  kind: 'serif',
  licence: 'OFL-1.1',
  source: 'https://fonts.googleapis.com/css2?family=Roboto+Slab',
  files: [{ weight: [400, 700], style: 'normal', file: '400-700.woff2' }],
}
const held = { 'roboto-slab': slab } as unknown as SiteFonts

test('fontSlug("Roboto Slab") is roboto-slab and fontSlug("M PLUS 1p") is m-plus-1p', () => {
  assert.equal(fontSlug('Roboto Slab'), 'roboto-slab')
  assert.equal(fontSlug('M PLUS 1p'), 'm-plus-1p')
})

test('checkSiteFont refuses a family with ", ; or }, a file outside the grammar, 73 files and an unknown kind', () => {
  assert.ok(checkSiteFont(slab))
  for (const family of ['A"b', 'A;b', 'A}b', '', 'x'.repeat(65)])
    assert.equal(checkSiteFont({ ...slab, family }), undefined, family)
  for (const file of ['../x.woff2', 'a/400.woff2', '400.woff', '40000.woff2'])
    assert.equal(
      checkSiteFont({ ...slab, files: [{ ...slab.files[0], file }] }),
      undefined,
      file,
    )
  const f = (i: number) => ({
    weight: 100 + i,
    style: 'normal',
    file: `${100 + i}.woff2`,
  })
  assert.ok(
    checkSiteFont({
      ...slab,
      files: Array.from({ length: 162 }, (_, i) => f(i)),
    }),
  )
  assert.equal(
    checkSiteFont({
      ...slab,
      files: Array.from({ length: 163 }, (_, i) => f(i)),
    }),
    undefined,
  )
  assert.equal(checkSiteFont({ ...slab, kind: 'comic' }), undefined)
  assert.equal(checkSiteFont(null), undefined)
})

test('checkSiteFont accepts 100-1000.woff2 and a subset in the file name', () => {
  for (const file of [
    '100-1000.woff2',
    '1000.woff2',
    '400-arabic.woff2',
    '400-700-italic-latin-ext.woff2',
  ])
    assert.ok(
      checkSiteFont({
        ...slab,
        files: [{ weight: [100, 1000], style: 'normal', file }],
      }),
      file,
    )
})

test('checkSiteFont keeps a valid range and refuses "U+0600-06FF;}"', () => {
  const at = (range: string) =>
    checkSiteFont({
      ...slab,
      files: [
        { weight: 400, style: 'normal', file: '400-arabic.woff2', range },
      ],
    })
  const ok = 'U+0600-06FF, U+0750-077F,U+FB50-FDFF, U+200C, U+4??'
  assert.equal(at(ok)?.files[0]?.range, ok)
  for (const bad of [
    'U+0600-06FF;}',
    'U+0600-06FF}',
    'U+0600,',
    'U+0600, ',
    'U+0600,,U+0700',
    '',
    'U+',
    'U+0600-',
    'url(x)',
    7,
  ])
    assert.equal(at(bad as string), undefined, String(bad))
})

test('a face with a range writes unicode-range, one without writes none', () => {
  const font = checkSiteFont({
    ...slab,
    files: [
      {
        weight: 400,
        style: 'normal',
        file: '400-arabic.woff2',
        range: 'U+0600-06FF',
      },
      { weight: 400, style: 'normal', file: '400.woff2' },
    ],
  })!
  const faces = fontFaceCss(['up:roboto-slab'], '/_fonts', {
    'roboto-slab': font,
  }).split('@font-face')
  assert.match(
    faces[1]!,
    /font-style:normal;unicode-range:U\+0600-06FF;font-display:swap/,
  )
  assert.doesNotMatch(faces[2]!, /unicode-range/)
})

test('scriptsIn names the scripts a text touches, latin and punctuation none', () => {
  assert.deepEqual(scriptsIn('Hello, world 123 — “quoted”'), [])
  assert.deepEqual(scriptsIn('مرحبا Привет'), ['cyrillic', 'arabic'])
  assert.deepEqual(scriptsIn('Łódź'), ['latin-ext'])
  assert.deepEqual(scriptsIn('Ăn'), ['latin-ext', 'vietnamese'])
  assert.deepEqual(scriptsIn('Việt'), ['vietnamese'])
  // Google's latin block already holds these, so French and Turkish dotless i need no latin-ext
  for (const t of ['cœur', 'œuvre', 'Œuvre ı € “quoted” – ™'])
    assert.deepEqual(scriptsIn(t), [], t)
  assert.deepEqual(scriptsIn('שלום α ก नमस्ते'), [
    'greek',
    'hebrew',
    'devanagari',
    'thai',
  ])
})

test('coversScript is true for a font with a face whose range holds the script, false for latin faces', () => {
  const font = (range?: string) =>
    checkSiteFont({
      ...slab,
      files: [
        { weight: 400, style: 'normal', file: '400.woff2' },
        ...(range
          ? [{ weight: 400, style: 'normal', file: '400-arabic.woff2', range }]
          : []),
      ],
    })!
  assert.equal(coversScript(font(), 'arabic'), false)
  assert.equal(coversScript(font('U+0600-06FF, U+0750-077F'), 'arabic'), true)
  assert.equal(coversScript(font('U+0600-06FF'), 'hebrew'), false)
  assert.equal(coversScript(font('U+06??'), 'arabic'), true)
})

test('up:roboto-slab with fonts gives "Roboto Slab", Georgia… and @font-face src url(/_fonts/roboto-slab/400-700.woff2)', () => {
  assert.match(fontFamily('up:roboto-slab', held)!, /^"Roboto Slab", Georgia/)
  const css = fontFaceCss(['up:roboto-slab'], '/_fonts', held)
  assert.match(
    css,
    /src:url\(\/_fonts\/roboto-slab\/400-700\.woff2\) format\("woff2"\);font-weight:400 700;font-style:normal/,
  )
})

test('up:roboto-slab with no fonts gives no family and no @font-face, as today', () => {
  assert.equal(fontFamily('up:roboto-slab'), undefined)
  assert.equal(fontFaceCss(['up:roboto-slab'], '/_fonts'), '')
  assert.equal(fontFamily('up:constructor', held), undefined)
})

test('a look with headingFont up:roboto-slab writes --s-head with the family', () => {
  const look = {
    id: 'l',
    name: 'l',
    family: 'Minimal',
    brand: '#1f4e8c',
    ink: '#111111',
    bg: '#ffffff',
    dark: 'auto',
    corners: 4,
    headingFont: 'up:roboto-slab',
    bodyFont: 'sys:sans',
  } as Look
  const family = (r: string) => fontFamily(r as never, held)
  assert.match(
    lookCss(look, undefined, '', family),
    /--s-head:"Roboto Slab", Georgia/,
  )
  assert.doesNotMatch(lookCss(look), /Roboto Slab/)
})

test('scriptsIn reads Arabic Extended-A as arabic', () => {
  assert.deepEqual(scriptsIn('\u08A0'), ['arabic'])
  assert.deepEqual(scriptsIn('\u0627'), ['arabic'])
})

test("textOf reads a field's label, placeholder and option labels", () => {
  const field = {
    id: 'f',
    kind: 'field',
    name: 'f',
    slot: {},
    props: {
      label: 'مرحبا',
      placeholder: 'Привет',
      options: [{ value: 'a', label: 'שלום' }],
    },
  }
  assert.deepEqual(scriptsIn(textOf(field)), ['cyrillic', 'arabic', 'hebrew'])
})

test("textOf reads the group of a select's option, which an optgroup draws", () => {
  const field = {
    id: 'f',
    kind: 'field',
    name: 'f',
    slot: {},
    props: {
      options: [{ value: 'a', label: 'a', group: 'שלום' }],
    },
  }
  assert.deepEqual(scriptsIn(textOf(field)), ['hebrew'])
})

test('nfd text finds its scripts', () => {
  assert.ok(scriptsIn('język'.normalize('NFD')).includes('latin-ext'))
  assert.ok(scriptsIn('ngôn ngữ'.normalize('NFD')).includes('vietnamese'))
})

test('textOf reads summary, busy, done and instance values, not the label a shape or an icon only says aloud', () => {
  const at = (kind: string, props: object, more: object = {}) =>
    textOf({ id: 'n', kind, name: 'n', slot: {}, props, ...more } as never)
  assert.equal(at('details', { summary: 'Ελλάδα' }), 'Ελλάδα')
  assert.equal(at('button', { label: 'Go', busy: 'Ελλάδα' }), 'Go Ελλάδα')
  assert.equal(at('button', { label: 'Go', done: 'Ελλάδα' }), 'Go Ελλάδα')
  assert.equal(at('shape', { label: 'Ελλάδα' }), '')
  assert.equal(at('icon', { label: 'Ελλάδα' }), '')
  assert.equal(
    at('instance', {}, { set: { title: 'Ελλάδα', n: 3, on: true } }),
    'Ελλάδα',
  )
})

test('checkSiteFont accepts 50-900.woff2 and 1-9.woff2', () => {
  for (const file of ['50-900.woff2', '1-9.woff2'])
    assert.ok(
      checkSiteFont({
        ...slab,
        files: [{ weight: [50, 900], style: 'normal', file }],
      }),
      file,
    )
})

test('fontBase "/f/" gives no // in a face url', () => {
  const css = fontFaceCss(['up:roboto-slab', 'cat:inter'], '/f/', held)
  assert.doesNotMatch(css, /\/\//)
  assert.match(css, /url\(\/f\/roboto-slab\/400-700\.woff2\)/)
})

test('two faces sharing a url but not a range are both emitted; an identical repeat is not', () => {
  const file = { weight: 400, style: 'normal', file: '400-arabic.woff2' }
  const font = {
    ...slab,
    files: [
      { ...file, range: 'U+0600-06FF' },
      { ...file, range: 'U+0750-077F' },
      { ...file, range: 'U+0750-077F' },
    ],
  }
  const css = fontFaceCss(['up:roboto-slab'], '/_fonts', {
    'roboto-slab': font,
  } as unknown as SiteFonts)
  assert.equal(css.match(/@font-face/g)!.length, 2)
})
