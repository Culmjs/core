import assert from 'node:assert/strict'
import { test } from 'node:test'
import { transformSync } from 'esbuild'
import { islandProblems } from '../../src/index.ts'
import { withMountAsValue } from '../../src/registry/island.ts'
import { counter } from '../islandKit.ts'

const act = (more: Record<string, unknown> = {}) => ({
  name: 'highlight',
  description: 'Highlight one bar.',
  class: 'page',
  input: [{ key: 'index', label: 'Bar', type: 'number' }],
  ...more,
})
const check = (acts: unknown) =>
  islandProblems(counter({ acts: acts as never })).map(p => [p.code, p.path])

test('an island may declare acts, with or without an input', () => {
  assert.deepEqual(check([act(), act({ name: 'total', input: undefined })]), [])
})

test('an act number setting with a min or max that is not a finite number is refused', () => {
  const num = (more: object, type = 'number') =>
    check([act({ input: [{ key: 'k', label: 'K', type, ...more }] })])
  for (const bound of ['min', 'max'])
    for (const v of ['not-a-number', '5', NaN, Infinity, -Infinity, null])
      assert.deepEqual(num({ [bound]: v }), [
        ['INVALID_NODE', `acts.0.input.0.${bound}`],
      ])
  assert.deepEqual(num({ min: -2.5, max: 0 }), [])
  // a null max is refused once, as a null min is, not read as 0 and below the min as well
  assert.deepEqual(num({ min: 5, max: null }), [
    ['INVALID_NODE', 'acts.0.input.0.max'],
  ])
  assert.deepEqual(num({ min: null, max: -5 }), [
    ['INVALID_NODE', 'acts.0.input.0.min'],
  ])
  // only a number setting reads them
  assert.deepEqual(num({ min: 'a' }, 'text'), [])
  // a bound that cannot become a number is refused, not compared (the comparison threw)
  assert.deepEqual(num(JSON.parse('{"min": 1, "max": {"toString": null}}')), [
    ['INVALID_NODE', 'acts.0.input.0.max'],
  ])
})

test('an act number setting with min above max is refused', () => {
  const num = (more: object) =>
    check([act({ input: [{ key: 'k', label: 'K', type: 'number', ...more }] })])
  assert.deepEqual(num({ min: 5, max: 1 }), [
    ['INVALID_NODE', 'acts.0.input.0.min'],
  ])
  assert.deepEqual(num({ min: 3, max: 3 }), [])
  assert.deepEqual(num({ min: 1 }), [])
  const msg = islandProblems(
    counter({
      settings: [{ key: 'k', label: 'K', type: 'number', min: 5, max: 1 }],
    }),
  ).map(p => [p.path, p.message])
  assert.equal(msg.length, 1)
  assert.equal(msg[0]![0], 'settings.0.min')
  assert.match(msg[0]![1]!, /min/)
})

test('an act select with a duplicate or empty value is refused', () => {
  const sel = (options: object[]) =>
    check([act({ input: [{ key: 'k', label: 'K', type: 'select', options }] })])
  const a = { value: 'a', label: 'A' }
  assert.deepEqual(sel([a, { value: 'b', label: 'B' }]), [])
  assert.deepEqual(sel([a, { value: 'a', label: 'B' }]), [
    ['INVALID_NODE', 'acts.0.input.0.options'],
  ])
  assert.deepEqual(sel([{ value: '', label: 'None' }]), [
    ['INVALID_NODE', 'acts.0.input.0.options'],
  ])
})

test('one act of an island may change, with no input of its own', () => {
  const now = act({ name: 'now', changes: true, input: undefined })
  assert.deepEqual(check([act(), now]), [])
  assert.deepEqual(check([now, act({ ...now, name: 'then' })]), [
    ['INVALID_NODE', 'acts.1.changes'],
  ])
  assert.deepEqual(check([act({ changes: 'yes' })]), [
    ['INVALID_NODE', 'acts.0.changes'],
  ])
  assert.deepEqual(
    check([
      act({ changes: true, input: [{ key: 'n', label: 'N', type: 'number' }] }),
    ]),
    [['INVALID_NODE', 'acts.0.input']],
  )
})

test('two acts of one name are refused', () => {
  assert.deepEqual(check([act(), act()]), [['INVALID_NODE', 'acts.1.name']])
})

test('an act needs a name and a description of non-empty plain text', () => {
  for (const key of ['name', 'description'])
    for (const v of ['', '<b>', 'a > b', 3, undefined])
      assert.deepEqual(
        check([act({ [key]: v })]),
        [['INVALID_NODE', `acts.0.${key}`]],
        `${key} ${v}`,
      )
})

test("an act name follows Culm's grammar for tool names", () => {
  for (const name of ['a', 'a'.repeat(128), 'a_b-c.d'])
    assert.deepEqual(check([act({ name })]), [], name)
  for (const name of ['', 'a'.repeat(129), 'a b', 'é', 'a\n', null, true])
    assert.deepEqual(
      islandProblems(counter({ acts: [act({ name })] as never })).map(p => [
        p.code,
        p.path,
        p.message,
      ]),
      [
        [
          'INVALID_NODE',
          'acts.0.name',
          'A tool name is 1 to 128 characters from A-Z, a-z, 0-9, _, - and the full stop.',
        ],
      ],
      JSON.stringify(name),
    )
})

test('an act input takes only setting types that have an input row', () => {
  assert.deepEqual(
    check([act({ input: [{ key: 'to', label: 'To', type: 'link' }] })]),
    [['INVALID_NODE', 'acts.0.input.0']],
  )
  assert.deepEqual(check([act({ input: [{ key: 'to' }] })]), [
    ['INVALID_NODE', 'acts.0.input.0'],
  ])
  assert.deepEqual(check([act({ input: 'index' })]), [
    ['INVALID_NODE', 'acts.0.input'],
  ])
})

test('acts of the wrong shape or class are refused without throwing', () => {
  assert.deepEqual(check('all'), [['INVALID_NODE', 'acts']])
  assert.deepEqual(check([null]), [['INVALID_NODE', 'acts.0']])
  assert.deepEqual(check([act({ class: 'write' })]), [
    ['INVALID_NODE', 'acts.0.class'],
  ])
})

test('an act description and input labels are non-blank text, and an act has no other keys', () => {
  for (const description of ['   ', '\n\t', 'a<b'])
    assert.deepEqual(
      islandProblems(counter({ acts: [act({ description })] as never })).map(
        p => [p.path, p.message],
      ),
      [
        [
          'acts.0.description',
          'An act "description" is text with no "<" or ">", and not empty.',
        ],
      ],
      JSON.stringify(description),
    )
  for (const [label, type] of [
    ['  ', 'select'],
    ['<x>', 'number'],
  ])
    assert.deepEqual(
      islandProblems(
        counter({
          acts: [
            act({
              input: [
                {
                  key: 'k',
                  label,
                  type,
                  ...(type === 'select'
                    ? { options: [{ value: 'a', label: 'A' }] }
                    : {}),
                },
              ],
            }),
          ] as never,
        }),
      ).map(p => [p.path, p.message]),
      [
        [
          'acts.0.input.0.label',
          'An act input "label" is text with no "<" or ">", and not empty.',
        ],
      ],
      label,
    )
  for (const more of [{ confirm: 'visitor' }, { extra: 1 }])
    assert.deepEqual(
      islandProblems(counter({ acts: [act(more)] as never })).map(p => [
        p.path,
        p.message,
      ]),
      [
        [
          'acts.0',
          'An act is a name, a description, a class and an input or "changes": true, and nothing else.',
        ],
      ],
      JSON.stringify(more),
    )
  assert.deepEqual(
    check([
      {
        name: 'highlight',
        description: 'Highlight the bar of one row.',
        class: 'page',
        input: [{ key: 'row', label: 'Row number, from 0', type: 'number' }],
      },
    ]),
    [],
  )
  // the rule is for act inputs only
  assert.deepEqual(
    islandProblems(
      counter({ settings: [{ key: 'k', label: '  ', type: 'text' }] }),
    ),
    [],
  )
})

test('withMountAsValue takes the default from an export list that holds other entries, as a minifier writes it', () => {
  const out = withMountAsValue(
    'const r=1;function t(e){return 1}export{t as default,r as helper};',
  )
  assert.ok(out?.includes('var __m = t;'))
  assert.ok(!out?.includes('export'))
  const out2 = withMountAsValue('var a=1,b=2;export{a as helper,b as default};')
  assert.equal(out2, 'var a=1,b=2;var __m = b;')
})

test('the esbuild output of a module with a named export and a default round-trips', () => {
  const min = transformSync(
    'export const helper = 1\nexport default function (el) { return helper }',
    { minify: true, format: 'esm' },
  ).code
  const out = withMountAsValue(min)
  assert.ok(out?.includes('var __m = '))
  assert.ok(!out?.includes('export'))
})

test('withMountAsValue rewrites the real default export, not one that a string, template, comment or regular expression holds', () => {
  const real = 'export default function mount(el){el.textContent=marker}'
  for (const before of [
    'const marker="export{fake as default,extra}"; ',
    "const marker='export default no'; ",
    'const marker=`export{fake as default}`; ',
    '// export{fake as default}\nconst marker=1; ',
    '/* export default no */ const marker=1; ',
    'const marker=/export default/; ',
  ])
    assert.equal(
      withMountAsValue(before + real),
      `${before}var __m = function mount(el){el.textContent=marker}`,
    )
  // esbuild folds 'export' + '{fake as default}' into one string ahead of the export list
  const text = 't.textContent="export{fake as default}"'
  assert.equal(
    withMountAsValue(`function e(t){${text}}export{e as default};`),
    `function e(t){${text}}var __m = e;`,
  )
  // quotes inside regular expressions open no string
  const escape = `function t(s){return s.replace(/"/g,"&quot;").replace(/'/g,"&#39;")}`
  assert.equal(
    withMountAsValue(
      `${escape}const x="export default";export{t as default,x as y};`,
    ),
    `${escape}const x="export default";var __m = t;`,
  )
  // a comment after the list stays
  assert.equal(
    withMountAsValue('export{m as default} /* kept */'),
    'var __m = m;/* kept */',
  )
  // text with no real export is read as before, so what was taken is still taken
  assert.equal(withMountAsValue('// export default x'), '// var __m = x')
})

test('withMountAsValue reads a keyword after a dot as a property, so the division after it opens no regular expression', () => {
  // esbuild output (format esm, minify) for a module with an `in` property
  const head = `function o(){return'"'}const n={in:4,do:2};function t(){return n.in/2}function r(){return"a/b"}function u(){return"export default App"}function i(){return"https://culm.dev"}function e(){return"REAL"+[typeof t,typeof u].join("")}`
  assert.equal(
    withMountAsValue(`${head}export{e as default};`),
    `${head}var __m = e;`,
  )
})

test('withMountAsValue reads a division after ++ or -- and a regular expression after else as code does', () => {
  const fake = 'const f="export default no";'
  for (const mid of [
    'n++/2;const q="/";',
    'n-- / 2;const q="/";',
    'if(a)b();else/"/.test(s);',
  ])
    assert.equal(
      withMountAsValue(`${fake}${mid}export default m;const r="x"`),
      `${fake}${mid}var __m = m;const r="x"`,
    )
})

test('withMountAsValue reads a regular expression after separate signs and after the of of a for, and a division after a name of', () => {
  const fake = 'const f="export default no";'
  for (const mid of [
    "const x = 1 + + /\"/.test('');",
    "const y = 1 - - /\"/.test('');",
    'n+++/"/.test(s);',
    'for(const x of /"/.exec("a")){}',
    'for (const [a] of /"/.exec("a")) {}',
    'of / 2 / "/".length;',
    'for (; of / 2 / "/".length; ) {}',
    'if (typeof of / "/".length / 2) {}',
    'for (a in of / "/".length / 2) {}',
  ])
    assert.equal(
      withMountAsValue(`${fake}${mid}export default m;const r="x"`),
      `${fake}${mid}var __m = m;const r="x"`,
      mid,
    )
  // the review's module: the real export list, not the string's text
  const list =
    'const x = 1 + + /"/.test(\'\');const fake = "export default wrong";function mount() {}export { mount as default };const tail = "x";'
  assert.equal(
    withMountAsValue(list),
    'const x = 1 + + /"/.test(\'\');const fake = "export default wrong";function mount() {}var __m = mount;const tail = "x";',
  )
})

test('withMountAsValue reads a regular expression after the parentheses of if, while, for and with, and a division after any others', () => {
  const fake = 'const f="export default no";'
  for (const mid of [
    'if(a)/"/.test(s);',
    'while (a) /"/.test(s);',
    'for(;;)/"/.test(s);',
    'with(o)/"/.test(s);',
    'if (s === ")") /"/.test(s);',
    'if (f(a)) /"/.test(s);',
    '(a) / b / "/".length;',
    'f(a) / 2 / "/".length;',
    'o.if(a) / 2 / "/".length;',
    // a comment between is not what the / follows
    'x=1; // c;\n/"/.test(s);',
    'if (a) /* why */ /"/.test(s);',
    'n = a /* half */ / 2 / "/".length;',
  ])
    assert.equal(
      withMountAsValue(`${fake}${mid}export default m;const r="x"`),
      `${fake}${mid}var __m = m;const r="x"`,
      mid,
    )
})

test('withMountAsValue reads parentheses as before inside a template that nests one in ${}', () => {
  for (const [head, tail] of [
    [
      "if(g(`${`)`}`)/2>0)globalThis.x='/';",
      ";globalThis.s='export default 1';",
    ],
    ["while(g(`${`)${v}`}`)/2>9){x=1}p='/';", ";s='export default 1/';"],
    // a closed nested template leaves later parentheses matched
    [
      "globalThis.t=`a${`b`}c`;if(globalThis.a)/\"/.test('');",
      ';globalThis.s="export default 1";',
    ],
  ])
    assert.equal(
      withMountAsValue(
        `${head}export default function m(){return 'MOUNT'}${tail}`,
      ),
      `${head}var __m = function m(){return 'MOUNT'}${tail}`,
      head,
    )
})

test('withMountAsValue keeps for await (const x of /"/.exec(s) || []) intact, so the output parses', () => {
  const src =
    'for await (const x of /"/.exec(s) || []) { y = "export default no" }\nexport default function mount(el){el.textContent="a"}'
  const out = withMountAsValue(src)
  assert.equal(
    out,
    'for await (const x of /"/.exec(s) || []) { y = "export default no" }\nvar __m = function mount(el){el.textContent="a"}',
  )
  // `for await` needs an async context
  assert.doesNotThrow(
    () => new Function(`return async()=>{ ${out} }`),
    'the rewritten module parses',
  )
})
