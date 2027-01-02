// The keys of a form and its states come through a write and its reading as they were written, and through the operations that set them.
import assert from 'node:assert/strict'
import test from 'node:test'
import {
  plan,
  createRegistry,
  emptySite,
  find,
  validateSite,
  type Node,
} from '@culmjs/core'
import { LOOK } from '../../src/cli/blank.ts'
import { emit } from '../../src/jsx/tree.ts'
import { buildWrite } from '../../src/jsx/write.ts'

const registry = createRegistry()
const JSX = `<Column id="app" state={[{ name: "saved", values: "on-off", initial: "off", lasts: 6000 }]}>
  <Grid id="toast" announce><Text id="said">Saved</Text></Grid>
  <Form id="fm" formId="F" keep={false} state={[{ name: "asked", values: ["none", "yes"], initial: "none", follows: "ask" }]}>
    <Field id="ask" input="select" post="ask" label="Ask" options={[{ value: "yes", label: "Yes" }]} />
    <Field id="day" input="date" post="day" label="Day" min="today" days={["tue", "wed"]} calendar="persian" />
    <Field id="mail" input="email" post="mail" label="Mail" dir="ltr" bind={{ value: { from: "value", field: "email" } }} />
    <Button id="go" label="Send" states={{ when: [{ state: "asked", is: "none", props: { disabled: true } }] }} />
  </Form>
</Column>`
const doc = () => {
  const d = emptySite('S', LOOK)
  d.values = [{ name: 'email', type: 'text', initial: '', keep: 'view' }]
  return d
}
const written = (jsx: string) => {
  const d = doc()
  const b = buildWrite(d, registry, { page: 'home', jsx })
  assert.ok(b.ok, JSON.stringify(!b.ok && b.problems))
  assert.deepEqual([b.errors, b.warnings], [[], []])
  // the change that is planned from it names each block
  const r = plan(d, registry, {
    site: 's',
    baseRevision: 0,
    key: 'w',
    ops: b.ops,
  } as never)
  assert.ok(r.ok, JSON.stringify(!r.ok && r.problems))
  return find(r.doc.pages[0]!.root, 'app') as Node
}

test('the new keys of forms and states survive JSX, there and back', () => {
  const node = written(JSX)
  const [toast, form] = node.children!
  const [ask, day, mail, go] = form!.children!
  assert.equal(node.state![0]!.lasts, 6000)
  assert.equal(toast!.props!.announce, true)
  assert.equal(form!.state![0]!.follows, ask!.id)
  assert.deepEqual(
    [day!.props!.min, day!.props!.days, day!.props!.calendar],
    ['today', ['tue', 'wed'], 'persian'],
  )
  assert.equal(mail!.props!.dir, 'ltr')
  assert.deepEqual(mail!.bind, { value: { from: 'value', field: 'email' } })
  assert.deepEqual(go!.style!.when, [
    { state: 'asked', is: 'none', props: { disabled: true } },
  ])
  assert.deepEqual(written(emit(node, '', registry)), node)
  const d = doc()
  d.pages[0]!.root.children = [node]
  assert.deepEqual(validateSite(d, registry), [])
})

test('a link in the words of a when entry is read as one in the text itself', () => {
  const link = '{ text: "more", link: "https://a.example" }'
  const t = written(
    `<Column id="app" state={[{ name: "s", values: "on-off", initial: "off" }]}>
      <Text id="t" runs={[${link}]} states={{ when: [{ state: "s", is: "on", props: { runs: [${link}] } }] }} />
    </Column>`,
  ).children![0]!
  const want = [{ text: 'more', link: { url: 'https://a.example' } }]
  assert.deepEqual(t.props!.runs, want)
  assert.deepEqual(t.style!.when![0]!.props!.runs, want)
})

test('the operations set them', () => {
  const d = doc()
  d.pages[0]!.root.children = [written(JSX)]
  const tree = { page: 'home' }
  const r = plan(d, registry, {
    site: 's',
    baseRevision: 0,
    key: 'k',
    ops: [
      {
        op: 'setValues',
        values: [
          ...d.values!,
          {
            name: 'parcel',
            type: 'text',
            initial: '',
            keep: 'tab',
            query: 'n',
            pattern: '[0-9]+',
          },
        ],
      },
      { op: 'setProps', tree, id: 'day', props: { days: ['fri'] } },
      { op: 'setProps', tree, id: 'said', props: { announce: true } },
      {
        op: 'setStates',
        tree,
        id: 'app',
        state: [
          { name: 'saved', values: 'on-off', initial: 'off', lasts: 9000 },
        ],
      },
      {
        op: 'bindData',
        tree,
        id: 'mail',
        bind: { value: { from: 'value', field: 'parcel' } },
      },
    ],
  } as never)
  assert.ok(r.ok, JSON.stringify(!r.ok && r.problems))
})

test('a labelled native time field survives JSX, there and back', () => {
  const node = written(
    `<Column id="app">
      <Form id="fm" formId="F">
        <Field id="at" input="time" post="at" label="Start time" min="09:05" max="23:59" step={900} value="09:05" />
        <Button id="go" label="Send" />
      </Form>
    </Column>`,
  )
  const at = node.children![0]!.children![0]!
  assert.deepEqual(
    [
      at.props!.input,
      at.props!.post,
      at.props!.label,
      at.props!.min,
      at.props!.max,
      at.props!.step,
      at.props!.value,
    ],
    ['time', 'at', 'Start time', '09:05', '23:59', 900, '09:05'],
  )
  assert.deepEqual(written(emit(node, '', registry)), node)
  const d = doc()
  d.pages[0]!.root.children = [node]
  assert.deepEqual(validateSite(d, registry), [])
})
