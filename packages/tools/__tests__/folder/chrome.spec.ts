import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { Node } from '@culmjs/core'
import { openProject } from '../../src/folder/project.ts'
import { chromeFolder, siteFolder } from '../cuj/kit.ts'
import { pageHeader } from '../fixtures/chrome-pkg/index.js'

const ids = (n: Node): string[] => [n.id, ...(n.children ?? []).flatMap(ids)]

test('siteFolder opens with no problems', async () => {
  const p = await openProject(await siteFolder())
  assert.deepEqual(p.loaded.problems, [])
})

test('chromeFolder opens with the header and footer blocks of chrome-pkg', async () => {
  const p = await openProject(await chromeFolder())
  assert.deepEqual(p.loaded.problems, [])
  const { header, footer, pages } = p.loaded.doc!
  assert.deepEqual(header!.origin, {
    block: 'page-header',
    version: 1,
    look: 'bar',
  })
  assert.deepEqual(footer!.origin, {
    block: 'page-footer',
    version: 1,
    look: 'simple',
  })
  assert.deepEqual(ids(header!), [
    'header',
    'header.bar',
    'header.name',
    'header.nav',
    'header.button',
  ])
  assert.deepEqual(ids(footer!), [
    'footer',
    'footer.bar',
    'footer.nav',
    'footer.note',
  ])
  assert.equal(pages.length, 3)
})

test('a spec can import a block of chrome-pkg, typed', () => {
  assert.equal(pageHeader.looks[0]!.id, 'bar')
})
