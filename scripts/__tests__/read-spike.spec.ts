import assert from 'node:assert/strict'
import { test } from 'node:test'
import { extractText } from '../read-spike.ts'

test('extractText keeps body text, drops script, style, template, svg and aria-hidden, one line per block', () => {
  const html =
    '<html><head><title>T</title><style>a{}</style></head><body><h1>Hi</h1><p>a  <b>b</b></p><template><p>x</p></template><svg><text>s</text></svg><span aria-hidden="true">h</span><script>1</script></body></html>'
  assert.equal(extractText(html), 'Hi\na b')
})
