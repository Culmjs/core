import assert from 'node:assert/strict'
import { cp, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { toolsOf, validateSite } from '@culmjs/core'
import { buildSite } from '../../src/build/bundle.ts'
import { openProject } from '../../src/folder/project.ts'
import { addTarball } from '../../src/packages/add.ts'
import { approvePackage } from '../../src/packages/approve.ts'
import { edit } from '../cuj/kit.ts'
import { fixtureFiles, tgz } from '../packages/kit.ts'

// The sample application of `__browser__/cuj6.spec.ts`: its declared tools, pinned here because core cannot load a folder.
const APP = fileURLToPath(
  new URL('../../__browser__/fixtures/app', import.meta.url),
)

const tool = (
  name: string,
  description: string,
  node: string,
  kind: string,
  properties: object = {},
  more: object = {},
) => ({
  name,
  description,
  class: kind,
  node,
  input: { type: 'object', properties },
  ...more,
})
const str = (description: string) => ({ type: 'string', description })

test('the sample application loads, validates and builds, and each page lists exactly its declared tools', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'culm-sample-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  await cp(APP, dir, { recursive: true })
  // the shop package the home page uses: added, bound and approved, as a person would
  const added = await addTarball(dir, await tgz(await fixtureFiles()), {
    from: 'shop@1.0.0',
  })
  assert.ok(added.ok, JSON.stringify(added))
  await edit(dir, 'culm.json', ['packages'], {
    shop: { sources: { products: 'products' } },
  })
  const approved = await approvePackage(dir, 'shop', async () => true)
  assert.ok(approved.ok, JSON.stringify(approved))

  const { loaded, registry } = await openProject(dir)
  assert.deepEqual(loaded.problems, [])
  const doc = loaded.doc!
  assert.deepEqual(validateSite(doc, registry), [])
  const built = await buildSite(await openProject(dir))
  assert.ok(built.ok, JSON.stringify(!built.ok && built.problems))

  const lists = Object.fromEntries(
    doc.pages.map(p => [p.id, toolsOf(doc, registry, p.id)]),
  )
  assert.deepEqual(lists, {
    home: [],
    items: [
      tool('highlight', 'Highlight the bar of one row.', 'itemschart', 'page', {
        row: { type: 'number', description: 'Row number, from 0' },
      }),
      tool(
        'filterItems',
        'Read the items that match a word.',
        'filterform',
        'read',
        { q: str('Filter') },
        { fire: 'filterbtn' },
      ),
      tool('toggleMenu', 'Open or close the items menu.', 'togglebtn', 'page'),
      tool(
        'openDetails',
        'Open the details of the list.',
        'detailsbtn',
        'page',
      ),
      tool(
        'sortItems',
        'Switch the sort order of the items.',
        'sortbtn',
        'page',
      ),
    ],
    account: [
      tool('saveAccount', 'Saves the account title.', 'saveform', 'send', {
        title: str('Title'),
      }),
    ],
    about: [
      tool(
        'sendContact',
        'Send a message to the owner of the site.',
        'contact',
        'send',
        {},
        {
          input: {
            type: 'object',
            properties: {
              email: str('The address to reply to.'),
              message: str('Message'),
            },
            required: ['email', 'message'],
          },
          confirm: 'visitor',
        },
      ),
    ],
  })
})
