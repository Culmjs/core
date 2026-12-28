import assert from 'node:assert/strict'
import test from 'node:test'
import {
  BACK_SCRIPT,
  TABS_SCRIPT,
  compilePage,
  type Node,
  type SiteDocument,
} from '../../src/index.ts'
import { counter, island, registryWith } from '../islandKit.ts'
import { node, sampleRegistry, siteWith, text } from '../kit.ts'

const shown = (field: string): Node =>
  ({
    ...node(`s${field}`, 'text'),
    props: {
      level: 'p',
      runs: [{ text: '', bind: { from: 'value', field } }],
    },
  }) as Node
const value = (name: string, keep: string, more: object = {}) => ({
  name,
  type: 'text',
  initial: '',
  keep,
  ...more,
})
const html = (
  children: Node[],
  values: object[],
  { more = {}, registry = sampleRegistry() } = {},
) => {
  const r = compilePage(
    siteWith(children, {
      backends: [{ name: 'api', url: 'https://api.example' }],
      values,
      ...more,
    } as Partial<SiteDocument>),
    'home',
    { registry },
  )
  assert.ok(r.ok, JSON.stringify(!r.ok && r.problems))
  return r.html
}

test('only a page that keeps a value between visits and runs the live script listens to the other tabs', () => {
  const visits = value('q', 'visits')
  assert.ok(html([shown('q')], [visits]).includes(TABS_SCRIPT))
  // the page shows another value: it still holds `q`, which its scripts may read
  assert.ok(
    html([shown('o')], [visits, value('o', 'view')]).includes(TABS_SCRIPT),
  )
  assert.ok(
    !html([], [visits]).includes(TABS_SCRIPT),
    'no live script, so nothing holds the value',
  )
  for (const keep of ['view', 'tab'])
    assert.ok(!html([shown('q')], [value('q', keep)]).includes(TABS_SCRIPT))
  assert.ok(
    !html(
      [shown('q')],
      [value('q', 'view'), value('key', 'tab', { secret: { backend: 'api' } })],
    ).includes(TABS_SCRIPT),
    'a secret is shared with no tab',
  )
})

test('only a page that holds a secret or a kept value looks again when Back brings it from the cache', () => {
  const secret = { secret: { backend: 'api' } }
  const has = (...values: object[]) =>
    html([shown('q')], [value('q', 'view'), ...values]).includes(BACK_SCRIPT)
  assert.ok(!has())
  assert.ok(has(value('a', 'tab')))
  assert.ok(has(value('a', 'visits')))
  assert.ok(has(value('a', 'view', secret)))
  assert.ok(has(value('a', 'tab', secret)))
  assert.ok(
    !html([], [value('a', 'tab', secret)]).includes(BACK_SCRIPT),
    'no live script, so nothing holds the value',
  )
})

test('a page that asks a source with cookies looks again too, from a block or an island; one with public live data does not', () => {
  const asks = (source: string) =>
    ({
      ...node('l', 'column', [text('t', 'x')]),
      live: { source, load: 'view' },
    }) as Node
  const has = (child: Node, cookies: boolean) => {
    const page = html([child], [], {
      more: {
        liveSources: [
          {
            name: 'items',
            backend: 'api',
            path: '/items',
            ...(cookies && { cookies }),
          },
          // the site has it, and this page asks it nothing
          { name: 'mine', backend: 'api', path: '/mine', cookies: true },
        ],
      },
      registry: registryWith(counter({ sources: ['items'] })),
    })
    assert.ok(page.includes('live.js'))
    return page.includes(BACK_SCRIPT)
  }
  for (const child of [asks('items'), island('a')]) {
    assert.ok(has(child, true))
    assert.ok(!has(child, false))
  }
})

test('an island that loads a source brings the live script, and the sharing with it', () => {
  const page = html([island('a')], [value('q', 'visits')], {
    more: { liveSources: [{ name: 'items', backend: 'api', path: '/items' }] },
    registry: registryWith(counter({ sources: ['items'] })),
  })
  assert.ok(page.includes('live.js'))
  assert.ok(page.includes(TABS_SCRIPT))
})
