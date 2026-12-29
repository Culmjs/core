// What a text's first letter and first mark are written as, and what a page that runs from right to left turns round.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { compilePage, type Node, type SiteDocument } from '../../src/index.ts'
import { node, sampleRegistry, siteWith, text } from '../kit.ts'

const page = (children: Node[], more: Partial<SiteDocument> = {}) => {
  const r = compilePage(siteWith(children, more), 'home', {
    registry: sampleRegistry(),
  })
  assert.ok(r.ok, JSON.stringify(r))
  return r
}

test('a layer that takes the first letter back takes its colour and font too', () => {
  const { css } = page([
    text('t', 'Words', {
      style: {
        base: { dropCap: { lines: 3, color: 'brand', font: 'sys:serif' } },
        phone: { dropCap: 'none' },
      },
    }),
  ])
  assert.match(css, /--s-di:initial;--s-df:none;--s-dc:initial;--s-dt:initial/)
})

test('the opening mark hangs in each wording of a text, and after an empty run', () => {
  const style = { base: { hangQuotes: true } }
  const marks = (t: Node) =>
    page([
      {
        ...node('s', 'column', [t]),
        state: [{ name: 'v', values: ['a', 'b'], initial: 'a' }],
      },
    ]).html.match(/<span class="s-hq">.<\/span>/g)
  assert.deepEqual(
    marks(
      text('t', '“One”', {
        style: {
          ...style,
          when: [{ state: 'v', is: 'b', props: { runs: [{ text: '«Two»' }] } }],
        },
      }),
    ),
    ['<span class="s-hq">“</span>', '<span class="s-hq">«</span>'],
  )
  assert.deepEqual(
    marks(
      text('t', '', {
        style,
        props: { level: 'p', runs: [{ text: '' }, { text: '“One”' }] },
      }),
    ),
    ['<span class="s-hq">“</span>'],
  )
})

test('on a right-to-left page a drawn bullet grows away from its words, and the trap of a form stands where nothing scrolls to it', () => {
  const children: Node[] = [
    {
      ...node('l', 'list', [node('i', 'box', [text('t', 'Item')])]),
      props: { marker: 'disc' },
    },
    { ...node('f', 'form'), props: { formId: 'Contact' } },
  ]
  const css = (dir: 'rtl' | 'ltr') =>
    page(children, {
      languages: [{ code: 'fa', name: 'x', ...(dir === 'rtl' && { dir }) }],
    }).css
  assert.match(css('ltr'), /transform-origin:100% 50%/)
  assert.match(css('ltr'), /left:-9999px/)
  assert.match(css('rtl'), /transform-origin:0 50%/)
  assert.match(css('rtl'), /right:-9999px/)
  assert.doesNotMatch(css('rtl'), /left:-9999px|transform-origin:100%/)
})
