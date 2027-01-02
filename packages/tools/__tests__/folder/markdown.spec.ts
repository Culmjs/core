import test, { after } from 'node:test'
import assert from 'node:assert/strict'
import {
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  rm,
  writeFile,
} from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  compileSite,
  walk,
  type KeptPage,
  type Node,
  type PageReuse,
} from '@culmjs/core'
import { silentLosses } from '@culmjs/core/measure'
import { apply, restore } from '@culmjs/core/ops'
import {
  checkNotices,
  loadFiles,
  loadFolder,
  readFolder,
} from '../../src/folder/load.ts'
import {
  editFront,
  MD_LIMITS,
  readFront,
  readMarkdown,
} from '../../src/folder/markdown.ts'
import { loadPlugins } from '../../src/folder/plugins.ts'
import { fileStore } from '../../src/folder/store.ts'
import { openProject } from '../../src/folder/project.ts'
import { folderMcpOptions } from '../../src/cli/main.ts'
import { createMcpServer } from '../../src/mcp/server.ts'
import { connectClient } from '../mcp/serve.ts'

const made: string[] = []
after(async () => {
  for (const d of made.splice(0)) await rm(d, { recursive: true, force: true })
})

const LOOK = {
  id: 'plain',
  name: 'Plain',
  family: 'Minimal',
  brand: '#1d4ed8',
  ink: '#111111',
  bg: '#ffffff',
  headingFont: 'sys:sans',
  bodyFont: 'sys:sans',
  corners: 6,
  dark: 'light',
}
const HOME = {
  id: 'home',
  title: 'Home',
  slug: '/',
  root: { id: 'top', kind: 'column', children: [] },
}
const words = (id: string, level = 'p') => ({
  id,
  kind: 'text',
  props: { level, runs: [{ text: '' }] },
})
const setting = (key: string, part: string) => ({
  key,
  label: key,
  type: 'text',
  part,
  field: 'text',
})
const DOC = {
  id: 'doc',
  name: 'Doc',
  settings: [
    setting('title', 'head'),
    setting('lead', 'lead'),
    { key: 'body', label: 'Body', type: 'slot', part: 'body' },
  ],
  root: {
    id: 'doctop',
    kind: 'column',
    children: [
      words('head', 'h1'),
      words('lead'),
      { id: 'body', kind: 'column', children: [] },
    ],
  },
}
type Site = {
  pages?: Record<string, unknown>
  site?: Record<string, unknown>
  pieces?: Record<string, unknown>
}
const files = ({ pages = {}, site = {}, pieces = {} }: Site) =>
  new Map<string, string>([
    ['culm.json', '{ "plugins": [] }'],
    [
      'site.json',
      JSON.stringify({
        name: 'S',
        look: LOOK,
        pages: ['home.json', ...Object.keys(pages)],
        ...site,
      }),
    ],
    ['pages/home.json', JSON.stringify(HOME)],
    ...Object.entries(pages).map(
      ([k, v]) =>
        [`pages/${k}`, typeof v === 'string' ? v : JSON.stringify(v)] as const,
    ),
    ...Object.entries(pieces).map(
      ([k, v]) => [`pieces/${k}`, JSON.stringify(v)] as const,
    ),
  ])
async function load(s: Site) {
  const all = files(s)
  const { registry } = await loadPlugins('.', all)
  return { ...(await loadFiles(all, registry)), registry }
}
const T = '---\ntitle: T\n---\n' // the body starts at line 4
/** The blocks of a page of one Markdown body, without what the look decides. */
async function body(md: string, s: Site = {}) {
  const l = await load({ ...s, pages: { 'a.md': T + md, ...s.pages } })
  assert.deepEqual(l.problems, [])
  assert.deepEqual(l.notices, [])
  const page = l.doc!.pages.find(p => p.id === 'a')!
  return (
    page.root.kind === 'instance'
      ? page.root.children!
      : page.root.children![0]!.children!.slice(1)
  ).map(bare)
}
const bare = (n: Node): object => ({
  kind: n.kind,
  ...(n.props ? { props: n.props } : {}),
  ...(n.set ? { set: n.set } : {}),
  ...(n.children?.length ? { children: n.children.map(bare) } : {}),
})
const p = (...runs: object[]) => ({ kind: 'text', props: { level: 'p', runs } })
const refusals = async (s: Site) =>
  (await load(s)).problems.map(x => `${x.file}:${x.line} ${x.message}`)
test('each part of Markdown becomes the node a JSON page would hold', async () => {
  const h = (level: string, text: string, anchor: string) => ({
    kind: 'text',
    props: { level, runs: [{ text }], anchor },
  })
  assert.deepEqual(await body('# One\n\n## Pick a winner\n\nTwo\n---\n'), [
    h('h1', 'One', 'one'),
    h('h2', 'Pick a winner', 'pick-a-winner'),
    h('h2', 'Two', 'two'),
  ])
  assert.deepEqual(
    await body(
      'A **b *c*** ~~d~~ `e &lt; f` g\nh  \ni \\* &amp; [j **k**](https://x.org/?a=1&amp;b=2) <me@x.org>',
    ),
    [
      p(
        { text: 'A ' },
        { text: 'b ', style: { weight: 700 } },
        { text: 'c', style: { weight: 700, italic: true } },
        { text: ' ' },
        { text: 'd', style: { strike: true } },
        { text: ' ' },
        { text: 'e &lt; f', code: true },
        { text: ' g h' },
        { br: true },
        { text: 'i * & ' },
        { text: 'j ', link: { url: 'https://x.org/?a=1&b=2' } },
        {
          text: 'k',
          link: { url: 'https://x.org/?a=1&b=2' },
          style: { weight: 700 },
        },
        { text: ' ' },
        { text: 'me@x.org', link: { url: 'mailto:me@x.org' } },
      ),
    ],
  )
  const item = (...children: object[]) => ({ kind: 'column', children })
  assert.deepEqual(await body('- a\n  - b\n\n3. c\n\n   d\n4. e\n'), [
    {
      kind: 'list',
      props: { marker: 'disc' },
      children: [
        item(p({ text: 'a' }), {
          kind: 'list',
          props: { marker: 'disc' },
          children: [item(p({ text: 'b' }))],
        }),
      ],
    },
    {
      kind: 'list',
      props: { marker: 'decimal', start: 3 },
      children: [
        item(p({ text: 'c' }), p({ text: 'd' })),
        item(p({ text: 'e' })),
      ],
    },
  ])
  assert.deepEqual(await body('- [ ] a\n- [x] b\n'), [
    {
      kind: 'list',
      props: { marker: 'none' },
      children: [
        item(p({ text: '☐ ' }, { text: 'a' })),
        item(p({ text: '☑ ' }, { text: 'b' })),
      ],
    },
  ])
  const cell = (...runs: object[]) => ({
    kind: 'table-cell',
    ...(runs.length ? { children: [p(...runs)] } : {}),
  })
  assert.deepEqual(await body('| a | b |\n|---|--:|\n| `c\\|d` | |\n'), [
    {
      kind: 'column',
      children: [
        {
          kind: 'table',
          props: { header: true },
          children: [
            {
              kind: 'table-row',
              children: [cell({ text: 'a' }), cell({ text: 'b' })],
            },
            {
              kind: 'table-row',
              children: [cell({ text: 'c|d', code: true }), cell()],
            },
          ],
        },
      ],
    },
  ])
  assert.deepEqual(await body('> a\n> b\n\n***\n'), [
    {
      kind: 'column',
      props: { as: 'blockquote' },
      children: [p({ text: 'a b' })],
    },
    { kind: 'divider' },
  ])
  const code = (text: string, more = {}) => ({
    kind: 'text',
    props: { level: 'code', runs: [{ text }], ...more },
  })
  assert.deepEqual(
    await body(
      '```ts title="a &lt;b>.ts"\nlet a = "<b>&amp;"\n```\n\n```mermaid\nx\n```\n\n    y\n',
    ),
    [
      {
        kind: 'column',
        children: [
          p({ text: 'a <b>.ts' }),
          code('let a = "<b>&amp;"', { language: 'ts' }),
        ],
      },
      code('x'),
      code('y'),
    ],
  )
  assert.deepEqual(
    await body(
      '> [!NOTE] Order `does` not matter\n> Both.\n\n> [!TIP]\n> Go.\n',
    ),
    [
      {
        kind: 'column',
        children: [p({ text: 'Order does not matter' }), p({ text: 'Both.' })],
      },
      { kind: 'column', children: [p({ text: 'Tip' }), p({ text: 'Go.' })] },
    ],
  )
  assert.deepEqual(
    await body(
      '![A plan](../assets/a%20b.png)\n\n[![](../assets/c.png)](https://x.org)\n',
    ),
    [
      { kind: 'image', props: { assetId: 'a b.png', alt: 'A plan' } },
      {
        kind: 'image',
        props: { assetId: 'c.png', alt: '', link: { url: 'https://x.org' } },
      },
    ],
  )
  assert.deepEqual(
    await body(
      '```culm\n{ "id": "rule", "kind": "divider" } // mine\n```\n\n```culm\n{ "id": "u", "use": "../pieces/doc.json", "lead": "L" }\n```\n',
      { pieces: { 'doc.json': DOC } },
    ),
    [{ kind: 'divider' }, { kind: 'instance', set: { lead: 'L' } }],
  )
})

test('a set of tabs has the roles and the state of Culm, and adds no script of its own', async () => {
  const md =
    ':::tabs\n```bash npm\nnpm i\n```\n\n```bash title="x" pnpm\npnpm i\n```\n:::\n\nAfter\n'
  const l = await load({ pages: { 'a.md': T + md + '\n' + md } })
  assert.deepEqual(l.problems, [])
  const r = compileSite(l.doc!, { registry: l.registry }, { llms: true })
  assert.deepEqual(r.problems, [])
  // the open panel is read, as on the page
  const twin = r.files.find(f => /^a(\/index)?\.html\.md$/.test(f.path))!
    .content as string
  assert.match(twin, /npm i/)
  assert.doesNotMatch(twin, /pnpm i/)
  const html = r.files.find(
    f => f.path === 'a.html' || f.path === 'a/index.html',
  )!.content as string
  assert.equal(html.match(/role="tablist"/g)?.length, 2)
  assert.equal(html.match(/role="tab"/g)?.length, 4)
  assert.equal(html.match(/role="tabpanel"/g)?.length, 4)
  assert.equal(html.match(/aria-controls=/g)?.length, 4)
  // the state each set turns is its own
  assert.deepEqual([...new Set(html.match(/tabs\d(?==|:|&|")/g))].sort(), [
    'tabs1',
    'tabs2',
  ])
})

test('links go to the page of a .md file, a file, a part and an outside address', async () => {
  const [node] = (await body(
    '[a](guide/index.md) [b](./guide/index.md#limits) [c](/guide) [d](#x-y) [e](../assets/m%20n.pdf) [f](/guide#limits) [r][ref]\n\n[ref]: b.md\n\n## X y',
    {
      pages: {
        'guide/index.md': '---\ntitle: G\n---\n## Limits\n',
        'b.md': '---\ntitle: B\nslug: /elsewhere\n---\n',
      },
    },
  )) as [{ props: { runs: { link?: object }[] } }]
  assert.deepEqual(
    node.props.runs.flatMap(r => r.link ?? []),
    [
      { page: '/guide' },
      { url: '/guide#limits' },
      { page: '/guide' },
      { url: '#x-y' },
      { file: 'm n.pdf' },
      { url: '/guide#limits' },
      { page: '/elsewhere' },
    ],
  )
})

test('a link to an address with no page is told as in a JSON page, and one that something answers is kept', async () => {
  const said = async (href: string) => {
    const l = await load({
      pages: { 'a.md': `${T}[a](${href})`, 'b.md': T },
      site: { redirects: { '/old': '/b' } },
    })
    assert.deepEqual(l.problems, [])
    return silentLosses(l.doc!).map(p => {
      const { file, line, message } = l.map.locateProblem(p)
      return `${file}:${line} ${message}`
    })
  }
  const dead = (to: string) => [
    `pages/a.md:4 It links to "${to}", and the site has no such page that is on, so it is drawn as a link that goes nowhere.`,
  ]
  assert.deepEqual(await said('/instal'), dead('/instal'))
  assert.deepEqual(await said('/instal#part'), dead('/instal'))
  assert.deepEqual(await said('/instal?a=b'), dead('/instal'))
  for (const href of [
    '/b',
    '/b/',
    '/b?a=b',
    '/',
    '/old',
    '/feed.xml',
    '/assets/a.pdf',
    'https://x.org/instal',
  ])
    assert.deepEqual(await said(href), [], href)
})

test('a link to what can be no address of a page is a note at its line, and one that is unsafe is refused', async () => {
  const said = async (href: string) => {
    const l = await load({
      pages: { 'a.md': `${T}a\n\n[b](${href})`, 'b.md': T },
    })
    assert.deepEqual(l.problems, [], href)
    const all: Node[] = []
    walk(l.doc!.pages.find(p => p.id === 'a')!.root, w => void all.push(w))
    const runs = all.flatMap(w => (w.props?.runs as object[]) ?? [])
    return [checkNotices(l).map(n => `${n.file}:${n.line} ${n.message}`), runs]
  }
  for (const href of [
    '/About',
    '/API/users',
    '/my_page',
    '/~joe',
    '/v1.2/x',
    '/nope%20x',
    '/café',
    '/a//b',
    '/About/#part',
  ])
    assert.deepEqual(await said(href), [
      [
        `pages/a.md:6 It links to "${href}", which no page of the site can have as its address, so its words are drawn with no link. If another app answers there, write its full address (https:).`,
      ],
      [{ text: 'T' }, { text: 'a' }, { text: 'b' }],
    ])
  // these are said as in a JSON page
  for (const href of ['/nope/', '/home/#a', '/nope/?a=b'])
    assert.deepEqual((await said(href))[0], [], href)
  for (const href of ['/\\\\evil.example', '//evil.example', 'javascript:a'])
    assert.match(
      (await refusals({ pages: { 'a.md': `${T}[b](${href})` } })).join(),
      /^pages\/a\.md:4 A link goes to /,
      href,
    )
  const l = await load({ pages: { 'a.md': `${T}[b](/nope/)` } })
  assert.match(silentLosses(l.doc!)[0]!.message, /^It links to "\/nope", /)
})

test('a callout reads the link addresses given outside it, a column its side, a picture its own size, and an entity no character has a mark', async () => {
  const page = async (md: string) => {
    const l = await load({ pages: { 'a.md': T + md } })
    assert.deepEqual(l.problems, [])
    const all: Node[] = []
    walk(l.doc!.pages.find(p => p.id === 'a')!.root, w => void all.push(w))
    return all
  }
  const runs = (all: Node[]) =>
    all.flatMap(w => (w.props?.runs as { text: string; link?: object }[]) ?? [])
  for (const md of ['> [!NOTE]\n> [a][r]', '> [!NOTE] [t][r]\n> [a][r]'])
    assert.deepEqual(
      runs(await page(`${md}\n\n[r]: https://x.org\n`)).flatMap(
        r => r.link ?? [],
      ),
      [{ url: 'https://x.org' }],
      md,
    )
  const cells = await page('|a|b|c|d|\n|-|:-|:-:|-:|\n|1|2|3|4|\n')
  assert.deepEqual(
    cells
      .filter(w => w.style?.base?.textAlign)
      .map(w => w.style!.base!.textAlign),
    ['start', 'start', 'center', 'end', 'start', 'start', 'center', 'end'],
  )
  assert.equal(
    runs(await page('a&#0;b&#xD800;c&#x110000;d&#65;')).at(-1)!.text,
    'a\ufffdb\ufffdc\ufffddA',
  )
  // the first line of a fence is read by Culm alone
  assert.equal(
    runs(await page('```js title="a&#0;b&#xD800;c&#x110000;d"\nx\n```')).at(-2)!
      .text,
    'a\ufffdb\ufffdc\ufffdd',
  )
  assert.ok(
    runs(await page('> [!NOTE] the [t][r]\n> a\n\n[r]: https://x.org\n')).some(
      r => r.text === 'the t',
    ),
  )
  const image = (await page('![a](../assets/a.png)')).find(
    w => w.kind === 'image',
  )
  assert.deepEqual(image!.slot, { grow: 0, align: 'start' })
})

test('an anchor is one Culm takes, whatever the words of the heading are', async () => {
  const heads = [
    'Top',
    'Main',
    'W-2 forms',
    'Culm consent',
    'شروع سریع',
    'محدودیت‌ها',
    "What's new?",
    'Café crème',
    'Limits',
    'Limits',
    'Limits 2',
    // its number is taken by a heading of these very words
    'Part',
    'Part 2',
    'Part',
    'x'.repeat(90),
  ]
  const nodes = (await body(heads.map(h => `## ${h}`).join('\n\n'))) as {
    props: { anchor: string }
  }[]
  assert.deepEqual(
    nodes.map(n => n.props.anchor),
    [
      'section-top',
      'section-main',
      'section-w-2-forms',
      'section-culm-consent',
      'شروع-سریع',
      'محدودیتها',
      'whats-new',
      'cafe-creme',
      'limits',
      'limits-2',
      'limits-2-2',
      'part',
      'part-2',
      'part-3',
      'x'.repeat(50),
    ],
  )
})

test('a heading may give its own address, which no other heading takes and which moves none of theirs', async () => {
  const heads = async (...of: string[]) =>
    (
      (await body(of.map(h => `## ${h}`).join('\n\n'))) as {
        props: { anchor: string; runs: { text: string }[] }
      }[]
    ).map(n => [n.props.runs.map(r => r.text).join(''), n.props.anchor])
  assert.deepEqual(
    await heads(
      'شروع سریع {#quick-start}',
      'محدودیت‌ها',
      'Limits',
      'Old `limits` {#limits}',
      'Limits',
      // one that is words
      'Svelte \\{#if}',
      '`{#each}`',
      '{#key}',
    ),
    [
      ['شروع سریع', 'quick-start'],
      ['محدودیت‌ها', 'محدودیتها'],
      // its own is given to another, and the third keeps its number
      ['Limits', 'limits-3'],
      ['Old limits', 'limits'],
      ['Limits', 'limits-2'],
      ['Svelte {#if}', 'svelte-if'],
      ['{#each}', 'each'],
      ['{#key}', 'key'],
    ],
  )
})

test('a heading in any script has an address of its own letters, one for every spelling, and a Latin one is as it was', async () => {
  const heads = async (...of: string[]) =>
    (
      (await body(of.map(h => `## ${h}`).join('\n\n'))) as {
        props: { anchor: string }
      }[]
    ).map(n => n.props.anchor)
  assert.deepEqual(
    await heads(
      'クイックスタート ガイド',
      '二〇二四年の変更',
      'Быстрый СТАРТ',
      'हिन्दी में शुरू करें',
      'เริ่มต้น',
      'نسخهٔ ۲ از API',
      '۱۴۰۳',
      'Café و قهوه',
      '؟!',
      '🎉',
      '1',
    ),
    [
      'クイックスタート-ガイド',
      '二〇二四年の変更',
      'быстрый-старт',
      'हिन्दी-में-शुरू-करें',
      'เริ่มต้น',
      'نسخه-۲-از-api',
      '۱۴۰۳',
      'café-و-قهوه',
      'section',
      'section-2',
      '1',
    ],
  )
  // one heading, spelled in two ways: marks, a stretched letter, joiners, directions, a letter in one or two parts
  for (const [one, two] of [
    ['می‌شود', 'میشود'],
    ['کتاب', 'كتاب'.replace('ك', 'ک') + '\u200f'],
    ['سَلام', 'سلام'],
    ['ســلام', 'سلام'],
    ['שָׁלוֹם', 'שלום'],
    ['й', 'и\u0306'],
    ['が', 'か\u3099'],
    ['за́мок', 'замок'],
  ])
    assert.deepEqual(await heads(one!), await heads(two!), one)
  // one it gives itself is written as a link to it is read
  assert.deepEqual(await heads('A {#и\u0306}'), ['й'])
  assert.deepEqual(await heads('شروع', 'شروع', 'شروع 2'), [
    'شروع',
    'شروع-2',
    'شروع-2-2',
  ])
  // cut at 50, never through a letter of two halves
  const [long] = await heads('x' + '𠀀'.repeat(60) + 'я')
  assert.equal(long, 'x' + '𠀀'.repeat(24))
  // what was there before this rule
  assert.deepEqual(
    await heads(
      'Straße',
      'Smørrebrød',
      'İstanbul',
      'x² in µs',
      'ﬁne １',
      'Ångström',
    ),
    ['strasse', 'smorrebrod', 'istanbul', 'x2-in-s', 'fine-1', 'angstrom'],
  )
})

test('a letter of Latin that is no letter with an accent becomes plain letters, and any other stays', async () => {
  for (const [words, anchor] of [
    ['Işık İstanbul', 'isik-istanbul'],
    ['Straße STRAẞE', 'strasse-strasse'],
    ['Đà Nẵng, Ðà', 'da-nang-da'],
    ['Søren Ǿ łódź', 'soren-o-lodz'],
    ['Æon œuvre Þór', 'aeon-oeuvre-thor'],
    ['Ħal Ŋgai ŧ', 'hal-ngai-t'],
    ['Əli ɓera', 'əli-ɓera'],
    ['𝟏 step', '1-step'],
  ])
    assert.deepEqual(
      ((await body(`## ${words}`)) as { props: object }[]).map(n => n.props),
      [{ level: 'h2', runs: [{ text: words }], anchor }],
    )
})

test('a link or an address of its own typed with joiners, vowel points or in parts reaches the heading', async () => {
  const l = await load({
    pages: {
      'a.md': `${T}## می‌خواهم\n\n## x {#سَلا\u200cم}\n\n## が\n\n[1](#می‌خواهم) [2](#${encodeURIComponent('می‌خواهم')})\n`,
      'b.md':
        '---\ntitle: B\n---\n[1](a.md#می‌خواهم) [2](a.md#سَلام) [3](a.md#سلام) [4](a.md#か\u3099)\n',
    },
  })
  assert.deepEqual(l.problems, [])
  assert.deepEqual(
    silentLosses(l.doc!, l.data).filter(f => /links to/.test(f.message)),
    [],
  )
  const r = compileSite(l.doc!, { registry: l.registry })
  const hrefs = (p: string) =>
    [
      ...r.files
        .find(f => f.path === p)!
        .content.matchAll(/<a[^>]* href="([^"]*#[^"]*)"/g),
    ].map(m => m[1])
  assert.deepEqual(hrefs('a/index.html'), ['#میخواهم', '#میخواهم'])
  assert.deepEqual(hrefs('b/index.html'), [
    '/a#میخواهم',
    '/a#سلام',
    '/a#سلام',
    '/a#が',
  ])
})

test('a Persian heading is found by a link, encoded or not, the menu of the page, the twin, the search and the check', async () => {
  const at = 'شروع-سریع'
  const l = await load({
    pages: {
      'a.md': `${T}\`\`\`culm\n{ "kind": "menu", "props": { "which": "page" } }\n\`\`\`\n\n## شروع سریع\n\nWords here.\n\n[here](#${at})\n`,
      'b.md': `---\ntitle: B\n---\n[plain](a.md#${at}) [encoded](a.md#${encodeURIComponent(at)}) [small](a.md#${encodeURIComponent(at).toLowerCase()}) [slug](/a#${encodeURIComponent(at)}) [broken](a.md#%zz) [lost](a.md#نیست)\n`,
      'c.json': SEARCH,
    },
  })
  assert.deepEqual(l.problems, [])
  const r = compileSite(l.doc!, { registry: l.registry }, { llms: true })
  assert.deepEqual(r.problems, [])
  const file = (p: string) => r.files.find(f => f.path === p)!.content
  const a = file('a/index.html')
  assert.ok(a.includes(` id="${at}"`), a)
  // the menu and the link of the words
  assert.equal(a.split(`href="#${at}"`).length, 3)
  assert.equal(file('b/index.html').split(`href="/a#${at}"`).length, 5)
  assert.equal(file('b/index.html.md').split(`](</a#${at}>)`).length, 5)
  assert.ok(file('_culm/search.en.json').includes(`"u":"/a#${at}"`))
  assert.deepEqual(
    silentLosses(l.doc!, l.data)
      .map(f => /It links to "([^"]*)"/.exec(f.message)?.[1])
      .filter(Boolean),
    ['%zz', 'نیست'],
  )
})

test('a comment is left out wherever it stands, and no word of it reaches the site', async () => {
  const blocks = await body(
    [
      '<!-- SECRET\n\n## not a heading -->',
      'a <!-- SECRET --> b',
      '## Title <!-- SECRET -->',
      '- one\n- <!-- SECRET -->\n  two',
      '> [!NOTE] <!-- SECRET -->\n> x',
      '| a |\n|---|\n| <!-- SECRET --> |',
      ':::tabs\n<!-- SECRET -->\n```js A\n1\n```\n\n<!-- SECRET -->\n\n```js B\n2\n```\n\n:::',
      '<!--> <!-- SECRET -->',
      '```html\n<!-- kept -->\n```',
    ].join('\n\n'),
  )
  const said = JSON.stringify(blocks)
  assert.doesNotMatch(said, /SECRET|not a heading/)
  assert.match(said, /<!-- kept -->/)
  assert.match(said, /"Note"/)
  assert.equal(blocks.length, 7)
  // many that are not closed are looked for once
  const from = performance.now()
  await refusals({ pages: { 'a.md': T + '<!-- -->' + '<!--'.repeat(100_000) } })
  assert.ok(performance.now() - from < 3000)
})

const SEARCH = {
  id: 'c',
  title: 'C',
  slug: '/c',
  root: {
    id: 'ctop',
    kind: 'column',
    children: [
      {
        id: 'q',
        kind: 'field',
        props: { input: 'search', label: 'Search' },
      },
      {
        id: 'hits',
        kind: 'list',
        props: { search: { field: 'q' } },
        children: [
          {
            id: 'hit',
            kind: 'column',
            children: [
              {
                id: 'hittext',
                kind: 'text',
                props: {
                  level: 'p',
                  runs: [
                    {
                      text: '',
                      bind: { from: 'item', field: 'title' },
                      bindHref: { from: 'item', field: 'url' },
                    },
                  ],
                },
              },
            ],
          },
        ],
      },
    ],
  },
}
test('a comment that starts inside a line is left out to its end, over empty lines too, and code keeps its own', async () => {
  const md = [
    'Buy now. <!-- SECRET is 80%\n\nask SECRET\n\n- SECRET -->   Or later.',
    '## Title <!-- SECRET\n\nSECRET -->',
    '## Two <!-- SECRET\nSECRET -->',
    '- one <!-- SECRET\n\n  SECRET -->\n- two <!-- SECRET\n\nSECRET -->\n- three',
    '> quote <!-- SECRET\n>\n> SECRET -->',
    '| a |\n|---|\n| cell <!-- SECRET\n\nSECRET --> |',
    // what is code below it is code only once this is gone
    'x <!-- SECRET\n\n```\nSECRET -->',
    '```html\nkept1 <!-- kept2\n\nkept3 -->\n```',
    '`kept4 <!--` and \\<!-- kept5 --> y <!-- SECRET\n\nSECRET -->',
    '    kept6 <!-- kept7\n\n    kept8 -->',
    '**bold <!-- SECRET\n\nSECRET --> end',
    'last',
  ].join('\n\n')
  const l = await load({ pages: { 'a.md': T + md, 'c.json': SEARCH } })
  assert.deepEqual(l.problems, [])
  const r = compileSite(l.doc!, { registry: l.registry }, { llms: true })
  assert.deepEqual(r.problems, [])
  const file = (p: string) => r.files.find(f => f.path === p)!.content
  for (const f of [
    'a/index.html',
    'a/index.html.md',
    'llms-full.txt',
    '_culm/search.en.json',
  ]) {
    assert.doesNotMatch(file(f), /SECRET/, f)
    assert.match(file(f), /Or later/, f)
    assert.match(file(f), /three/, f)
  }
  for (let i = 1; i <= 8; i++)
    assert.ok(file('a/index.html').includes(`kept${i}`), `${i}`)
  // a line after it is still named by its own number
  assert.deepEqual(
    await refusals({
      pages: { 'a.md': `${T}a <!-- x\n\ny --> b\n\n<br>\n` },
    }),
    [
      'pages/a.md:8 HTML is not read in a Markdown page: "<br>". Use a culm block for it.',
    ],
  )
  // many that may each hide a fence
  assert.deepEqual(
    await refusals({
      pages: { 'a.md': T + 'a <!-- x\n\n- ` -->\n\n'.repeat(40) },
    }),
    [],
  )
  const from = performance.now()
  await refusals({
    pages: { 'a.md': T + 'a <!-- x\n\n` -->\n\n'.repeat(20_000) },
  })
  // about 5 s here and over 10 on a slow machine; read anew from each comment, it would take minutes
  assert.ok(performance.now() - from < 30_000, `${performance.now() - from}`)
})

test('a page with comments that go over lines is the page without them, and its lines keep their numbers', async () => {
  const site = {
    text: {},
    slugOf: () => undefined,
    hasPage: () => false,
    answers: () => false,
  }
  const read = (md: string) =>
    readMarkdown('pages/a.md', readFront(`${T}${md}\n\n<br>`), site)
  for (const md of [
    '> [!NOTE] Title@\n> body@ x',
    '> [!NOTE] Title@ more\n> body\n>\n> - li@',
    '> quote@ rest\n> more@\n>\n> second@ x',
    '## Gamma@ {#gamma-id}\n\n## Delta@',
    'one@ two\nthree@ four',
    '- one@\n- two@ x\n  more\n- three',
    '| a | b |\n|---|---|\n| c@ | d |\n| e | f@ x |',
    '[a@ b](https://x.org) and **c@ d**',
  ])
    for (const hidden of ['S', 'S\nS', 'S\n\nS', 'S\n>\n> S', 'S `\n\n- S\n']) {
      const typed = md.replaceAll('@', ` <!-- ${hidden} -->`)
      const [r, plain] = [read(typed), read(md.replaceAll('@', ''))]
      const said = (x: typeof r) =>
        JSON.stringify(x.parsed.value).replace(/ +/g, ' ').replace(/ "/g, '"')
      assert.equal(said(r), said(plain), typed)
      assert.doesNotMatch(said(r), /\\u000b/)
      assert.deepEqual(
        r.problems.map(p => p.line),
        [`${T}${typed}\n\n<br>`.split('\n').length],
        typed,
      )
    }
})

test('a heading keeps no blank before a comment that its address follows', async () => {
  const [head] = (await body('## Alpha <!-- c --> {#alpha-id}\n')) as {
    props: object
  }[]
  assert.partialDeepStrictEqual(head!.props, {
    anchor: 'alpha-id',
    runs: [{ text: 'Alpha' }],
  })
})

test('a comment with an end is never refused, however many each hide a fence, and code between them keeps its own', async () => {
  const site = {
    text: {},
    slugOf: () => undefined,
    hasPage: () => false,
    answers: () => false,
  }
  const read = (md: string) =>
    readMarkdown('pages/a.md', readFront(T + md), site)
  for (const hidden of [
    '`SECRET\n\nSECRET',
    'SECRET\n\n```\nSECRET',
    'SECRET\n\n- SECRET',
  ])
    for (const [times, pad] of [
      [40, 2500],
      [160, 170],
      [900, 500],
    ] as const) {
      const from = performance.now()
      const r = read(
        Array.from(
          { length: times },
          (_, i) =>
            `a${i} <!-- ${hidden} --> z${i}\n\n${i % 9 ? '' : `\`\`\`html\nkept${i} <!-- k -->\n\`\`\`\n\n`}${'word '.repeat(pad / 5)}\n\n`,
        ).join(''),
      )
      assert.deepEqual(r.problems, [])
      const said = JSON.stringify(r.parsed.value)
      assert.doesNotMatch(said, /SECRET/)
      for (const i of [0, 9, 36])
        assert.ok(said.includes(`kept${i} <!-- k -->`))
      for (let i = 0; i < times; i++)
        assert.ok(said.includes(`"a${i} z${i}"`), `z${i}`)
      assert.ok(performance.now() - from < 5000, `${performance.now() - from}`)
    }
})

test('the comments of a page are found in a time that grows with its length', () => {
  const site = {
    text: {},
    slugOf: () => undefined,
    hasPage: () => false,
    answers: () => false,
  }
  for (const unit of ['\\', '\\\\<!--', '\\<!--', '<!--', '<!-- x\n\n'])
    // in paragraphs, in a fence, and in one text that is too long to read
    for (const [start, line] of [
      ['a ', '\n\n'],
      ['```\n<!--', '\n'],
      ['a <!--', ''],
    ] as const) {
      const row = unit.repeat(5000 / unit.length) + line
      const md = `${T}${start}${row.repeat(20)}`
      const from = performance.now()
      readMarkdown('pages/a.md', readFront(md), site)
      const took = performance.now() - from
      assert.ok(took < 1500, `${JSON.stringify(unit + line)} ${took}`)
    }
})

test('a picture may have a comment on its line, and a heading one after its own address', async () => {
  const [picture, head] = (await body(
    '![a](../assets/x.png) <!-- note -->\n\n## Install {#ins} <!-- one --> <!-- two -->\n',
  )) as { kind: string; props: { anchor?: string; runs?: object } }[]
  assert.equal(picture!.kind, 'image')
  assert.equal(head!.props.anchor, 'ins')
  assert.deepEqual(head!.props.runs, [{ text: 'Install' }])
})

test('the search index and a link follow the address a heading gives itself', async () => {
  const l = await load({
    pages: {
      'a.md': `${T}## شروع {#start}\n\nWords here.\n\n[there](#start)\n`,
      'b.md': '---\ntitle: B\n---\n[there](a.md#start)\n',
      'c.json': SEARCH,
    },
  })
  assert.deepEqual(l.problems, [])
  const r = compileSite(l.doc!, { registry: l.registry }, { llms: true })
  assert.deepEqual(r.problems, [])
  const file = (p: string) => r.files.find(f => f.path === p)!.content
  assert.match(file('a/index.html'), /<h2[^>]* id="start"/)
  assert.match(file('_culm/search.en.json'), /"u":"\/a#start"/)
  assert.match(file('a/index.html.md'), /\n## شروع\n/)
  assert.match(file('b/index.html.md'), /\[there\]\(<\/a#start>\)/)
})

test('a "code" piece may hold a button that copies the code of its fence', async () => {
  const l = await load({
    site: { markdown: { code: 'pieces/code.json' } },
    pieces: {
      'code.json': {
        id: 'code',
        name: 'Code',
        settings: [{ key: 'body', label: 'Body', type: 'slot', part: 'words' }],
        root: {
          id: 'codetop',
          kind: 'column',
          children: [
            {
              id: 'copy',
              kind: 'button',
              props: { label: 'Copy', done: 'Copied' },
              on: [{ on: 'click', do: { copy: 'words' } }],
            },
            { id: 'words', kind: 'column', children: [] },
          ],
        },
      },
    },
    pages: {
      'a.md': `${T}\`\`\`js\nlet a = 1\n\`\`\`\n\n\`\`\`js\nlet b = 2\n\`\`\`\n`,
    },
  })
  assert.deepEqual(l.problems, [])
  const r = compileSite(l.doc!, { registry: l.registry })
  assert.deepEqual(r.problems, [])
  const html = r.files.find(f => f.path === 'a/index.html')!.content
  // each button names the box of its own fence
  const named = [...html.matchAll(/data-s-on="click:copy:([^"]+)"/g)].map(
    m => m[1],
  )
  assert.equal(new Set(named).size, 2, html.slice(html.indexOf('<body')))
  for (const id of named) assert.ok(html.includes(`id="${id}"`), id)
})

test('the pieces of "markdown" draw the page, and what the front matter says is a key of the page or a setting of the layout', async () => {
  const slot = { key: 'body', label: 'Body', type: 'slot', part: 'body' }
  const box = (id: string, ...parts: string[]) => ({
    id,
    settings: [...parts.map(k => setting(k, `${id}${k}`)), slot],
    root: {
      id: `${id}top`,
      kind: 'column',
      children: [
        ...parts.map(k => words(`${id}${k}`)),
        { id: 'body', kind: 'column', children: [] },
      ],
    },
  })
  const pieces = {
    'doc.json': DOC,
    'wide.json': box('wide', 'lead'),
    'code.json': box('code', 'title'),
    'callout.json': box('callout', 'type'),
    'tab.json': {
      id: 'tab',
      settings: [setting('label', 'tabtop')].map(s => ({
        ...s,
        field: 'label',
      })),
      root: {
        id: 'tabtop',
        kind: 'button',
        props: { label: 'Tab', icon: 'star' },
        style: { base: { radius: 3 }, current: { bg: 'accentSoft' } },
      },
    },
  }
  const site = {
    markdown: {
      layout: 'pieces/doc.json',
      code: 'pieces/code.json',
      callout: 'pieces/callout.json',
      tab: 'pieces/tab.json',
      text: { h2: 'section', p: 'body' },
    },
    styles: {
      text: [
        { id: 'section', name: 'Section', decl: { size: 24 } },
        { id: 'body', name: 'Body', decl: { size: 16 } },
      ],
    },
  }
  const l = await load({
    site,
    pieces,
    pages: {
      'guide/a.md':
        '---\ntitle: T\nlead: "Most: merge"\ngroup: Guides\ninMenu: false\ncache: 60\njsonLd: {"@type": "Thing"}\n---\n## H\n\nW\n\n```js title="t.js"\nx\n```\n\n> [!WARNING] C\n> D\n\n:::tabs\n```js One\n1\n```\n```js Two\n2\n```\n:::\n',
      'b.md': '---\ntitle: B\nlayout: pieces/wide.json\nlead: L\n---\n',
    },
  })
  assert.deepEqual(l.problems, [])
  const [, a, b] = l.doc!.pages
  assert.deepEqual(
    { ...a, root: undefined },
    {
      id: 'guidea',
      slug: '/guide/a',
      title: 'T',
      group: 'Guides',
      inMenu: false,
      cache: 60,
      jsonLd: { '@type': 'Thing' },
      icon: '',
      on: true,
      inFooter: false,
      root: undefined,
    },
  )
  assert.equal(a!.root.component, 'doc')
  assert.deepEqual(a!.root.set, { title: 'T', lead: 'Most: merge' })
  const [h, w, code, callout, tabs] = a!.root.children!
  assert.equal(h!.props!.textStyle, 'section')
  assert.equal(w!.props!.textStyle, 'body')
  assert.deepEqual([code!.component, code!.set], ['code', { title: 't.js' }])
  // it has no setting for the title, so the title stands in its words
  assert.deepEqual(
    [callout!.component, callout!.set],
    ['callout', { type: 'warning' }],
  )
  assert.deepEqual(
    callout!.children!.map(x => x.props!.runs),
    [[{ text: 'C' }], [{ text: 'D' }]],
  )
  const tab = tabs!.children![0]!.children![1]!
  assert.deepEqual(tab.props, { label: 'Two', icon: 'star', tabs: 'tab' })
  assert.deepEqual(tab.style, pieces['tab.json'].root.style)
  assert.equal(b!.root.component, 'wide')
  const r = compileSite(l.doc!, { registry: l.registry })
  assert.deepEqual(r.problems, [])
})

test('what a Markdown page cannot hold is refused at its line', async () => {
  for (const [md, line, message] of [
    [
      'a\n\n<details>\nx\n</details>\n',
      6,
      /^HTML is not read in a Markdown page: "<details>"\. Use a culm block for it\.$/,
    ],
    ['a\nb <b onclick="x()">c</b>\n', 5, /"<b onclick="x\(\)">"/],
    ['## A <img src=x onerror=y>\n', 4, /HTML is not read/],
    ['a\n\n<!-- open\n\nb\n', 6, /^This comment has no end: add "-->"/],
    [
      '<!-- a\nb --> words\n',
      5,
      /^Words on the last line of a comment are not read: "words"\. Put them on the next line\.$/,
    ],
    ['<!-- a --><b>x</b>\n', 4, /HTML is not read in a Markdown page: "<b>"/],
    ['## A {#Top}\n', 4, /^"\{#Top\}" is no address of a heading: 1 to 64/],
    ['## A {#a b}\n', 4, /^"\{#a b\}" is no address of a heading/],
    ['x <!-- never\n\ny\n', 4, /^This comment has no end: add "-->"/],
    ['a\n\n- x\n- b **c <!-- never** d\n', 7, /^This comment has no end/],
    // it would end inside the code
    [
      'x <!-- never\n\n```html\n<!-- kept -->\n```\n',
      4,
      /^This comment has no end/,
    ],
    [
      '<!-- never\n\n```html\n<!-- kept -->\n```\n',
      4,
      /^This comment has no end/,
    ],
    ['## A <!-- never\n', 4, /^This comment has no end/],
    ['> [!NOTE] A <!-- never\n> b\n', 4, /^This comment has no end/],
    ['## A {#main}\n', 4, /is no address of a heading/],
    ['## A {#b}\n\n## C {#b}\n', 6, /has the anchor "b" on this page already/],
    ['> a\n>\n> - b\n> - <i>c</i>\n', 7, /HTML is not read/],
    ['| a |\n|---|\n| b |\n| <br> |\n', 7, /HTML is not read/],
    ['> [!NOTE] <b>x</b>\n> y\n', 4, /HTML is not read/],
    ['> [!NOTE] x\n> <b>y</b>\n', 5, /HTML is not read/],
    [
      'x\n\n[a](../api/store.md)\n',
      6,
      /^This link points at "\.\.\/api\/store\.md", which is no page of the site\.$/,
    ],
    [
      '[a](javascript:alert(1))\n',
      4,
      /^A link goes to .* not to "javascript:alert\(1\)"\.$/,
    ],
    ['[a](JaVaScRiPt:alert(1))\n', 4, /not to "JaVaScRiPt/],
    ['[a](javascript&#58;alert(1))\n', 4, /not to "javascript:alert\(1\)"/],
    ['[a](<&#1;javascript:alert(1)>)\n', 4, /A link goes to/],
    ['<javascript:alert(1)>\n', 4, /not to "javascript/],
    ['[a][r]\n\n[r]: javascript:alert(1)\n', 4, /not to "javascript/],
    ['[a](data:text/html,x)\n', 4, /not to "data:/],
    ['[a](//evil.org)\n', 4, /not to "\/\/evil\.org"/],
    ['[a](\\\\\\\\evil.org)\n', 4, /A link goes to/],
    [
      '![a](https://evil.org/x.png)\n',
      4,
      /^This picture is at "https:\/\/evil\.org\/x\.png"\./,
    ],
    ['![a](//evil.org/x.png)\n', 4, /^This picture is at/],
    ['![a](../assets/../../x.png)\n', 4, /^This picture is at/],
    ['![a](data:image/svg+xml,x)\n', 4, /^This picture is at/],
    [
      'a ![b](../assets/x.png)\n',
      4,
      /^A picture stands in a paragraph of its own/,
    ],
    ['a\n\n:::note\nb\n:::\n', 6, /^Only ":::tabs" is read here/],
    [':::tabs\n```js A\n1\n```\n:::\n', 4, /two fences of code or more/],
    ['[a](/\\evil.org)\n', 4, /A link goes to/],
    [':::tabs\n```js A\n1\n```\n', 4, /^Only ":::tabs"/],
    [
      ':::tabs\n```js A\n1\n```\n```\n2\n```\n:::\n',
      8,
      /ends its first line with the word/,
    ],
    ['a\n\n```culm\n{\n  "kind": oops\n}\n```\n', 8, /^Invalid JSON: /],
    ['```culm\n{\n  "kind": "marquee"\n}\n```\n', 6, /"marquee"/],
  ] as const) {
    const l = await load({ pages: { 'a.md': T + md } })
    const [first] = l.problems
    assert.ok(first, md)
    assert.match(first.message, message, md)
    assert.deepEqual([first.file, first.line], ['pages/a.md', line], md)
    assert.ok(!l.doc || first.nodeId, md)
  }
  // a CRLF file has the same lines
  assert.deepEqual(
    await refusals({
      pages: { 'a.md': (T + 'a\n\n<hr>\n').replace(/\n/g, '\r\n') },
    }),
    [
      'pages/a.md:6 HTML is not read in a Markdown page: "<hr>". Use a culm block for it.',
    ],
  )
})

test('a text, a table, a page or a nesting past its limit is refused at its line, in one sentence', async () => {
  const at = (body: string) => refusals({ pages: { 'a.md': T + body } })
  const long = 'a'.repeat(MD_LIMITS.text)
  const marks = '_x='.repeat(MD_LIMITS.marks)
  const held = await at(`${marks}\n\nb`)
  assert.deepEqual(held, [])
  assert.deepEqual(await at(`a\n\n${long}b\n`), [
    'pages/a.md:6 This text has 20,001 characters with its marks and addresses; a paragraph, a heading or a cell is read up to 20,000, and draws 5,000. Split it with an empty line.',
  ])
  assert.doesNotMatch((await at(long)).join(), /This text has/)
  const many =
    /^pages\/a\.md:(\d+) This text has 101 groups of "\*", "_" or "~"/
  for (const [body, line] of [
    [`a\n\n${marks}_`, 6],
    [`# ${marks}_`, 4],
    [`> - a\n> - ${marks}_`, 5],
    [`|a|\n|-|\n|b|\n|${marks}_|`, 7],
    [`> [!NOTE] ${marks}_\n> a`, 4],
    [`> [!NOTE]\n> ${marks}_`, 5],
  ] as const)
    assert.equal(many.exec((await at(body)).join())?.[1], String(line), body)
  assert.deepEqual(
    await at(
      `a\n\n${'a|'.repeat(80)}\n${'-|'.repeat(80)}\n${'a|\n'.repeat(80)}`,
    ),
    [
      'pages/a.md:6 This table has about 6,642 cells; one holds 2,000 at most. Make smaller tables of it.',
    ],
  )
  const page = 'a\n\n'.repeat(MD_LIMITS.file / 3)
  assert.deepEqual(await at(page), [
    'pages/a.md:1 This page has 500,015 characters; a Markdown page holds 500,000 at most. Make two pages of it.',
  ])
  assert.deepEqual(await at(`[a](/${'b'.repeat(2000)})`), [
    'pages/a.md:4 This address has more than 2,000 characters.',
  ])
  const deep = (line: number) => [
    `pages/a.md:${line} This is nested more than 10 deep. Put fewer lists, quotes or styles inside each other.`,
  ]
  for (const n of [11, 1200, 20_000]) {
    assert.deepEqual(await at(`a\n\n${'> '.repeat(n)}b`), deep(6))
    assert.deepEqual(await at(`a\n\n${'- '.repeat(n)}b`), deep(6))
  }
  // each callout is read anew, and still counts
  const callouts = Array.from(
    { length: 60 },
    (_, i) => `${'> '.repeat(i + 1)}[!NOTE]`,
  )
  assert.match(
    (await at(callouts.join('\n'))).join(),
    /nested more than 10 deep/,
  )
  assert.deepEqual(await at('```culm\n' + '[\n'.repeat(5000) + '\n```'), [
    'pages/a.md:205 Invalid JSON: it is nested more than 200 deep, so put fewer blocks inside each other.',
  ])
  assert.deepEqual(
    await refusals({
      pages: {
        'a.md': `---\ntitle: T\njsonLd: {"a":${'['.repeat(20_000)}${']'.repeat(20_000)}}\n---\n`,
      },
    }),
    ['pages/a.md:3 The value of "jsonLd" is nested more than 200 deep.'],
  )
  // what a page cannot draw, but the reader can hold, is told by the page itself
  assert.match(
    (await at(`${'- '.repeat(8)}b`)).join(),
    /^pages\/a\.md:4 .*more than 12 deep/,
  )
})

test('a list item or a quote that is too long, or a quote broken too often, is refused at its line', async () => {
  const at = (body: string) => refusals({ pages: { 'a.md': T + body } })
  const lines = (line: string, n: number) =>
    line.repeat(Math.ceil(n / line.length))
  const long = (line: number) =>
    new RegExp(
      `^pages/a\\.md:${line} This list item or quote has [\\d,]+ characters; one holds 50,000 at most\\. Make several of it, or put a part of it outside\\.$`,
    )
  for (const [body, line] of [
    [`- a\n${lines('b\n', 50_000)}`, 4],
    [`a\n\n1. a\n2. b\n${lines('b\n', 50_000)}`, 7],
    [`- a\n${lines('\n  b\n', 50_000)}`, 4],
    [`- a\n${lines('  - b\n', 90_000)}`, 4],
    [`a\n\n${lines('> b\n', 50_001)}`, 6],
    [`> - a\n${lines('b\n', 50_000)}`, 4],
    [`> [!NOTE]\n${lines('> b\n', 110_000)}`, 4],
  ] as const) {
    const said = await at(body)
    assert.equal(said.length, 1, said.join('\n').slice(0, 300))
    assert.match(said[0]!, long(line))
  }
  // what follows is read again, at its own line
  const after = await at(`- a\n${lines('b\n', 50_000)}\n<b>x</b>\n`)
  assert.match(after[1]!, /^pages\/a\.md:25006 HTML is not read/)
  // a list of many items is no long item
  assert.doesNotMatch(
    (await at(lines(`- ${'a'.repeat(300)}\n`, 100_000))).join(),
    /This list item or quote/,
  )
  // many short lines take as long as many characters
  assert.deepEqual(await at(`a\n\n- a\n- a\n${'b\n'.repeat(1000)}`), [
    'pages/a.md:7 This list item or quote has 1,001 lines; one holds 1,000 at most. Make several of it, or put a part of it outside.',
  ])
  assert.deepEqual(await at(`- a\n${'b\n'.repeat(999)}`), [])
  const broken = (n: number) => `a\n\n${'> a\nb\n'.repeat(n)}`
  assert.deepEqual(await at(broken(51)), [])
  assert.deepEqual(await at(broken(52)), [
    'pages/a.md:6 This quote goes on 51 times after a line with no ">". Put ">" before each of its lines.',
  ])
  // each of these is a quote of its own
  assert.deepEqual(await at('> a\n# b\n'.repeat(60)), [])
})

test('code in a list keeps its tabs', async () => {
  const l = await load({
    pages: { 'a.md': `${T}- a\n\n  \`\`\`\n  all:\n  \tcc a.c\n  \`\`\`\n` },
  })
  const all: Node[] = []
  walk(l.doc!.pages.find(p => p.id === 'a')!.root, w => void all.push(w))
  const code = all.find(w => w.props?.level === 'code')!
  assert.deepEqual(code.props!.runs, [{ text: 'all:\n\tcc a.c' }])
})

test('a text that changes its style too often is refused at its line, in the words of a writer', async () => {
  const said = (body: string) => refusals({ pages: { 'a.md': T + body } })
  const names = (n: number) => '`a_b` and '.repeat(n)
  const why = (line: number, what: string, n: number, then: string) => [
    `pages/a.md:${line} This ${what} changes its style too often: ${n} pieces of code, bold, italic, links or line breaks, and about 25 fit with words between them. ${then}`,
  ]
  const item = 'Split it into two items.'
  for (const [body, ...rest] of [
    [names(26), 4, 'paragraph', 26, 'Split it into two paragraphs or a list.'],
    [
      `> a\n\n${'**a** _b_ [c](/) ~~d~~ '.repeat(7)}`,
      6,
      'paragraph',
      28,
      'Split it into two paragraphs or a list.',
    ],
    [
      `a\n\n## ${names(26)}`,
      6,
      'heading',
      26,
      'Make it short and plain, and put the rest in a paragraph below it.',
    ],
    [`- a\n- ${names(26)}`, 5, 'list item', 26, item],
    // the box of a task is one more
    [`- [x] ${names(25)}`, 4, 'list item', 25, item],
    [`- [x] ${names(26)}`, 4, 'list item', 26, item],
    [
      `|a|\n|-|\n|b|\n|${names(26)}|`,
      7,
      'table cell',
      26,
      'Split it into two cells or rows, or write the table as a list.',
    ],
  ] as [string, number, string, number, string][])
    assert.deepEqual(await said(body), why(...rest), body.slice(0, 12))
  for (const body of [
    names(25),
    `## ${names(25)}`,
    `- ${names(25)}`,
    `|a|\n|-|\n|${names(25)}|`,
    `- [x] ${names(24)}`,
  ])
    assert.deepEqual(await said(body), [], body.slice(0, 12))
})

test('a text that is too long is refused at its line, in the words of a writer', async () => {
  const said = (body: string) => refusals({ pages: { 'a.md': T + body } })
  const long = (n: number) => 'a'.repeat(n)
  for (const [head, line, what, then] of [
    ['a\n\n', 6, 'paragraph', 'Split it into two paragraphs or a list.'],
    [
      '## ',
      4,
      'heading',
      'Make it short and plain, and put the rest in a paragraph below it.',
    ],
    ['- a\n- ', 5, 'list item', 'Split it into two items.'],
    [
      '|a|\n|-|\n|',
      6,
      'table cell',
      'Split it into two cells or rows, or write the table as a list.',
    ],
  ] as const) {
    assert.deepEqual(await said(head + long(5000)), [], what)
    assert.deepEqual(await said(head + long(5001)), [
      `pages/a.md:${line} This ${what} is too long: 5,001 characters, and 5,000 fit. ${then}`,
    ])
  }
  // the box of a task has two characters
  assert.deepEqual(await said(`- [ ] ${long(4998)}`), [])
  assert.deepEqual(await said(`- [ ] ${long(4999)}`), [
    'pages/a.md:4 This list item is too long: 5,001 characters, and 5,000 fit. Split it into two items.',
  ])
  // both faults are told once
  assert.equal((await said('`a_b` and '.repeat(1000))).length, 1)
})

test('a mark in code, in an address or inside a word is not counted, and one beside them is', async () => {
  const counted = async (body: string) =>
    /This text has ([\d,]+) groups/.exec(
      (await refusals({ pages: { 'a.md': T + body } })).join(),
    )?.[1]
  const names = 'snake_case_name a__b نام_خانوادگی 1_000, '.repeat(100)
  assert.deepEqual(await refusals({ pages: { 'a.md': T + names } }), [])
  assert.deepEqual(
    await refusals({ pages: { 'a.md': `${T}|a|\n|-|\n|${names}|\n` } }),
    [],
  )
  for (const body of [
    '`snake_case` '.repeat(300),
    '`a * b ~ c` '.repeat(300),
    '``a ` _b`` '.repeat(300),
    '[a](/b_/_c) '.repeat(300),
    '\\_ '.repeat(300),
  ])
    assert.equal(await counted(body), undefined, body.slice(0, 12))
  // what looks like code and is none, and marks beside code
  for (const body of [
    '\\`_x=\\` '.repeat(101),
    '`' + '_x= '.repeat(101),
    '[a](/`x) _x= '.repeat(101),
    '`a_b` _x= '.repeat(101),
    'a_b *x= '.repeat(101),
    '[_x=](/a) '.repeat(101),
  ])
    assert.equal(await counted(body), '101', body.slice(0, 12))
})

test('a JSON page nested too deep is refused at its line, not by the stack', async () => {
  const page = (n: number) =>
    `{"id":"a","title":"A","slug":"/a","root":\n${'{"id":"x","kind":"column","children":[\n'.repeat(n)}${']}'.repeat(n)}}`
  for (const n of [150, 3000, 100_000])
    assert.deepEqual(await refusals({ pages: { 'a.json': page(n) } }), [
      'pages/a.json:101 Invalid JSON: it is nested more than 200 deep, so put fewer blocks inside each other.',
    ])
  // as deep as a site may allow, and more
  assert.match(
    (await refusals({ pages: { 'a.json': page(90) } })).join(),
    /more than 12 deep/,
  )
})

test('the time to read a page grows in a line with its length, whatever is repeated in it', () => {
  const site = {
    text: {},
    slugOf: () => undefined,
    hasPage: () => false,
    answers: () => true,
  }
  /** The least of three reads, in time of this process alone. */
  const cost = (body: string) =>
    Math.min(
      ...[1, 2, 3].map(() => {
        const from = process.cpuUsage()
        readMarkdown('pages/a.md', readFront(T + body), site)
        const { user, system } = process.cpuUsage(from)
        return user + system
      }),
    )
  const fill = (part: string, n: number) =>
    part.repeat(Math.ceil(n / part.length)).slice(0, n)
  const SIZE = 10_000
  /** Eight times the length is about eight times the time; a square would give 64. The room on both sides is for a busy computer. */
  const inLine = (name: string, body: (n: number) => string, n: number) => {
    // what is slow stays slow; what the computer did meanwhile does not
    for (let again = 2; ; again--) {
      const one = cost(body(n))
      const eight = cost(body(n * 8))
      if (eight < one * 24) return eight
      assert.ok(again, `${name}: ${one} and ${eight}`)
    }
  }
  // texts as full of marks as one may be, the slowest that are read
  const worst = (unit: string, n: number) => {
    const marks = unit.match(/[*_~]+/g)!.length
    return fill(`${unit.repeat(MD_LIMITS.marks / marks)}\n\n`, n)
  }
  const UNITS = ['~a~~ ', '~~a~ ', '__a_ ', '***a** ', 'x=***', '_x=', '0)***']
  let most = 0
  for (const unit of UNITS) {
    most = Math.max(most, inLine(unit, n => worst(unit, n), SIZE) / 2)
  }
  // marks that are not counted, alone and before as many as may be
  for (const unit of ['a_', '`_` ', '`***x` ', '\\_ '])
    for (const marks of ['', '***x='.repeat(MD_LIMITS.marks - 1)]) {
      const text = marks + fill(unit, MD_LIMITS.text - marks.length - 9)
      // from one whole paragraph to eight
      inLine(unit, n => fill(`${text}\n\n`, n), text.length + 2)
    }
  // the lines of one item, or of one quote, just under what it may hold
  const item = (head: string, line: string) => (n: number) =>
    head + fill(line, n - head.length)
  for (const [name, body] of [
    ['an item', item('- a\n', `${'b'.repeat(49)}\n`)],
    ['a numbered item', item('1. a\n', `${'b'.repeat(49)}\n`)],
    ['an item in a quote', item('> - a\n', `> ${'b'.repeat(49)}\n`)],
    ['an item with paragraphs', item('- a\n', `\n  ${'b'.repeat(98)}\n`)],
  ] as const)
    inLine(name, body, 6000)
  // and past it: no time at all
  for (const unit of ['b\n', 'b'.repeat(25) + '\n', '> b\nc\n'])
    for (const head of ['- a\n', '1. a\n- a\n', '> - a\n', '> [!NOTE]\n> a\n'])
      assert.ok(
        cost(item(head, unit)(MD_LIMITS.file - 99)) < most,
        `${head}${unit}`,
      )
  // lists and rules that take turns: the lines ahead are gone through once
  for (const unit of ['- - -\n', '- a\n+ a\n', '> b\n# c\n'])
    inLine(unit, n => fill(unit, n), SIZE)
  // on one line they are refused, in less time than those took
  for (const unit of UNITS)
    assert.ok(cost(fill(unit, MD_LIMITS.text)) < most, `${unit}, one text`)
  for (const unit of [
    ...UNITS,
    '<!--',
    '<!-- ',
    '> ',
    '- a\n> ',
    ':::tabs\n\n',
  ])
    assert.ok(cost(fill(unit, SIZE * 4)) < most, unit)
  // the whole of a comment was searched from each of its starts
  assert.ok(cost(fill('<!--', MD_LIMITS.file - 99)) < most, 'a long comment')
  assert.ok(
    cost(`${'a|'.repeat(9000)}\n${'-|'.repeat(9000)}\n${'a|\n'.repeat(7000)}`) <
      most,
    'a wide table',
  )
  const from = process.cpuUsage()
  assert.equal(
    readFront(`---\ntitle: a${' '.repeat(200_000)}b\n---\n`).problems.length,
    0,
  )
  assert.ok(process.cpuUsage(from).user < most, 'a line of spaces')
})

test('front matter, the list of pages and the pieces are refused at their place', async () => {
  const one = async (md: string, more: Site = {}) =>
    refusals({ ...more, pages: { 'a.md': md } })
  assert.deepEqual(await one('---\ntitle: T\n\n# x\n'), [
    'pages/a.md:1 The front matter is not closed: add a line of three dashes.',
  ])
  assert.deepEqual(await one('# x\n'), [
    'pages/a.md:1 A Markdown page starts with its title: "title: …" between two lines of three dashes.',
  ])
  assert.deepEqual(await one('---\ntitle:\n---\n# x\n'), [
    'pages/a.md:1 A Markdown page starts with its title: "title: …" between two lines of three dashes.',
  ])
  assert.deepEqual(await one('---\ntitle: T\nlead: L\n---\n'), [
    'pages/a.md:3 "lead" is no key of a page, and this page has no layout that could take it.',
  ])
  const pieces = {
    'doc.json': DOC,
    'bare.json': { root: { id: 'b', kind: 'column' } },
  }
  assert.deepEqual(
    await one('---\ntitle: T\nled: L\n---\n', {
      pieces,
      site: { markdown: { layout: 'pieces/doc.json' } },
    }),
    [
      'pages/a.md:3 "led" is no key of a page and no setting of pieces/doc.json.',
    ],
  )
  assert.deepEqual(await one('---\ntitle: T\nroot: x\n- a\n---\n'), [
    'pages/a.md:3 "root" is no key of a page, and this page has no layout that could take it.',
    'pages/a.md:4 A line of the front matter is "key: value", with the value on the same line.',
  ])
  assert.deepEqual(await one('---\ntitle: T\ngroup: "a" b\ntitle: U\n---\n'), [
    'pages/a.md:3 The value of "group" starts as JSON and is not JSON on one line. Put a text that starts with a quote or a bracket in double quotes.',
    'pages/a.md:4 "title" is written twice.',
  ])
  // the checks of every page, at the line of the key
  assert.deepEqual(await one('---\ntitle: 12\n---\n'), [
    'pages/a.md:2 A page title must be text.',
  ])
  assert.deepEqual(
    await one('---\ntitle: T\nlayout: pieces/bare.json\n---\n', { pieces }),
    [
      'pages/a.md:3 The layout pieces/bare.json has no slot for the words of the page.',
    ],
  )
  assert.deepEqual(
    await one(T, {
      pieces,
      site: {
        markdown: {
          layout: 'pieces/none.json',
          tab: 'pieces/doc.json',
          color: 1,
          text: { h7: 'x' },
        },
      },
    }),
    [
      'site.json:1 The piece file pieces/none.json is missing.',
      'site.json:1 The tab pieces/doc.json must be a button with a text setting "label" of its own.',
      'site.json:1 "markdown" has no key "color".',
      'site.json:1 A key of "text" is one of these, and its value is the id of a text style of the site.',
    ],
  )
  const all = files({})
  all.set('pages/guide/old.md', T)
  const { registry } = await loadPlugins('.', all)
  assert.deepEqual(
    (await loadFiles(all, registry)).problems.map(x => x.message),
    ['pages/guide/old.md is not in the "pages" list of site.json.'],
  )
})

test('two pages whose paths have the same letters have ids of their own', async () => {
  const l = await load({
    pages: {
      'a-b.md': T,
      'ab.md': T,
      'home.md': T,
      'index.md': '---\ntitle: I\nslug: /i\n---\n',
    },
  })
  assert.deepEqual(l.problems, [])
  const ids = l.doc!.pages.map(x => x.id)
  assert.equal(new Set(ids).size, 5)
  assert.ok(
    ids.slice(1).every(id => /^x[a-z0-9]{12}$/.test(id)),
    ids.join(),
  )
})

test('a Persian page is right to left, with its words as they are', async () => {
  const l = await load({
    site: { languages: [{ code: 'en' }, { code: 'fa', dir: 'rtl' }] },
    pages: {
      'fa.md':
        '---\ntitle: راهنما\nlang: fa\n---\n## شروع سریع\n\nسلام **دنیا**، `npm i`.\n\n- یک\n- دو\n',
    },
  })
  assert.deepEqual(l.problems, [])
  const r = compileSite(l.doc!, { registry: l.registry })
  assert.deepEqual(r.problems, [])
  const html = r.files.find(f => f.path.startsWith('fa'))!.content as string
  assert.match(
    html,
    /<html[^>]* lang="fa"[^>]* dir="rtl"|<html[^>]* dir="rtl"[^>]* lang="fa"/,
  )
  assert.ok(!html.includes('<script'), 'Markdown adds no script')
  assert.match(html, /<h2[^>]* id="شروع-سریع"[^>]*>شروع سریع/)
})

test('escaped HTML is words on the page, and the search index holds only what is drawn', async () => {
  const l = await load({
    pages: {
      'a.md':
        '---\ntitle: T\ndescription: undrawnwords\n---\n## H\n\n&lt;img src=x onerror=alert(1)&gt; \\<b> `<i>`\n\n[link](https://x.org/addresswords "titlewords")\n\n[d]: https://x.org/defwords "deftitle"\n\n> [!NOTE] Calloutwords\n> x\n\n```ts title="f.ts" infowords\ncodewords\n```\n\n```culm\n{ "id": "c", "kind": "divider", "name": "jsonwords" }\n```\n',
      'b.md': '---\ntitle: Hiddenpage\nsearch: false\n---\nsecretwords\n',
      'home2.json': {
        id: 'home2',
        title: 'H',
        slug: '/find',
        root: {
          id: 'hr',
          kind: 'column',
          children: [
            {
              id: 'q',
              kind: 'field',
              props: { input: 'search', label: 'Find' },
            },
            {
              id: 'hits',
              kind: 'list',
              props: { search: { field: 'q' } },
              children: [
                {
                  id: 'hit',
                  kind: 'column',
                  children: [
                    {
                      id: 'hitt',
                      kind: 'text',
                      props: {
                        level: 'p',
                        runs: [
                          { text: '', bind: { from: 'item', field: 'title' } },
                        ],
                      },
                    },
                  ],
                },
              ],
            },
          ],
        },
      },
    },
  })
  assert.deepEqual(l.problems, [])
  const r = compileSite(l.doc!, { registry: l.registry })
  assert.deepEqual(r.problems, [])
  const page = r.files.find(
    f => /^a(\.|\/)/.test(f.path) && f.path.endsWith('.html'),
  )!.content as string
  assert.ok(page.includes('&lt;img src=x onerror=alert(1)&gt;'), page)
  assert.ok(
    !/<img|<b>|<i>|onerror="|titlewords|deftitle|defwords|infowords/.test(page),
  )
  const index = r.files
    .filter(f => /search/.test(f.path) && !f.path.endsWith('.js'))
    .map(f => String(f.content))
    .join('\n')
  assert.match(index, /codewords/)
  assert.match(index, /Calloutwords/)
  assert.doesNotMatch(
    index,
    /undrawnwords|addresswords|titlewords|defwords|deftitle|infowords|jsonwords|NOTE|secretwords|Hiddenpage/,
  )
})

const FIXTURES = fileURLToPath(
  new URL('../fixtures/markdown/', import.meta.url),
)
async function lattice(): Promise<Record<string, string>> {
  const names = (await readdir(FIXTURES, { recursive: true }))
    .filter(n => n.endsWith('.md'))
    .sort()
  assert.equal(names.length, 14)
  return Object.fromEntries(
    await Promise.all(
      names.map(async n => [
        n.split(sep).join('/'),
        await readFile(join(FIXTURES, n), 'utf8'),
      ]),
    ),
  )
}

test('the 14 pages of a real guide build, and every block names the line its words are on', async () => {
  const pages = await lattice()
  const layout = structuredClone(DOC)
  layout.settings.unshift(setting('nav', 'nav'), setting('summary', 'lead'))
  layout.root.children.unshift(words('nav'))
  const l = await load({
    pages,
    pieces: { 'doc.json': layout },
    site: { markdown: { layout: 'pieces/doc.json' } },
  })
  assert.deepEqual(l.problems, [])
  assert.deepEqual(l.notices, [])
  const r = compileSite(l.doc!, { registry: l.registry })
  assert.deepEqual(r.problems, [])
  let checked = 0
  for (const page of l.doc!.pages.slice(1)) {
    const file = l.map.pageFile(page.id)!
    const lines = pages[file.slice('pages/'.length)]!.split('\n')
    walk(page.root, n => {
      const runs = n.props?.runs as { text?: string }[] | undefined
      const word = runs?.[0]?.text && /[A-Za-z0-9]+/.exec(runs[0].text)?.[0]
      if (n.kind !== 'text' || !word) return
      const at = l.map.locate({ page: page.id }, n.id)!
      assert.equal(at.file, file)
      // a code text is placed at its fence, and its words start on the next line that has any
      const here = lines.slice(
        at.line - 1,
        at.line + (n.props!.level === 'code' ? 3 : 0),
      )
      assert.ok(here.join('\n').includes(word), `${file}:${at.line} ${word}`)
      checked++
    })
  }
  assert.ok(checked > 400, String(checked))
})

test('an edit of the words of a Markdown page makes that page alone again, and each page is the one of a fresh build', async () => {
  const pages = {
    'a.md': T + 'One\n',
    'b.md': '---\ntitle: B\n---\nSee [a](a.md).\n',
    'c.md': '---\ntitle: C\n---\nAlone\n',
  }
  const kept = new Map<string, KeptPage>()
  const build = async (s: Site, reuse?: PageReuse) => {
    const l = await load(s)
    assert.deepEqual(l.problems, [])
    return compileSite(l.doc!, { registry: l.registry }, { reuse })
  }
  const reuse: PageReuse = {
    salt: '',
    get: k => kept.get(k),
    set: (k, v) => void kept.set(k, v),
  }
  await build({ pages }, reuse)
  // an address is known to every page, so a new one makes them all again
  for (const [a, again] of [
    [T + 'Two\n', 1],
    ['---\ntitle: T\nslug: /moved\n---\nTwo\n', 4],
  ] as const) {
    const s = { pages: { ...pages, 'a.md': a } }
    const r = await build(s, reuse)
    assert.equal(r.reused, 4 - again)
    assert.deepEqual(r.files, (await build(s)).files)
  }
})

// ---------------------------------------------------------------- the writer

test('a line of the front matter is edited in place, and reads back as what was set', () => {
  const md = '---\r\ntitle: Old\r\n\r\ngroup: G\r\n---\r\n# x\r\n'
  for (const title of [
    'New',
    'true',
    '12',
    '-3.5',
    ' spaced ',
    '"quoted" words',
    '[a]',
    '{',
    'a: b # c',
    'two\nlines',
    '',
    '---',
  ]) {
    const out = editFront(md, { title, group: undefined, on: false })
    const f = readFront(out)
    assert.deepEqual(f.problems, [], title)
    assert.deepEqual(
      Object.fromEntries([...f.fields].map(([k, v]) => [k, v.value])),
      { title, on: false },
    )
    assert.ok(out.endsWith('---\r\n# x\r\n'))
    assert.ok(!/[^\r]\n/.test(out))
  }
  assert.equal(editFront(md, { title: 'New' }), md.replace('Old', 'New'))
  // every end of a line a page may have, and more than one of them
  for (const own of [
    md.replaceAll('\r\n', '\r'),
    md.replace('G\r\n', 'G\n'),
    `\uFEFF${md}`,
  ])
    assert.equal(editFront(own, { title: 'New' }), own.replace('Old', 'New'))
})

test('a page with no front matter gets one, and its words stay as they are', () => {
  for (const body of ['# x\n\nWords.\n', '# x', '# x\r\n\r\n---\r\ny\r\n']) {
    const f = readFront(editFront(body, { title: 'New' }))
    assert.deepEqual(f.problems, [])
    assert.equal(f.fields.get('title')?.value, 'New')
    assert.equal(f.body, body.replaceAll('\r\n', '\n'))
    // with nothing to say there is none
    assert.equal(editFront(body, { title: undefined }), body)
  }
})

async function store(s: Site) {
  const dir = await mkdtemp(join(tmpdir(), 'culm-md-'))
  made.push(dir)
  for (const [f, t] of files(s)) {
    await mkdir(dirname(join(dir, f)), { recursive: true })
    await writeFile(join(dir, f), t)
  }
  const { files: read } = await readFolder(dir)
  const { registry } = await loadPlugins(dir, read)
  const st = await fileStore(dir, registry)
  const run = async (op: object) => {
    const h = (await st.head('s')) as { revision: number }
    return apply(st, registry, {
      site: 's',
      baseRevision: h.revision,
      key: Math.random().toString(36),
      ops: [op],
    } as never)
  }
  return {
    dir,
    run,
    back: async (to: number) => {
      const h = (await st.head('s')) as { revision: number }
      return restore(st, registry, {
        site: 's',
        baseRevision: h.revision,
        key: 'back',
        to,
      } as never)
    },
    head: async () => ((await st.head('s')) as { revision: number }).revision,
    text: (f: string) => readFile(join(dir, f), 'utf8'),
    load: () => loadFolder(dir, registry),
  }
}

test('setPage writes the front matter, movePage and removePage the list, and a block operation is refused', async () => {
  const s = await store({
    pages: {
      'a.md': '---\ntitle: A\ngroup: G\n---\n## H\n\nSee [b](b.md).\n',
      'b.md': '---\ntitle: B\n---\nWords\n',
      'c.md': '---\ntitle: C\n---\nWords\n',
    },
  })
  const ok = async (op: object) => {
    const r = await s.run(op)
    assert.ok(r.ok, JSON.stringify(r))
  }
  const first = await s.head()
  // the title is the heading of the page as well, and the address is in the link of another page
  await ok({
    op: 'setPage',
    page: 'b',
    title: 'true',
    slug: '/moved',
    group: 'G',
  })
  assert.equal(
    await s.text('pages/b.md'),
    '---\ntitle: "true"\nslug: /moved\ngroup: G\n---\nWords\n',
  )
  const now = await s.load()
  assert.deepEqual(now.problems, [])
  assert.ok(JSON.stringify(now.doc!.pages[1]).includes('{"page":"/moved"}'))
  await ok({ op: 'setPage', page: 'a', group: null })
  assert.match(await s.text('pages/a.md'), /^---\ntitle: A\n---\n/)
  await ok({ op: 'movePage', page: 'c', index: 1 })
  assert.deepEqual(JSON.parse(await s.text('site.json')).pages, [
    'home.json',
    'c.md',
    'a.md',
    'b.md',
  ])
  await ok({ op: 'removePage', page: 'c' })
  await assert.rejects(s.text('pages/c.md'))
  // a page another one links to stays
  const gone = await s.run({ op: 'removePage', page: 'b' })
  assert.ok(!gone.ok)
  assert.match(
    JSON.stringify(gone),
    /pages\/a\.md.*no page of the site|no page of the site.*pages\/a\.md/,
  )
  const before = await s.text('pages/a.md')
  const loaded = await s.load()
  const words = loaded.doc!.pages[1]!.root.children![0]!.children![2]!
  const r = await s.run({
    op: 'setText',
    tree: { page: 'a' },
    id: words.id,
    text: 'Other',
  })
  assert.ok(!r.ok)
  assert.match(
    JSON.stringify(r),
    /This page is written in pages\/a\.md\. Edit that file; its blocks cannot be changed here\./,
  )
  assert.equal(await s.text('pages/a.md'), before)
  // a revision comes back as its files were
  const restored = await s.back(first)
  assert.ok(restored.ok, JSON.stringify(restored))
  assert.equal(await s.text('pages/b.md'), '---\ntitle: B\n---\nWords\n')
  assert.equal(await s.text('pages/c.md'), '---\ntitle: C\n---\nWords\n')
})

test('an agent reads a Markdown page as any other, in both profiles, and is told where to change its words', async () => {
  const s = await store({
    pages: { 'a.md': '---\ntitle: A\n---\n## Pick\n\nOld words.\n' },
  })
  const project = await openProject(s.dir)
  const own = (await s.load()).doc!.pages[1]!.root.children![0]!.children![2]!
  for (const jsonOps of [true, false]) {
    const call = await connectClient(
      createMcpServer({
        ...(await folderMcpOptions(s.dir, project, undefined, undefined, {
          local: true,
        })),
        jsonOps,
      }),
    )
    // the short profile reads by `find` and `describe` alone
    if (!jsonOps) {
      const page = await call('read', { what: 'page', page: 'a' })
      assert.match(JSON.stringify(page.json), /Old words\./)
    }
    const found = await call('find', { text: 'Old words' })
    assert.ok(JSON.stringify(found.json).includes(own.id))
    const { revision } = (await call('describe')).json as { revision: number }
    const r = await (jsonOps
      ? call('write', {
          page: 'a',
          baseRevision: revision,
          ops: [{ op: 'update', id: own.id, text: 'New' }],
        })
      : call('apply', {
          baseRevision: revision,
          key: 'k',
          ops: [
            { op: 'setText', tree: { page: 'a' }, id: own.id, text: 'New' },
          ],
        }))
    assert.match(
      JSON.stringify(r.json),
      /This page is written in pages\/a\.md\. Edit that file; its blocks cannot be changed here\./,
    )
    assert.match(await s.text('pages/a.md'), /Old words/)
  }
})
