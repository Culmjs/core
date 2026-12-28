---
title: Offline first
nav: Offline first
summary: Load from the device, write to the device, and let the network catch up in its own time.
---

An offline-first app never waits for a server to show or save something. With Lattice this is the default: `change` writes to memory and to local storage, and sync runs beside it.

## Choose a storage adapter

| Adapter           | Runs in                 | Survives a restart |
| ----------------- | ----------------------- | ------------------ |
| `indexedDb(name)` | Browsers                | Yes                |
| `sqlite(path)`    | Node, Bun, React Native | Yes                |
| `memory()`        | Everywhere              | No, for tests      |

## Show the sync state

People forgive a slow network. They do not forgive losing work without a word. Show what is still only on this device.

```ts title="status.ts"
session.on('status', ({ state, pending }) => {
  if (state === 'offline' && pending > 0) {
    banner.textContent = `${pending} changes saved on this device`
  } else {
    banner.textContent = ''
  }
})
```

The states are `connecting`, `live`, `offline` and `refused`. Only `refused` needs a person: the relay rejected the credentials.

## Handle a long absence

A device that returns after a month sends its heads, and the relay answers with the changes it lacks. Nothing special is needed. Two things are worth a check:

1. The schema may have moved on. Run migrations before `connect`.
2. The history may have been compacted. The session then receives a snapshot and replays local changes on top.

> [!WARNING] Browsers can evict storage
> Safari clears script-written storage after seven days without a visit, unless the site is installed. Call `navigator.storage.persist()` and tell people when it returns false.

## Compact old history

Compaction replaces changes that every known replica has seen with one snapshot.

```ts
await doc.compact({ keepSince: '30d' })
```

A replica that was away for longer than `keepSince` can still merge. It cannot see who wrote what before the snapshot.
