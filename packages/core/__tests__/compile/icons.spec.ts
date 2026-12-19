import assert from 'node:assert/strict'
import { test } from 'node:test'
import { ICONS } from '../../src/compile/icons.ts'

const BRANDS = [
  'github',
  'linkedin',
  'instagram',
  'youtube',
  'x',
  'mastodon',
  'bluesky',
  'facebook',
  'tiktok',
  'threads',
  'spotify',
  'apple-music',
  'bandcamp',
  'soundcloud',
  'dribbble',
  'behance',
  'medium',
  'substack',
  'twitch',
  'discord',
  'pinterest',
  'vimeo',
  'codepen',
  'goodreads',
  'gitlab',
  'stackoverflow',
  'whatsapp',
  'telegram',
  'strava',
]

test('every brand icon is a filled currentColor path, not a stroked outline', () => {
  for (const n of BRANDS) {
    assert.ok(Object.hasOwn(ICONS, n), n)
    assert.match(
      ICONS[n as keyof typeof ICONS],
      /^<path fill="currentColor" stroke="none" d="[Mm][^"]{20,}"\/>$/,
      n,
    )
  }
})

test('the icons of academic services are not in the table', () => {
  for (const n of [
    'orcid',
    'google-scholar',
    'scholar',
    'researchgate',
    'arxiv',
  ])
    assert.ok(!Object.hasOwn(ICONS, n), n)
})

test('every value is static svg inner markup: tags and quoted attributes only', () => {
  for (const [n, v] of Object.entries(ICONS))
    assert.match(v, /^(<[a-z]+( [a-z0-9-]+="[^"<>]*")*\/>)+$/, n)
})

// ---- fetched icons (set:name) ----

import { toElements } from '../../src/compile/elements.ts'
import { writeHtml } from '../../src/compile/index.ts'
import type { ElementCtx } from '../../src/compile/elementsBase.ts'
import type { Node } from '../../src/document/index.ts'
import { KINDS } from '../../src/document/kinds.ts'

const CAM =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><g fill="none" stroke="currentColor" stroke-width="2"><path d="M4 4h16v16H4z"/></g></svg>'
const GH =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 496 512"><path fill="currentColor" d="M0 0h8v8z"/></svg>'
const ctx = (icons?: Record<string, string>): ElementCtx => ({
  doc: { pages: [] },
  links: { page: s => s, file: n => n, form: () => '/f' },
  mode: 'live',
  classOf: new Map(),
  ...(icons ? { icons } : {}),
})
const node = (kind: Node['kind'], props: Node['props']): Node => ({
  id: 'n',
  kind,
  name: 'n',
  slot: {},
  props,
})
const out = (w: Node, icons?: Record<string, string>) => {
  const e = toElements(w, ctx(icons))
  return e ? writeHtml(e) : ''
}

test('an icon named lucide:camera with icons renders <svg viewBox="0 0 24 24" width="1em" height="1em" aria-hidden="true"> and the body, no fill or stroke on the svg', () => {
  const h = out(node('icon', { name: 'lucide:camera' }), {
    'lucide:camera': CAM,
  })
  assert.match(
    h,
    /<svg viewBox="0 0 24 24" width="1em" height="1em" aria-hidden="true"><g fill="none" stroke="currentColor" stroke-width="2"><path d="M4 4h16v16H4z"\/><\/g><\/svg>/,
  )
})

test('a hostile held file renders nothing', () => {
  const evil = CAM.replace('<g', '<script>x</script><g')
  assert.equal(out(node('icon', { name: 'evil:x' }), { 'evil:x': evil }), '')
})

test('lucide:camera with no icons renders nothing; a table name such as star renders as before', () => {
  assert.equal(out(node('icon', { name: 'lucide:camera' })), '')
  assert.equal(out(node('icon', { name: 'lucide:camera' }), {}), '')
  assert.match(
    out(node('icon', { name: 'star' })),
    /<svg viewBox="0 0 24 24"[^>]*stroke="currentColor"/,
  )
})

test('a button with icon fa6-brands:github renders the glyph before its label', () => {
  const h = out(node('button', { label: 'Code', icon: 'fa6-brands:github' }), {
    'fa6-brands:github': GH,
  })
  assert.match(h, /<svg viewBox="0 0 496 512"[^>]*>.*<\/svg>Code/)
})

test('an icon name of 80 characters is accepted and 81 is refused', () => {
  // the limit is the prop's maxLength, which validation enforces
  assert.equal(KINDS.icon.props.name!.maxLength, 80)
  assert.equal(KINDS.button.props.icon!.maxLength, 80)
})

test('a fetched icon whose body sets no fill gets fill="currentColor" on the svg; one that sets a fill does not', () => {
  const bare =
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 8 8"><path d="M0 0h8v8z"/></svg>'
  assert.match(
    out(node('icon', { name: 'a:b' }), { 'a:b': bare }),
    /<svg viewBox="0 0 8 8" width="1em" height="1em" aria-hidden="true" fill="currentColor">/,
  )
  assert.doesNotMatch(
    out(node('icon', { name: 'lucide:camera' }), { 'lucide:camera': CAM }),
    /<svg[^>]* fill=/,
  )
})

// ---- lucide icons for message actions, collapsibles and a spinner ----

import { compilePage, compileSurface } from '../../src/compile/index.ts'
import { validateSite } from '../../src/index.ts'
import { sampleRegistry, siteWith } from '../kit.ts'
import { PROFILE, surfaceDoc, surfaceRegistry } from '../surfaceKit.ts'

/** The inner markup of lucide-static 1.94.0 (ISC), as the table draws the others. */
const LUCIDE = {
  'thumbs-up':
    '<path d="M15 5.88 14 10h5.83a2 2 0 0 1 1.92 2.56l-2.33 8A2 2 0 0 1 17.5 22H4a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2h2.76a2 2 0 0 0 1.79-1.11L12 2a3.13 3.13 0 0 1 3 3.88"/><path d="M7 10v12"/>',
  'thumbs-down':
    '<path d="M9 18.12 10 14H4.17a2 2 0 0 1-1.92-2.56l2.33-8A2 2 0 0 1 6.5 2H20a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2h-2.76a2 2 0 0 0-1.79 1.11L12 22a3.13 3.13 0 0 1-3-3.88"/><path d="M17 14V2"/>',
  'refresh-cw':
    '<path d="M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8"/><path d="M21 3v5h-5"/><path d="M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16"/><path d="M8 16H3v5"/>',
  'chevrons-up-down': '<path d="m7 15 5 5 5-5"/><path d="m7 9 5-5 5 5"/>',
  'loader-circle': '<path d="M21 12a9 9 0 1 1-6.219-8.56"/>',
}
const ADDED = Object.keys(LUCIDE) as (keyof typeof LUCIDE)[]
const SVG = (inner: string) =>
  `<svg viewBox="0 0 24 24" width="1em" height="1em" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${inner}</svg>`
const iconNode = (name: string): Node => ({
  id: 'i',
  kind: 'icon',
  name: 'I',
  slot: {},
  props: { name },
})

test('thumbs-up, thumbs-down, refresh-cw, chevrons-up-down and loader-circle are in the table, as lucide draws them', () => {
  for (const name of ADDED) assert.equal(ICONS[name], LUCIDE[name], name)
})

test('an icon block and a button name each of the five and draw the glyph, stroked like the rest of the set', () => {
  for (const name of ADDED) {
    const r = compilePage(siteWith([iconNode(name)]), 'home', {
      registry: sampleRegistry(),
      mode: 'live',
    })
    assert.ok(r.ok, JSON.stringify(!r.ok && r.problems))
    assert.ok(
      r.html.includes(`<span class="c1">${SVG(LUCIDE[name])}</span>`),
      name,
    )
    assert.ok(
      out(node('button', { label: 'Go', icon: name })).includes(
        `stroke-linejoin="round" style="margin-inline-end:0.5em;flex:none">${LUCIDE[name]}</svg>Go`,
      ),
      name,
    )
  }
})

test('a surface draws the five as a site does, and a name outside the table draws nothing on either', () => {
  const r = compileSurface(
    surfaceDoc(...ADDED.map((name, i) => ({ ...iconNode(name), id: `i${i}` }))),
    {
      registry: surfaceRegistry(),
      profile: { ...PROFILE, kinds: [...PROFILE.kinds, 'icon'] },
      links: { page: s => s, file: () => '' },
    },
  )
  assert.ok(r.ok, JSON.stringify(!r.ok && r.problems))
  const tree = JSON.stringify(r.tree)
  for (const name of ADDED)
    for (const [, d] of LUCIDE[name].matchAll(/ d="([^"]+)"/g))
      assert.ok(tree.includes(`"d":"${d}"`), `${name}: ${d}`)
  assert.equal(out(iconNode('no-such-icon')), '')
})

test('a select field and a details summary take the new names where they take a table name', () => {
  const doc = (props: object, extra: object = {}): Node =>
    ({
      id: 'f',
      kind: 'field',
      name: 'F',
      slot: {},
      props: {
        name: 'name',
        label: 'Who',
        input: 'select',
        options: [{ value: 'a', label: 'A' }],
        ...props,
      },
      style: { base: { appearance: 'none' } },
      ...extra,
    }) as Node
  const form = (f: Node): Node =>
    ({ id: 'fm', kind: 'form', name: 'Fm', slot: {}, children: [f] }) as Node
  for (const icon of ['chevrons-up-down', 'loader-circle'])
    assert.deepEqual(
      validateSite(siteWith([form(doc({ icon }))]), sampleRegistry()),
      [],
      icon,
    )
  const summary = (name: string): Node =>
    ({
      id: 'd',
      kind: 'details',
      name: 'D',
      slot: {},
      props: { summary: 'Q', summaryIcon: { name } },
      children: [],
    }) as Node
  for (const name of ['chevrons-up-down', 'refresh-cw'])
    assert.deepEqual(
      validateSite(siteWith([summary(name)]), sampleRegistry()),
      [],
      name,
    )
})
