---
title: Server and errors
nav: Server and errors
summary: Run a relay, hook into it, and look up every error code, limit and close code.
---

```ts
import { createServer } from '@lattice/core/server'
```

## createServer

| Option           | Type       | Default         | Description                         |
| ---------------- | ---------- | --------------- | ----------------------------------- |
| `storage`        | `Storage`  | required        | Where the relay keeps changes       |
| `authorize`      | `function` | required        | Returns what a connection may do    |
| `maxDocBytes`    | `number`   | `52428800`      | Refuses a larger document           |
| `maxChangeBytes` | `number`   | `1048576`       | Refuses a larger change             |
| `heartbeatMs`    | `number`   | `15000`         | Drops a silent connection after two |
| `onChange`       | `function` | none            | Called after a change is stored     |
| `onError`        | `function` | `console.error` | Called with every error below       |

## Hooks

```ts title="hooks.ts"
createServer({
  storage,
  authorize,
  onChange({ docId, actor, change }) {
    audit.write({ docId, actor, at: change.time, message: change.message })
  },
})
```

Hooks run after the change is durable. They cannot reject it.

## Client errors

@errors client

## Relay errors

@errors relay

## Close codes

@errors close

## Limits

@errors limits
