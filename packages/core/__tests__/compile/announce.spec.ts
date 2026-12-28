import assert from 'node:assert/strict'
import test from 'node:test'
import {
  compilePage,
  compileSurface,
  validateSite,
  type Node,
  type SiteDocument,
} from '../../src/index.ts'
import { node, projectsList, sampleRegistry, siteWith, text } from '../kit.ts'
import { PROFILE, surfaceDoc } from '../surfaceKit.ts'

const registry = sampleRegistry()
const toast = (props: object, state: object): Node => ({
  ...node('app', 'column', [
    { ...node('toast', 'row', [text('t', 'Saved')]), props } as Node,
  ]),
  state: [{ name: 'saved', values: 'on-off', initial: 'off', ...state }],
})
const said = (w: Node, more: Partial<SiteDocument> = {}) =>
  validateSite(siteWith([w], more), registry).map(p => p.message)

test('a block that announces and a state that ends are marked, and bring their script', () => {
  const html = (w: Node) => {
    const r = compilePage(siteWith([w]), 'home', { registry })
    assert.ok(r.ok, JSON.stringify(!r.ok && r.problems))
    return r.html
  }
  const page = html(toast({ announce: true }, { lasts: 6000 }))
  assert.match(page, /data-s-saved="off" data-ls="saved:6000:off"/)
  assert.match(page, / data-say(=""|[ >])/)
  assert.ok(page.includes('document._Y'))
  assert.ok(!html(toast({}, {})).includes('document._Y'))
  for (const kind of ['row', 'column', 'grid', 'box'] as const)
    assert.match(
      html({
        ...node('b', kind, [text('w', 'Hi')]),
        props: { announce: true },
      } as Node),
      / data-say/,
      kind,
    )
  assert.match(
    html(text('w', '', { props: { runs: [{ text: 'Hi' }], announce: true } })),
    /<p[^>]* data-say/,
  )
})

test('what cannot be announced, or cannot end, says why', () => {
  assert.deepEqual(said(toast({ announce: true, alert: true }, {})), [
    'One block is either announced or an alert: remove one.',
  ])
  for (const lasts of [2999, 60001, 5000.5, '6000'])
    assert.deepEqual(said(toast({}, { lasts })), [
      'A state lasts 3000 to 60000 ms.',
    ])
  const list = projectsList()
  const row = list.children![0]!
  assert.ok(
    said(
      {
        ...list,
        live: { source: 'items', load: 'view', rows: 'rows' },
        children: [{ ...row, props: { ...row.props, announce: true } }],
      } as Node,
      {
        backends: [{ name: 'api', url: 'https://api.example.com' }],
        liveSources: [{ name: 'items', backend: 'api', path: '/items' }],
      },
    ).includes(
      'A live list draws its rows anew with each load, so a row cannot say what changed: put announce on a block around the list.',
    ),
  )
  const r = compileSurface(
    surfaceDoc(toast({ announce: true }, { lasts: 6000 })),
    { registry, profile: PROFILE },
  )
  assert.ok(!r.ok)
  assert.deepEqual(r.problems.map(p => p.message).sort(), [
    'A surface announces its own changes: remove announce.',
    'A surface runs no timer, so a state there cannot have lasts: set it back with a button.',
  ])
})
