import test from 'node:test'
import assert from 'node:assert/strict'
import {
  API_VERSION,
  createRegistry,
  defaultSiteStyles,
  type SiteDocument,
} from '@culmjs/core'
import { apply, memoryStore, restore, type Op } from '@culmjs/core/ops'
import { LOOK, siteWith, text } from '../../../core/__tests__/kit.ts'
import { protect, toolsOnGuard } from '../../src/mcp/protect.ts'

const T = { page: 'home' }
const doc = (): SiteDocument => {
  const d = siteWith([
    text('must', 'Keep', { required: true }),
    text('free', 'Go'),
  ])
  d.styles = { ...defaultSiteStyles(LOOK), textRange: { min: 11, max: 96 } }
  return d
}
const req = (id: string, required: boolean | null): Op => ({
  op: 'setRequired',
  tree: T,
  id,
  required,
})
const range = (textRange: unknown): Op =>
  ({ op: 'setSiteStyles', styles: { textRange } }) as Op

test('setRequired false, and null, on a required node: POLICY_VIOLATION, rule protected', () => {
  for (const v of [false, null]) {
    const p = protect(req('must', v), doc())
    assert.equal(p?.code, 'POLICY_VIOLATION')
    assert.equal(p?.rule, 'protected')
    assert.equal(p?.nodeId, 'must')
  }
})

test('setRequired true, and false on a node that is not required: allowed', () => {
  assert.equal(protect(req('must', true), doc()), undefined)
  assert.equal(protect(req('free', true), doc()), undefined)
  assert.equal(protect(req('free', false), doc()), undefined)
  assert.equal(protect(req('free', null), doc()), undefined)
  assert.equal(protect(req('nowhere', false), doc()), undefined)
})

test('setSiteStyles with textRange null, a lower min, or a higher max: refused; a narrower range, or no textRange key: allowed', () => {
  for (const r of [
    null,
    { min: 10, max: 96 },
    { min: 11, max: 97 },
    { min: 11, max: 96, displayMax: 240 },
  ]) {
    const p = protect(range(r), doc())
    assert.equal(p?.code, 'POLICY_VIOLATION', JSON.stringify(r))
    assert.equal(p?.rule, 'textRange')
  }
  assert.equal(protect(range({ min: 12, max: 90 }), doc()), undefined)
  assert.equal(protect(range({ min: 11, max: 96 }), doc()), undefined)
  assert.equal(
    protect(
      { op: 'setSiteStyles', styles: { space: [] } } as unknown as Op,
      doc(),
    ),
    undefined,
  )
})

test('restore and every other operation: allowed', () => {
  assert.equal(protect({ op: 'restore', to: 0 }, doc()), undefined)
  assert.equal(protect({ op: 'remove', tree: T, id: 'must' }, doc()), undefined)
  assert.equal(
    protect({ op: 'setText', tree: T, id: 'free', text: 'x' }, doc()),
    undefined,
  )
})

test('protect never throws, whatever the shape of the operation', () => {
  for (const styles of [null, 'x', [], 7, undefined])
    assert.doesNotThrow(() =>
      protect({ op: 'setSiteStyles', styles } as unknown as Op, doc()),
    )
  for (const op of [
    {},
    { op: 'setRequired' },
    { op: 'setSiteStyles' },
    { op: 'setRequired', tree: 7, id: 3 },
  ])
    assert.doesNotThrow(() => protect(op as unknown as Op, doc()))
  assert.equal(protect(range('wide'), doc())?.rule, 'textRange')
})

test("a field of a form is required by core's rule, and a form marked off is not", () => {
  const d = doc()
  const form = {
    id: 'f',
    kind: 'form',
    name: 'f',
    slot: {},
    props: { formId: 'f' },
    children: [
      {
        id: 'a',
        kind: 'field',
        name: 'a',
        slot: {},
        props: { name: 'e', label: 'E' },
      },
    ],
  }
  d.pages[0]!.root.children!.push(form as never)
  assert.equal(protect(req('a', false), d)?.rule, 'protected')
  ;(form as { required?: boolean }).required = false
  assert.equal(protect(req('a', false), d), undefined)
})

const BACKENDS: Op = {
  op: 'setBackends',
  backends: [{ name: 'api', url: 'https://api.example.com' }],
}
const ORIGINS: Op = { op: 'setOrigins', origins: { img: [] } }

test('setBackends and setOrigins are refused with the one message, whatever they hold', () => {
  for (const op of [
    BACKENDS,
    ORIGINS,
    { op: 'setBackends', backends: [] } as Op,
    { op: 'setOrigins', origins: null } as Op,
  ]) {
    const p = protect(op, doc())
    assert.equal(p?.code, 'POLICY_VIOLATION')
    assert.equal(
      p?.message,
      "Declaring a backend is a person's change to the project.",
    )
  }
})

test('a restore that changes the backends or the origins is refused, one that does not is allowed', async () => {
  const reg = createRegistry()
  const store = memoryStore({ s: doc() })
  const go = (
    baseRevision: number,
    key: string,
    ops: Op[],
    allow?: typeof protect,
  ) => apply(store, reg, { site: 's', baseRevision, key, ops }, allow)
  // a person declares them (no guard), then an agent edits under the guard
  assert.ok((await go(0, 'a', [BACKENDS, ORIGINS])).ok)
  assert.ok(
    (
      await go(
        1,
        'b',
        [{ op: 'setText', tree: T, id: 'free', text: 'x' }],
        protect,
      )
    ).ok,
  )
  const back = await restore(
    store,
    reg,
    { site: 's', to: 0, baseRevision: 2, key: 'c' },
    protect,
  )
  assert.ok(!back.ok)
  assert.equal(!back.ok && back.problems[0].code, 'POLICY_VIOLATION')
  const same = await restore(
    store,
    reg,
    { site: 's', to: 1, baseRevision: 2, key: 'd' },
    protect,
  )
  assert.ok(same.ok)
})

const GRANT = { island: 'counter', source: 'items' }
const GRANTS: Op = { op: 'setGrants', grants: [GRANT] } as Op
const framedRegistry = () => {
  const reg = createRegistry({ packages: [{ name: 'pkg' }] })
  reg.use({
    name: 'pkg',
    version: 1,
    api: [API_VERSION],
    runs: ['build'],
    trust: 'framed',
    islands: [
      {
        name: 'counter',
        module: 'export default function mount(){}',
        budget: 100,
        size: { h: 80 },
        load: 'now',
      },
    ],
  })
  return reg
}
const API = { name: 'api', url: 'https://api.example.com' }
const ITEMS = { name: 'items', backend: 'api', path: '/items' }
const granted = (): SiteDocument => ({
  ...doc(),
  backends: [API],
  liveSources: [ITEMS],
  grants: [GRANT],
})

test('setGrants is refused with its own message, whatever it holds', () => {
  for (const op of [GRANTS, { op: 'setGrants', grants: [] } as Op]) {
    const p = protect(op, doc())
    assert.equal(p?.code, 'POLICY_VIOLATION')
    assert.equal(p?.rule, 'grants')
    assert.equal(p?.path, 'grants')
    assert.equal(
      p?.message,
      "Granting a framed island a source is a person's change to the project.",
    )
  }
})

test('a restore that changes the grants is refused, one that does not is allowed', async () => {
  const reg = framedRegistry()
  const store = memoryStore({
    s: { ...doc(), backends: [API], liveSources: [ITEMS] },
  })
  const go = (
    baseRevision: number,
    key: string,
    ops: Op[],
    allow?: typeof protect,
  ) => apply(store, reg, { site: 's', baseRevision, key, ops }, allow)
  // a person grants (no guard), then an agent edits under the guard
  assert.ok((await go(0, 'a', [GRANTS])).ok)
  assert.ok(
    (
      await go(
        1,
        'b',
        [{ op: 'setText', tree: T, id: 'free', text: 'x' }],
        protect,
      )
    ).ok,
  )
  const back = await restore(
    store,
    reg,
    { site: 's', to: 0, baseRevision: 2, key: 'c' },
    protect,
  )
  assert.ok(!back.ok)
  assert.equal(!back.ok && back.problems[0].code, 'POLICY_VIOLATION')
  assert.equal(!back.ok && back.problems[0].rule, 'grants')
  const same = await restore(
    store,
    reg,
    { site: 's', to: 1, baseRevision: 2, key: 'd' },
    protect,
  )
  assert.ok(same.ok)
})

test('setLiveSources cannot change or remove a source a framed island is granted, and the rest of the list stays editable', () => {
  const src = (sources: unknown[]): Op =>
    ({ op: 'setLiveSources', sources }) as Op
  const OTHER = { name: 'other', backend: 'api', path: '/other' }
  for (const sources of [
    [],
    [OTHER],
    [{ ...ITEMS, path: '/admin' }],
    [{ ...ITEMS, backend: 'elsewhere' }],
    [{ ...ITEMS, method: 'POST' }],
    [{ ...ITEMS, cookies: true }],
  ]) {
    const p = protect(src(sources), granted())
    assert.equal(p?.code, 'POLICY_VIOLATION', JSON.stringify(sources))
    assert.equal(p?.rule, 'grants')
  }
  // the granted source as it is, with others added or removed, is allowed
  assert.equal(protect(src([ITEMS, OTHER]), granted()), undefined)
  assert.equal(protect(src([OTHER, ITEMS]), granted()), undefined)
  // nothing granted: any list
  assert.equal(protect(src([OTHER]), doc()), undefined)
  assert.equal(
    protect(src([{ ...ITEMS, path: '/admin' }]), {
      ...doc(),
      liveSources: [ITEMS],
    } as SiteDocument),
    undefined,
  )
})

const AGENTS_ON = { tools: true } as const
const agents = (a: unknown) => ({ op: 'setAgents', agents: a }) as Op
const withTools = (): SiteDocument => ({ ...doc(), agents: AGENTS_ON })

test('toolsOnGuard refuses setAgents that turns tools on, whatever non-null value it carries', () => {
  for (const a of [AGENTS_ON, {}, { tools: false }, undefined]) {
    const p = toolsOnGuard(agents(a), doc())
    assert.equal(p?.code, 'POLICY_VIOLATION', JSON.stringify(a))
    assert.equal(p?.rule, 'agents')
    assert.match(p!.message, /culm agents on/)
    assert.match(p!.message, /culm\.json/)
    assert.match(p!.message, /mayTurnToolsOn/)
  }
})

test('toolsOnGuard allows turning tools off, setting them on again, and declaring a tool', () => {
  assert.equal(toolsOnGuard(agents(null), withTools()), undefined)
  assert.equal(toolsOnGuard(agents(null), doc()), undefined)
  assert.equal(toolsOnGuard(agents(AGENTS_ON), withTools()), undefined)
  const tool = { name: 'send', description: 'Send.' }
  assert.equal(
    toolsOnGuard({ op: 'setTool', tree: T, id: 'free', tool } as Op, doc()),
    undefined,
  )
})

test('toolsOnGuard refuses a restore that turns tools on, and one with no head to compare', () => {
  const restoreOp = { op: 'restore', to: 1 } as const
  for (const head of [doc(), undefined]) {
    const p = toolsOnGuard(restoreOp, withTools(), head)
    assert.equal(p?.code, 'POLICY_VIOLATION')
    assert.equal(p?.rule, 'agents')
  }
  assert.equal(toolsOnGuard(restoreOp, withTools(), withTools()), undefined)
  assert.equal(toolsOnGuard(restoreOp, doc(), withTools()), undefined)
  assert.equal(toolsOnGuard(restoreOp, doc(), doc()), undefined)
})

test('protect alone leaves turning tools on to toolsOnGuard', () => {
  assert.equal(protect(agents(AGENTS_ON), doc()), undefined)
  assert.equal(protect({ op: 'restore', to: 1 }, withTools(), doc()), undefined)
})

test('a batch that turns tools off and on again is refused', async () => {
  const store = memoryStore({ site: withTools() })
  const head = await store.head('site')
  assert.ok(!('problems' in head))
  const r = await apply(
    store,
    createRegistry(),
    {
      site: 'site',
      baseRevision: head.revision,
      key: 'k',
      ops: [agents(null), agents(AGENTS_ON)],
    },
    toolsOnGuard,
  )
  assert.ok(!r.ok)
  assert.equal(r.problems[0]!.rule, 'agents')
})

const withLabels = (labels?: Record<string, string>): SiteDocument => {
  const d = doc()
  d.languages = [{ code: 'en', ...(labels ? { labels } : {}) }]
  return d
}
const setLanguages = (languages: unknown[]): Op =>
  ({ op: 'setSite', languages }) as Op
const CONSENT_MESSAGE =
  "The words of the cookie prompt are set by a person: edit the language's labels in site.json by hand, outside the agent, then read the site again."

test("setSite cannot change any language's consent, consentText, accept or decline label, and says how a person does it", () => {
  const was = withLabels({ accept: 'Accept', decline: 'Decline' })
  for (const labels of [
    { accept: 'No thanks', decline: 'Accept' },
    { accept: 'Accept', decline: 'Decline', consent: 'Notice' },
    { accept: 'Accept', decline: 'Decline', consentText: 'Information only.' },
  ]) {
    const p = protect(setLanguages([{ code: 'en', labels }]), was)
    assert.equal(p?.code, 'POLICY_VIOLATION', JSON.stringify(labels))
    assert.equal(p?.rule, 'consent')
    assert.equal(p?.message, CONSENT_MESSAGE)
  }
  // words left out were not meant to change: the way out is to send them, and that way works
  const list: [unknown[], string][] = [
    [[{ code: 'en' }], 'accept, decline'],
    [[{ code: 'en', labels: {} }], 'accept, decline'],
    [[{ code: 'en', labels: { menu: 'M', accept: 'Accept' } }], 'decline'],
    [[{ code: 'fr' }], 'accept, decline'],
  ]
  for (const [languages, words] of list) {
    const p = protect(setLanguages(languages), was)
    assert.equal(p?.rule, 'consent')
    assert.equal(
      p?.message,
      `The list leaves out words of the cookie prompt, which are labels of the language "en" (${words}). Send them again unchanged: describe {languages:true} gives them. To change or remove them, a person edits site.json by hand, outside the agent.`,
    )
  }
  assert.equal(protect(setLanguages(was.languages!), was), undefined)
  // a language that had no prompt words cannot gain them, and one that had them cannot be dropped
  assert.equal(
    protect(
      setLanguages([{ code: 'en', labels: { accept: 'Yes' } }]),
      withLabels(),
    )?.rule,
    'consent',
  )
  assert.equal(protect(setLanguages([]), was)?.rule, 'consent')
  assert.equal(
    protect(
      setLanguages([
        { code: 'en', labels: { accept: 'Accept', decline: 'Decline' } },
        { code: 'fr', labels: { accept: 'Oui' } },
      ]),
      was,
    )?.rule,
    'consent',
  )
})

test('setSite cannot put a language without prompt words first, since a folder build prompts in the first language', () => {
  const was = withLabels({ accept: 'Accepter', decline: 'Refuser' })
  const p = protect(
    setLanguages([
      { code: 'de' },
      { code: 'en', labels: { accept: 'Accepter', decline: 'Refuser' } },
    ]),
    was,
  )
  assert.equal(p?.rule, 'consent')
  // a language without prompt words added after the first changes nothing a visitor sees
  assert.equal(
    protect(
      setLanguages([
        { code: 'en', labels: { accept: 'Accepter', decline: 'Refuser' } },
        { code: 'de' },
      ]),
      was,
    ),
    undefined,
  )
})

test('setSite may change the other labels, add a language without prompt words, and keep the prompt words as they are', () => {
  const was = withLabels({ accept: 'Accept', decline: 'Decline', skip: 'Skip' })
  assert.equal(
    protect(
      setLanguages([
        {
          code: 'en',
          labels: {
            skip: 'Jump to content',
            decline: 'Decline',
            accept: 'Accept',
          },
        },
        { code: 'fr', labels: { skip: 'Aller au contenu' } },
      ]),
      was,
    ),
    undefined,
  )
  assert.equal(protect({ op: 'setSite', name: 'New' } as Op, was), undefined)
  assert.equal(protect(setLanguages([{ code: 'en' }]), withLabels()), undefined)
  for (const languages of [null, 'x', [null], [{ labels: 7 }]])
    assert.doesNotThrow(() => protect(setLanguages(languages as never), was))
})

test('a restore that changes the prompt words is refused, one that does not is allowed', async () => {
  const reg = createRegistry()
  const store = memoryStore({
    s: withLabels({ accept: 'Accept', decline: 'Decline' }),
  })
  const go = (
    baseRevision: number,
    key: string,
    ops: Op[],
    allow?: typeof protect,
  ) => apply(store, reg, { site: 's', baseRevision, key, ops }, allow)
  // a person swaps them (no guard), then an agent edits under the guard
  assert.ok(
    (
      await go(0, 'a', [
        setLanguages([
          { code: 'en', labels: { accept: 'No', decline: 'Accept' } },
        ]),
      ])
    ).ok,
  )
  assert.ok(
    (
      await go(
        1,
        'b',
        [{ op: 'setText', tree: T, id: 'free', text: 'x' }],
        protect,
      )
    ).ok,
  )
  const back = await restore(
    store,
    reg,
    { site: 's', to: 0, baseRevision: 2, key: 'c' },
    protect,
  )
  assert.ok(!back.ok)
  assert.equal(!back.ok && back.problems[0].rule, 'consent')
  const same = await restore(
    store,
    reg,
    { site: 's', to: 1, baseRevision: 2, key: 'd' },
    protect,
  )
  assert.ok(same.ok)
  // and setSite through apply is refused the same way
  const swap = await go(
    2,
    'e',
    [
      setLanguages([
        { code: 'en', labels: { accept: 'Accept', decline: 'No' } },
      ]),
    ],
    protect,
  )
  assert.ok(!swap.ok)
})

test('setValues cannot change how long a secret is kept', () => {
  const secretValue = (keep: string) => ({
    name: 'token',
    type: 'text',
    initial: '',
    keep,
    secret: { backend: 'api' },
  })
  const was = doc()
  was.values = [secretValue('view')] as never
  const to = (keep: string) =>
    protect({ op: 'setValues', values: [secretValue(keep)] } as Op, was)
  assert.equal(to('tab')?.rule, 'secret')
  assert.equal(to('view'), undefined)
  // restore cannot change a secret's keep either
  const tabDoc = doc()
  tabDoc.values = [secretValue('tab')] as never
  assert.equal(protect({ op: 'restore', to: 0 }, tabDoc, was)?.rule, 'secret')
  assert.equal(protect({ op: 'restore', to: 0 }, was, was), undefined)
})

test('restore cannot prepend an unlabeled language ahead of custom consent prompt words', () => {
  const head = withLabels({ accept: 'Accepter', decline: 'Refuser' })
  const reordered = doc()
  reordered.languages = [
    { code: 'de' },
    { code: 'en', labels: { accept: 'Accepter', decline: 'Refuser' } },
  ]
  assert.equal(
    protect({ op: 'restore', to: 0 }, reordered, head)?.rule,
    'consent',
  )
})

test('restore refuses taking off a required mark on an existing node, and allows rolling back before an inserted required node', async () => {
  const reg = createRegistry()
  const base = doc()
  base.pages[0]!.root.children = [text('must', 'Keep'), text('free', 'Go')]
  const store = memoryStore({ s: base })
  const go = (
    baseRevision: number,
    key: string,
    ops: Op[],
    allow?: typeof protect,
  ) => apply(store, reg, { site: 's', baseRevision, key, ops }, allow)
  // person marks 'must' required at rev 1, agent edits 'free' at rev 2
  assert.ok(
    (
      await go(0, 'r1', [
        { op: 'setRequired', tree: T, id: 'must', required: true },
      ])
    ).ok,
  )
  assert.ok(
    (
      await go(
        1,
        'r2',
        [{ op: 'setText', tree: T, id: 'free', text: 'Edited' }],
        protect,
      )
    ).ok,
  )
  // restoring to rev 0 would drop the required mark on existing node 'must'
  const back = await restore(
    store,
    reg,
    { site: 's', to: 0, baseRevision: 2, key: 'back0' },
    protect,
  )
  assert.equal(back.ok, false)
  assert.equal(!back.ok && back.problems[0]?.rule, 'protected')
  assert.equal(!back.ok && back.problems[0]?.nodeId, 'must')
  // restoring to rev 1 preserves the required mark
  const okBack = await restore(
    store,
    reg,
    { site: 's', to: 1, baseRevision: 2, key: 'back1' },
    protect,
  )
  assert.equal(okBack.ok, true)

  // restoring to a revision before an inserted required node/block existed is allowed
  const inserted = await go(
    3,
    'r4',
    [
      {
        op: 'add',
        tree: T,
        parent: base.pages[0]!.root.id,
        index: 0,
        node: text('added', 'New', { required: true }),
      },
    ],
    protect,
  )
  assert.ok(inserted.ok, JSON.stringify(inserted))
  const rollbackInserted = await restore(
    store,
    reg,
    { site: 's', to: 3, baseRevision: 4, key: 'back3' },
    protect,
  )
  assert.equal(rollbackInserted.ok, true)
  const withoutMust = doc()
  withoutMust.pages[0]!.root.children = [text('free', 'Go')]
  assert.equal(protect({ op: 'restore', to: 0 }, withoutMust, doc()), undefined)
})

test('restore refuses removing or widening textRange relative to head, and allows keeping or narrowing it', async () => {
  const reg = createRegistry()
  const wide = doc()
  wide.styles = { ...defaultSiteStyles(LOOK), textRange: { min: 10, max: 96 } }
  const store = memoryStore({ s: wide })
  const go = (
    baseRevision: number,
    key: string,
    ops: Op[],
    allow?: typeof protect,
  ) => apply(store, reg, { site: 's', baseRevision, key, ops }, allow)
  // person narrows textRange at rev 1
  const r1 = await go(0, 'n1', [
    { op: 'setSiteStyles', styles: { textRange: { min: 11, max: 80 } } } as Op,
  ])
  assert.ok(r1.ok, JSON.stringify(r1))
  const r2 = await go(
    1,
    'n2',
    [{ op: 'setText', tree: T, id: 'free', text: 'Next' }],
    protect,
  )
  assert.ok(r2.ok, JSON.stringify(r2))
  // restoring to rev 0 widens min (12->11) and max (80->96)
  const widened = await restore(
    store,
    reg,
    { site: 's', to: 0, baseRevision: 2, key: 'w0' },
    protect,
  )
  assert.equal(widened.ok, false)
  assert.equal(!widened.ok && widened.problems[0]?.rule, 'textRange')
  // restoring to rev 1 keeps textRange unchanged
  const kept = await restore(
    store,
    reg,
    { site: 's', to: 1, baseRevision: 2, key: 'w1' },
    protect,
  )
  assert.equal(kept.ok, true)

  // removing textRange or widening displayMax on restore is also refused; narrowing is allowed
  const head = doc()
  head.styles = { ...defaultSiteStyles(LOOK), textRange: { min: 14, max: 72 } }
  const noRange = doc()
  delete noRange.styles!.textRange
  assert.equal(
    protect({ op: 'restore', to: 0 }, noRange, head)?.rule,
    'textRange',
  )
  const widerDisplay = doc()
  widerDisplay.styles = {
    ...defaultSiteStyles(LOOK),
    textRange: { min: 14, max: 72, displayMax: 160 },
  }
  assert.equal(
    protect({ op: 'restore', to: 0 }, widerDisplay, head)?.rule,
    'textRange',
  )
  const narrower = doc()
  narrower.styles = {
    ...defaultSiteStyles(LOOK),
    textRange: { min: 16, max: 60 },
  }
  assert.equal(protect({ op: 'restore', to: 0 }, narrower, head), undefined)
})
