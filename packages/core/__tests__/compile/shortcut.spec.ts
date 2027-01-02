import assert from 'node:assert/strict'
import { test } from 'node:test'
import { compilePage, validateSite, type Node } from '../../src/index.ts'
import { SHORTCUT_SCRIPT } from '../../src/scripts/index.ts'
import { found, n, surfaceDoc } from '../surfaceKit.ts'
import { node, sampleRegistry, siteWith } from '../kit.ts'

const reg = sampleRegistry()
const button = (props: Record<string, unknown>): Node =>
  ({ ...node('b', 'button'), props: { label: 'Go', ...props } }) as Node
const html = (props: Record<string, unknown>) => {
  const r = compilePage(siteWith([button(props)]), 'home', { registry: reg })
  assert.ok(r.ok, JSON.stringify(!r.ok && r.problems))
  return r.html
}

test('a button with a shortcut names its keys, and only a page with one carries the script', () => {
  for (const props of [{}, { link: { url: 'https://x.org/' } }]) {
    const page = html({ ...props, shortcut: 'mod+b' })
    assert.match(page, /aria-keyshortcuts="Control\+B Meta\+B"/)
    assert.ok(page.includes(SHORTCUT_SCRIPT))
    assert.ok(!html(props).includes('keyshortcuts'))
  }
})

test('a key without mod, one the browser or a text field needs, or another kind is refused', () => {
  const said = (w: Node) => validateSite(siteWith([w]), reg).map(p => p.path)
  assert.deepEqual(said(button({ shortcut: 'mod+k' })), [])
  for (const shortcut of ['b', 'mod+c', 'mod+w', 'mod+B', 'ctrl+b', true])
    assert.deepEqual(
      said(button({ shortcut })),
      ['props.shortcut'],
      `${shortcut}`,
    )
  assert.equal(
    said({ ...node('b', 'box'), props: { shortcut: 'mod+b' } } as Node).length,
    1,
  )
})

test('a surface runs no page script, so it refuses a shortcut', () => {
  assert.deepEqual(
    found(
      surfaceDoc(
        n('b', 'button', { props: { label: 'Go', shortcut: 'mod+b' } }),
      ),
    ).map(([, rule, id]) => [rule, id]),
    [['surface.trigger', 'b']],
  )
})
