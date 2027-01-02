# Write a plug-in

A plug-in is a plain object that adds blocks, data sources, colours or checks to a site. This page makes one with a data source, a block and a setting written as a function. A test registers it, inserts its block and builds the folder site below. What each field means is in the [overview](overview.md#plug-ins).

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
- A setting has `actions` or `fn`, never both. Take `actions` where they are enough: they are data, and Culm reads the value back by itself. A function gives both `read` and `apply`. Let `read` return a value from which `apply` makes the same block again: `culm check` does so to tell a setting from a change by hand, which ends the [`allow`](overview.md#plug-ins) entries of the block. For a `textarea`, `read` returns the text as one string, though `apply` is given runs.
- `apply` returns a new tree and changes nothing it was given. It may run more than once for one write. A number outside `min` and `max` is not refused: `apply` gets the nearest one inside, as a whole number.
- `sample` rows show in an editor. A site gives its own rows.

## Use it in a folder site

A file in `data/` makes a data source of its own, with its fields and its rows. Two sources may not have one name, so for a folder site leave the `sources` line out of the plug-in above.

Node does not run TypeScript from `node_modules`, so compile the plug-in to JavaScript. Put it in a package there, as its default export:

```json file=node_modules/bakery/package.json
{
  "name": "bakery",
  "version": "1.0.0",
  "type": "module",
  "exports": "./plugin.js"
}
```

Name the package in `culm.json`:

```jsonc add=culm.json
{ "plugins": ["bakery"] }
```

Give the fields and the rows in `data/loaves.json`:

```json file=data/loaves.json
{
  "fields": { "name": "text", "price": "number" },
  "rows": [
    { "name": "Rye", "price": 6 },
    { "name": "Oat", "price": 5 }
  ]
}
```

Then place the block on a page, and add the file, `"bread.json"`, to the `pages` list of `site.json`. This page starts at the second loaf:

```json file=pages/bread.json
{
  "id": "bread",
  "title": "Bread",
  "slug": "/bread",
  "root": {
    "kind": "column",
    "children": [
      {
        "block": "bread-board",
        "look": "plain",
        "id": "today",
        "title": "Fresh today",
        "start": 2
      }
    ]
  }
}
```

`culm check` names what is wrong in a plug-in it cannot take, and in the rows. In the plug-in's own folder, `culm check --plugin .` tries each block with no site ([folder-sites.md](folder-sites.md#a-plug-in-you-are-writing)).

## Use it in your own code

```ts
import { createRegistry } from '@culmjs/core'

const registry = createRegistry()
registry.use(myPlugin)
```

`registry.use` throws when the plug-in is refused, and the message says why. A [surface](app/surfaces.md) takes the same registry: name the block in `profile.blocks`, and pass the rows with `setData`.
