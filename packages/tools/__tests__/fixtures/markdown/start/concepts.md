---
title: Core concepts
nav: Core concepts
summary: Replicas, changes, heads and merge. Four ideas explain everything Lattice does.
---

Lattice is a library of conflict-free replicated data types. The name comes from the mathematics: the states of a document form a join semilattice, and merging two states always moves up to their least upper bound.

## Replica

A replica is one full copy of a document. Each browser tab, phone and server process holds its own. A replica can read and write at any time, with no permission from any other replica and no connection.

## Change

A change is a small, immutable set of operations made by one actor. It records the changes it was made on top of, so the history is a graph and not a list.

```json title="one change"
{
  "actor": "7f3a",
  "seq": 42,
  "deps": ["7f3a:41", "c19e:17"],
  "ops": [{ "set": "items/2/done", "value": true }]
}
```

## Heads

The heads of a document are the changes that nothing else depends on. One head means that everybody agrees on what came last. Two heads mean that two people worked at the same time.

> [!TIP] Heads make a cheap equality check
> Two replicas with the same heads hold the same document. Compare `doc.heads()` before you compare content.

## Merge

Merge takes the union of two histories and replays the operations in a fixed order. It has three properties, and the test suite checks each one on random histories:

| Property    | Meaning                          | What it gives you                |
| ----------- | -------------------------------- | -------------------------------- |
| Commutative | `a.merge(b)` equals `b.merge(a)` | Messages may arrive in any order |
| Associative | Grouping does not matter         | Relays may batch changes         |
| Idempotent  | Merging twice changes nothing    | Messages may arrive twice        |

Because of these properties, the network only has to deliver every change at least once, at some time.

## What Lattice does not do

- It does not enforce rules across fields. "Stock never falls below zero" needs a server that says no.
- It does not hide history. A deleted paragraph stays in the change log until you [compact](/guides/offline-first#compact-old-history) it.
- It does not elect a leader or lock anything.
