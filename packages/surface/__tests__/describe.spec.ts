import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { API_VERSION, KINDS } from '@culmjs/core'
import { markerRegistry, PROFILE } from '../../core/__tests__/surfaceKit.ts'
import {
  DESCRIBE_VERSION,
  OPTIONS_EXAMPLE,
  ORDER_RULES,
  OUTLINE_WRITING_RULES,
  STYLE_EXAMPLES,
  WRITING_RULES,
  describeSurface,
} from '../src/describe.ts'
import { OUTLINE_VERSION } from '../src/index.ts'
import { make, NOTES_PLUGIN, P, registry } from './kit.ts'

test('the package entry exports OUTLINE_VERSION, 2', () => {
  assert.equal(OUTLINE_VERSION, 2)
})

const NINE = [
  'add',
  'setProps',
  'setText',
  'setStyle',
  'move',
  'remove',
  'insertBlock',
  'setBlockSetting',
  'setAction',
]

function described(profile = P) {
  const r = describeSurface(registry(), profile)
  assert.ok(r.ok, JSON.stringify(!r.ok && r.problems))
  return r
}
const exampleLines = (text: string) =>
  text.split('\n').filter(l => l.startsWith('{"op"'))

test('the text for the profile names the nine ops and its kinds', () => {
  const { text, version } = described()
  console.log(`describeSurface(P): ${text.length} characters`)
  assert.equal(version, DESCRIBE_VERSION)
  assert.ok(text.length <= 6000)
  for (const op of NINE) assert.ok(text.includes(`"op":"${op}"`), op)
  for (const k of P.kinds) assert.ok(text.includes(k), k)
  for (const b of P.blocks) assert.ok(text.includes(b), b)
  assert.ok(text.includes('^[a-z0-9]{1,20}$'))
  for (const op of ['theme', 'setLiveSources', 'addPage', 'setTool'])
    assert.ok(!text.includes(op), op)
  for (const l of exampleLines(text)) assert.ok(!l.includes('"tree"'), l)
})

const NO_TEXT_SETTING = ['plainform', 'marker']
const profiles: [string, typeof P][] = [
  ['P', P],
  ['no blocks', { ...P, blocks: [] }],
  ['blocks, none with a text setting', { ...P, blocks: NO_TEXT_SETTING }],
  ['no text kind', { ...P, kinds: P.kinds.filter(k => k !== 'text') }],
  ['core PROFILE blocks', { ...P, blocks: ['locked', 'plainform'] }],
  ['only locked', { ...P, blocks: ['locked'] }],
  [
    'plainform without field',
    { ...P, blocks: ['plainform'], kinds: P.kinds.filter(k => k !== 'field') },
  ],
  ['no form', { ...P, kinds: P.kinds.filter(k => k !== 'form') }],
]

for (const [name, profile] of profiles)
  test(`each example line is accepted by a stream: ${name}`, () => {
    const { text } = described(profile)
    const lines = exampleLines(text)
    for (const op of NINE) assert.ok(text.includes(op), op)
    // every op has an example for P: nine ops and the add that creates the form
    if (name === 'P') assert.equal(lines.length, NINE.length + 1)
    if (name === 'only locked' || name === 'plainform without field')
      for (const op of ['insertBlock', 'setBlockSetting'])
        assert.ok(text.includes(`${op}: no example`), op)
    if (name === 'core PROFILE blocks')
      assert.ok(!text.includes('"block":"locked"'))
    if (name !== 'P')
      for (const w of ['"block":"block"', '"key":"key"'])
        assert.ok(!text.includes(w), w)
    if (name === 'no blocks') assert.ok(!text.includes('"op":"insertBlock"'))
    if (name === 'no text kind') assert.ok(!text.includes('"kind":"text"'))
    const step = make({ profile })
      .stream()
      .write(lines.join('\n') + '\n')
    assert.deepEqual(
      step.lines.filter(l => !l.ok),
      [],
    )
    assert.equal(step.lines.length, lines.length)
  })

test('the profile with every kind and block is ok within 6,000 or refused at 6,000', () => {
  const reg = registry()
  const all = {
    ...P,
    kinds: [...Object.keys(KINDS), ...[...reg.kinds()].map(k => k[0])],
    blocks: reg.blocks().map(b => b.id),
  }
  const r = describeSurface(reg, all)
  if (r.ok) {
    console.log(`describeSurface(every kind): ok, ${r.text.length} characters`)
    assert.ok(r.text.length <= 6000)
  } else {
    console.log(
      `describeSurface(every kind): refused, ${JSON.stringify(r.problems)}`,
    )
    assert.equal(r.problems[0]!.code, 'RESOURCE_LIMIT_EXCEEDED')
    assert.equal(r.problems[0]!.path, 'profile')
    assert.equal(r.problems[0]!.limit, 6000)
    assert.ok(Number(r.problems[0]!.measured) > 6000)
  }
})

test('the same inputs give byte-equal text', () => {
  assert.equal(described().text, described().text)
})

test('the text holds each order rule; the first names the submit button', () => {
  const { text } = described()
  for (const rule of ORDER_RULES) assert.ok(text.includes(rule), rule)
  for (const w of ['trigger', 'link', 'repeated rows', 'show conditions'])
    assert.ok(ORDER_RULES[0]!.includes(w), w)
})

test('the text holds each writing rule, and a surface refuses what the first one forbids', async () => {
  const { text } = described()
  for (const rule of WRITING_RULES) assert.ok(text.includes(rule), rule)
  // tabs a surface takes, so the text does not say that it refuses them
  assert.ok(!WRITING_RULES[0]!.includes('tabs'))
  for (const setting of ['command', 'opens', 'src']) {
    const w = make().stream()
    const line = JSON.stringify({
      op: 'add',
      parent: 'homeroot',
      index: 0,
      node: {
        id: 'b',
        kind: setting === 'src' ? 'image' : 'button',
        props:
          setting === 'src'
            ? { alt: 'x', src: '/a.png' }
            : { label: 'x', [setting]: 'back' },
      },
    })
    const step = await w.write(line + '\n')
    assert.equal(step.lines[0]!.ok, false, setting)
  }
})

test('the text lists the values of a few-valued setting, and the link rule matches the surface', async () => {
  const { text } = described()
  assert.ok(text.includes('- field.name: name, email, subject, message'))
  assert.ok(!text.includes('button.command'))
  const accepts = async (link: unknown, s = make()) => {
    const step = await s.stream().write(
      JSON.stringify({
        op: 'add',
        parent: 'homeroot',
        index: 0,
        node: { id: 'b', kind: 'button', props: { label: 'x', link } },
      }) + '\n',
    )
    return step.lines[0]!.ok
  }
  assert.equal(await accepts({ url: '/reports' }), true)
  assert.equal(await accepts('/reports'), false)
  assert.equal(await accepts({ page: 'home' }), false)
  // each link the text teaches goes somewhere; a link to a page the surface does not have is taken and goes nowhere
  for (const taught of [WRITING_RULES[1]!, OUTLINE_WRITING_RULES[1]!]) {
    const links = [...taught.matchAll(/\{"[^}]*\}/g)].map(m => JSON.parse(m[0]))
    assert.equal(links.length, 2, taught)
    for (const link of links) {
      const s = make()
      assert.equal(await accepts(link, s), true)
      assert.ok(
        JSON.stringify(s.snapshot().nodes).includes(`"href":"${link.url}"`),
        JSON.stringify(link),
      )
    }
  }
})

test('a profile whose text passes 6,000 characters is refused with its true length', () => {
  const reg = registry()
  const ids = Array.from({ length: 200 }, (_, i) => `longnoteblock${i}`)
  reg.use({
    ...NOTES_PLUGIN,
    name: 'many',
    blocks: ids.map(id => ({ ...NOTES_PLUGIN.blocks![0]!, id })),
  })
  const r = describeSurface(reg, { ...P, blocks: [...P.blocks, ...ids] })
  assert.ok(!r.ok, 'expected a refusal')
  assert.equal(r.problems[0]!.code, 'RESOURCE_LIMIT_EXCEEDED')
  assert.equal(r.problems[0]!.path, 'profile')
  assert.equal(r.problems[0]!.limit, 6000)
  // the true length: each block adds one line, so the text grows past 6,000
  const measured = Number(r.problems[0]!.measured)
  assert.ok(measured > 6000, String(measured))
  const fewer = describeSurface(reg, P)
  assert.ok(fewer.ok && fewer.text.length <= 6000)
})

const outlineText = (profile = P) => {
  const r = describeSurface(registry(), profile, { spelling: 'outline' })
  assert.ok(r.ok, JSON.stringify(!r.ok && r.problems))
  return r
}
/** The example lines of the outline text: those between "Examples:" and the first blank line. */
const outlineExamples = (text: string) =>
  text.split('Examples:\n')[1]!.split('\n\n')[0]!.split('\n')

test('the default text is unchanged by the spelling option', () => {
  assert.equal(
    describeSurface(registry(), P, { spelling: 'core' }).ok &&
      (describeSurface(registry(), P, { spelling: 'core' }) as { text: string })
        .text,
    described().text,
  )
  assert.deepEqual(describeSurface(registry(), P, {}), described())
})

test('the outline text teaches the grammar, with an example line for each op', () => {
  const { text, version } = outlineText()
  console.log(`describeSurface(P, outline): ${text.length} characters`)
  assert.equal(version, 2)
  assert.match(text, /outline/)
  assert.ok(text.length <= 6000)
  const lines = outlineExamples(text)
  // add (a top-level line), then the op lines by their sign
  for (const sign of ['~', '=', '*', '>', '-', '&', '%', '!'])
    assert.ok(
      lines.some(l => l.startsWith(sign)),
      sign,
    )
  assert.ok(
    lines.some(l => l.startsWith(' ')),
    'a line below another',
  )
  assert.ok(
    lines.some(l => l.startsWith('# ')),
    'a heading',
  )
  for (const k of P.kinds) assert.ok(text.includes(k), k)
  for (const b of P.blocks) assert.ok(text.includes(b), b)
  assert.ok(text.includes('- field.name: name, email, subject, message'))
  for (const w of [
    'n1',
    'quotes',
    'one line late',
    '^parent',
    '| ',
    'no prose',
    'code fences',
    'a digit or $',
  ])
    assert.ok(text.includes(w), w)
  assert.ok(!text.includes('"op":'), 'no JSON op examples')
})

test('the outline text keeps the order and writing rules, adapted', () => {
  const { text } = outlineText()
  for (const w of [
    'trigger',
    'repeated rows',
    'show conditions',
    'An empty list is refused',
    'command',
    'opens',
    'link={"url":"/about"}',
    'never a bare string',
    'one visible string',
    'refused section loses its whole subtree',
  ])
    assert.ok(text.includes(w), w)
})

for (const [name, profile] of profiles)
  test(`each outline example is accepted by an outline stream: ${name}`, () => {
    const { text } = outlineText(profile)
    const lines = outlineExamples(text)
    const s = make({ profile }).stream({ spelling: 'outline' })
    const step = s.write(lines.join('\n') + '\n')
    const end = s.close()
    assert.deepEqual(
      [...step.lines, ...end.lines].filter(l => !l.ok),
      [],
    )
    assert.ok(end.applied >= lines.filter(l => !l.startsWith(' ')).length)
    if (name === 'no text kind') assert.ok(!lines.some(l => l.startsWith('#')))
    if (name === 'no blocks') assert.ok(!lines.some(l => l.startsWith('&')))
    if (name === 'no form') assert.ok(!lines.some(l => l.startsWith('form')))
  })

test('the outline text for every kind and block is within 6,000 or refused with its true length', () => {
  const reg = registry()
  const all = {
    ...P,
    kinds: [...Object.keys(KINDS), ...[...reg.kinds()].map(k => k[0])],
    blocks: reg.blocks().map(b => b.id),
  }
  const r = describeSurface(reg, all, { spelling: 'outline' })
  console.log(
    `describeSurface(every kind, outline): ${r.ok ? r.text.length : JSON.stringify(r.problems)}`,
  )
  if (!r.ok) assert.ok(Number(r.problems[0]!.measured) > 6000)
  const ids = Array.from({ length: 200 }, (_, i) => `longnoteblock${i}`)
  reg.use({
    ...NOTES_PLUGIN,
    name: 'many',
    blocks: ids.map(id => ({ ...NOTES_PLUGIN.blocks![0]!, id })),
  })
  const over = describeSurface(
    reg,
    { ...P, blocks: [...P.blocks, ...ids] },
    { spelling: 'outline' },
  )
  assert.ok(!over.ok)
  assert.equal(over.problems[0]!.limit, 6000)
  assert.ok(Number(over.problems[0]!.measured) > 6000)
})

test('a spelling that is neither core nor outline throws a TypeError, as the stream does', () => {
  assert.throws(
    () => describeSurface(registry(), P, { spelling: 'xml' as never }),
    (e: unknown) => e instanceof TypeError && /outline/.test(e.message),
  )
})

test('a profile with pieces still produces block and outline examples', () => {
  const withPieces = { ...P, pieces: ['card'] }
  const core = describeSurface(registry(), withPieces)
  assert.ok(core.ok, JSON.stringify(!core.ok && core.problems))
  assert.ok(core.text.includes('"op":"insertBlock"'))
  assert.ok(core.text.includes('"op":"setBlockSetting"'))
  const out = describeSurface(registry(), withPieces, { spelling: 'outline' })
  assert.ok(out.ok, JSON.stringify(!out.ok && out.problems))
  const ex = outlineExamples(out.text)
  assert.ok(ex.length > 5, `expected outline examples, got ${ex.length}`)
  assert.ok(ex.some(l => l.startsWith('&')))
  assert.ok(ex.some(l => l.startsWith('%')))
})

test('a profile without pieces describes exactly as before (Stage 9 binds this hash)', () => {
  const base = JSON.parse(
    readFileSync(
      new URL('./pieces/describe.sha256.json', import.meta.url),
      'utf8',
    ),
  )
  for (const spelling of ['core', 'outline'] as const) {
    const r = describeSurface(registry(), P, { spelling })
    assert.ok(r.ok)
    assert.equal(
      createHash('sha256').update(r.text).digest('hex'),
      base[spelling],
      spelling,
    )
  }
})

const add = (node: object) =>
  JSON.stringify({ op: 'add', parent: 'homeroot', index: 0, node }) + '\n'
const refused = async (node: object) =>
  (await make().stream().write(add(node))).lines[0]!.ok === false

test('the kind and choice lines leave out what a surface refuses, and the surface refuses each', async () => {
  for (const spelling of ['core', 'outline'] as const) {
    const r = describeSurface(registry(), P, { spelling })
    assert.ok(r.ok)
    const kindLines = r.text.split('\n').filter(l => /^- [a-z.-]+\(/.test(l))
    assert.ok(kindLines.length >= P.kinds.length)
    for (const l of kindLines)
      for (const w of ['layer', 'opens', 'command', 'tabs', 'src'])
        assert.ok(!new RegExp(`[ ,]${w}(,|$)`).test(l), `${w}: ${l}`)
    for (const k of ['box', 'row', 'column'])
      assert.ok(
        !/[ ,]open(,|$)/.test(kindLines.find(l => l.startsWith(`- ${k}(`))!),
        k,
      )
    assert.match(
      kindLines.find(l => l.startsWith('- details('))!,
      /[ ,]open(,|$)/,
    )
    assert.ok(!/^- [a-z]+\.(layer|tabs):/m.test(r.text))
    // the field line teaches none of the props that only a field's own control takes (a text field takes `value` all the same: the text is full)
    const fieldLine = kindLines.find(l => l.startsWith('- field('))!
    assert.match(fieldLine, /name/)
    for (const w of ['disabled', 'value', 'post'])
      assert.ok(
        !new RegExp(`[ ,(]${w}(,|\\)|$)`).test(fieldLine),
        `${w}: ${fieldLine}`,
      )
    const input = r.text.split('\n').find(l => l.startsWith('- field.input:'))!
    assert.ok(input && !input.includes('password'), input)
    for (const w of ['date', 'select', 'checkbox', 'radio', 'switch', 'range'])
      assert.ok(input.includes(w), `${w}: ${input}`)
    for (const w of ['options', 'min', 'max', 'step', 'checked'])
      assert.match(fieldLine, new RegExp(`[ ,]${w}([ ,]|$)`))
    assert.ok(r.text.includes(`options ${JSON.stringify(OPTIONS_EXAMPLE)}`))
  }
  assert.ok(
    await refused({
      id: 'f',
      kind: 'form',
      children: [
        { id: 'b', kind: 'button', props: { label: 'x' } },
        {
          id: 'i',
          kind: 'field',
          props: { name: 'name', input: 'password', key: 'k' },
        },
      ],
    }),
  )
  assert.ok(await refused({ id: 'b', kind: 'box', props: { layer: 'dialog' } }))
  for (const [input, more] of Object.entries({
    select: { options: OPTIONS_EXAMPLE },
    radio: { options: OPTIONS_EXAMPLE },
    checkbox: { checked: true },
    switch: {},
    range: { min: 8, max: 16, step: 4 },
  }))
    assert.ok(
      !(await refused({
        id: 'f',
        kind: 'form',
        children: [
          { id: 'b', kind: 'button', props: { label: 'x' } },
          {
            id: 'i',
            kind: 'field',
            props: {
              name: 'name',
              input,
              key: 'k',
              ...more,
            },
          },
        ],
      })),
      input,
    )
})

test('the kind lines leave out the link of a row, column and box, which a surface takes, and keep the link of a button', async () => {
  for (const spelling of ['core', 'outline'] as const) {
    const r = describeSurface(registry(), P, { spelling })
    assert.ok(r.ok)
    const lines = r.text.split('\n').filter(l => /^- [a-z.-]+\(/.test(l))
    for (const k of ['box', 'row', 'column'])
      assert.ok(
        !/[ ,]link(,|$)/.test(lines.find(l => l.startsWith(`- ${k}(`))!),
        `${spelling} ${k}`,
      )
    assert.match(
      lines.find(l => l.startsWith('- button('))!,
      /[ ,]link(,|$)/,
    )
  }
  assert.ok(
    !(await refused({
      id: 'c',
      kind: 'box',
      props: { link: { url: 'https://x.org/' } },
      children: [
        {
          id: 't',
          kind: 'text',
          props: { level: 'p', runs: [{ text: 'Hi' }] },
        },
      ],
    })),
  )
  assert.ok(
    await refused({
      id: 'c',
      kind: 'box',
      props: { link: { url: 'https://x.org/' } },
      children: [{ id: 'b', kind: 'button', props: { label: 'Go' } }],
    }),
  )
})

test('a kind no surface takes is left out; a plug-in kind keeps its bounds', () => {
  const r = markerRegistry()
  r.use({
    name: 'extra',
    version: 1,
    api: [API_VERSION],
    runs: ['build'],
    trust: 'declarative',
    kinds: {
      meter: {
        ...KINDS.divider,
        label: 'Meter',
        props: {
          label: { type: 'text' },
          max: { type: 'number', min: 1, max: 100 },
        },
      },
      keypad: {
        ...KINDS.divider,
        label: 'Keypad',
        props: { keys: { type: 'text' } },
      },
    },
  })
  const profile = {
    ...PROFILE,
    kinds: [...PROFILE.kinds, 'embed', 'meter', 'keypad'],
  }
  for (const spelling of ['core', 'outline'] as const) {
    const d = describeSurface(r, profile, { spelling })
    assert.ok(d.ok, JSON.stringify(!d.ok && d.problems))
    assert.ok(!/^- embed\(/m.test(d.text), spelling)
    assert.match(d.text, /^- meter\(leaf\): label, max$/m, spelling)
    assert.match(d.text, /^- keypad\(leaf\): keys$/m, spelling)
    assert.match(d.text, /^- plainform /m, spelling)
  }
})

test('both spellings hold the styles line, and each example is accepted on the kind it names', () => {
  const on = {
    text: ['text'],
    'any block': ['box', 'row', 'column'],
    'a row or column': ['row', 'column'],
  } as const
  for (const spelling of ['core', 'outline'] as const) {
    const r = describeSurface(registry(), P, { spelling })
    assert.ok(r.ok)
    assert.ok(
      r.text.includes(
        spelling === 'core'
          ? 'Styles (setStyle decl,'
          : 'Styles (| key=value):',
      ),
    )
    assert.ok(
      r.text.includes(
        'Colours: brand, ink, bg, muted, line, accent, on-accent, deep, on-deep, accentSoft, or "#rrggbb".',
      ),
    )
  }
  const core = described()
    .text.split('\n')
    .find(l => l.startsWith('Styles'))!
  const outline = outlineText()
    .text.split('\n')
    .find(l => l.startsWith('Styles'))!
  assert.ok(
    core.includes(
      'on text {"color":"ink","size":16,"weight":700,"font":"sys:serif","textAlign":"center"}; on any block {"padding":16,"bg":"brand","radius":8,"border":{"width":1,"color":"line"},"shadow":"soft","width":"fill"}; on a row or column {"gap":16,"justify":"between","align":"center"}.',
    ),
  )
  assert.ok(
    outline.includes(
      'on text color=ink size=16 weight=700 font=sys:serif textAlign=center; on any block padding=16 bg=brand radius=8 border={"width":1,"color":"line"} shadow=soft width=fill; on a row or column gap=16 justify=between align=center.',
    ),
  )
  for (const [who, key, value] of STYLE_EXAMPLES)
    for (const kind of on[who as keyof typeof on]) {
      const s = make().stream()
      const step = s.write(
        add({
          id: 'x',
          kind,
          props: kind === 'text' ? { runs: [{ text: 'a' }] } : {},
        }) +
          JSON.stringify({
            op: 'setStyle',
            id: 'x',
            layer: 'base',
            decl: { [key]: value },
          }) +
          '\n',
      )
      assert.deepEqual(
        step.lines.filter(l => !l.ok),
        [],
        `${who} ${key} on ${kind}`,
      )
      const o = make({ profile: P }).stream({ spelling: 'outline' })
      const v =
        typeof value === 'string' && /^[A-Za-z][\w:-]*$/.test(value)
          ? value
          : JSON.stringify(value)
      const body =
        kind === 'text'
          ? `text.x | ${key}=${v} A\n`
          : `${kind}.x | ${key}=${v}\n`
      const out = [...o.write(body).lines, ...o.close().lines]
      assert.deepEqual(
        out.filter(l => !l.ok),
        [],
        `outline ${who} ${key} on ${kind}`,
      )
      assert.ok(out.length >= 1)
    }
})

test('the data line names the sources of the registry and a list over one is accepted', () => {
  for (const spelling of ['core', 'outline'] as const) {
    const r = describeSurface(registry(), P, { spelling })
    assert.ok(r.ok)
    const data = r.text.split('\n').find(l => l.startsWith('Data:'))
    assert.ok(
      data?.includes('Sources: tasks (key id; id, title)'),
      String(data),
    )
    assert.ok(data!.includes('bind'))
    const noList = describeSurface(
      registry(),
      { ...P, kinds: P.kinds.filter(k => k !== 'list') },
      { spelling },
    )
    assert.ok(noList.ok && !noList.text.includes('Data:'))
  }
  const o = make().stream({ spelling: 'outline' })
  const out = [
    ...o.write(
      'list.l $repeat={"source":"tasks"}\n box\n  text runs=[{"text":"","bind":{"from":"item","field":"title"}}]\n',
    ).lines,
    ...o.close().lines,
  ]
  assert.ok(out.length > 0 && out.every(l => l.ok), JSON.stringify(out))
  const c = make().stream()
  const step = c.write(
    add({
      id: 'l',
      kind: 'list',
      repeat: { source: 'tasks' },
      children: [
        {
          id: 'bx',
          kind: 'box',
          children: [
            {
              id: 'tx',
              kind: 'text',
              props: {
                runs: [{ text: '', bind: { from: 'item', field: 'title' } }],
              },
            },
          ],
        },
      ],
    }),
  )
  assert.deepEqual(
    step.lines.filter(l => !l.ok),
    [],
  )
})

test('the data line writes a long source name and field name whole', () => {
  const name = 'a'.repeat(120)
  const field = 'f'.repeat(120)
  const reg = registry()
  reg.use({
    ...NOTES_PLUGIN,
    name: 'long',
    blocks: [],
    sources: [{ name, fields: { [field]: 'text' }, sample: [] }],
  })
  for (const spelling of ['core', 'outline'] as const) {
    // no blocks: room under the 6,000 ceiling, so the data line is not dropped
    const r = describeSurface(reg, { ...P, blocks: [] }, { spelling })
    assert.ok(r.ok)
    assert.ok(r.text.includes(`${name} (${field})`), spelling)
  }
  const step = make({ registry: reg })
    .stream()
    .write(
      JSON.stringify({
        op: 'add',
        parent: 'homeroot',
        index: 0,
        node: {
          id: 'l',
          kind: 'list',
          repeat: { source: name },
          children: [
            {
              id: 'bx',
              kind: 'box',
              children: [
                {
                  id: 'tx',
                  kind: 'text',
                  props: {
                    runs: [{ text: '', bind: { from: 'item', field } }],
                  },
                },
              ],
            },
          ],
        },
      }) + '\n',
    )
  assert.deepEqual(
    step.lines.filter(l => !l.ok),
    [],
  )
})

test('every profile of the list stays within 6,000 characters in both spellings', () => {
  for (const [name, profile] of profiles)
    for (const spelling of ['core', 'outline'] as const) {
      const r = describeSurface(registry(), profile, { spelling })
      assert.ok(r.ok, `${name} ${spelling}`)
      console.log(
        `describeSurface(${name}, ${spelling}): ${r.text.length} characters`,
      )
      assert.ok(r.text.length <= 6000, `${name} ${spelling}`)
    }
})

test('a text over 6,000 characters drops the data line first, then the styles line, and is refused only without them', () => {
  const reg = registry()
  const ids = Array.from({ length: 200 }, (_, i) => `longnoteblock${i}`)
  reg.use({
    ...NOTES_PLUGIN,
    name: 'many',
    blocks: ids.map(id => ({ ...NOTES_PLUGIN.blocks![0]!, id })),
  })
  const fit = (n: number) => {
    const r = describeSurface(reg, {
      ...P,
      blocks: [...P.blocks, ...ids.slice(0, n)],
    })
    return r.ok ? r.text : undefined
  }
  const full = fit(0)!
  assert.ok(full.includes('Data:') && full.includes('Styles'))
  let n = 0
  let sawStylesOnly = false
  let sawNeither = false
  for (; n < 200; n++) {
    const t = fit(n)
    if (t === undefined) break
    assert.ok(t.length <= 6000)
    if (t.includes('Styles') && !t.includes('Data:')) sawStylesOnly = true
    if (!t.includes('Styles')) {
      assert.ok(!t.includes('Data:'))
      sawNeither = true
    }
  }
  assert.ok(sawStylesOnly && sawNeither, `${sawStylesOnly} ${sawNeither}`)
  assert.ok(n < 200, 'refused once even the bare text is over 6,000')
})

test('the options line of the outline text can be written as it stands', () => {
  const line = `options=${JSON.stringify(OPTIONS_EXAMPLE)}`
  assert.ok(outlineText().text.includes(line.replace('=', ' ')))
  const s = make().stream({ spelling: 'outline' })
  const out = [
    ...s.write(
      `form.f !send="Send"\n field.size name=name key=size input=select ${line} Size\n field.n name=name key=n input=range min=8 max=16 step=4 Hours\n field.c name=name key=c input=checkbox checked=true Late\n button.go Go\n`,
    ).lines,
    ...s.close().lines,
  ]
  assert.ok(out.length > 0 && out.every(l => l.ok), JSON.stringify(out))
})

test('the outline text says where a style goes, and a style before the text is applied', () => {
  const { text } = outlineText()
  assert.ok(text.includes('before the text'))
  const s = make().stream({ spelling: 'outline' })
  const out = [
    ...s.write('text.t | color=brand Hello\n').lines,
    ...s.close().lines,
  ]
  assert.ok(out.length > 0 && out.every(l => l.ok), JSON.stringify(out))
  assert.equal(described().version, 2)
  assert.equal(outlineText().version, 2)
})
