import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Look, SiteStyles } from '../../src/document/index.ts'
import { defaultSiteStyles } from '../../src/style/index.ts'
import { resolveStyles } from '../../src/style/resolveStyles.ts'

const look: Look = {
  id: 'l',
  name: 'L',
  family: 'Minimal',
  brand: '#2244aa',
  ink: '#111111',
  bg: '#ffffff',
  headingFont: 'sys:sans',
  bodyFont: 'sys:sans',
  corners: 4,
  dark: 'light',
}
const c = (id: string, value: `#${string}`) => ({ id, name: id, value })
const none = { colors: [], shadows: [] }

test('plug-in entries follow the site entries; a site entry with the same id wins', () => {
  const site: SiteStyles = {
    ...defaultSiteStyles(look),
    colors: [c('a', '#111111'), c('kit-x', '#222222')],
  }
  const out = resolveStyles(site, look, {
    colors: [c('kit-x', '#999999'), c('kit-y', '#333333')],
    shadows: [{ id: 'kit-sm', name: 'sm', value: 'soft' }],
  })
  assert.deepEqual(
    out.colors.map(x => [x.id, x.value]),
    [
      ['a', '#111111'],
      ['kit-x', '#222222'],
      ['kit-y', '#333333'],
    ],
  )
  assert.deepEqual(
    out.shadows.map(x => x.id),
    ['soft', 'strong', 'kit-sm'],
  )
  assert.equal(out.space, site.space)
})

test('with nothing to add the site comes back as it is', () => {
  const site = defaultSiteStyles(look)
  assert.equal(resolveStyles(site, look, none), site)
  assert.equal(
    resolveStyles(site, look, {
      colors: [],
      shadows: [{ id: 'soft', name: 'x', value: 'strong' }],
    }),
    site,
  )
})

test('a look value sits between the site and the plug-in; a look id no plug-in declares adds nothing', () => {
  const kit = {
    colors: [
      { id: 'kit-a', name: 'A', value: '#aaaaaa', darkValue: '#010101' },
      c('kit-b', '#bbbbbb'),
      c('kit-c', '#cccccc'),
    ] as SiteStyles['colors'],
    shadows: [{ id: 'kit-s', name: 'S', value: 'soft' as const }],
  }
  const withLook: Look = {
    ...look,
    styles: {
      colors: [
        { id: 'kit-a', value: '#a1a1a1' },
        { id: 'kit-b', value: '#b1b1b1', darkValue: '#020202' },
        { id: 'kit-c', value: '#c1c1c1' },
        { id: 'kit-zzz', value: '#999999' },
      ],
      shadows: [{ id: 'kit-s', value: 'strong' }],
    },
  }
  const site: SiteStyles = {
    ...defaultSiteStyles(withLook),
    colors: [c('kit-c', '#c2c2c2')],
  }
  const out = resolveStyles(site, withLook, kit)
  assert.deepEqual(
    out.colors.map(x => [x.id, x.name, x.value, x.darkValue]),
    [
      ['kit-c', 'kit-c', '#c2c2c2', undefined],
      // the look's pair replaces the plug-in's, so its dark value is not left behind
      ['kit-a', 'A', '#a1a1a1', undefined],
      ['kit-b', 'kit-b', '#b1b1b1', '#020202'],
    ],
  )
  assert.deepEqual(
    out.shadows.map(x => [x.id, x.value]),
    [
      ['soft', 'soft'],
      ['strong', 'strong'],
      ['kit-s', 'strong'],
    ],
  )
})

test('a look with no styles changes nothing', () => {
  const kit = { colors: [c('kit-a', '#aaaaaa')], shadows: [] }
  const out = resolveStyles(defaultSiteStyles(look), look, kit)
  assert.equal(out.colors[0]!.value, '#aaaaaa')
})

test('a site list that skipped validation does not throw when a plug-in adds styles', () => {
  const plugin = {
    colors: [c('kit-x', '#999999')],
    shadows: [{ id: 'kit-sm', name: 'sm', value: 'soft' as const }],
  }
  for (const colors of [[null], 'red', undefined] as never[]) {
    const site = { ...defaultSiteStyles(look), colors } as SiteStyles
    assert.doesNotThrow(() => resolveStyles(site, look, plugin), String(colors))
  }
})
