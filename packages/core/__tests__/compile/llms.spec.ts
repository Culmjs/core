import assert from 'node:assert/strict'
import { test } from 'node:test'
import { escapeMarkdown } from '../../src/compile/markdown.ts'
import { llmsIndex, twinPath } from '../../src/compile/llms.ts'

const site = {
  name: 'A # [b](c)',
  pages: [
    { title: 'Home', path: 'index.html' },
    { title: 'About *us*', path: 'about/index.html' },
  ],
}

test('twinPath appends .md to the html path', () => {
  assert.equal(twinPath('index.html'), 'index.html.md')
  assert.equal(twinPath('about/index.html'), 'about/index.html.md')
})

test('llmsIndex: an H1 of the escaped name, then one root-relative link per page in order', () => {
  const out = llmsIndex(site)
  assert.ok(out.startsWith(`# ${escapeMarkdown(site.name)}\n`))
  assert.equal(out.split('\n').filter(l => l.startsWith('# ')).length, 1)
  assert.equal(
    out,
    `# ${escapeMarkdown(site.name)}\n\n## Pages\n\n- [Home](/index.html.md)\n- [${escapeMarkdown('About *us*')}](/about/index.html.md)\n`,
  )
})

test('llmsIndex takes the link rule and gives the same text for the same input', () => {
  const same = (p: string) => p
  assert.ok(llmsIndex(site, same).includes('](/index.html)'))
  assert.equal(llmsIndex(site), llmsIndex(structuredClone(site)))
})
