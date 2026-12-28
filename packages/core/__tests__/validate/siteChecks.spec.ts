import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  compilePage,
  compileSite,
  compileSubtree,
} from '../../src/compile/index.ts'
import type { Node, Problem, SiteDocument } from '../../src/document/index.ts'
import { plan } from '../../src/ops/index.ts'
import { createRegistry } from '../../src/registry/index.ts'
import { validateSite } from '../../src/validate/index.ts'
import { siteWith, text } from '../kit.ts'

const field = (id: string, props: Node['props']): Node => ({
  id,
  kind: 'field',
  name: id,
  slot: {},
  props,
})

/** One document each site check refuses, and the problem only that check gives. */
const BAD: [string, SiteDocument, string][] = [
  [
    'a motion',
    siteWith([text('t', 'Reed', { motion: 'x' as never })]),
    'Motion must be an object.',
  ],
  [
    'a tool',
    siteWith([text('t', 'Reed', { tool: { name: 'go', description: 'Go.' } })]),
    'It has a tool but nothing a tool can run (a component use cannot carry one; put it on a part).',
  ],
  [
    'a posted name',
    siteWith([
      {
        id: 'fm',
        kind: 'form',
        name: 'fm',
        slot: {},
        props: { formId: 'f' },
        children: [
          field('a', { name: 'name', label: 'N' }),
          field('b', { input: 'checkbox', label: 'Agree' }),
        ],
      },
    ]),
    'props.name',
  ],
  [
    // a surface keeps the list-shape refusal, so the row needs one only checkApp gives
    'a backend with an ftp address',
    siteWith([], { backends: [{ name: 'api', url: 'ftp://x.example.org' }] }),
    'A backend address is https://host[:port][/base], http://localhost[:port], or a path of this site such as /api, with no user name, query, fragment or wildcard.',
  ],
  [
    'an image outside its origins',
    siteWith(
      [
        {
          id: 'i',
          kind: 'image',
          name: 'i',
          slot: {},
          props: { src: 'https://y.example.org/a.png', alt: 'a' },
        },
      ],
      { origins: { img: ['https://x.example.org'] } },
    ),
    'The image address is outside the origins the site declares for images (https://y.example.org).',
  ],
]

/** Every site entry point: none may lose the site's own checks. */
const ENTRIES: [string, (doc: SiteDocument) => Problem[]][] = [
  ['validateSite', doc => validateSite(doc, createRegistry())],
  [
    'compilePage',
    doc => compilePage(doc, 'home', { registry: createRegistry() }).problems,
  ],
  [
    'compileSite',
    doc => compileSite(doc, { registry: createRegistry() }).problems,
  ],
  [
    'compileSubtree',
    doc =>
      compileSubtree(doc, 'home', doc.pages[0]!.root.id, {
        registry: createRegistry(),
      }).problems,
  ],
  [
    'plan',
    doc => {
      const r = plan(doc, createRegistry(), {
        site: 'Ada',
        key: 'k',
        baseRevision: 0,
        ops: [{ op: 'setText', tree: { page: 'home' }, id: 'x', text: 'x' }],
      })
      return r.ok ? [] : r.problems
    },
  ],
]

test('each site entry point runs the site checks a surface leaves out', () => {
  for (const [what, doc, problem] of BAD) {
    const at = structuredClone(doc)
    at.pages[0]!.root.children!.push(text('x', 'Edit me'))
    for (const [entry, run] of ENTRIES)
      assert.ok(
        run(at).some(p => p.message === problem || p.path === problem),
        `${entry} refuses ${what}`,
      )
  }
})
