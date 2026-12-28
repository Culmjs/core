---
title: Document
nav: Document
summary: Create a replica, change it, read it, and move through its history.
---

```ts
import { createDoc } from '@lattice/core'
```

## createDoc

Creates a replica of a shape. The replica is empty until you change it, merge into it or load it.

```ts
function createDoc<S extends Shape>(shape: S, options?: DocOptions): Doc<S>
```

| Option  | Type           | Default    | Description                                      |
| ------- | -------------- | ---------- | ------------------------------------------------ |
| `id`    | `string`       | random     | Names the document for storage and sync          |
| `actor` | `string`       | random     | Names this replica. Never reuse one that is live |
| `from`  | `Uint8Array`   | none       | Bytes from `save()` to start from                |
| `clock` | `() => number` | `Date.now` | Time stamped on changes, for display only        |

## doc.change

Runs a function on a draft and commits what it did as one change.

```ts
doc.change(
  d => {
    d.title.insert(0, 'Draft: ')
  },
  { message: 'Mark as draft' },
)
```

The function must be synchronous. If it throws, nothing is committed. An empty change is not recorded, and `change` returns `null`.

> [!WARNING] Do not keep the draft
> A draft is dead after the function returns. Using it later throws `LATTICE_STALE_DRAFT`.

## doc.read

Returns the current value as frozen plain data. Unchanged parts keep their identity between reads, so `===` is a safe way to skip a render.

## doc.subscribe

```ts
const stop = doc.subscribe(
  d => d.items.length,
  n => {
    counter.textContent = String(n)
  },
)
```

Calls the listener when the selected value changes, for local and remote changes alike. Returns a function that stops it.

## doc.merge

Merges another replica, or bytes from `save()`. Returns the number of changes that were new.

## doc.heads

Returns the ids of the latest changes as a sorted array.

## doc.at

Returns a read-only view of the document at earlier heads.

```ts
const before = doc.at(lastSeen).read()
const now = doc.read()
```

## doc.save

Returns the whole document as a `Uint8Array`. The format is versioned, and every later release can read it.
