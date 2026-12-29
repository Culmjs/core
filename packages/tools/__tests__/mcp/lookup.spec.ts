import test from 'node:test'
import assert from 'node:assert/strict'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import {
  createRegistry,
  DECL_SCHEMAS,
  emptySite,
  LAYER_NAMES,
  type SiteDocument,
} from '@culmjs/core'
import { memoryStore } from '@culmjs/core/ops'
import { LOOK, STYLES } from '../../src/cli/blank.ts'
import { examples } from '../../src/mcp/json-authoring.ts'
import { createMcpServer } from '../../src/mcp/server.ts'
import { authoringSchema } from '../../src/schema/authoring.ts'

const site = (): SiteDocument => ({
  ...emptySite('Ada', LOOK),
  styles: STYLES,
})
async function connect(profile: object = { jsonOps: true }) {
  const registry = createRegistry()
  const server = createMcpServer({
    store: memoryStore({ s: site() }),
    registry,
    site: 's',
    data: { rows: {} },
    ...profile,
  })
  const [a, b] = InMemoryTransport.createLinkedPair()
  const client = new Client({ name: 'test', version: '0' })
  await Promise.all([server.connect(b), client.connect(a)])
  return async (name: string, args: Record<string, unknown>) => {
    const r = await client.callTool({ name, arguments: args })
    const text = (r.content as { text: string }[])[0]!.text
    return { text, json: JSON.parse(text), isError: r.isError === true }
  }
}
const kinds = Object.keys(
  authoringSchema(createRegistry()).$defs as Record<string, unknown>,
)
  .filter(k => k.startsWith('kind.'))
  .map(k => k.slice(5))
const styles = [
  ...Object.keys(DECL_SCHEMAS),
  ...LAYER_NAMES.filter(l => l !== 'base'),
  'when',
  'atWidth',
  'has',
  'state',
  'on',
]

test('describe answers every kind and every style key in at most 4,000 characters, each with an example that can be written', async () => {
  const call = await connect()
  const wrong: string[] = []
  for (const [what, name] of [
    ...kinds.map(k => ['kind', k] as const),
    ...styles.map(k => ['style', k] as const),
  ]) {
    const r = await call('describe', { [what]: name })
    const at = `${what} ${name}`
    assert.equal(r.isError, false, `${at}: ${r.text}`)
    assert.ok(r.text.length <= 4000, `${at}: ${r.text.length}`)
    if (what === 'style') assert.ok(r.json.takes, at)
    const { example } = r.json.key ?? r.json
    // an island is made in the folder, and an instance needs a component of the site
    if (what === 'kind' && ['island', 'instance'].includes(name)) continue
    if (
      !example ||
      (what === 'style' &&
        name in DECL_SCHEMAS &&
        !JSON.stringify(example).includes(`"${name}":`))
    ) {
      wrong.push(`${at} has no example`)
      continue
    }
    for (const node of [r.json.example, r.json.key?.example].filter(Boolean)) {
      // a site of its own, so ids do not meet
      const w = await (
        await connect()
      )('write', {
        baseRevision: 0,
        page: r.json.page ?? 'home',
        ops: [node.op ? node : { op: 'insert', node }],
      })
      if (w.isError) wrong.push(`${at}: ${w.json.problems?.[0]?.message}`)
    }
  }
  assert.deepEqual(wrong, [])
})

test('describe names the settings of a kind, the colour forms and the kinds a key stands on, and gives close names for an unknown one', async () => {
  for (const profile of [{ jsonOps: true }, { sections: true }, {}]) {
    const call = await connect(profile)
    const button = (await call('describe', { kind: 'button' })).json
    assert.ok(
      button.settings.some((s: { key: string }) => s.key === 'iconOnly'),
    )
    assert.ok(button.states.includes('pressed'))
    assert.ok(button.bindable.includes('label'))
    assert.ok(button.style.includes('iconSize'))
    const { json: colour } = await call('describe', { style: 'color' })
    assert.match(colour.takes, /"alpha":0 to 1/)
    assert.match(colour.takes, /"mix":\[/)
    assert.ok(colour.kinds.includes('text'))
    assert.ok(!colour.kinds.includes('image'))
    const said = async (args: Record<string, unknown>) => {
      const r = await call('describe', args)
      assert.equal(r.isError, true)
      return r.json.problems[0].message as string
    }
    assert.match(
      await said({ style: 'colour' }),
      /^There is no style key "colour"\. Close: color, .*borderColor/,
    )
    assert.equal(
      await said({ kind: 'buton' }),
      'There is no kind "buton". Close: button.',
    )
    assert.equal(
      await said({ kind: 'text', style: 'color' }),
      'Give one of kind, style, example, look or languages.',
    )
  }
})

test('describe {example} "state" is a button that changes a state and a block with a when, and every example can be written', async () => {
  const state = JSON.stringify(examples.state)
  assert.match(state, /"toggle"/)
  assert.match(state, /"when"/)
  for (const node of Object.values(examples)) {
    const w = await (
      await connect()
    )('write', {
      baseRevision: 0,
      page: 'home',
      ops: [{ op: 'insert', node }],
    })
    assert.equal(w.isError, false, w.text)
  }
})
