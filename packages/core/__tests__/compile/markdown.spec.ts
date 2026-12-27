// No Markdown parser checked this. micromark and micromark-extension-gfm are not installed in this repository and the npm
// registry is unreachable, so this is the brief's fallback: every ASCII punctuation character of the input must come out
// backslash-escaped or as a character reference, the output must be one line with no leading space, and undoing the escapes
// must give back the input with its whitespace collapsed. Replace it with a parse of the output (one <p>, no <a, <img, <h, <ul,
// <ol, <blockquote, <pre, <code, <table or raw tag) when the parser is allowed in.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { HtmlNode } from '../../src/compile/html.ts'
import { compileSite } from '../../src/compile/index.ts'
import { escapeMarkdown, writeMarkdown } from '../../src/compile/markdown.ts'
import type { Node } from '../../src/document/types.ts'
import { itemsRegistry, node, siteWith, text } from '../kit.ts'

const INPUTS = [
  'a\n# b',
  'a\n- b',
  'a\n1. b',
  'a\n> b',
  'a\n```\nb',
  '<script>x</script>',
  'https://x.y',
  'www.x.y',
  'a@b.co',
  '&amp; &#x41;',
  '[a]: https://x',
  '[a](b)',
  '![a](b)',
  'a | b',
  '    code',
  '*a* _b_ `c`',
  '+ x\n= y\n---',
]

/** The text a parser reads from the escaped source, for a source made only of backslash escapes and numeric references. */
const read = (s: string) =>
  s.replace(/\\([!-/:-@[-`{-~])|&#(\d+);/g, (_, c, n) =>
    c !== undefined ? c : String.fromCharCode(Number(n)),
  )

for (const input of INPUTS)
  test(`escapeMarkdown reads back as the same text: ${JSON.stringify(input)}`, () => {
    const out = escapeMarkdown(input)
    assert.ok(!/[\r\n]/.test(out) && !out.startsWith(' ') && !/ {2}/.test(out))
    // what is left once escapes and references are removed holds no punctuation a parser could act on
    const bare = out.replace(/\\[!-/:-@[-`{-~]|&#\d+;/g, '')
    assert.ok(!/[!-/:-@[-`{-~]/.test(bare), bare)
    assert.equal(read(out), input.replace(/\s+/g, ' ').trim())
    // a literal autolink needs these in the source as they are
    assert.ok(!/:\/\/|@/.test(out) && !/www\./i.test(out))
  })

test('escapeMarkdown of nothing but space is empty', () => {
  assert.equal(escapeMarkdown(' \n\t '), '')
})

// Tree position. Same fallback as above: the text written for an input in a p, li, cell or link text must be that input's
// escape, and no output line may begin with a block marker.
const el = (
  tag: string,
  attrs: HtmlNode['attrs'] | null,
  ...children: (HtmlNode | string)[]
): HtmlNode => ({ tag, attrs: attrs ?? undefined, children })
const write = (t: HtmlNode) => writeMarkdown(t, { title: 'T' })
const BLOCK_START = /^(#|[-+*>]|\d+[.)]|`|~|\||<|\s{4})/

for (const input of INPUTS) {
  const esc = escapeMarkdown(input)
  const where: [string, HtmlNode, string][] = [
    ['p', el('p', null, input), esc],
    ['li', el('ul', null, el('li', null, input)), `- ${esc}`],
    [
      'cell',
      el('table', null, el('tr', null, el('th', null, input))),
      `| ${esc} |\n| --- |`,
    ],
    ['link', el('p', null, el('a', { href: '/x' }, input)), `[${esc}](</x>)`],
  ]
  for (const [name, tree, want] of where)
    test(`writeMarkdown keeps ${JSON.stringify(input)} as text in a ${name}`, () => {
      const out = write(tree)
      assert.equal(out, `# T\n\n${want}\n`)
      for (const l of out.split('\n').slice(2))
        if (name === 'p' || name === 'link') assert.ok(!BLOCK_START.test(l), l)
    })
}

test('writeMarkdown writes the parts of a page', () => {
  const tree = el(
    'body',
    null,
    el('h2', null, 'Menu'),
    el('ul', null, el('li', null, el('a', { href: '/a b>c' }, 'Link'))),
    el('img', { src: 'x.png', alt: 'A *cat*' }),
    el(
      'table',
      null,
      el('tr', null, el('th', null, 'Name'), el('th', null, 'Price')),
      el('tr', null, el('td', null, 'a|b'), el('td', null, '3')),
    ),
    el('button', null, 'Buy now'),
    el(
      'div',
      { 'data-l': '{"source":"products"}' },
      el('h3', null, 'Products'),
      el('template', null, el('span', { 'data-l-text': 'name' })),
    ),
    el(
      'form',
      { 'data-l': '{"send":"orders"}' },
      el('label', null, 'Your email'),
      el('input', { name: 'e' }),
      el('template', null, 'ignored'),
    ),
    el('a', { href: '#', 'data-u': 'me', 'data-d': 'x.org' }, 'me [at] x.org'),
    el('p', null, 'Total ', el('span', { 'data-v-text': 'total' }, '12')),
    el('svg', null, 'icon'),
    el('p', { 'aria-hidden': 'true' }, 'hidden'),
    el('template', null, 'loose'),
    { tag: 'style', raw: { kind: 'style', content: 'p{}' } },
  )
  assert.equal(
    write(tree),
    [
      '# T',
      '## Menu',
      '- [Link](</a%20b%3Ec>)',
      'Image: A \\*cat\\*',
      '| Name | Price |\n| --- | --- |\n| a\\|b | 3 |',
      'Buy now',
      '### Products',
      'Live content: products',
      'Your email',
      'me \\[at\\] x\\.org',
      'Total Site value: total',
      '',
    ]
      .join('\n\n')
      .replace(/\n\n$/, '\n'),
  )
})

test('writeMarkdown link edges stay in one link', () => {
  const out = write(
    el('p', null, el('a', { href: 'a b>c\nd' }, 'x](https://evil) y')),
  )
  assert.equal(
    out,
    '# T\n\n[x\\]\\(https&#58;\\/\\/evil\\) y](<a%20b%3Ec%0Ad>)\n',
  )
})

test('writeMarkdown never writes a raw node, a mail address or a template without a live parent', () => {
  const out = write(
    el(
      'div',
      { 'data-l': 'not json' },
      el('template', null, 'x'),
      el(
        'a',
        { href: 'mailto:a@b.co', 'data-u': 'a', 'data-d': 'b.co' },
        'a [at] b.co',
      ),
      { tag: 'script', raw: { kind: 'script', content: 'alert(1)' } },
      { tag: 'span', raw: { kind: 'icon', content: '<svg>' } },
    ),
  )
  assert.equal(out, '# T\n\na \\[at\\] b\\.co\n')
  assert.doesNotThrow(() =>
    write({ tag: 'div', children: [null, 3, { tag: 7 }] as never }),
  )
})

test('writeMarkdown gives the same text for the same tree', () => {
  const t = el(
    'div',
    null,
    el('p', null, 'a'),
    el('ol', null, el('li', null, 'b')),
  )
  assert.equal(write(t), write(structuredClone(t)))
  assert.equal(write(t), '# T\n\na\n\n1. b\n')
})

const live = '{"source":"products"}'
for (const tag of ['ul', 'ol'])
  test(`writeMarkdown writes the row template of a live ${tag}`, () => {
    const out = write(
      el(
        tag,
        { 'data-l': live },
        el('li', null, 'Static'),
        el('template', null, el('li', null, 'row')),
      ),
    )
    const m = tag === 'ul' ? '-' : '1.'
    assert.equal(out, `# T\n\n${m} Static\n\nLive content: products\n`)
  })

test('writeMarkdown skips a template wherever line text is written, and a hidden one', () => {
  const tpl = (t: string) => el('template', null, t)
  assert.equal(write(el('p', null, 'a', tpl('T1'))), '# T\n\na\n')
  assert.equal(write(el('div', null, el('span', null, tpl('T2')))), '# T\n')
  assert.equal(
    write(el('table', null, el('tr', null, el('td', null, tpl('T3'))))),
    '# T\n\n|  |\n| --- |\n',
  )
  assert.equal(
    write(
      el('div', { 'data-l': live }, el('template', { 'aria-hidden': 'true' })),
    ),
    '# T\n',
  )
})

test('writeMarkdown writes a link inside a link as text, and encodes unicode space in a destination', () => {
  assert.equal(
    write(
      el(
        'p',
        null,
        el('a', { href: '/o' }, 'x ', el('a', { href: '/i' }, 'y')),
      ),
    ),
    '# T\n\n[x y](</o>)\n',
  )
  assert.equal(
    write(el('p', null, el('a', { href: 'a\u2028b\u00a0c' }, 'x'))),
    '# T\n\n[x](<a%E2%80%A8b%C2%A0c>)\n',
  )
})

test('writeMarkdown writes a pre as a fenced code block, literally', () => {
  const body = (...c: (HtmlNode | string)[]) => write(el('body', null, ...c))
  assert.equal(
    body(el('pre', null, el('code', null, 'npx @scope/pkg init --edge'))),
    '# T\n\n```\nnpx @scope/pkg init --edge\n```\n',
  )
  assert.equal(body(el('pre', null, 'a\n  b\n')), '# T\n\n```\na\n  b\n```\n')
  assert.equal(body(el('pre', null, 'a\r\nb')), '# T\n\n```\na\nb\n```\n')
  assert.equal(body(el('pre', null, 'x ``` y')), '# T\n\n````\nx ``` y\n````\n')
  assert.equal(
    body(el('pre', null, 'a\n```\nb')),
    '# T\n\n````\na\n```\nb\n````\n',
  )
  // text stays literal inside the fence; everything outside it keeps the escape rule
  const out = body(
    el('pre', null, '[x](javascript:alert(1))'),
    el('p', null, '# [x](javascript:alert(1))'),
  )
  assert.equal(
    out,
    '# T\n\n```\n[x](javascript:alert(1))\n```\n\n\\# \\[x\\]\\(javascript&#58;alert\\(1\\)\\)\n',
  )
  const outside = out.split('```')[2]!
  for (const l of outside.split('\n').filter(Boolean))
    assert.ok(!BLOCK_START.test(l), l)
  assert.equal(
    body(el('pre', null, 'a', el('span', { 'aria-hidden': 'true' }, 'b'), 'c')),
    '# T\n\n```\nac\n```\n',
  )
  assert.equal(
    body(el('pre', null, 'line1', el('br', null), 'line2')),
    '# T\n\n```\nline1\nline2\n```\n',
  )
  assert.equal(body(el('pre', null)), '# T\n')
  assert.equal(body(el('pre', null, ' \n')), '# T\n')
})

test('writeMarkdown puts one space between adjacent links only', () => {
  assert.equal(
    write(
      el(
        'nav',
        null,
        el('a', { href: '/' }, 'A'),
        el('a', { href: '/b' }, 'B'),
        el('a', { href: '/c' }, 'C'),
      ),
    ),
    '# T\n\n[A](</>) [B](</b>) [C](</c>)\n',
  )
  assert.equal(
    write(el('p', null, 'see ', el('a', { href: '/x' }, 'link'), '.')),
    '# T\n\nsee [link](</x>)\\.\n',
  )
  assert.equal(
    write(
      el(
        'p',
        null,
        el('a', { href: '/x' }, 'a'),
        ', ',
        el('a', { href: '/y' }, 'b'),
      ),
    ),
    '# T\n\n[a](</x>)\\, [b](</y>)\n',
  )
  assert.equal(
    write(
      el('p', null, el('a', { href: '/x' }, 'a'), el('a', { href: '/y' }, 'b')),
    ),
    '# T\n\n[a](</x>) [b](</y>)\n',
  )
})

test('writeMarkdown fences code with more backtick runs than a call takes arguments', () => {
  const code = '`x'.repeat(200_000) + '````y'
  assert.ok(
    write(el('pre', null, code)).includes(
      `\n\n\`\`\`\`\`\n${code}\n\`\`\`\`\``,
    ),
  )
})

test('writeMarkdown writes a table with more rows than a call takes arguments', () => {
  const rows = Array.from({ length: 200_000 }, (_, i) =>
    el('tr', null, el('td', null, i === 199_999 ? 'last' : 'x')),
  )
  const t = el('table', null, el('tr', null, el('th', null, 'H')))
  t.children = t.children!.concat(rows)
  const md = write(t)
  assert.ok(md.includes('| H |\n| --- |\n| x |'))
  // every row, once, the last one included
  assert.equal(md.match(/^\| x \|$/gm)?.length, 199_999)
  assert.equal(md.match(/^\| last \|$/gm)?.length, 1)
  assert.ok(md.trimEnd().endsWith('| last |'))
})

test('writeMarkdown skips an element with the hidden attribute', () => {
  assert.equal(
    write(
      el('div', null, el('p', null, 'shown'), el('p', { hidden: '' }, 'gone')),
    ),
    '# T\n\nshown\n',
  )
  assert.equal(
    write(el('p', null, 'a', el('span', { hidden: true }, 'x'), 'b')),
    '# T\n\nab\n',
  )
})

test('writeMarkdown leaves out the skip link, which points at an anchor Markdown does not have', () => {
  assert.equal(
    write(
      el(
        'div',
        null,
        el('a', { class: 's-skip', href: '#main' }, 'Skip to main content'),
        el('p', null, 'shown'),
      ),
    ),
    '# T\n\nshown\n',
  )
})

test('writeMarkdown leaves out a hidden list row', () => {
  assert.equal(
    write(
      el(
        'ul',
        null,
        el('li', null, el('p', null, 'One')),
        el('li', { hidden: '' }, el('p', null, 'Two')),
      ),
    ),
    '# T\n\n- One\n',
  )
})

test('writeMarkdown parts separate inline elements in a block, and not the runs of one text', () => {
  const box = (...k: (HtmlNode | string)[]) => write(el('div', null, ...k))
  assert.equal(
    box(el('span', null, '12'), el('span', null, 'k')),
    '# T\n\n12 k\n',
  )
  // one space, not two, when a side already has one
  assert.equal(box(el('b', null, 'a '), el('i', null, 'b')), '# T\n\na b\n')
  // text next to an element is the same word
  assert.equal(box('W', el('b', null, 'o'), 'rd'), '# T\n\nWord\n')
  // the runs of one text: a styled run inside a word, a link run then a styled run
  assert.equal(
    write(
      el('p', null, el('span', { class: 'a' }, 'Cul'), el('span', null, 'm')),
    ),
    '# T\n\nCulm\n',
  )
  assert.equal(
    write(
      el(
        'p',
        null,
        el('a', { href: '/' }, 'Culm'),
        el('span', { class: 'a' }, "'s"),
      ),
    ),
    "# T\n\n[Culm](</>)\\'s\n",
  )
  // a text whose tag is a span holds runs too
  assert.equal(
    box(el('span', null, el('b', null, 'Fast'), el('i', null, '.'))),
    '# T\n\nFast\\.\n',
  )
})

/** The twin of the home page of a site holding `children`; `n` is how many `items` rows the data has. */
function twinOf(children: Node[], n = 0): string {
  const items = Array.from({ length: n }, (_, i) => ({
    title: `Row ${i + 1}`,
    themes: [],
  }))
  const r = compileSite(
    siteWith(children),
    {
      registry: itemsRegistry(),
      mode: 'live',
      data: { rows: { items } as never },
    },
    { llms: true },
  )
  assert.deepEqual(r.problems, [])
  return r.files.find(f => f.path === 'index.html.md')!.content
}

test('showFirst rows beyond the first chunk are in the twin', () => {
  const list: Node = {
    ...node('rows', 'list', [
      node('it', 'column', [
        {
          ...text('tt', ''),
          props: {
            level: 'p',
            runs: [{ text: '', bind: { from: 'item', field: 'title' } }],
          },
        },
      ]),
    ]),
    repeat: { source: 'items' },
    props: { chunk: 6, showFirst: true },
  }
  const md = twinOf([list], 18)
  for (let i = 1; i <= 18; i++) assert.match(md, new RegExp(`Row ${i}\\b`))
})

test('a closed dialog is not in the twin', () => {
  const dlg = {
    ...node('d', 'box', [
      text('dt', 'Secret dialog words', {
        props: { level: 'h2', runs: [{ text: 'Secret dialog words' }] },
      }),
    ]),
    props: { layer: 'dialog' },
  }
  const md = twinOf([text('t', 'Shown words'), dlg])
  assert.match(md, /Shown words/)
  assert.doesNotMatch(md, /Secret/)
})

test('a node hidden by style.base.hidden is not in the twin, a state that would show it or not', () => {
  const gone = (id: string, more: Partial<Node> = {}): Node =>
    text(id, `Gone ${id}`, { style: { base: { hidden: true } }, ...more })
  const md = twinOf([
    text('t', 'Shown words'),
    gone('a'),
    gone('b', { style: { base: { hidden: true }, dark: { hidden: false } } }),
    {
      ...node('h', 'column', [
        gone('c', {
          style: {
            base: { hidden: true },
            when: [{ state: 'v', is: 'on', decl: { hidden: false } }],
          },
        }),
      ]),
      state: [{ name: 'v', values: ['on', 'off'], initial: 'off' }],
    },
    // an atWidth entry that would show it is read as a state is
    {
      ...node('w', 'column', [
        gone('d', {
          style: {
            base: { hidden: true },
            atWidth: [{ min: 300, decl: { hidden: false } }],
          },
        }),
      ]),
      style: { base: { queryWidth: true } },
    },
  ])
  assert.match(md, /Shown words/)
  assert.doesNotMatch(md, /Gone/)
})

test('a node hidden in the base and shown on the tablet or the phone is in the twin', () => {
  const md = twinOf([
    text('a', 'Tablet words', {
      style: { base: { hidden: true }, tablet: { hidden: false } },
    }),
    text('b', 'Phone words', {
      style: { base: { hidden: true }, phone: { hidden: false } },
    }),
  ])
  assert.match(md, /Tablet words/)
  assert.match(md, /Phone words/)
})

test('code among words is a code span in the twin: nothing in it is escaped, and nothing in it can end it', () => {
  const said = (...runs: object[]) =>
    twinOf([text('a', '', { props: { runs } } as never)])
  const code = (t: string, more: object = {}) => ({
    text: t,
    code: true,
    ...more,
  })
  assert.match(
    said({ text: 'Call ' }, code('doc.merge()'), { text: ' twice.' }),
    /^Call `doc\.merge\(\)` twice\\\.$/m,
  )
  assert.match(said(code('a`b')), /^``a`b``$/m)
  assert.match(said(code('`x`')), /^`` `x` ``$/m)
  assert.match(said(code('a'), code('b')), /^`a` `b`$/m)
  assert.match(
    said(code('x', { link: { url: 'https://x.org' } })),
    /^\[`x`\]\(<?https:\/\/x\.org\/?>?\)$/m,
  )
})

test('a bar in a code span of a table does not part the cell', () => {
  const cell = (id: string, runs: object[]) =>
    ({
      ...node(id, 'table-cell', [
        text(`${id}t`, '', { props: { runs } } as never),
      ]),
    }) as Node
  const md = twinOf([
    node('t', 'table', [
      node('r', 'table-row', [
        cell('c1', [{ text: 'string | number', code: true }]),
        cell('c2', [{ text: 'a | b' }]),
      ]),
    ]),
  ])
  assert.match(md, /^\| `string \\\| number` \| a \\\| b \|$/m)
})

test('no wrapper or empty piece lets two code spans meet, and a backslash before a bar is no way out of a cell', () => {
  const evil = '<img src=x onerror=alert(1)>'
  const e = (tag: string, ...children: (HtmlNode | string)[]): HtmlNode => ({
    tag,
    children,
  })
  const said = (n: HtmlNode) =>
    writeMarkdown(e('div', n), { title: 'T' }).split('\n')[2]
  const a = e('code', 'a')
  const b = e('code', evil)
  for (const n of [
    e('p', a, '', b),
    e('p', e('a', a), b),
    e('p', e('span', a), e('span', b)),
    e('div', a, '', b),
  ])
    assert.equal(said(n), `\`a\` \`${evil}\``)
  for (const slashes of ['\\', '\\\\'])
    assert.doesNotMatch(
      said(e('table', e('tr', e('td', e('code', `a${slashes}|${evil}`)))))!,
      /`|(?<!\\)</,
    )
})
