# Write a plug-in

A plug-in is a plain object that adds blocks, data sources, colours or checks to a site. This page makes one with a data source, a block and a setting written as a function. A test registers it and inserts its block. What each field means is in the [overview](overview.md#plug-ins).

Do you only need a part to use again inside one site? Write a [piece](folder-sites.md#piecesjson) instead. It is a JSON file and needs no package.

## The object

```ts plugin
import {
  API_VERSION,
  type BlockDef,
  type DataSource,
  type Plugin,
  type SettingFn,
} from '@culmjs/core'

const loaves: DataSource = {
  name: 'loaves',
  fields: { name: 'text', price: 'number' },
  sample: [{ name: 'Rye', price: 6 }],
  key: 'name',
}

const board: BlockDef = {
  id: 'bread-board',
  version: 1,
  name: 'Bread board',
  category: 'lists',
  looks: [
    {
      id: 'plain',
      name: 'Plain',
      tree: {
        id: 'root',
        kind: 'column',
        name: 'Bread board',
        slot: {},
        children: [
          {
            id: 'title',
            kind: 'text',
            name: 'Title',
            slot: {},
            props: { level: 'h2', runs: [{ text: 'Today' }] },
          },
          {
            id: 'list',
            kind: 'list',
            name: 'Loaves',
            slot: {},
            repeat: { source: 'loaves', max: 6 },
            children: [
              {
                id: 'row',
                kind: 'row',
                name: 'Loaf',
                slot: {},
                children: [
                  {
                    id: 'name',
                    kind: 'text',
                    name: 'Name',
                    slot: {},
                    props: {
                      runs: [
                        { text: '', bind: { from: 'item', field: 'name' } },
                      ],
                    },
                  },
                ],
              },
            ],
          },
        ],
      },
    },
  ],
  settings: [
    {
      key: 'title',
      label: 'Title',
      type: 'text',
      actions: [{ do: 'set', path: 'title.props.runs.0.text' }],
    },
    {
      key: 'start',
      label: 'Start at number',
      type: 'number',
      min: 1,
      max: 50,
      fn: 'start',
    },
  ],
}

// "Start at number 3" leaves out two rows: a sum, which no declared action does
const start: SettingFn = {
  read: root =>
    (root.children?.find(c => c.id === `${root.id}.list`)?.repeat?.skip ?? 0) +
    1,
  apply: (root, value) => ({
    ...root,
    children: root.children?.map(c =>
      c.id === `${root.id}.list` && c.repeat
        ? { ...c, repeat: { ...c.repeat, skip: Number(value) - 1 } }
        : c,
    ),
  }),
}

const plugin: Plugin = {
  name: 'bakery',
  version: 1,
  api: [API_VERSION],
  runs: ['build'],
  trust: 'declarative',
  sources: [loaves],
  blocks: [board],
  settingFns: { start },
}
export default plugin
```

- A block's tree is a whole one: each node has an `id`, a `kind`, a `name` and a `slot`. A page file may leave out the last two, a block may not.
- Ids are the block's own. `insertBlock` writes them under the id of the inserted block: `title` becomes `b1.title`. Paths in `actions` use the short id. A function gets the inserted tree, so it looks for `` `${root.id}.title` ``.
- A setting has `actions` or `fn`, never both. Take `actions` where they are enough: they are data, and Culm reads the value back by itself. A function gives both `read` and `apply`.
- `apply` returns a new tree and changes nothing it was given. It may run more than once for one write.
- `sample` rows show in an editor. A site gives its own rows.

## Use it in a folder site

Make it the default export of a package in the site's `node_modules`, and name the package in `culm.json`:

```json fragment
{ "plugins": ["bakery"] }
```

Then give the rows in `data/loaves.json`, and place the block:

```json fragment
{
  "block": "bread-board",
  "look": "plain",
  "id": "today",
  "title": "Fresh today",
  "start": 1
}
```

`culm check` names what is wrong in a plug-in it cannot take, and in the rows.

## Use it in your own code

```ts
import { createRegistry } from '@culmjs/core'

const registry = createRegistry()
registry.use(myPlugin)
```

`registry.use` throws when the plug-in is refused, and the message says why. A [surface](app/surfaces.md) takes the same registry: name the block in `profile.blocks`, and pass the rows with `setData`.
