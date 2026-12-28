---
title: Types
nav: Types
summary: Every replicated type, its operations and the rule it uses to combine concurrent edits.
---

```ts
import { shape, text, register, counter, set, list, map } from '@lattice/core'
```

## register

Holds one value of any JSON type. The last write wins. See [how the winner is chosen](/guides/conflicts#how-the-winner-is-chosen).

| Operation         | Result                    |
| ----------------- | ------------------------- |
| `d.field = value` | Replaces the value        |
| `delete d.field`  | Returns it to the default |

## text

A sequence of characters with optional marks.

| Operation                      | Result                             |
| ------------------------------ | ---------------------------------- |
| `insert(index, string)`        | Inserts at an index                |
| `delete(index, count)`         | Deletes a range                    |
| `mark(from, to, name, value)`  | Adds bold, a link or your own mark |
| `splice(index, count, string)` | Deletes and inserts in one step    |

Two runs typed at one place are never interleaved. One comes whole before the other.

## counter

A number that only takes additions. Concurrent additions are summed.

```ts
doc.change(d => d.votes.add(1))
```

## set

Holds unique values. An `add` wins over a concurrent `delete` of the same value, because losing an addition surprises people more than keeping one.

## list

An ordered sequence of values or nested types.

| Operation              | Result                                                |
| ---------------------- | ----------------------------------------------------- |
| `push(...items)`       | Appends                                               |
| `insert(index, item)`  | Inserts at an index                                   |
| `delete(index, count)` | Deletes a range                                       |
| `move(from, to)`       | Moves one item. A concurrent edit to the item is kept |

## map

A record with fixed keys, or `map.of(type)` for a record with any string key. Each key merges with the rule of its own type.
