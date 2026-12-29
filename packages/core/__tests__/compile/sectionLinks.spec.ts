import assert from 'node:assert/strict'
import test from 'node:test'
import {
  compileSite,
  type Link,
  type Node,
  type SiteDocument,
} from '../../src/index.ts'
import { sectionOf } from '../../src/document/sections.ts'
import { silentLosses } from '../../src/measure/index.ts'
import { node, sampleRegistry, siteWith } from '../kit.ts'

const words = (id: string, level: string, link?: Link): Node => ({
  ...node(id, 'text'),
  props: { level, runs: [{ text: id, ...(link && { link }) }] },
})
/** A home page with links to `urls`, and a guide whose heading is `signing`. */
function site(urls: string[], more: Partial<SiteDocument> = {}): SiteDocument {
  const doc = siteWith(
    urls.map((url, i) => words(`l${i}`, 'p', { url })),
    more,
  )
  const home = doc.pages[0]!
  doc.pages.push({
    ...home,
    id: 'guide',
    title: 'Guide',
    slug: '/guide',
    root: node('groot', 'column', [
      words('signing', 'h2'),
      words('other', 'h2'),
    ]),
  })
  return doc
}
const built = (doc: SiteDocument) => {
  const r = compileSite(doc, { registry: sampleRegistry() })
  assert.deepEqual(r.problems, [])
  const page = (path: string) => r.files.find(f => f.path === path)!.content
  return { home: page('index.html'), guide: page('guide/index.html') }
}
const hrefs = (html: string) =>
  [...html.matchAll(/<a [^>]*?href="([^"]*)"/g)].map(m => m[1])

test('a link to a part of another page lands: the address gets the id that page writes, and the page writes it', () => {
  const { home, guide } = built(
    site(['/guide#signing', '/guide/#signing', '/guide?x=1#w-signing']),
  )
  assert.deepEqual(hrefs(home), [
    '/guide#w-signing',
    '/guide/#w-signing',
    '/guide?x=1#w-signing',
  ])
  assert.match(guide, /<h2[^>]* id="w-signing"/)
  // a part nobody links to has no id
  assert.ok(!guide.includes('id="w-other"'))
})

test('a filter, the top, a page that is not of the site and an outside address stay as written', () => {
  const urls = [
    '/guide#tag=living',
    '/guide#top',
    '/elsewhere#signing',
    'https://example.org/guide#signing',
  ]
  const doc = site(urls)
  const { home, guide } = built(doc)
  assert.deepEqual(hrefs(home), urls)
  assert.ok(!guide.includes('id="w-signing"'))
  assert.deepEqual(silentLosses(doc), [])
})

test('a link in the header gives the part an id, and the page may link to itself by its address', () => {
  const doc = site(['/#l0'])
  doc.header = {
    ...doc.header,
    children: [words('hl', 'p', { url: '/guide#other' })],
  }
  const { home, guide } = built(doc)
  assert.match(guide, /<h2[^>]* id="w-other"/)
  assert.match(home, /<p[^>]* id="w-l0"/)
})

test('a link to a part that is not there is reported with the page and the part', () => {
  const said = silentLosses(site(['/guide#gone', '/guide#signing']))
  assert.equal(said.length, 1)
  assert.equal(said[0]!.nodeId, 'l0')
  assert.equal(said[0]!.path, 'props.runs[0].link')
  assert.match(said[0]!.message, /"gone" on the page "\/guide"/)
})

const heading = (id: string, anchor: unknown, level = 'h2'): Node => {
  const w = words(id, level)
  return { ...w, props: { ...w.props, anchor } } as Node
}

test('a heading with an anchor has that address, from its own page and from another', () => {
  const doc = site([
    '/guide#old-history',
    '#here-too',
    '/guide#signing',
    '/guide#شروع-۲',
  ])
  doc.pages[1]!.root.children!.push(heading('fa', 'شروع-۲'))
  doc.pages[0]!.root.children!.push(heading('hh', 'here-too'))
  doc.pages[1]!.root.children!.push(heading('gh', 'old-history'))
  const { home, guide } = built(doc)
  assert.deepEqual(hrefs(home), [
    '/guide#old-history',
    '#here-too',
    '/guide#w-signing',
    '/guide#شروع-۲',
  ])
  assert.match(guide, /<h2[^>]* id="شروع-۲"/)
  assert.match(home, /<h2[^>]* id="here-too"/)
  assert.match(guide, /<h2[^>]* id="old-history"/)
  assert.deepEqual(silentLosses(doc), [])
})

test('an anchor and a link to it may be spelled in two ways, and encoded', () => {
  const at = encodeURIComponent('می‌خواهم')
  const doc = site([
    '/guide#می‌خواهم',
    `/guide#${at}`,
    `/guide#${at.toLowerCase()}`,
    '/guide#cafe\u0301',
    '#か\u3099',
    `#${encodeURIComponent('が')}`,
    // these name no heading, and stay as they are
    '#tag=a%20b',
    '#top',
    '/guide#%zz',
  ])
  doc.pages[0]!.root.children!.push(heading('hh', 'か\u3099'))
  doc.pages[1]!.root.children!.push(
    heading('ga', 'میخواهم'),
    heading('gb', 'caf\u00e9'),
  )
  const { home, guide } = built(doc)
  assert.deepEqual(hrefs(home), [
    '/guide#میخواهم',
    '/guide#میخواهم',
    '/guide#میخواهم',
    '/guide#caf\u00e9',
    '#が',
    '#が',
    '#tag=a%20b',
    '#top',
    '/guide#%zz',
  ])
  assert.match(home, /<h2[^>]* id="が"/)
  assert.match(guide, /<h2[^>]* id="caf\u00e9"/)
  assert.deepEqual(
    silentLosses(doc).map(f => /"([^"]*)"/.exec(f.message)![1]),
    ['%zz'],
  )
  // two spellings are one address
  const twice = site([])
  twice.pages[1]!.root.children!.push(
    heading('ga', 'caf\u00e9'),
    heading('gb', 'cafe\u0301'),
  )
  assert.deepEqual(
    compileSite(twice, { registry: sampleRegistry() }).problems.map(
      p => p.nodeId,
    ),
    ['gb'],
  )
})

test('a heading that needs its own id as well keeps both', () => {
  const doc = site(['/guide#gh', '/guide#old-history'])
  doc.pages[1]!.root.children!.push(heading('gh', 'old-history'))
  const { guide } = built(doc)
  assert.match(guide, /<h2[^>]* id="w-gh"[^>]*><span id="old-history"><\/span>/)
})

test('two pages may have the same anchor; one page may not, nor may an anchor be the id of another block, sit on a paragraph or repeat', () => {
  const problems = (build: (doc: SiteDocument) => void) => {
    const doc = site([])
    build(doc)
    return compileSite(doc, { registry: sampleRegistry() }).problems.map(
      p => `${p.nodeId} ${p.path}: ${p.message}`,
    )
  }
  const push = (doc: SiteDocument, page: number, ...nodes: Node[]) =>
    void doc.pages[page]!.root.children!.push(...nodes)
  assert.deepEqual(
    problems(d => {
      push(d, 0, heading('ha', 'setup'))
      push(d, 1, heading('gb', 'setup'))
    }),
    [],
  )
  for (const [build, id, message] of [
    [
      (d: SiteDocument) =>
        push(d, 1, heading('ga', 'setup'), heading('gb', 'setup')),
      'gb',
      /"ga" has the anchor "setup"/,
    ],
    [
      (d: SiteDocument) => push(d, 1, heading('ga', 'signing')),
      'ga',
      /has the id "signing"/,
    ],
    [
      (d: SiteDocument) => push(d, 1, heading('ga', 'setup', 'p')),
      'ga',
      /Only a heading/,
    ],
    ...['Setup', 'Старт', 'w-setup', 'top', 'a--b', 'a b', ''].map(
      bad =>
        [
          (d: SiteDocument) => push(d, 1, heading('ga', bad)),
          'ga',
          /lower-case letters/,
        ] as const,
    ),
  ] as const) {
    const said = problems(build)
    assert.equal(said.length, 1, JSON.stringify(said))
    assert.ok(said[0]!.startsWith(`${id} `), said[0])
    assert.match(said[0]!, message)
  }
})

test('a link to a part of its own page that is not there is reported, but not on a page with an island, which may write it', () => {
  assert.deepEqual(
    silentLosses(site(['#gone', '#l0', '#top', '#tag=x', '#culm-consent'])).map(
      p => p.nodeId,
    ),
    ['l0'],
  )
  const doc = site(['#gone'])
  doc.pages[0]!.root.children!.push(node('is', 'island'))
  assert.deepEqual(silentLosses(doc), [])
})

test('a part inside a repeat has no id, so a link to it is reported', () => {
  const doc = site(['/guide#row'])
  doc.pages[1]!.root.children!.push({
    ...node('rows', 'list', [node('row', 'box', [words('cell', 'p')])]),
    repeat: { source: 'items' },
  })
  assert.ok(silentLosses(doc).some(p => /links to "row"/.test(p.message)))
})

test('the anchor "main" is taken: the page writes that id on its content', () => {
  const doc = site([])
  Object.assign(doc.pages[1]!.root.children![0]!.props!, { anchor: 'main' })
  const r = compileSite(doc, { registry: sampleRegistry() })
  assert.match(r.problems[0]!.message, /not "top", "main"/)
})

test('an address with a very long run of slashes is read at once', () => {
  const doc = site([])
  const began = performance.now()
  assert.equal(sectionOf(`/a${'/'.repeat(200_000)}a#b`, doc.pages), undefined)
  assert.ok(performance.now() - began < 200)
})
