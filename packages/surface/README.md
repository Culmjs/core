<p align="center">
  <a href="https://culm.dev">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/Culmjs/core/main/docs/brand/culm-logo-reverse.svg">
      <img src="https://raw.githubusercontent.com/Culmjs/core/main/docs/brand/culm-logo.svg" alt="Culm" width="240">
    </picture>
  </a>
</p>

# @culmjs/surface

Experimental. Server mode: `createSurface` in Node. Client mode: the same `createSurface`, loaded in the browser from `@culmjs/surface/client`. Either way the browser runs `mountSurface`. Proved only in Chromium.

<p>
  <a href="https://www.npmjs.com/package/@culmjs/surface"><img alt="npm" src="https://img.shields.io/npm/v/@culmjs/surface/beta?label=npm%20beta&color=FF9400&labelColor=262626"></a>
  <a href="https://github.com/Culmjs/core/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/Culmjs/core/actions/workflows/ci.yml/badge.svg"></a>
  <a href="https://github.com/Culmjs/core/blob/main/LICENSE"><img alt="MIT licence" src="https://img.shields.io/badge/licence-MIT-FF9400?labelColor=262626"></a>
</p>

[Website](https://culm.dev) · [Documentation](https://docs.culm.dev) · [Source](https://github.com/Culmjs/core) · [Issues](https://github.com/Culmjs/core/issues)

A surface is a one-page Culm document that a product draws in part of its own page. [surfaces.md](https://github.com/Culmjs/core/blob/main/docs/app/surfaces.md) is the behaviour reference: the profile, the operations, the refusals, the patch and the mount.

## Set up

Install the beta: `npm install @culmjs/surface@beta @culmjs/core@beta`. `@culmjs/core` is a peer dependency of the same version. Node 22.18 or later.

| Entry                          | Where   | What it holds                                                                                                                                                                                                                                                                                                                                                                                                     |
| ------------------------------ | ------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `@culmjs/surface`              | Node    | `createSurface`, `describeSurface`, `DESCRIBE_VERSION`, `OUTLINE_VERSION`, `ORDER_RULES`, the same `createRegistry`, `emptySite`, `LOOK_FAMILIES`, `SCHEMA_VERSION` and `API_VERSION` as the client entry (from your `@culmjs/core`), and the types `DescribeOptions`, `Changed`, `Surface`, `SurfaceOptions`, `Content`, `Patch`, `PatchElement`, `SurfaceEvent`, `LineResult`, `StreamStep` and `SurfaceStream` |
| `@culmjs/surface/mount`        | Browser | One ES module. Its only runtime export is `mountSurface`. Types: `MountOptions`, `SurfaceView`                                                                                                                                                                                                                                                                                                                    |
| `@culmjs/surface/client`       | Browser | One self-contained ES module exporting `createSurface`, `createRegistry`, `emptySite`, `LOOK_FAMILIES`, `SCHEMA_VERSION` and `API_VERSION`                                                                                                                                                                                                                                                                        |
| `@culmjs/surface/client-icons` | Browser | `ICONS`, the drawings of Culm's own icons for the client entry                                                                                                                                                                                                                                                                                                                                                    |
| `@culmjs/surface/mcp-apps`     | Node    | `mcpAppsResource`, `mcpAppsActionTool` and `MCP_APPS_ACTION_TOOL`: a surface served as an MCP Apps view. See [generative-ui.md](https://github.com/Culmjs/core/blob/main/docs/app/generative-ui.md#mcp-apps-view)                                                                                                                                                                                                 |

## Server mode

```ts
import { createRegistry, type Look } from '@culmjs/core'
import { createSurface } from '@culmjs/surface'

const registry = createRegistry()
const profile = {
  kinds: ['column', 'text'],
  blocks: [],
  layout: 'desktop' as const,
  elements: 40,
  depth: 6,
}

const look: Look = {
  id: 'house',
  name: 'House',
  family: 'Minimal', // one of LOOK_FAMILIES, which `@culmjs/core` exports
  brand: '#2255aa', // six-digit hex; brand and ink need 4.5 to 1 on bg
  ink: '#111111',
  bg: '#ffffff',
  headingFont: 'sys:serif',
  bodyFont: 'sys:sans',
  corners: 4,
  dark: 'auto',
}
const made = createSurface({ registry, profile, look })
if (!made.ok) throw new Error(made.problems[0].message)
const { surface } = made

const result = surface.apply([
  {
    op: 'add',
    parent: surface.page.root,
    index: 0,
    node: { kind: 'text', props: { runs: [{ text: 'Hello' }] } },
  },
])
if (result.ok) {
  // send result.patch to the browser
} else {
  // result.problems says what was refused; nothing changed
}
```

To use the look of a Culm site, read it with `@culmjs/tools` (`npm install @culmjs/tools@beta`): `const project = await openProject('.')`, then `(await loadFolder('.', project.registry)).doc!.look`. When the look names a font of the site's own (`up:<slug>`), pass it too: `fonts: { '<slug>': JSON.parse(await readFile('fonts/<slug>/font.json', 'utf8')) }`, with `fontBase` where the files are served. An op may name its `tree` (`surface.page.tree`) or leave it out: a surface has one. `createSurface`, `apply`, `setData`, `setLayout` and `setScheme` are synchronous and return problems. They never throw.

Options of `createSurface`:

- `registry`: the registry the document is checked and drawn with.
- `profile`: `{ kinds, blocks, layout, elements, depth }`. See [the profile](https://github.com/Culmjs/core/blob/main/docs/app/surfaces.md#profile-and-limits).
- `look`: a Culm site's look, or one you write: `{ id, name, family, brand, ink, bg, headingFont, bodyFont, corners, dark }`. Its keys and the family names are in [folder-sites.md](https://github.com/Culmjs/core/blob/main/docs/folder-sites.md#sitejson). Give either `look` or `document`. A look has no text styles, colour styles or fonts of the site: to share those, pass `document: { ...emptySite(name, look), styles, fonts }` with the `styles` and `fonts` of the site's document.
- `document`: a saved `SiteDocument`, instead of `look`.
- `revision`: the saved document's revision. Only with `document`.
- `data`: the rows for lists and other sources.
- `links`: the `Links` that turn a file id into an address.
- `icons`: the site's icons, by their `<set>:<name>`. In client mode also the drawings of Culm's own icons, by their plain names (see [Client mode](#client-mode)).
- `fonts`: the site's fonts, by slug: what each `fonts/<slug>/font.json` holds. An `up:` font that is used and not here, or whose entry cannot be read, draws as the system's, and `notices` says which and why.
- `fontBase`: the address that font files load from. No package holds a font file: you put them there. A font of your own (`up:literata`) loads from `<fontBase>/literata/<file>`, with the file name in its `fonts` entry. A font of Culm's catalogue (`cat:inter`) loads from `<fontBase>/inter.woff2`.

`apply(ops, { baseRevision, key })` takes a batch of operations. Both options are optional.

- `baseRevision` makes the batch fail with `REVISION_CONFLICT` if the surface is at another revision.
- `key` makes a retry safe. The same key with the same request returns the first result again. The same key with other content is `KEY_CONFLICT`. Only the latest key is remembered, and `setData`, `setLayout` and `setScheme` forget it: a retry after one is a new call, so with `baseRevision` it is `REVISION_CONFLICT`. Across them only `baseRevision` makes a retry safe: without it the retry runs again, and a batch that is not idempotent (an insert) applies twice.

The answer is `{ ok: true, revision, patch, elements, depth }`: the last two are what is drawn now, counted as the profile's ceilings count it. It may have `notices`, and so may the answer of `createSurface`: a font or an icon that is used and was not passed. They refuse nothing, and each is told once. See [notices](https://github.com/Culmjs/core/blob/main/docs/app/surfaces.md#notices).

`setData(data)` replaces all the rows. `setData({ rows: {} })` clears them. A call made while a change is being drawn (from code of yours that the drawing calls) is refused.

`setLayout('desktop' | 'tablet' | 'phone')` redraws the same document and rows for another layout of the profile, for a host whose width changes. It returns `{ ok, revision, patch }` like `setData`, and the revision stays. Another word is refused with `INVALID_OPERATION` (path `layout`), and so is a redraw that passes the profile's `elements` or `depth`; nothing changes then.

`setScheme('light' | 'dark' | 'auto')` does the same for the colour scheme. In the browser, `view.setScheme` does it with no server. See [light and dark](https://github.com/Culmjs/core/blob/main/docs/app/surfaces.md#light-and-dark).

### Rows for a list

A list draws the rows of a source, and a source comes from a plug-in. `key` names the field that tells one row from another; a list with buttons or fields in it needs one.

```ts
import { API_VERSION, createRegistry } from '@culmjs/core'

const registry = createRegistry()
registry.use({
  name: 'shop',
  version: 1,
  api: [API_VERSION],
  runs: ['build'],
  trust: 'declarative',
  sources: [
    {
      name: 'loaves',
      fields: { id: 'text', name: 'text' },
      sample: [],
      key: 'id',
    },
  ],
})
// after createSurface({ registry, ... }), and again whenever the rows change
surface.setData({ rows: { loaves: [{ id: 'rye', name: 'Rye' }] } })
```

In client mode it is the same, with `createRegistry` and `API_VERSION` from the client module. [Write a plug-in](https://github.com/Culmjs/core/blob/main/docs/plug-ins.md) adds blocks and settings.

### Draw from your own state

You need not work out which operations a change takes. Build the whole tree from your state and put it in the place of the one there:

```ts
import type { SurfaceOp } from '@culmjs/core'

type Tree = Extract<SurfaceOp, { op: 'replace' }>['node']
const render = (node: Tree) =>
  surface.apply([{ op: 'replace', id: 'homeroot', node }])
```

`node` is a `column` with everything below it. Where the ids are the same, the patch holds only the elements that differ, and the mount keeps the focus, the typed text, the chosen tab and the open details of the rest. Leave `required` out: a block you marked must be in the tree, and keeps its mark. The id may also be that of one block.

## In the browser

```ts
import { mountSurface } from '@culmjs/surface/mount'

const view = mountSurface(el, {
  onAction: event => send(event), // your transport, to your server
})
```

**A page that is open while you update the server keeps the mount it was loaded with.** A newer mount draws what an older server sends. The mount of 0.0.1-beta.10 draws what a newer server sends too: it leaves out what it does not know (a pressed mark, a `step`), reports events with no `id`, `v` and `revision`, and does nothing with what an operation of a later release asks of the mount (`reset`).

**These need the new `mount.js`**: a checkbox, switch, radio, select or range field; a field, a `details` or a block with a state that has an `action`; a button whose `action` has a `value` or `moves`; and an island the page draws is only its fallback there. That mount would report such a control wrong or not at all.

**It refuses two kinds of patch, whole**: one that holds such a control, and one that changes style, as its `css` is a list of edits. `view.patch` throws, the page keeps the last drawing it took, with what a person typed, and reports only that. Send it `surface.snapshot()`, as [below](#when-a-patch-is-missed-or-refused): it is drawn with everything the person typed, opened and chose still there, unless the surface holds a control that mount lacks. Then only a reload helps, which loses all of that. The mount of 0.0.1-beta.9 and before also throws on `disabled`, `value`, `data-off` and `aria-disabled`, which a disabled field, button, text or block and a field's starting text write. The frame of `@culmjs/surface/mcp-apps` carries its own mount, so the same holds for a frame a host has cached.

`appear: 'rise'` (or `'fade'`, or a function that gets the new elements) brings in what a later patch adds, such as each section of an answer as it streams. Without it nothing moves. See [the mount](https://github.com/Culmjs/core/blob/main/docs/app/surfaces.md#the-mount).

An element cloned from a `<template>` can be mounted before it is put in the page: the mount moves it to this page's document. An element of another page, such as a frame's, is refused.

How a patch gets from the server to `view.patch` is the product's own transport. Only who controls your server or that transport can change a patch, and the mount [does not refuse everything such a patch could do](https://github.com/Culmjs/core/blob/main/docs/app/surfaces.md#not-prevented). **Send `surface.snapshot()` first.** A new mount is empty, and every patch builds on the state before it. After that, send each `patch` from `apply` or `setData` to `view.patch`.

- To hide the surface, hide `el`: with `hidden`, or with a rule of your own CSS.
- `mountSurface(el, { onAction, fill: true })` makes the surface at least as high as `el`, for a panel with a `height` or a `min-height`. The top block fills it too.
- [The mount](https://github.com/Culmjs/core/blob/main/docs/app/surfaces.md#the-mount) says what a patch keeps, how to empty a sent field, where the focus goes and what is read out.
- `onAction` events are `submit`, `press`, `change`, `state`, `move` and `goTo`. Send them to the server and check every value there. The mount reports what the person did and trusts none of it.
- Each event has an `id`, the same when you send it again: do each once on your server.
- Each event holds `v` and `revision`, the state it was made on. `surface.apply(ops, { baseRevision: event.revision })` refuses an answer to a document that has changed since. For that, send every patch, also one with no `nodes`.
- `change` comes from a field with an `action`, in a form or alone: `{ kind: 'change', node, row?, action, key?, value }`. A text, a number, a date and a slider tell it 300 ms after the last change, or when the person leaves them or presses Enter, a patch removes them or you destroy the view; a list, a box, a switch and a group of choices at once. In rows with a key this makes a list of boxes to tick. Answer with a patch that changes the field's `value` or `checked` when the server decides otherwise: it is drawn unless the person has typed on.
- `state` comes from a `details` or a block with a `state` that has an `action`: `{ kind: 'state', node, row?, action, state, value }`, for a tab the person chose or a part they opened. A form or a button with a state of its own reports its submit or press only, so put the state on a block around it.
- `move` comes from a button in a keyed row whose `action` has `moves: "row"`: `{ kind: 'move', node, row, action, after?, before? }`, with the keys of the rows it is between now. The person drags it, uses the arrow keys, or presses one handle and then another. Sort your rows and call `setData`; to refuse the move, send the `reset` below, or the row stays where the person put it.
- To put back what the person changed, for a tick your server refuses or a note it has taken: `surface.apply([{ op: 'reset', id: event.node, row: event.row }])`. Any other patch leaves what they typed, chose and opened.
- `press` holds `value` when the button's `action` has one, so buttons of one action can be told apart.
- `surface.actions()` lists what the surface can report, with a JSON Schema of what each event carries, and `patch.actions` brings the list to the page when it changes. `view.actions()` is what a person can use at this moment: on show, not disabled, one entry for each row. A box that must be ticked is no part of a schema: only the person ticks it.
- A page still on the mount of 0.0.1-beta.10 refuses a patch with one of these new actions, as it could not report them; see above for how it loads again.

#### When a patch is missed or refused

`view.patch` returns `false` when a patch before it was missed. It throws on a patch it refuses (the message starts "The patch "), which after a deploy is most often because the page is older than the server, and after `view.destroy()` ("View destroyed."). One answer fits all of them: ask for the whole state, and when that is refused too, reload. On the page:

```ts
import type { Patch } from '@culmjs/surface'

const wholeState = async (): Promise<Patch> => (await fetch('/surface')).json()
const took = (patch: Patch) => {
  try {
    return view.patch(patch)
  } catch {
    return false
  }
}
async function show(patch: Patch) {
  if (took(patch) || took(await wholeState())) return
  // a reload loses what a person typed, so ask first
  if (confirm('This page is out of date. Reload it?')) location.reload()
}
```

On the server, `/surface` answers with `surface.snapshot()`. An event with no `v` comes from a mount before 0.0.1-beta.11, so answer it with the whole state too. A page that was opened before the update runs your page code of that time, and this half helps it without the other:

```ts
import type { Patch, SurfaceEvent } from '@culmjs/surface'

const answerTo = (event: SurfaceEvent, patch: Patch) =>
  event.v === undefined ? surface.snapshot() : patch
```

A mount of 0.0.1-beta.10 does not know `reset` either: what one person typed stays in its field when the surface of another is drawn, and is sent with that person's next form. So when the person changes, reload such a page, or destroy the view and mount again.

`answerPage` does the server's half for you. A view of `@culmjs/surface/mcp-apps` sends its events to a tool of yours, so there the answer is yours to choose.

Behaviour of the patch and the mount: [the patch](https://github.com/Culmjs/core/blob/main/docs/app/surfaces.md#the-patch), [the mount](https://github.com/Culmjs/core/blob/main/docs/app/surfaces.md#the-mount).

## A map, or anything the page draws itself

List an island in `profile.islands`, register it with `drawn: 'host'`, and give `mountSurface` the function that draws it: `mountSurface(el, { onAction, islands: { map(box, settings, ctx) { ... } } })`. The model can only place an island you listed and choose settings of the types you declared. A `text` setting can hold anything: write it with `textContent`, never as HTML or an address. See [surfaces.md](https://github.com/Culmjs/core/blob/main/docs/app/surfaces.md#what-the-page-draws-itself).

## In a page of a Culm site

`"module": "@culmjs/surface/page"` in `islands/<name>.json` puts a surface in a page of a site, and `answerPage({ open, onEvent })` answers it on your server. See [surface-in-a-page.md](https://github.com/Culmjs/core/blob/main/docs/app/surface-in-a-page.md). With one act on its island a visiting agent gets [page tools](https://github.com/Culmjs/core/blob/main/docs/app/surface-in-a-page.md#page-tools) of it. A script of your own that makes tools of such a surface drops all the tools it made for that `el` each time it hears `culm:surface` on `document`, before it makes new ones: after a restart, or a change of person the page cannot see, the view is the same object with the next surface in it.

## Client mode

Prefer server mode when you have a server: the page then loads the mount alone, about 10 KB with Brotli, where the client entry is about 170 KB, since it holds the checks and the compiler. Client mode is for a page that has to make a surface with no server to ask.

The client entry has the names of Culm's own icons and not their drawings, which are about 11 KB more. Pass those your surfaces use, or all of them; an icon with no drawing leaves its place empty and is named in `notices`. A link or a button keeps its place, with its label, its tip or its address as words:

```ts
import { ICONS } from '@culmjs/surface/client-icons'
import { createSurface } from '@culmjs/surface/client'

const made = createSurface({
  registry,
  profile,
  look,
  icons: { mail: ICONS.mail, copy: ICONS.copy },
})
```

Load the module when it is first needed (the path is wherever your product serves `client.js`):

```ts
const { createSurface, createRegistry } =
  await import('/assets/culm-surface/client.js')
```

Then make the surface with the same calls as in server mode, and send each patch to `view.patch` as above.

- Use the `createRegistry` this module exports, not a second copy of `@culmjs/core`.
- To start from a document, for example to seed one with a `required` node, build it from `emptySite(name, look)` (this module exports it, with `SCHEMA_VERSION`) and pass it as `document`.
- The module is large ([limits.md](https://github.com/Culmjs/core/blob/main/docs/app/limits.md#culmjssurface)), so load it only when needed. To show the panel before it has loaded, draw a snapshot first with the small mount: `surface.snapshot()` is JSON, so keep the last one, or make one on your server, and pass it to `view.patch`. Hold what `onAction` reports until the module is there. The surface you then make has another id, and the mount changes only what differs in its first snapshot.
- To keep a surface between visits, save its document and the rows you gave it, and make it again from them:

```ts
const { createSurface } = await import('/assets/culm-surface/client.js')
const kept = JSON.parse(localStorage.getItem('panel') ?? 'null')
let rows = kept?.rows ?? { rows: {} }
const made = createSurface({
  registry,
  profile,
  data: rows,
  ...(kept ? { document: kept.document, revision: kept.revision } : { look }),
  onChange({ patch }) {
    view.patch(patch)
    save()
  },
})
if (!made.ok) throw new Error(made.problems[0].message)
const { surface } = made
const save = () =>
  localStorage.setItem('panel', JSON.stringify({ ...surface.state(), rows }))
view.patch(surface.snapshot())
```

Set `rows` before you call `surface.setData(rows)`, as `save` runs inside that call. What the person typed, and the tab they chose, are in neither. Give the block with the tabs an `action`, and set the state's `initial` from its `state` event.

- It contains no `eval`, so it runs under a policy without `'unsafe-eval'`.
- Values from `onAction` must still be checked by your server.

## Package pieces

`createSurface({ ..., pieces })` takes the components of an approved package the product offers, and `profile.pieces` names (by component id) the ones this surface may hold. The agent may place an `instance` of one and set its settings, never edit its tree. A piece with an island is refused. Pass the same `pieces` again on restore. See [surfaces.md](https://github.com/Culmjs/core/blob/main/docs/app/surfaces.md#package-pieces). The client bundle is held under 175,000 B Brotli by a test; its size is in [limits.md](https://github.com/Culmjs/core/blob/main/docs/app/limits.md).

## Streaming

A model can write operations one per line. `surface.stream()` checks and applies each line as it arrives, in both modes. The rules are in [generative-ui.md](https://github.com/Culmjs/core/blob/main/docs/app/generative-ui.md).

```ts
import { describeSurface } from '@culmjs/surface' // Node entry only

const described = describeSurface(registry, profile)
if (!described.ok) throw new Error(described.problems[0].message)
// give described.text to your model; its reply goes into the stream
// charts, states and more: describeSurface(registry, profile, { topic: 'charts' }).text; described.topics lists them

const stream = surface.stream()
for await (const chunk of reply) {
  const step = stream.write(chunk) // text only: decode bytes first
  send(step.patches) // to the browser, in order
  // step.lines: one entry per line, { line, ok, op } or { line, ok: false, problems }
}
stream.close()
```

`surface.stream({ spelling: 'outline' })` reads an indented outline instead, one line per node, with the same checks and ceilings; give the model `describeSurface(registry, profile, { spelling: 'outline' }).text`. A model that needs more than the main text, such as charts, states or every setting of a kind, gets it by [topic](https://github.com/Culmjs/core/blob/main/docs/app/generative-ui.md#topics): join the topics you need to the prompt, or give the model a tool that takes one. A section is applied one line late. The outline is in the Node entry only; in client mode `stream({ spelling: 'outline' })` throws a `TypeError`. See [the outline spelling](https://github.com/Culmjs/core/blob/main/docs/app/generative-ui.md#the-outline-spelling).

In the browser, queue the patches and apply them in one animation frame. `view.patch` stays synchronous; the frame only groups the work:

```ts
import type { Patch } from '@culmjs/surface'

const queue: Patch[] = []
let waiting = false
let asked = false

function receive(patches: Patch[]) {
  queue.push(...patches)
  if (waiting) return
  waiting = true
  requestAnimationFrame(() => {
    waiting = false
    for (const patch of queue.splice(0))
      if (view.patch(patch)) asked = false
      else if (!asked) {
        // the mount missed a patch: ask the server once for surface.snapshot(), and pass it to receive()
        asked = true
        askForSnapshot()
      }
  })
}
```

Every `view.patch` in the drain should return `true`. A `false` means a patch was missed. Every later patch of the stream then returns `false` too, so keep draining and ask once for `surface.snapshot()`: a snapshot is a full state, which the mount applies, and it arrives in the queue behind those patches. Browsers pause `requestAnimationFrame` in hidden tabs and frames, so a hidden view keeps its patches in the queue until it is shown.

To restore a surface, use `surface.snapshot()` or `surface.state()`, not a replay of its stream.

## Saving and restoring

Save `surface.state()`, which is `{ document, revision }`. Rows are not in it.

Restore with `createSurface({ ...sameOptions, document, revision, data })`. Leave `id` out. The restored surface takes a new id and its `v` starts again at 1. The mount applies a full state from a new id and keeps typed text.

Only the latest request key is remembered, and none survives a restart. A retry across a restart needs `baseRevision`.

A client-mode `state()` comes from the browser, so the person can change it. If a server restores it, a `required: true` node the person removed stays gone, because the check compares against the document you hand in. Keep the saved document on the server, or check it before restoring.

## The page policy

`style-src 'self'` is enough, with no `'unsafe-inline'`. The compiled surface writes no `style` attribute: each distinct style (a shape's paint, an icon's margin, a linked image's `display:contents`) is one class, `s-at<hash>`, with one `!important` rule in the surface's CSS, which the mount adopts as a constructable stylesheet. The browser tests mount a surface under `default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; font-src 'self'` and see no violation. They set `font-src 'self'` but did not assert that a font loads, so font loading under a restrictive `font-src` is not tested.

Files load only from what `links.file` returns, and fonts only from `fontBase`, so the policy must allow those addresses. The MCP Apps frame has no origin of its own (`null`), so a browser loads a font into it only when the font's answer has `Access-Control-Allow-Origin: *`. Images need no such header.

The MCP Apps frame (`FRAME_SOURCE`) needs one thing of its host: `script-src` must allow its one inline module script, by `'sha256-…'` hash or with `'unsafe-inline'`. It has no `<style>` and writes no `style` attribute: its `body{margin:0}` is a constructable stylesheet, so `style-src 'self'` alone is enough, with no style hash. Hash the text between `<script type=module>` and `</script>` of the `FRAME_SOURCE` you serve.

## Limits

- A plug-in kind whose `tag()` returns a tag outside the mount's lists makes `view.patch` throw on a patch `createSurface` accepted. Register only plug-in kinds whose tags and attributes are on those lists: `TAGS`, `ATTRS` and `data-s-*` in `packages/surface/src/mountHost.ts`.
- Compiling is synchronous and blocks the server's event loop (in client mode, the page's main thread). Limit how many surfaces a server runs at once.
- State lives in one process. Keep one instance per surface, or restore from `state()`.
- Not built for a surface inside a Culm-built page or a frame, except the MCP Apps view (`@culmjs/surface/mcp-apps`).
- Ceilings and measured figures: [limits.md](https://github.com/Culmjs/core/blob/main/docs/app/limits.md#culmjssurface). What the browser cannot stop: [surfaces.md](https://github.com/Culmjs/core/blob/main/docs/app/surfaces.md#not-prevented). What was not tested: [surfaces.md](https://github.com/Culmjs/core/blob/main/docs/app/surfaces.md#not-tested).
