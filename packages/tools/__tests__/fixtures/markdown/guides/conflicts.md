---
title: Working with conflicts
nav: Working with conflicts
summary: Merge never fails, but it sometimes has to choose. Find those places and show them to people.
---

Lattice always converges, so you never see a merge error. A register that two people wrote at the same time still had to choose one value. The other value is kept, and you can read it.

## Read the values that lost

```ts title="conflicts.ts"
const c = doc.conflicts('dueDate')

if (c) {
  c.winner // { value: '2026-03-02', actor: 'c19e' }
  c.others // [{ value: '2026-02-27', actor: '7f3a' }]
}
```

`conflicts` returns `null` when the field has one value. A later write to the field settles the conflict for every replica.

## How the winner is chosen

1. A change that depends on another change wins over it.
2. Between concurrent changes, the higher Lamport time wins.
3. If the times are equal, the higher actor id wins.

The rule uses no wall clock. A laptop whose date is wrong cannot win every conflict.

## Decide what people see

| Field              | A good default                                               |
| ------------------ | ------------------------------------------------------------ |
| Colour, sort order | Take the winner and say nothing                              |
| Date, price, owner | Take the winner and show a small mark that opens both values |
| Contract text      | Show both versions and ask                                   |

> [!NOTE] Text rarely needs a prompt
> Concurrent typing in a `text` field keeps every character. Show authorship if two people rewrote the same sentence, and let them talk.

## Undo without erasing others

`doc.undo()` reverts your own last change and leaves later changes by other people alone. It is a new change, so it syncs and it can be undone.
