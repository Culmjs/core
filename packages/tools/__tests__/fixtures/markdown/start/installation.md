---
title: Installation
summary: Add Lattice to a browser app, a Node service or a mobile runtime, and check that two replicas converge.
---

Lattice is one package with no runtime dependencies. It runs in current browsers, Node 20 and later, Deno, Bun and React Native with Hermes.

## Install the package

:::tabs

```bash npm
npm install @lattice/core
```

```bash pnpm
pnpm add @lattice/core
```

```bash yarn
yarn add @lattice/core
```

:::

The package ships ES modules with TypeScript declarations. There is no CommonJS build. If a tool in your project still needs one, load Lattice with a dynamic `import()`.

## Pick the entry points

Import only what a page needs. Each entry point is separately tree-shaken.

| Entry point             | What it holds                         | Size, min + gzip |
| ----------------------- | ------------------------------------- | ---------------- |
| `@lattice/core`         | Documents, shapes, change and merge   | 14.2 kB          |
| `@lattice/core/sync`    | The client side of the sync protocol  | 5.1 kB           |
| `@lattice/core/storage` | IndexedDB, SQLite and memory adapters | 2.8 kB           |
| `@lattice/core/server`  | A relay for Node, Deno and Bun        | 9.6 kB           |

## Check the install

Create two replicas, change both, and merge them. The two reads must be equal.

```ts title="check.ts"
import { createDoc, shape, set } from '@lattice/core'

const tags = shape({ tags: set<string>() })
const a = createDoc(tags, { actor: 'a' })
const b = createDoc(tags, { actor: 'b' })

a.change(d => d.tags.add('draft'))
b.change(d => d.tags.add('urgent'))

a.merge(b)
b.merge(a)

console.log(a.read(), b.read())
// { tags: ['draft', 'urgent'] } twice
```

> [!NOTE] Actor ids are normally generated
> The example names its actors so the output is the same on every run. In an app, leave `actor` out. Two live replicas that share an actor id will corrupt each other's history.

## Next step

Follow the [quickstart](/start/quickstart) to put a document on a page and sync it between two browser windows.
