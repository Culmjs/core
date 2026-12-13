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
