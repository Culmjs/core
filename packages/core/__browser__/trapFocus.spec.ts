// A static form's trap field takes no focus and is still posted, in a real browser.
import assert from 'node:assert/strict'
import test from 'node:test'
import { compilePage, type Node } from '../src/index.ts'
import { node, sampleRegistry, siteWith, text } from '../__tests__/kit.ts'
import { openBrowser } from '../../tools/src/measure/browser.ts'

const url = 'https://site.culm.invalid/'

test('a dialog that holds only a form opens with the focus in its first field, not in the trap, which is still posted', async () => {
  const email: Node = {
    ...node('mail', 'field'),
    props: { label: 'Email', input: 'email', post: 'mail' },
  }
  const r = compilePage(
    siteWith([
      {
        ...node('open', 'button'),
        props: { label: 'Open', opens: 'dlg', command: 'show-modal' },
      },
      {
        ...node('dlg', 'column', [
          text('dt', 'Title', {
            props: { level: 'h2', runs: [{ text: 'Title' }] },
          }),
          node('f', 'form', [email]),
        ]),
        props: { layer: 'dialog' },
      },
    ]),
    'home',
    { registry: sampleRegistry(), mode: 'live' },
  )
  assert.ok(r.ok, JSON.stringify(!r.ok && r.problems))
  const b = await openBrowser()
  assert.ok(b.ok, JSON.stringify(b))
  try {
    const p = await b.browser.newPage()
    await p.answer(async u =>
      u === url ? { type: 'text/html', body: r.html } : undefined,
    )
    assert.ok((await p.goto(url, 15000)).ok)
    const seen = await p.evaluate<unknown>(`(() => {
      document.querySelector('[commandfor]').click()
      const opened = document.activeElement.name
      const trap = document.querySelector('.s-trap input')
      trap.focus()
      const forced = document.activeElement === trap
      trap.value = 'bot'
      return { opened, forced, posted: new FormData(trap.form).get('website') }
    })()`)
    assert.deepEqual(seen, { opened: 'mail', forced: false, posted: 'bot' })
  } finally {
    await b.browser.close()
  }
})
