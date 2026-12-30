import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  compilePage,
  compileSite,
  compileSubtree,
  compileSurface,
  validateSite,
} from '../../src/index.ts'
import { CODE_SETS, codePieces } from '../../src/compile/codeColours.ts'
import {
  CODE_LANGUAGES,
  CODE_NAMES,
  codeLanguage,
  type CodeLanguage,
} from '../../src/document/codeLanguages.ts'
import type { Node, SiteDocument } from '../../src/document/index.ts'
import { contrast } from '../../src/style/colors.ts'
import {
  agentRegistry,
  node,
  pressTool,
  sampleRegistry,
  siteWith,
  text,
} from '../kit.ts'
import { counter, registryWith } from '../islandKit.ts'
import { n, PROFILE, surfaceDoc, surfaceRegistry } from '../surfaceKit.ts'

const registry = sampleRegistry()

/** The parts found, each as `part:text`, without the plain pieces. */
const parts = (code: string, l: CodeLanguage) =>
  codePieces(code, l).flatMap(([t, p]) => (p ? [`${p}:${t}`] : []))

const SNIPPETS: Record<CodeLanguage, [string, string[]]> = {
  js: [
    'const n = run(12, `a ${b}`) // hi "x"',
    [
      'keyword:const',
      'name:run',
      'number:12',
      'string:`a ${b}`',
      'comment:// hi "x"',
    ],
  ],
  json: [
    '{ "a": "b", "c": [-1.5, true] }',
    ['name:"a"', 'string:"b"', 'name:"c"', 'number:-1.5', 'keyword:true'],
  ],
  html: [
    '<!-- a --><a href="/x" hidden>He said "no": x=1</a>',
    [
      'comment:<!-- a -->',
      'keyword:<a',
      'name:href',
      'string:"/x"',
      'keyword:>',
      'keyword:</a>',
    ],
  ],
  css: [
    '@media print { a:hover { margin-top: 12px !important; color: #fff } } /* x */',
    [
      'keyword:@media',
      'name:margin-top',
      'number:12px',
      'keyword:!important',
      'name:color',
      'number:#fff',
      'comment:/* x */',
    ],
  ],
  sh: [
    '$ npm install "a b" # c\nexport A=$HOME#1',
    ['name:npm', 'string:"a b"', 'comment:# c', 'keyword:export', 'name:$HOME'],
  ],
  py: [
    'def f(x):\n  """a\n  b"""\n  return 1 # c',
    [
      'keyword:def',
      'name:f',
      'string:"""a\n  b"""',
      'keyword:return',
      'number:1',
      'comment:# c',
    ],
  ],
  go: ['func main() { x := `a` }', ['keyword:func', 'name:main', 'string:`a`']],
  rust: [
    "fn f<'a>(x: &'a str) { let c = 'x'; }",
    ['keyword:fn', 'keyword:let', "string:'x'"],
  ],
  java: [
    'public int f() { return 0x1F; }',
    [
      'keyword:public',
      'keyword:int',
      'name:f',
      'keyword:return',
      'number:0x1F',
    ],
  ],
  sql: [
    "SELECT count(*) FROM t WHERE a = 'it''s' -- x",
    [
      'keyword:SELECT',
      'name:count',
      'keyword:FROM',
      'keyword:WHERE',
      "string:'it''s'",
      'comment:-- x',
    ],
  ],
  yaml: [
    '- url: https://a.b/c#d # note\n  on: true\n  "k": 12',
    [
      'name:url',
      'comment:# note',
      'name:on',
      'keyword:true',
      'name:"k"',
      'number:12',
    ],
  ],
  scss: [
    '$gap: 8px; // x\n.a { @include b; background: url("https://a.b/c"); &:hover { color: $ink } }',
    [
      'name:$gap',
      'number:8px',
      'comment:// x',
      'keyword:@include',
      'name:background',
      'string:"https://a.b/c"',
      'name:color',
      'name:$ink',
    ],
  ],
  kotlin: [
    'fun f(a: Int) = """a "b" """ // x',
    ['keyword:fun', 'name:f', 'string:"""a "b" """', 'comment:// x'],
  ],
  swift: [
    '#if DEBUG\nlet a = f(1)\n#endif',
    ['keyword:#if', 'keyword:let', 'name:f', 'number:1', 'keyword:#endif'],
  ],
  c: [
    "#include <stdio.h>\nint main(void) { return '\\n'; } /* x */",
    [
      'keyword:#include',
      'string:<stdio.h>',
      'keyword:int',
      'name:main',
      'keyword:void',
      'keyword:return',
      "string:'\\n'",
      'comment:/* x */',
    ],
  ],
  cpp: [
    'auto s = R"(a "b" c)"; int n = 1\'000\'000;',
    ['keyword:auto', 'string:R"(a "b" c)"', 'keyword:int', "number:1'000'000"],
  ],
  csharp: [
    'string p = @"C:\\a""b";\n  #region A\nvar q = $"{p}";',
    [
      'keyword:string',
      'string:@"C:\\a""b"',
      'keyword:#region',
      'keyword:var',
      'string:"{p}"',
    ],
  ],
  glsl: [
    '#version 300 es\nuniform sampler2D tex;\nvec4 shade(vec2 uv) { return texture(tex, uv); }',
    [
      'keyword:#version',
      'number:300',
      'keyword:uniform',
      'keyword:sampler2D',
      'keyword:vec4',
      'name:shade',
      'keyword:vec2',
      'keyword:return',
      'name:texture',
    ],
  ],
  wgsl: [
    '@fragment fn shade() -> @location(0) vec4f { let x = 0.5; return vec4f(x); }',
    [
      'keyword:@fragment',
      'keyword:fn',
      'name:shade',
      'keyword:@location',
      'number:0',
      'keyword:vec4f',
      'keyword:let',
      'number:0.5',
      'keyword:return',
      'keyword:vec4f',
    ],
  ],
  php: [
    '<?php\n#[Pure]\nfunction f($a) { return "x"; } # y',
    [
      'keyword:<?php',
      'keyword:function',
      'name:f',
      'keyword:return',
      'string:"x"',
      'comment:# y',
    ],
  ],
  ruby: [
    '=begin\nnote\n=end\ndef ok?(a)\n  a[:key] || A::B # x "\nend',
    [
      'comment:=begin\nnote\n=end',
      'keyword:def',
      'name:ok?',
      'string::key',
      'comment:# x "',
      'keyword:end',
    ],
  ],
  graphql: [
    'query Q($id: ID!) { user(id: $id) @live { name } } # x',
    [
      'keyword:query',
      'name:Q',
      'name:$id',
      'name:user',
      'name:id',
      'name:$id',
      'name:@live',
      'comment:# x',
    ],
  ],
  toml: [
    '[[a.b]] # x\nkey = "v"\nd = 1979-05-27T07:32:00Z\nl = [\n  [1, 2],\n]\nt = { on = true }',
    [
      'keyword:[[a.b]]',
      'comment:# x',
      'name:key',
      'string:"v"',
      'name:d',
      'number:1979-05-27T07:32:00Z',
      'name:l',
      'number:1',
      'number:2',
      'name:t',
      'name:on',
      'keyword:true',
    ],
  ],
  hcl: [
    'resource "a_b" "c" {\n  force-it = true # x\n  n = max(1, 2)\n}',
    [
      'keyword:resource',
      'string:"a_b"',
      'string:"c"',
      'name:force-it',
      'keyword:true',
      'comment:# x',
      'name:n',
      'name:max',
      'number:1',
      'number:2',
    ],
  ],
  dockerfile: [
    'FROM node:22 AS build\n# x\nCOPY --from=build /a $HOME\nEXPOSE 8080',
    [
      'keyword:FROM',
      'keyword:AS',
      'comment:# x',
      'keyword:COPY',
      'name:--from',
      'name:$HOME',
      'keyword:EXPOSE',
      'number:8080',
    ],
  ],
  http: [
    'POST /a?b=1 HTTP/1.1\nHost: a.b:80\nContent-Length: 12\n\n{ "a": 7}\nHTTP/2 201 Created',
    [
      'keyword:POST',
      'keyword:HTTP/1.1',
      'name:Host',
      'name:Content-Length',
      'number:12',
      'string:"a"',
      'number:7',
      'keyword:HTTP/2',
      'number:201',
    ],
  ],
  md: [
    '# A `b`\n\n- see [x](/y) and `c`\n\n````js\n```\n# no\n````\n<!-- z -->',
    [
      'keyword:# A `b`',
      'keyword:-',
      'name:[x](/y)',
      'string:`c`',
      'string:````js\n```\n# no\n````',
      'comment:<!-- z -->',
    ],
  ],
  diff: [
    '--- a\n@@ -1 +1 @@\n-old\n+new\n same',
    ['comment:--- a', 'name:@@ -1 +1 @@', 'keyword:-old', 'string:+new'],
  ],
}

test('each language colours its own parts, and loses no letter', () => {
  for (const l of Object.keys(CODE_LANGUAGES) as CodeLanguage[]) {
    const [code, want] = SNIPPETS[l]
    assert.deepEqual(parts(code, l), want, l)
    // any language on any text, and on a text cut anywhere
    for (const [text] of Object.values(SNIPPETS))
      for (let i = 0; i <= text.length; i += 3)
        assert.equal(
          codePieces(text.slice(i) + '\r\n\\', l)
            .map(p => p[0])
            .join(''),
          text.slice(i) + '\r\n\\',
        )
  }
  assert.equal(codeLanguage('tsx'), 'js')
  assert.equal(codeLanguage('jsonc'), 'json')
  assert.equal(codeLanguage('markdown'), 'md')
  assert.equal(codeLanguage('constructor'), undefined)
})

test('the shader languages have different keywords and types', () => {
  const code = 'layout in mat3x2 dmat3x2 var mat3x2f'
  assert.deepEqual(parts(code, 'glsl'), [
    'keyword:layout',
    'keyword:in',
    'keyword:mat3x2',
    'keyword:dmat3x2',
  ])
  assert.deepEqual(parts(code, 'wgsl'), [
    'keyword:mat3x2',
    'keyword:var',
    'keyword:mat3x2f',
  ])
})

test('a hostile text is read in time that grows with its length', () => {
  for (const l of Object.keys(CODE_LANGUAGES) as CodeLanguage[])
    for (const unit of [
      '\\"',
      '"',
      "'",
      '`',
      '/*',
      '<a "',
      '<!--',
      '"""',
      '${',
      '- ',
      'a:',
      ' ',
      '"a" ',
      '-',
      '$',
      'a ',
      '#',
      '1.',
      '\n ',
      'é',
      // lines that end the old way
      '\ra',
      "'''",
      '@"',
      '@""',
      'R"(',
      '```',
      '~~~\n',
      '\n```',
      '[',
      '[a](',
      '![',
      '{a',
      '#include <',
      '\n#',
      '=begin\n',
      '\n[a',
      "1'",
      'a=',
      ':a',
      '//',
      '<?',
      'é1',
      '-a',
    ]) {
      const time = (n: number) => {
        const from = performance.now()
        codePieces(unit.repeat(n / unit.length), l)
        return performance.now() - from
      }
      time(1000)
      const took = time(100_000)
      // a second look before it fails: the computer may be busy
      if (took > 400) assert.ok(time(100_000) < 1500, `${l} ${unit} ${took}`)
    }
  // one long name in a tag
  const from = performance.now()
  codePieces(`<a ${'a'.repeat(100_000)}`, 'html')
  assert.ok(performance.now() - from < 1500)
})

test('both sets have 4.5:1 on their grounds, with room for a tinted one', () => {
  for (const [i, grounds] of [
    ['#ffffff', '#f4f4f5', '#eef2ff', '#ececec'],
    ['#000000', '#16151b', '#1f2937', '#2a2a33'],
  ].entries())
    for (const g of grounds)
      for (const [part, c] of Object.entries(CODE_SETS[i]!))
        assert.ok(contrast(c, g) >= 4.5, `${part} ${c} on ${g}`)
})

const page = (
  props: object,
  style: object = {},
  more: (d: SiteDocument) => void = () => {},
) => {
  const d = siteWith([
    {
      ...node('code', 'text'),
      props: { level: 'code', runs: [{ text: 'const a = 1' }], ...props },
      style: { base: style },
    },
  ])
  more(d)
  return d
}
const said = (d: SiteDocument) =>
  validateSite(d, registry).map(p => [p.path, p.message])
const live = (d: SiteDocument, mode: 'live' | 'edit' = 'live') => {
  const r = compilePage(d, 'home', { registry, mode })
  assert.ok(r.ok, JSON.stringify(!r.ok && r.problems))
  return r
}

test('the build writes the runs a hand would write, from the set that reads on the block in each scheme', () => {
  const { html, css } = live(page({ language: 'ts' }))
  assert.match(
    html,
    /<pre[^>]*><code class="language-ts"><span class="(\w+)">const<\/span> a = <span class="\w+">1<\/span><\/code><\/pre>/,
  )
  assert.ok(
    css.includes(CODE_SETS[0]!.keyword) && css.includes(CODE_SETS[1]!.keyword),
  )
  // dark in both schemes
  const night = live(page({ language: 'ts' }, { bg: '#101418' }))
  assert.ok(!night.css.includes(CODE_SETS[0]!.keyword))
  assert.ok(night.css.includes(CODE_SETS[1]!.keyword))
  // neither set reads there, or the build cannot know the ground: the text keeps its colour
  for (const style of [
    { bg: '#808080' },
    {
      gradient: {
        angle: 90,
        stops: [
          { color: '#ffffff', at: 0 },
          { color: '#000000', at: 100 },
        ],
      },
    },
  ])
    assert.match(
      live(page({ language: 'ts' }, style)).html,
      /<code class="language-ts">const a = 1<\/code>/,
    )
  assert.match(live(page({ language: 'ts' }), 'edit').html, /<span class=/)
})

test('the Markdown twin names the language on its fence', () => {
  const site = compileSite(
    page({ language: 'ts' }),
    { registry },
    { llms: true },
  )
  const twin = site.files.find(f => f.path.endsWith('.md'))
  assert.match(twin!.content, /\n```ts\nconst a = 1\n```/)
})

test('styles.code gives a part the site’s own colour', () => {
  const d = page({ language: 'js' }, {}, d => {
    d.styles = {
      ...d.styles!,
      colors: [{ id: 'leaf', name: 'Leaf', value: '#1a6334' }],
      text: [],
      shadows: [],
      space: { xs: 4, s: 8, m: 16, l: 24, xl: 40, '2xl': 64 },
      code: { keyword: { style: 'leaf' }, number: 'brand' },
    }
  })
  assert.deepEqual(said(d), [])
  const { css } = live(d)
  assert.match(css, /color:var\(--s-c-leaf\)/)
  for (const code of [
    { keyword: 'red' },
    { words: 'ink' },
    { name: { style: 'gone' } },
    'x',
  ]) {
    d.styles!.code = code as never
    assert.match(said(d)[0]![1]!, /^styles\.code/)
  }
})

test('a language is refused where it cannot work, with what to do', () => {
  const at = 'props.language'
  assert.deepEqual(said(page({ language: 'bash' })), [])
  assert.deepEqual(said(page({ language: 'tsq' })), [
    [at, `The language "tsq" is not known. Known: ${CODE_NAMES.join(', ')}.`],
  ])
  assert.deepEqual(said(page({ language: 'ts', level: 'p' })), [
    [at, '"language" is for a text with the level "code".'],
  ])
  for (const run of [{ style: { color: 'ink' } }, { dark: '#ffffff' }])
    assert.deepEqual(
      said(page({ language: 'ts', runs: [{ text: 'a', ...run }] })),
      [[at, 'The text has a language and colours of its own: keep one.']],
    )
})

test('a surface takes a language and draws the code plain, since its client leaves the languages out', () => {
  const drawn = (props: object) => {
    const r = compileSurface(
      surfaceDoc(
        n('c', 'text', {
          props: { level: 'code', runs: [{ text: 'const a = 1' }], ...props },
        }),
      ),
      { registry: surfaceRegistry(), profile: PROFILE },
    )
    assert.ok(r.ok, JSON.stringify(r))
    return r
  }
  const [plain, coloured] = [drawn({}), drawn({ language: 'ts' })]
  assert.equal(coloured.elements, plain.elements)
  assert.deepEqual(coloured.tree, plain.tree)
})

test('a part of a page drawn for the editor has the colours the page has', () => {
  const doc = siteWith([
    text('c', 'const a = 1', {
      props: { level: 'code', language: 'js', runs: [{ text: 'const a = 1' }] },
    }),
  ])
  const part = compileSubtree(doc, 'home', 'c', { registry })
  const whole = compilePage(doc, 'home', { registry, mode: 'edit' })
  assert.ok(part.ok && whole.ok)
  const words = (html: string) => html.match(/<span[^>]*>const<\/span>/g)
  assert.equal(words(part.html)?.length, 1)
  assert.equal(words(whole.html)?.length, 1)
})

test('a ground is judged in the schemes a visitor can see, and a picture only in the scheme that has it', () => {
  const PLAIN = /<code class="language-ts">const a = 1<\/code>/
  const look = (dark: 'light' | 'dark' | 'auto') => (d: SiteDocument) => {
    d.look = { ...d.look, dark }
    d.styles = {
      colors: [
        // lightened for dark it is a grey no set reads on
        { id: 'slate', name: 'Slate', value: '#1e293b' },
        { id: 'fog', name: 'Fog', value: '#808080', darkValue: '#0f172a' },
      ],
      text: [],
      shadows: [],
      space: { xs: 4, s: 8, m: 16, l: 24, xl: 40, '2xl': 64 },
    }
  }
  const html = (bg: string, dark: 'light' | 'dark' | 'auto', on?: object) => {
    const d = page({ language: 'ts' }, { bg: { style: bg } }, look(dark))
    if (on)
      d.pages[0]!.root.children!.push({
        ...node('b', 'button'),
        props: { label: 'Scheme' },
        on: [on],
      } as never)
    return live(d).html
  }
  assert.doesNotMatch(html('slate', 'light'), PLAIN)
  assert.doesNotMatch(html('fog', 'dark'), PLAIN)
  assert.match(html('slate', 'auto'), PLAIN)
  assert.match(html('fog', 'light'), PLAIN)
  // a button shows the other scheme
  assert.match(
    html('slate', 'light', { on: 'click', do: { scheme: 'toggle' } }),
    PLAIN,
  )

  const pictured = (dark: 'light' | 'auto') => {
    const d = page({ language: 'ts' }, { bg: '#ffffff' }, look(dark))
    d.pages[0]!.root.children![0]!.style!.dark = {
      gradient: {
        angle: 90,
        stops: [
          { color: '#ffffff', at: 0 },
          { color: '#000000', at: 100 },
        ],
      },
    }
    return live(d).html
  }
  assert.match(pictured('auto'), PLAIN)
  assert.doesNotMatch(pictured('light'), PLAIN)
})

test('code is judged in both schemes on just the pages that hold the rules of both', () => {
  // lightened for dark, slate is a grey no set reads on: a page that may turn dark leaves the words plain
  const of = (more: object, children: Node[] = [], o: object = {}) => {
    const d = page({ language: 'ts' }, { bg: { style: 'slate' } }, x => {
      x.look = { ...x.look, dark: 'light' }
      x.styles = {
        colors: [{ id: 'slate', name: 'Slate', value: '#1e293b' }],
        text: [],
        shadows: [],
        space: { xs: 4, s: 8, m: 16, l: 24, xl: 40, '2xl': 64 },
      }
      Object.assign(x, more)
      x.pages[0]!.root.children!.push(...children)
    })
    const r = compilePage(d, 'home', { registry, ...o })
    assert.ok(r.ok, JSON.stringify(r))
    return [
      /<code class="language-ts">const a = 1</.test(r.html),
      r.css.includes('.s-scheme-dark'),
    ]
  }
  const agent = agentRegistry('void 0')
  const island = (run?: string): Node =>
    ({
      ...node('i', 'island'),
      props: { island: 'counter', ...(run && { run }) },
    }) as Node
  assert.deepEqual(of({}), [false, false])
  assert.deepEqual(of({}, [], { hostScripts: ['1'] }), [true, true])
  assert.deepEqual(
    of({ agents: { tools: true } }, [pressTool('go')], { registry: agent }),
    [true, true],
  )
  assert.deepEqual(of({ agents: { tools: true } }, [], { registry: agent }), [
    false,
    false,
  ])
  const islands = { registry: registryWith(counter()) }
  assert.deepEqual(of({}, [island()], islands), [true, true])
  assert.deepEqual(of({}, [island('framed')], islands), [false, false])
})

test('a comment of several lines is a comment to its end, or to the end of the text', () => {
  const said = '/* Returns 5 if\n * the "x" is set, for\n\n int */'
  for (const l of [
    'js',
    'json',
    'css',
    'scss',
    'go',
    'rust',
    'java',
    'kotlin',
    'swift',
    'c',
    'cpp',
    'csharp',
    'glsl',
    'wgsl',
    'php',
    'sql',
    'hcl',
  ] as const) {
    assert.deepEqual(codePieces(`${said}\nx`, l)[0], [said, 'comment'], l)
    assert.deepEqual(codePieces(said.slice(0, -2), l), [
      [said.slice(0, -2), 'comment'],
    ])
  }
})

test('a raw string of C# ends at as many quotes as it starts with, and a verbatim one starts either way', () => {
  for (const s of ['""""a """ b""""', '"""a\nb"""', '@$"C:\\"', '$@"C:\\"'])
    assert.deepEqual(
      codePieces(`${s}; int`, 'csharp').filter(p => p[1]),
      [
        [s, 'string'],
        ['int', 'keyword'],
      ],
    )
  assert.ok(
    !codePieces('a { b: url(//cdn.x/a.png) }', 'scss').some(
      p => p[1] === 'comment',
    ),
  )
})

test('a fence of Markdown ends at a line of as many marks or more, and not at one with a word', () => {
  for (const s of [
    '```js\na\n```',
    '```js\na\n`````',
    '```\na\n```js\nb\n```',
    '~~~~\n~~~\na\n  ~~~~~  ',
    '```\r\na\r\n````',
  ])
    assert.deepEqual(
      codePieces(`${s}\n# T`, 'md').filter(p => p[1]),
      [
        [s, 'string'],
        ['# T', 'keyword'],
      ],
    )
})
