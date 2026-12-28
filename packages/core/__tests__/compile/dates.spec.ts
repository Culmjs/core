import assert from 'node:assert/strict'
import test from 'node:test'
import {
  CALENDAR_SCRIPT,
  DAYS_SCRIPT,
  FOLLOW_SCRIPT,
  SAY_SCRIPT,
  SHARE_SCRIPT,
  BACK_SCRIPT,
  TABS_SCRIPT,
  compilePage,
  compileSurface,
  validateSite,
  type Node,
  type SiteDocument,
} from '../../src/index.ts'
import { toolsOf } from '../../src/validate/index.ts'
import { node, sampleRegistry, siteWith } from '../kit.ts'
import { PROFILE, surfaceDoc } from '../surfaceKit.ts'

const registry = sampleRegistry()
const date = (props: object) =>
  ({
    ...node('when', 'field'),
    props: { input: 'date', label: 'Day', ...props },
  }) as Node
const form = (field: Node, more: object = {}) =>
  ({
    ...node('fm', 'form', [
      field,
      { ...node('go', 'button'), props: { label: 'Send' } } as Node,
    ]),
    ...more,
  }) as Node
const html = (props: object, more: Partial<SiteDocument> = {}) => {
  const r = compilePage(
    siteWith([form(date({ post: 'day', ...props }))], more),
    'home',
    { registry },
  )
  assert.ok(r.ok, JSON.stringify(!r.ok && r.problems))
  return r.html
}
const said = (props: object) =>
  validateSite(siteWith([form(date({ post: 'day', ...props }))]), registry).map(
    p => p.message,
  )

test('today and the days of the week go to the page script, and only then is it there', () => {
  const page = html({ min: 'today', max: '2030-01-01', days: ['tue', 'sun'] })
  assert.ok(
    page.includes(
      'data-day="{&quot;min&quot;:1,&quot;days&quot;:[2,0],&quot;say&quot;:&quot;Choose {days}.&quot;}"',
    ),
    /data-day="[^"]*"/.exec(page)?.[0],
  )
  // the build reads no clock
  assert.doesNotMatch(page, / min="/)
  assert.match(page, / max="2030-01-01"/)
  assert.ok(page.includes('document._K'))
  assert.ok(!html({ min: '2026-01-01' }).includes('document._K'))
})

test('a day a field cannot take says why', () => {
  assert.deepEqual(said({ min: 'today', max: '2020-01-01' }), [])
  assert.deepEqual(said({ input: 'number', min: 'today' }), [
    'Only a date field can start today.',
  ])
  assert.deepEqual(said({ input: 'text', days: ['mon'] }), [
    'Only a date field takes days.',
  ])
  assert.deepEqual(said({ days: ['monday'] }), [
    'Its days has a day it does not know. Days are mon, tue, wed, thu, fri, sat and sun.',
  ])
  for (const days of [
    [],
    ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'],
    ['mon', 'mon'],
  ])
    assert.deepEqual(said({ days }), [
      'Its days is not a choice of days. Name 1 to 6 days, or leave days out.',
    ])
  assert.equal(said({ value: 'today' }).length, 1)
  // a Tuesday, then a Wednesday
  assert.deepEqual(said({ days: ['tue'], value: '2026-03-24' }), [])
  assert.deepEqual(said({ days: ['tue'], value: '2026-03-25' }), [
    'Its value is a wed, which its days leave out.',
  ])
  const r = compileSurface(
    surfaceDoc(form(date({ min: 'today', days: ['mon'] }))),
    { registry, profile: PROFILE },
  )
  assert.ok(!r.ok)
  assert.deepEqual(
    r.problems.map(p => [p.path, p.message]),
    ['props.days', 'props.min'].map(path => [
      path,
      'A surface runs no date script: give a date.',
    ]),
  )
})

/** Runs the days part on one date control, and what it does when the page tells it of a change. */
function days(rule: object, value = '', lang = 'en') {
  const heard: Record<string, () => void> = {}
  let grown = () => {}
  const control = (value: string) => {
    const e = {
      value,
      said: '',
      min: '',
      max: '',
      getAttribute: () => JSON.stringify(rule),
      setCustomValidity: (x: string) => void (e.said = x),
    }
    return e
  }
  const list = [control(value)]
  new Function('document', 'MutationObserver', 'EventTarget', DAYS_SCRIPT)(
    { documentElement: { lang }, querySelectorAll: () => list },
    class {
      constructor(f: () => void) {
        grown = f
      }
      observe() {}
    },
    {
      prototype: {
        addEventListener: (n: string, f: () => void) => void (heard[n] = f),
      },
    },
  )
  return { list, heard, grown: () => grown(), control }
}

test('today is the day of the visitor, in every time zone, for min and for max', () => {
  const was = process.env.TZ
  try {
    // at any moment the date in one of these is not the date in UTC
    for (const zone of ['Pacific/Kiritimati', 'Pacific/Pago_Pago', 'UTC']) {
      process.env.TZ = zone
      const today = new Intl.DateTimeFormat('en-CA', {
        timeZone: zone,
      }).format(new Date())
      const [e] = days({ min: 1, max: 1 }).list
      assert.deepEqual([e!.min, e!.max], [today, today], zone)
      assert.equal(days({ max: 1 }).list[0]!.min, '')
    }
  } finally {
    if (was === undefined) delete process.env.TZ
    else process.env.TZ = was
  }
})

test('a day that days leave out is said in the language of the page, and no more once it is changed', () => {
  // a Wednesday
  const rule = { days: [1, 5], say: 'Nur {days}.' }
  const { list, heard, grown, control } = days(rule, '2026-03-25', 'de')
  assert.equal(list[0]!.said, 'Nur Montag oder Freitag.')
  list[0]!.value = '2026-03-27'
  heard.change!()
  assert.equal(list[0]!.said, '')
  // one that a page swap brings
  list.push(control('2026-03-24'))
  grown()
  assert.equal(list[1]!.said, 'Nur Montag oder Freitag.')
})

test('a tool names the days a date takes', () => {
  const doc = siteWith([
    form(
      date({
        post: 'day',
        min: 'today',
        days: ['tue', 'wed'],
        description: 'The day',
      }),
      { tool: { name: 'book', description: 'Books it.' } },
    ),
  ])
  doc.agents = { tools: true }
  assert.deepEqual(toolsOf(doc, registry, 'home')[0]?.input.properties, {
    day: {
      type: 'string',
      format: 'date',
      description: 'The day (from today on tue, wed)',
    },
  })
})

test('a calendar goes on a date field of a page', () => {
  const page = html({ calendar: 'persian' })
  assert.match(page, / data-cal="persian"/)
  assert.ok(page.includes('document._Z') && page.includes('.s-cal'))
  assert.ok(!html({}).includes('.s-cal'))
  assert.deepEqual(said({ input: 'text', calendar: 'persian' }), [
    'Only a date field takes a calendar.',
  ])
  const r = compileSurface(surfaceDoc(form(date({ calendar: 'persian' }))), {
    registry,
    profile: PROFILE,
  })
  assert.deepEqual(!r.ok && r.problems.map(p => p.message), [
    "A surface runs no date script, so a field there takes the browser's calendar: remove calendar.",
  ])
})

test('a part of the page script that fails leaves the rest running', () => {
  // each part is one text of the one inline script: what throws at its start would stop the states behind it
  const broken = new Proxy(function () {} as object, {
    get: (_t, k) => {
      if (k === 'documentElement') return { lang: '' }
      if (typeof k === 'string' && k.startsWith('_')) return undefined
      if (k === 'addEventListener') return () => {}
      throw new Error(`no ${String(k)}`)
    },
    set: () => true,
  })
  class Watch {
    observe() {}
  }
  for (const [name, code] of Object.entries({
    FOLLOW_SCRIPT,
    SAY_SCRIPT,
    SHARE_SCRIPT,
    TABS_SCRIPT,
    BACK_SCRIPT,
    DAYS_SCRIPT,
    CALENDAR_SCRIPT,
  }))
    assert.doesNotThrow(
      () =>
        new Function(
          'document',
          'MutationObserver',
          'EventTarget',
          'Element',
          'addEventListener',
          'window',
          'location',
          code,
        )(
          broken,
          Watch,
          { prototype: { addEventListener() {} } },
          { prototype: {} },
          () => {},
          {},
          { search: '?n=1' },
        ),
      name,
    )
})
