---
title: Presence and cursors
nav: Presence and cursors
summary: Show who is here and where they are working, without writing any of it to the document.
---

Presence is short-lived state that belongs to a connection: a name, a colour, a cursor. It is not part of the document and it is never stored.

## Publish your state

```ts title="presence.ts"
session.presence.set({
  name: 'Ines',
  colour: '#1d4ed8',
  cursor: null,
})

editor.onSelectionChange(range => {
  session.presence.set({ cursor: doc.anchor('body', range.start) })
})
```

`set` merges into the state you published before. Lattice sends at most one update every 50 ms, and always sends the last one.

## Anchor a cursor to the text

An index such as `214` is wrong as soon as somebody types above it. `doc.anchor` returns a position that is tied to a character, so it moves with the text.

```ts
const at = doc.anchor('body', 214)
// later, after other people have typed
doc.resolve(at) // 231
```

## Draw the others

```ts title="avatars.ts"
session.presence.subscribe(others => {
  avatars.replaceChildren(
    ...others.map(p => avatar(p.state.name, p.state.colour)),
  )
})
```

A peer leaves the list when its connection closes, or 15 seconds after its last heartbeat.

> [!TIP] Do not animate every update
> Interpolate a remote cursor over 80 ms and it looks live. Redraw a whole avatar row on every cursor move and a large room will use a full core.
