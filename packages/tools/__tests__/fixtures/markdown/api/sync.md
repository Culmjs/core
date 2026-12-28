---
title: Sync session
nav: Sync session
summary: Connect a document to a relay and watch the state of the connection.
---

```ts
import { connect } from '@lattice/core/sync'
```

## connect

```ts
function connect(doc: Doc, options: ConnectOptions): Session
```

| Option    | Type                    | Default      | Description                                  |
| --------- | ----------------------- | ------------ | -------------------------------------------- |
| `url`     | `string`                | required     | A `ws:` or `wss:` address                    |
| `storage` | `Storage`               | `memory()`   | Where changes wait while offline             |
| `token`   | `() => Promise<string>` | none         | Called on connect and before a token expires |
| `retry`   | `{ min, max }`          | `250, 30000` | Backoff in milliseconds, with jitter         |
| `batchMs` | `number`                | `20`         | How long to gather changes before sending    |

## session.status

One of `connecting`, `live`, `offline` or `refused`.

## session.pending

The number of local changes the relay has not confirmed.

## session.ready

A promise that resolves when local storage has loaded.

## session.flush

Sends pending changes now and resolves when the relay has confirmed them. It rejects with `LATTICE_TIMEOUT` after ten seconds.

```ts
addEventListener('pagehide', () => {
  session.flush()
})
```

## session.presence

The [presence](/guides/presence) of the people in this document: `set`, `others` and `subscribe`.

## session.close

Closes the connection. Pending changes stay in storage and are sent by the next session.
