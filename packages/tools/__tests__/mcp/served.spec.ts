import test, { after } from 'node:test'
import { createHash } from 'node:crypto'
import assert from 'node:assert/strict'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { createRegistry, emptySite, type Data } from '@culmjs/core'
import { memoryStore } from '@culmjs/core/ops'
import { LOOK, STYLES } from '../../src/cli/blank.ts'
import { createMcpServer, servedText } from '../../src/mcp/server.ts'
import { JSON_GUIDE, MCP_POINTER } from '../../src/mcp/json-authoring.ts'

const data: Data = { rows: {} }
const closers: (() => Promise<void>)[] = []
after(async () => {
  for (const c of closers) await c()
})

/** A browser whose pages hold nothing past the screen edge: enough for `measure` to run. */
const fakeBrowser = () => {
  let serve: ((url: string) => Promise<unknown>) | undefined
  const page = {
    close: async () => {},
    blocked: [] as string[],
    errors: [] as string[],
    setViewport: async () => {},
    setScheme: async () => {},
    setReducedMotion: async () => {},
    setTouch: async () => {},
    tab: async () => {},
    setScripts: async () => {},
    unblock: async () => {},
    answer: async (f: typeof serve) => {
      serve = f
    },
    goto: async (url: string) => {
      await serve?.(url)
      return { ok: true }
    },
    screenshot: async () => new Uint8Array(),
    evaluate: async (expr: string) => {
      const m = /\)\(document, window, (\d+)\)$/.exec(expr)
      if (m)
        return {
          width: +m[1]!,
          docWidth: +m[1]!,
          nodes: [],
          wide: [],
        }
      return expr.includes('fonts.ready') ? true : []
    },
  }
  return {
    version: 'Fake/1',
    newPage: async () => page,
    close: async () => {},
  }
}

// the `describe {}` reply of the test site, characters (the guide is JSON-escaped inside it; the outline is the empty site's header, footer and home)
const DESCRIBE_REPLY = 4828
const NAME = 'Zorbquux Bakery'
const ID = 'site-id-q7x'

/** A compact server over a folder-like stub, so all 7 tools are offered. */
async function connect(
  name = NAME,
  more: Partial<Parameters<typeof createMcpServer>[0]> = {},
  doc: object = {},
) {
  const registry = createRegistry()
  const server = createMcpServer({
    store: memoryStore({
      [ID]: { ...emptySite(name, LOOK), styles: STYLES, ...doc },
    }),
    registry,
    site: ID,
    data,
    jsonOps: true,
    ...more,
    browser: fakeBrowser() as never,
    addPackage: async () => {
      throw new Error('not called')
    },
    build: async () => ({
      ok: true,
      manifest: { pages: [], scripts: [], styles: [] } as never,
    }),
  })
  const [a, b] = InMemoryTransport.createLinkedPair()
  const client = new Client({ name: 'test', version: '0' })
  await Promise.all([server.connect(b), client.connect(a)])
  closers.push(() => client.close())
  return client
}

const call = (client: Client, name: string, args = {}) =>
  client.callTool({ name, arguments: args })
const served = async (client: Client) =>
  JSON.stringify([(await client.listTools()).tools, client.getInstructions()])

test('compact_bytes_stable: tools/list and instructions are byte-identical between calls, servers and revisions', async () => {
  const a = await connect()
  const b = await connect()
  const one = await served(a)
  assert.equal(await served(a), one, 'second call')
  assert.equal(await served(b), one, 'second server')
  const w = await call(a, 'write', {
    baseRevision: 0,
    page: 'home',
    ops: [{ op: 'insert', node: { kind: 'text', id: 't', text: 'Hi' } }],
  })
  assert.equal(w.isError, undefined, JSON.stringify(w.content))
  assert.equal(await served(a), one, 'revision 1')
})

test('compact_bytes_free_of_state: the served texts hold no site name, revision or site id', async () => {
  const text = await served(await connect())
  assert.ok(!text.includes(NAME), 'site name')
  assert.ok(!text.includes(ID), 'site id')
  assert.doesNotMatch(text, /revision \d|"revision":\d|\brevision=\d/i)
})

test('no_structured_content: no tool has an outputSchema and no reply carries structuredContent', async () => {
  const client = await connect()
  for (const t of (await client.listTools()).tools)
    assert.equal(t.outputSchema, undefined, t.name)
  const w = await call(client, 'write', {
    baseRevision: 0,
    page: 'home',
    ops: [{ op: 'insert', node: { kind: 'text', id: 't', text: 'Hi' } }],
  })
  for (const [name, r] of [
    ['describe', await call(client, 'describe')],
    ['find', await call(client, 'find')],
    ['write', w],
    ['measure', await call(client, 'measure')],
    ['build', await call(client, 'build')],
  ] as const) {
    assert.equal(r.isError, undefined, `${name} ${JSON.stringify(r.content)}`)
    assert.equal(r.structuredContent, undefined, name)
  }
})

const describeReply = async (client: Client) =>
  (
    (await call(client, 'describe')).content as { type: string; text: string }[]
  )[0]!.text

test('pointer_only: the compact instructions are the pointer, at most 200 characters, naming describe and write', async () => {
  const client = await connect()
  assert.equal(client.getInstructions(), MCP_POINTER)
  assert.ok(MCP_POINTER.length <= 200, `${MCP_POINTER.length}`)
  assert.match(MCP_POINTER, /\bdescribe\b/)
  assert.match(MCP_POINTER, /\bwrite\b/)
  assert.doesNotMatch(MCP_POINTER, /first/i, 'it must not order the agent')
})

test('guide_once: the shorthand sentence is served once, in the describe reply', async () => {
  const client = await connect()
  const all = [
    client.getInstructions() ?? '',
    ...(await client.listTools()).tools.map(t => t.description ?? ''),
    await describeReply(client),
  ].join('\n')
  const sentence = 'Visuals: shape accepts compact shorthands'
  assert.equal(all.split(sentence).length - 1, 1)
})

test('guide_whole: describe returns every sentence of the guide, and the reply carries the reading note', async () => {
  const client = await connect()
  const r = JSON.parse(await describeReply(client))
  assert.equal(r.guide, JSON_GUIDE)
  for (const sentence of JSON_GUIDE.split('. '))
    assert.ok(r.guide.includes(sentence), sentence)
  assert.ok(
    JSON_GUIDE.includes(
      'Every reply is one JSON text in content[0].text; read that, not the whole result.',
    ),
  )
  assert.deepEqual(Object.keys(r).slice(0, 2), ['cut', 'revision'])
  assert.ok(
    Object.keys(r).indexOf('guide') > Object.keys(r).indexOf('pages'),
    'guide follows pages',
  )
})

test('guide_never_cut: a site with many pages loses pages from the describe reply, not the guide', async () => {
  const site = { ...emptySite(NAME, LOOK), styles: STYLES }
  const home = site.pages[0]!
  site.pages = Array.from({ length: 4000 }, (_, i) => ({
    ...home,
    id: `page${i}`,
    slug: `/page-number-${i}`,
  }))
  const registry = createRegistry()
  const server = createMcpServer({
    store: memoryStore({ [ID]: site }),
    registry,
    site: ID,
    data,
    jsonOps: true,
  })
  const [a, b] = InMemoryTransport.createLinkedPair()
  const client = new Client({ name: 'test', version: '0' })
  await Promise.all([server.connect(b), client.connect(a)])
  closers.push(() => client.close())
  const r = JSON.parse(await describeReply(client))
  assert.equal(r.guide, JSON_GUIDE)
  assert.ok(r.pages.length < 4000, `${r.pages.length}`)
})

test('each_text_under_2000: instructions and every tool description are at most 2,000 characters', async () => {
  for (const live of [false, true]) {
    const client = await connect(NAME, {}, live ? { values: [{}] } : {})
    assert.ok((client.getInstructions() ?? '').length <= 2000)
    for (const t of (await client.listTools()).tools)
      assert.ok((t.description ?? '').length <= 2000, t.name)
  }
})

const PROFILES = [
  ['default', {}],
  ['full', { jsonOps: false }],
  ['sections', { sections: true }],
] as const
const gpuOn = () => ({
  registry: createRegistry({ gpu: { enabled: true } }),
})

test('gpu_text_gated: the GPU operation and its clause are served only with the capability', async () => {
  for (const [profile, more] of PROFILES)
    for (const gpu of [false, true]) {
      const client = await connect(NAME, { ...more, ...(gpu ? gpuOn() : {}) })
      const one = await served(client)
      assert.equal(await served(client), one, profile)
      const replies = [await describeReply(client)]
      if (profile === 'full')
        replies.push(
          (
            (await call(client, 'catalogue', { what: 'guide' })).content as {
              text: string
            }[]
          )[0]!.text,
        )
      const all = [one, ...replies].join('\n')
      // the sections profile has neither the operations nor the guide row, either way
      for (const s of ['addCustomEffect', 'gpu:"mist"'])
        assert.equal(
          forms(s).some(f => all.includes(f)),
          gpu && profile !== 'sections',
          `${profile} gpu=${gpu} ${s}`,
        )
    }
})

const SET_TOOL =
  'To declare a tool on a site that has none, read the catalogue entry for setTool.'

test('set_tool_pointer: only the full instructions point to the setTool entry', async () => {
  for (const [profile, more] of PROFILES) {
    const text = (await connect(NAME, more)).getInstructions() ?? ''
    assert.equal(
      text.split(SET_TOOL).length - 1,
      profile === 'full' ? 1 : 0,
      profile,
    )
  }
})

const sha = (text: string) => createHash('sha256').update(text).digest('hex')
// Taken at 6293901 from a clean checkout (`full` again when its write schema gained `tool`; both when the instructions named the blank site by its ids; `full` again when GPU text left a server without GPU and the `setTool` sentence came in; both when find gained `offset`, when describe named the pages and when every tool gained its annotations; `full` again when an update op took every style layer, not four of them; `full` again when `darkHover` and `darkFocus` joined the layers; `full` again when `disabled` joined them; `full` again when `expanded` did; both when the instructions said where `md` and `sm` go; both when they said a block's optional part comes back through its setting; `full` again when a page gained `cache`, and again `dnsPrefetch`; both when the instructions said a write that would lose something is refused; `full` again when `replace` joined the ordered ops, and when an update took `atWidth` and `has`; `full` again when a page gained `group` and `search`; both when measure took `states`): JSON.stringify([tools/list tools, instructions]) of a folder-like server.
const OTHER_PROFILES = {
  full: '391d33efd624acfa4c296a9a96f797e4e4d3c8f924b69f222ecf41b65a03f1df',
  sections: '94fed6a6216c35d5573259d72c042705a0e5c82382d7993051881379fce0bde3',
}
test('other_profiles_unchanged: the --full and --sections instructions and tools/list match their bytes at 6293901', async () => {
  for (const [name, more] of [
    ['full', { jsonOps: false }],
    ['sections', { jsonOps: true, sections: true }],
  ] as const) {
    const registry = createRegistry()
    const server = createMcpServer({
      store: memoryStore({ s: { ...emptySite('Ada', LOOK), styles: STYLES } }),
      registry,
      site: 's',
      data,
      addPackage: async () => {
        throw new Error('not called')
      },
      ...more,
    })
    const [a, b] = InMemoryTransport.createLinkedPair()
    const client = new Client({ name: 'test', version: '0' })
    await Promise.all([server.connect(b), client.connect(a)])
    closers.push(() => client.close())
    assert.equal(sha(await served(client)), OTHER_PROFILES[name], name)
  }
})

test('served_budget: the characters served to an agent match the pinned numbers; each later task lowers the pin it changes', async () => {
  const client = await connect()
  const s = servedText({
    tools: (await client.listTools()).tools,
    instructions: client.getInstructions() ?? '',
  })
  // Measured at Task 6 (Task 4: codexListing 6907, write 803, describe 118; Task 5: 7087, 966, 135; Task 6: 7208, 1037, 185; `tool`: 7292, 1043, 185; ids dropped from write: 7267, 1018, 185; GPU text gone without GPU: 6375, 910, 185; `offset` in find, which is the one way past 50 matches: 6410; `darkHover` and `darkFocus` in the write schema: 6946, write schema 2911; the `disabled` layer: 6975, write schema 2940; the `md` and `sm` layers: 7021, write schema 2986; where `md` and `sm` go, in the update list: 7029, write description 986; `focusWithin` in the write schema and in the update list: 7074, write schema 3018, write description 999; a page's `cache`: 7230, write schema 3174; its `dnsPrefetch`: 7324, write schema 3268; the `expanded` layer: 7353, write schema 3297; the `tabs` and `dialog` examples: 7949, describe 199; the op `replace`: 8122, write 1007, write schema 4028; `atWidth` and `has` in an update: 8228, write schema 4134; `languages` in the op `site` and in describe: 8444, write 1159, write schema 4156, describe schema 239; a page's `group` beside those: 8608; `states` in measure and in a write's `measure`: 8706, write 1166, measure 177 and 297; `kind` and `style` in describe: 8842, describe 276 and 298), a site with no live data and `add_package` offered. At 6293901 it was instructions 2528, codexListing 23791.
  assert.deepEqual(s, {
    instructions: 116,
    perTool: {
      describe: { description: 276, schema: 298 },
      write: { description: 1166, schema: 4345 },
      find: { description: 140, schema: 266 },
      measure: { description: 177, schema: 297 },
      build: { description: 63, schema: 61 },
      add_package: { description: 241, schema: 105 },
      render: { description: 187, schema: 394 },
    },
    codexListing: 8842,
  })
  // the one place the guide is read: the `describe {}` reply, a tool result (4651, and 4828 with the text presets of `theme`)
  assert.equal((await describeReply(client)).length, DESCRIBE_REPLY)
})

test('first_write_facts: the write description says what a first write needs, and describe says it holds the guide', async () => {
  const tools = (await (await connect()).listTools()).tools
  const text = (name: string) => tools.find(t => t.name === name)!.description!
  assert.match(text('describe'), /^Authoring guide, /)
  assert.match(text('describe'), /section outline \(as find with no filters\)/)
  const write = text('write')
  assert.match(write, /One write edits one page/)
  assert.match(write, /page:"header"\|"footer" for chrome/)
  assert.doesNotMatch(write, /header\.|footer\./)
  assert.match(write, /Give addPage a page id and write to it/)
  assert.match(
    write,
    /Ids are site-wide: prefix with the page id \(abouthero\)/,
  )
  assert.match(
    write,
    /theme\.value keys: brand, ink, bg, headingFont, bodyFont, labelFont \("google:Family"; a bare name too on a folder site\), corners \(px number or "square"\), dark\./,
  )
})

// The text that exists only for one feature, as exact substrings of what is served (plain; a reply's JSON-escaped form is matched too). Picked by the words tool, acts, agents; motion, setMotion, timeline, scroll; gpu, shader, addCustomEffect. A part naming both motion and GPU that exists only for GPU is GPU's.
const FEATURE_TEXT: Record<'tools' | 'motion' | 'gpu', string[]> = {
  tools: [
    // default: the guide in the describe reply (the field sentence names no word, but exists only for tools)
    'update also takes tool:{name,description,confirm?:"visitor",returns?:"text"} on a form, a trigger-loaded live node or a click-trigger node (null clears); name is unique on the page, 1 to 128 of A-Z a-z 0-9 _ - .; description has no < or >. ',
    "A field's props.description describes its parameter. ",
    'A person turns tools on. ',
    // full: the instructions
    'To declare a tool on a site that has none, read the catalogue entry for setTool. ',
    // default: the write description's field list
    ', tool',
    // default and full: the write schema, insert.node then update
    ',"tool":{"type":"object"}',
    ',"tool":{"anyOf":[{"type":"object"},{"type":"null"}]}',
    // full and sections: a ceiling in the describe reply
    '"toolScript":3456,',
  ],
  motion: [
    // default: the guide in the describe reply
    'Motion accepts {trigger:"load"|"enter-view"|"hover"|"press"|"scroll"|"pointer-x",effect:"rise",settings?:{distance:24}} or {trigger,pinPx?,startPercent?,endPercent?,repeat?:"loop",physical?:true,steps:[{target:"self"|"children"|"lines"|"words"|"letters"|"path"|{id,part?:"path"|"children"},from:{...},to:{...},durationMs,delayMs?,with?:"previous",staggerMs?,ease?:"linear"|"ease-out"|"expo-out"|"in-out"|[x1,y1,x2,y2],mask?,path?:"<shape id>"}]}, or a list of 1–4 of these, with matching from/to keys (opacity,xPx,yPx,xPercent,yPercent,scale,scaleX,scaleY,rotateDeg,draw,blur,color,bg,clipTop,clipRight,clipBottom,clipLeft,along); rtl pages turn move.x, xPx, xPercent unless physical:true; pinPx (1–4000) needs trigger:"scroll" on a container with one visual child, startPercent/endPercent (0–100) are where an unpinned scroll motion runs on its way through the window, with starts a step together with the one before, mask is for split text, draw (0–1) is for stroked path shapes, clip… is the percent hidden of a side, and along (0–1) is the way along the line of path. ',
    // default: the example name in the describe description, and the write description
    ', motion',
    'Give motion as {trigger,effect,settings?}, {trigger,steps}',
    '; update.motion:null clears it.',
    // every profile: the describe schema's example name
    '"motion",',
    // default and full: the write schema, insert.node then update
    '"motion":{"type":["object","array"]},',
    '"motion":{"type":["object","array","null"]},',
  ],
  gpu: [
    // default: the write description
    '/addCustomEffect',
    ', or {trigger:"enter-view",gpu:"mist"} after addCustomEffect {effect:{name,source,settings}}',
    // default and full: the write schema's addCustomEffect operation
    '{"type":"object","properties":{"op":{"const":"addCustomEffect"},"effect":{"type":"object","properties":{"name":{"type":"string","pattern":"^[a-z][a-z0-9_]{0,31}$"},"settings":{"type":"object","maxProperties":16,"additionalProperties":{"oneOf":[{"type":"object","properties":{"type":{"const":"number"},"min":{"type":"number"},"max":{"type":"number"},"default":{"type":"number"}},"required":["type","min","max","default"],"additionalProperties":false},{"type":"object","properties":{"type":{"const":"color"},"default":{"type":"string","pattern":"^#[0-9a-fA-F]{6}$"}},"required":["type","default"],"additionalProperties":false}]}},"source":{"type":"string"}},"required":["name","settings","source"],"additionalProperties":false}},"required":["op","effect"],"additionalProperties":false},',
    // full: the catalogue guide's GPU row
    'When GPU support is enabled, addCustomEffect {effect:{name,settings,source}} creates a checked site definition. Attach with setMotion {tree,id,motion:{trigger:"enter-view",gpu:"mist"}} in the same batch on a layout with visible static content. motion:null clears it. A definition changes the customEffects site field; affected pages depend on where it is used.',
    // every profile: ceilings in the describe reply
    '"gpuShaderData":16384,',
  ],
}

/** A substring as it is, and as it reads inside a JSON string. */
const forms = (s: string) => [s, JSON.stringify(s).slice(1, -1)]
const without = (text: string, list: string[]) =>
  list.flatMap(forms).reduce((t, s) => t.split(s).join(''), text)

// each size as [as served, without tools text, without motion text, without GPU text], characters
const FEATURE_SIZES: Record<string, Record<string, number[]>> = {
  default: {
    instructions: [116, 116, 116, 116],
    'describe.description': [276, 276, 268, 276],
    'describe.schema': [298, 298, 289, 298],
    'write.description': [1166, 1160, 1069, 1166],
    'write.schema': [4345, 4267, 4264, 4345],
    'find.description': [140, 140, 140, 140],
    'find.schema': [266, 266, 266, 266],
    'measure.description': [177, 177, 177, 177],
    'measure.schema': [297, 297, 297, 297],
    'build.description': [63, 63, 63, 63],
    'build.schema': [61, 61, 61, 61],
    'add_package.description': [241, 241, 241, 241],
    'add_package.schema': [105, 105, 105, 105],
    'render.description': [187, 187, 187, 187],
    'render.schema': [394, 394, 394, 394],
    'describe reply': [4828, 4488, 3710, 4806],
  },
  full: {
    instructions: [7915, 7834, 7915, 7915],
    'describe.description': [161, 161, 161, 161],
    'describe.schema': [298, 298, 289, 298],
    'read.description': [336, 336, 336, 336],
    'read.schema': [373, 373, 373, 373],
    'write.description': [472, 472, 472, 472],
    'write.schema': [4971, 4893, 4890, 4971],
    'find.description': [430, 430, 430, 430],
    'find.schema': [266, 266, 266, 266],
    'catalogue.description': [281, 281, 281, 281],
    'catalogue.schema': [224, 224, 224, 224],
    'plan.description': [69, 69, 69, 69],
    'plan.schema': [299, 299, 299, 299],
    'apply.description': [72, 72, 72, 72],
    'apply.schema': [305, 305, 305, 305],
    'measure.description': [177, 177, 177, 177],
    'measure.schema': [297, 297, 297, 297],
    'diff.description': [73, 73, 73, 73],
    'diff.schema': [155, 155, 155, 155],
    'restore.description': [59, 59, 59, 59],
    'restore.schema': [179, 179, 179, 179],
    'build.description': [63, 63, 63, 63],
    'build.schema': [61, 61, 61, 61],
    'add_package.description': [241, 241, 241, 241],
    'add_package.schema': [105, 105, 105, 105],
    'render.description': [187, 187, 187, 187],
    'render.schema': [394, 394, 394, 394],
    'describe reply': [494, 476, 494, 472],
    'guide reply': [4708, 4708, 4708, 4708],
  },
  sections: {
    instructions: [6844, 6844, 6844, 6844],
    'describe.description': [161, 161, 161, 161],
    'describe.schema': [298, 298, 289, 298],
    'write.description': [679, 679, 679, 679],
    'write.schema': [899, 899, 899, 899],
    'find.description': [430, 430, 430, 430],
    'find.schema': [266, 266, 266, 266],
    'measure.description': [177, 177, 177, 177],
    'measure.schema': [297, 297, 297, 297],
    'build.description': [63, 63, 63, 63],
    'build.schema': [61, 61, 61, 61],
    'describe reply': [494, 476, 494, 472],
  },
}
// the same with the GPU capability: only these differ
Object.assign(FEATURE_SIZES, {
  'default gpu': {
    ...FEATURE_SIZES.default,
    'write.description': [1274, 1268, 1177, 1166],
    'write.schema': [5129, 5051, 5048, 4345],
    'describe reply': [4852, 4512, 3734, 4830],
  },
  'full gpu': {
    ...FEATURE_SIZES.full,
    'write.schema': [5755, 5677, 5674, 4971],
    'guide reply': [5075, 5075, 5075, 4711],
  },
  'sections gpu': FEATURE_SIZES.sections,
})
// what each feature costs in one session: the sum over a profile's sizes of the difference
const FEATURE_COST: Record<string, Record<string, number>> = {
  // without GPU, what is left of its cost is the shader data ceiling of the describe reply (every profile reports it)
  default: { tools: 424, motion: 1313, gpu: 22 },
  full: { tools: 177, motion: 90, gpu: 22 },
  sections: { tools: 18, motion: 9, gpu: 22 },
  'default gpu': { tools: 424, motion: 1313, gpu: 914 },
  'full gpu': { tools: 177, motion: 90, gpu: 1170 },
  'sections gpu': { tools: 18, motion: 9, gpu: 22 },
}

test('feature_split: the served characters of each profile, with and without each feature’s text', async () => {
  const all: string[] = []
  const sizes: typeof FEATURE_SIZES = {}
  const cost: typeof FEATURE_COST = {}
  // a server without the GPU capability and one with it, so what GPU costs is still measured
  for (const [profile, more] of [
    ...PROFILES,
    ...PROFILES.map(
      ([name, more]) => [`${name} gpu`, { ...more, ...gpuOn() }] as const,
    ),
  ]) {
    const client = await connect(NAME, more)
    const texts: Record<string, string> = {
      instructions: client.getInstructions() ?? '',
    }
    for (const t of (await client.listTools()).tools) {
      texts[`${t.name}.description`] = t.description ?? ''
      texts[`${t.name}.schema`] = JSON.stringify(t.inputSchema)
    }
    texts['describe reply'] = await describeReply(client)
    if (profile.startsWith('full'))
      texts['guide reply'] = (
        (await call(client, 'catalogue', { what: 'guide' })).content as {
          text: string
        }[]
      )[0]!.text
    all.push(...Object.values(texts))
    sizes[profile] = Object.fromEntries(
      Object.entries(texts).map(([k, text]) => [
        k,
        [
          text.length,
          ...Object.values(FEATURE_TEXT).map(l => without(text, l).length),
        ],
      ]),
    )
    cost[profile] = Object.fromEntries(
      Object.keys(FEATURE_TEXT).map((feature, i) => [
        feature,
        Object.values(sizes[profile]!).reduce(
          (n, row) => n + row[0]! - row[i + 1]!,
          0,
        ),
      ]),
    )
  }
  for (const s of Object.values(FEATURE_TEXT).flat())
    assert.ok(
      all.some(text => forms(s).some(f => text.includes(f))),
      `not served: ${s}`,
    )
  assert.deepEqual(
    { cost, sizes },
    { cost: FEATURE_COST, sizes: FEATURE_SIZES },
  )
})

const READ_ONLY = ['describe', 'read', 'find', 'catalogue', 'measure', 'diff']
const READ_ARGS: Record<string, object> = {
  read: { what: 'site' },
  catalogue: { what: 'kinds' },
  diff: { from: 0 },
}

test('read_only_hints: every tool says whether it only reads, the ones that say so change nothing, and the rest say they write', async () => {
  for (const [profile, more] of PROFILES) {
    const registry = createRegistry()
    const store = memoryStore({
      [ID]: { ...emptySite(NAME, LOOK), styles: STYLES },
    })
    const client = await connect(NAME, { ...more, store, registry })
    const before = JSON.stringify(await store.head(ID))
    const { tools } = await client.listTools()
    for (const t of tools) {
      const reads = READ_ONLY.includes(t.name)
      assert.equal(t.annotations?.readOnlyHint, reads, `${profile} ${t.name}`)
      if (!reads) continue
      // a tool that only reads asks nothing of the world outside the site either
      assert.equal(t.annotations?.openWorldHint, false, t.name)
      const r = await call(client, t.name, READ_ARGS[t.name] ?? {})
      assert.equal(r.isError, undefined, `${t.name} ${JSON.stringify(r)}`)
    }
    assert.equal(JSON.stringify(await store.head(ID)), before, profile)
    assert.equal(await store.get(ID, 1), undefined, profile)
  }
})
