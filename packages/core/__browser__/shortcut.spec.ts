import assert from 'node:assert/strict'
import test from 'node:test'
import { compilePage, type Node } from '../src/index.ts'
import { node, sampleRegistry, siteWith, text } from '../__tests__/kit.ts'
import { openBrowser } from '../../tools/src/measure/browser.ts'

const url = 'https://site.culm.invalid/'
const opens = (
  id: string,
  layer: string,
  shortcut: string,
  more: object = {},
): Node =>
  ({
    ...node(id, 'button'),
    props: { label: id, shortcut, opens: layer, command: 'toggle-popover' },
    ...more,
  }) as Node
const layer = (id: string, kind: string, kids: Node[]): Node =>
  ({ ...node(id, 'column', kids), props: { layer: kind } }) as Node

test('the key presses the first button that shows, and only where a click could', async t => {
  const r = compilePage(
    siteWith([
      opens('hid', 'other', 'mod+b', { style: { base: { hidden: true } } }),
      opens('side', 'bar', 'mod+b'),
      // stands before the dialog that opens it, and lies over it all the same
      layer('top', 'dialog', [
        {
          ...text('h2', 'Top'),
          props: { level: 'h2', runs: [{ text: 'Top' }] },
        } as Node,
        opens('up', 'upper', 'mod+u'),
        layer('upper', 'popover-auto', [text('x', 'upper')]),
      ]),
      layer('bar', 'popover-auto', [text('t', 'words')]),
      layer('other', 'popover-auto', [text('u', 'words')]),
      {
        ...node('ask', 'button'),
        props: {
          label: 'ask',
          shortcut: 'mod+k',
          opens: 'dlg',
          command: 'show-modal',
        },
      } as Node,
      layer('dlg', 'dialog', [
        {
          ...text('h', 'Search'),
          props: { level: 'h2', runs: [{ text: 'Search' }] },
        } as Node,
        opens('in', 'inner', 'mod+e'),
        layer('inner', 'popover-auto', [text('v', 'inner')]),
        opens('down', 'deep', 'mod+o', {
          props: {
            label: 'down',
            shortcut: 'mod+o',
            opens: 'deep',
            command: 'show-modal',
          },
        }),
        layer('deep', 'dialog', [
          {
            ...text('h3', 'Deep'),
            props: { level: 'h2', runs: [{ text: 'Deep' }] },
          } as Node,
        ]),
        opens('more', 'top', 'mod+j', {
          props: {
            label: 'more',
            shortcut: 'mod+j',
            opens: 'top',
            command: 'show-modal',
          },
        }),
      ]),
    ]),
    'home',
    { registry: sampleRegistry(), mode: 'live' },
  )
  assert.ok(r.ok, JSON.stringify(!r.ok && r.problems))
  const b = await openBrowser()
  assert.ok(b.ok, JSON.stringify(b))
  t.after(() => b.browser.close())
  const p = await b.browser.newPage()
  await p.answer(async u =>
    u === url ? { type: 'text/html', body: r.html } : undefined,
  )
  await p.setViewport(800, 600)
  assert.ok((await p.goto(url, 15000)).ok)
  const press = (key: string, more = '{}') =>
    p.evaluate<boolean>(
      `(()=>{const mac=/Mac|iP/.test(navigator.platform);return !document.body.dispatchEvent(new KeyboardEvent('keydown',Object.assign({key:${JSON.stringify(key)},bubbles:true,cancelable:true,ctrlKey:!mac,metaKey:mac},${more})))})()`,
    )
  const open = () =>
    p.evaluate<string>(
      `[...document.querySelectorAll(':popover-open,dialog[open]')].map(x=>x.querySelector('h2')?.textContent??x.textContent).join()`,
    )
  const where = () =>
    p.evaluate<boolean>(
      `document.querySelector('[popover]:popover-open').id==='w-bar'`,
    )
  assert.equal(await press('b'), true)
  assert.equal(await open(), 'words')
  assert.equal(await where(), true, 'the hidden button opened its layer')
  // held down it presses once, and the next press closes it again
  assert.equal(await press('b', '{repeat:true}'), true)
  assert.equal(await open(), 'words')
  assert.equal(await press('B'), true)
  assert.equal(await open(), '')
  // by its place on the keyboard in another alphabet, and not by it in a Latin one
  assert.equal(await press('и', "{code:'KeyB'}"), true)
  assert.equal(await open(), 'words')
  assert.equal(await press('x', "{code:'KeyB'}"), false)
  await press('b')
  for (const more of [
    '{ctrlKey:false,metaKey:false}',
    '{ctrlKey:true,metaKey:true}',
    '{altKey:true}',
    '{shiftKey:true}',
  ])
    assert.equal(await press('b', more), false, more)
  assert.equal(await open(), '')
  // behind a modal dialog nothing can be pressed
  assert.equal(await press('k'), true)
  assert.equal(await open(), 'Search')
  // but the browser's own action of the key stays away, as it does before
  assert.equal(await press('b'), true)
  assert.equal(await press('k', '{repeat:true}'), true)
  assert.equal(await open(), 'Search')
  assert.equal(await press('e'), true)
  assert.equal(await open(), 'Search,inner')
  await press('e')
  // of two dialogs the one on top takes the key
  assert.equal(await press('j'), true)
  assert.equal(await open(), 'Top,Search')
  await press('e')
  assert.equal(await open(), 'Top,Search')
  // also where its middle is out of the window
  const shift = (to: string) =>
    p.evaluate(`document.querySelector('dialog').style.translate='${to}'`)
  await shift('0 5000px')
  await press('e')
  assert.equal(await open(), 'Top,Search')
  await shift('none')
  assert.equal(await press('u'), true)
  assert.equal(await open(), 'Top,upper,Search')
  // and of two where one is written inside the other, too
  await p.evaluate(`document.querySelector('dialog[open]').close()`)
  assert.equal(await press('o'), true)
  assert.equal(await open(), 'Search,Deep')
  await press('e')
  assert.equal(await open(), 'Search,Deep')
  assert.deepEqual(p.errors, [])
})
