# Generative UI

A product's model can write surface operations one line at a time into a [surface](surfaces.md). The surface checks each line as it arrives, applies it or refuses it with a reason, and gives back a patch for the mount. Culm calls no model: the product calls its model and passes the text on.

This page is the behaviour reference for the stream, for `describeSurface`, and for the MCP Apps view. Ceilings and measured figures are in [limits.md](limits.md#stage-9-generative-ui). Setup is in the [package README](../../packages/surface/README.md#streaming).

## The stream

`surface.stream()` returns a writer, `{ write(chunk), close() }`. It runs wherever `createSurface` runs, in Node and in client mode.

```ts
const stream = surface.stream()
for await (const chunk of reply) {
  const step = stream.write(chunk) // { lines, patches, stopped? }
  queue.push(...step.patches)
  for (const l of step.lines) if (!l.ok) report(l.line, l.problems)
}
const last = stream.close() // also { applied, refused }
```

### Line rules

- `write` takes text. A chunk may end anywhere, even inside a line: the writer keeps the part after the last newline until the next chunk. `close` takes that last part as a line. When the answer stopped before its end (a token limit, a lost connection), call `close({ cut: true })`: the line it stopped in is refused with that reason instead of drawn half-written, and every line before it stays.
- A line ends at `\n`. A `\r` just before it is dropped.
- A blank or whitespace-only line is skipped. It is not counted and changes nothing.
- Every other line must be one op written as a JSON object: one of the operations in [surfaces.md](surfaces.md#operations). Each line is run through `apply` on its own, as a batch of one op.
- `tree` may be left out. A line with no `tree` is for the home page (`{ "page": "home" }`), the only page a surface has.
- A line may be at most 1,000,000 characters long (core's request cap, `MAX_REQUEST_CHARS`, counted as JavaScript string length). A longer line is refused once, the rest of it up to its newline is dropped, and the next line is read as usual; an indented one under a section already dropped is dropped with the section, with no refusal of its own.
- A stream counts at most 500 lines. Refused lines count; skipped blank lines do not.
- `write` with anything but a string (bytes, a list) throws a `TypeError`. Decode bytes first, for example with `TextDecoder`. This is a mistake in the product's code, not model output, so it is not a refusal.

### What a step holds

Each `write` returns a step: `{ lines, patches, stopped? }`.

- `lines` has one entry per counted line that ended in this chunk: `{ line, ok: true, op }` (with [`notices`](surfaces.md#notices) when it brings one), or `{ line, ok: false, problems }`. `line` is the line's number in the stream, from 1.
- `patches` has one patch per applied line, in order. Pass each to `view.patch`.
- `stopped` is set on the step that reached the limit and on every step after it, and after `close`. Nothing more is applied.

`close()` returns the last step plus `applied` and `refused`, the counts for the whole stream.

### Refusals

A refused line changes nothing. Every other line goes on: one bad line does not stop the stream.

| Case                                              | Code                      | `path`   |
| ------------------------------------------------- | ------------------------- | -------- |
| The line is not JSON, or not a JSON object        | `INVALID_OPERATION`       | `line`   |
| The line is longer than 1,000,000 characters      | `RESOURCE_LIMIT_EXCEEDED` | `line`   |
| The op is refused by `apply`                      | the code `apply` gives    | as given |
| The 501st counted line (`stopped`; no line entry) | `RESOURCE_LIMIT_EXCEEDED` | `stream` |
| A `write` after `close` (`stopped`)               | `INVALID_OPERATION`       | `stream` |

A problem from `apply` is the same as for a batch: the codes and rules in [surfaces.md](surfaces.md#refusals), with `nodeId` where a node is at fault and `path` where core gives one. Some core problems carry no `path`; the stream does not invent one. Where a problem carries `op`, it is 0, because each line is a batch of one: use `line`.

A node whose `add` was refused is not in the surface. Every later line that names it as a parent or target is refused too, and every later index in the same parent is one too high. The model has to send a form with an action together with its submit button, and a list together with its row, in one `add`. `describeSurface` tells the model these rules.

The surface's element and depth ceilings hold per line: the line that would pass either is refused with `RESOURCE_LIMIT_EXCEEDED`, and the lines before and after it stand.

### The guarantee

Every applied line leaves a valid surface, so a refused op never reaches the screen. The CUJ 10 browser test checks this for each recorded stream after every frame (`packages/surface/__browser__/cuj10.spec.ts`).

The same lines written into surfaces made with the same `id` give the same steps and the same patches.

## The outline spelling

`surface.stream({ spelling: 'outline' })` reads an indented outline, one line per node, and turns it into nine of those operations, run through the same checks as JSON lines. The default, `{ spelling: 'core' }` or no option, is the JSON lines above, unchanged. The outline is in the Node entry only: `client.js` leaves the decoder out, and its `stream({ spelling: 'outline' })` throws a `TypeError`.

Use it when the model's output tokens are the cost that matters. The 102 recorded good outputs of the Stage 9 comparison take 106,659 characters as JSON lines and 33,168 as outlines, the same ops. Keep JSON lines when the product writes or stores ops as JSON, when each line must apply the moment it ends, or in client mode.

```text outline
# Contact us
We answer within two days.
form.f !contact="Send a message"
 field key=email name=email input=email required Email
 button Send
column.card | color=brand
 ## Team
 button link={"url":"/pricing"} See plans
=n2 Write to us
```

### Grammar

- A node line is `kind.id settings... Text`. Its children are the lines below it, one space deeper per level.
- `.id` is optional. A node without one is `n<k>`: `k` is the highest `n<digits>` id already on the page when the stream starts (0 on an empty page), plus every node line and every block line the stream has read before it, whether or not the surface accepted it, plus one. A node line the decoder cannot read counts too, but a block line it cannot read does not, nor does a node line over the length limit outside a refused section, an op line or a `{` line. So a second stream on the same surface, such as a repair turn, or one after `apply` added `n7`, goes on after the ids already there. A node or block line that gives an id of `n` and digits itself is refused, since it would collide.
- A setting is `key=value`, the value a bare word, a `"quoted"` text or JSON, or a bare `key` for `true`. `h1` to `h6` on a text node is its level. `$key=json` sets a node field other than `props`, such as `repeat` or `action`.
- The text is last on the line and fills the kind's main setting: a text node's words, a button's or field's label, a details summary, an image's alt, an icon's name. It is bare when it starts with a letter from A to Z, a digit or a currency sign such as `$`, `£` or `€` (but not `$key=`), and quoted otherwise (so `"Über uns"`).
- `# Title` to `###### Title` is a heading. A line that is only text, bare or quoted, is a text node.
- On a node line, `!name="description"` gives the node an action and `| key=value ...`, written after the settings and before the text (`text.t | color=brand Hello`), gives it a base style, where a style that is on or off may be a bare word (`row.r | wrap gap=8`): so a text that is only such a word, `italic` say, goes in quotes there; both travel in the node's `add`: `|` is merged into the node's `style.base`, `!` is the node's `action`. A bare `!name`, with no description, is refused on a line of its own after the `add`, and the section stays. `^parent` or `^parent:index` on a top-level line puts it somewhere other than the end of the page.
- Other lines: `~id key=value` (setProps), `=id Text` (setText), `*id [@layer] key=value` (setStyle), `>id parent index` (move), `-id` (remove), `&block.id look [key=value ...] [^parent[:index]]` (insertBlock: the first bare word is the look, and each `key=value`, or a later bare word for `true`, is a setting of the block; a block may have a dotted id, for example `&ui.card.c1`, read as the longest block name the profile lists; a bare name two listed blocks could both read, such as `&ui.card` with `ui` and `ui.card` listed, is refused: give the id), `%id key=value` (setBlockSetting), `!id name="description"` (setAction). An op line starts in column 0: the same line indented is a node line, never an op, so `  -hero` under a section is refused as bad text and removes nothing.
- A line that starts with `{` is one op as JSON and is passed on as written.
- Where an add or a block has no index, it goes after the parent's children as the surface holds them now, so a refused add does not shift the lines after it.

### One line late

A top-level line and the lines below it are one section, sent as one `add` when the next top-level line, op line, unreadable line or `close` arrives. A section is therefore applied one line after its last line, and the last section at `close`. Op lines are applied as they end.

### Results and refusals

- `line` is the model's line, counted as for JSON lines: from 1, blank lines not counted.
- A section is one result, one count and at most one patch, named by its first line, however many `|` styles and `!` actions it holds. A bad style or action refuses the whole section: its problem names the node, for example `INVALID_NODE` with the path `style.base.color`. A problem that names a node on another line of the section ends with `(line N)`.
- A line the decoder cannot read refuses its whole section when it is below the section's first line: nothing of the section is applied, one refusal names the bad line, and the section's remaining indented lines are dropped without a result. The next top-level, op or block line starts a new section. Unnamed ids still count the dropped nodes.
- A line the decoder cannot read is refused by the decoder, with the code `INVALID_OPERATION`, path `line` and the message `This is not an outline line: <reason>.`, for example `a line has one text`. Where the usual cause is text written without quotes, the message adds `Text that does not start with A to Z, a digit or $ goes in "quotes".` A line that is JSON (starts with `{`) keeps the core's message. Prose and code fences are refused the same way, except a line that starts with A to Z, a digit or a currency sign: by the grammar that is a text node, so a capitalised prose line such as `Here is the page:` lands on the page. The outline description tells the model to write no prose and no code fences for this reason. An unreadable line below a section's first line refuses the whole section, as above. A refused `UNKNOWN_KIND` ends with the same sentence about quotes, and so does the first bare word that is no setting of its kind (`text invoice overdue`). A line indented too far, or with a tab, is told one space for each level.
- An id of `n` and digits written by the model: `INVALID_OPERATION`, path `line`.
- Nothing the model writes makes the stream throw. A non-string `write` throws a `TypeError`, as for JSON lines.

### Ceilings

The ceilings are the same numbers. The 500 counts the ops sent to the surface, applied or refused, so a section counts one, however many styles and actions it holds. The 1,000,000-character cap holds for each line the model writes and for each op line sent; a section whose lines pass 1,000,000 characters in all is refused whole with `RESOURCE_LIMIT_EXCEEDED`, path `line`, and its lines are not held. The element and depth ceilings hold per section. Every `RESOURCE_LIMIT_EXCEEDED` here carries `measured` and `limit`: the 501st line gives `stopped` with 501 and 500, a long line its length and 1,000,000, and a section its characters and 1,000,000.

### Description

`describeSurface(registry, profile, { spelling: 'outline' })` returns the text for this spelling: the grammar with example sections, the order and writing rules adapted to sections, and the same generated lists of kinds, settings, blocks and ceilings. Each example section is tried on a throwaway surface and printed only if it is accepted. The text has its own version, `OUTLINE_VERSION`, 3 (the default text has `DESCRIBE_VERSION`, also 3). A product that caches the text should key it on the spelling, the topic and the version together.

## Drawing the patches: one frame

`view.patch` is synchronous: it applies one patch at once. To draw many patches in one frame, queue them and drain the queue in one `requestAnimationFrame` callback. The [README](../../packages/surface/README.md#streaming) has the code.

- Every `view.patch` in the drain should return `true`. A `false` means the mount missed a patch, and every later patch of the stream returns `false` too. Keep draining, and ask once for `surface.snapshot()`: a snapshot is a full state (`from: 0`), so the mount applies it when it arrives behind those patches.
- Browsers pause `requestAnimationFrame` in hidden tabs and hidden frames. A view in a tab the person is not looking at queues its patches until it is shown, then draws them in one frame. The queue grows by one patch per applied line, at most 500 per stream.

## Replay and restore

The 500-line ceiling comes with a time budget: replaying a 500-op stream (Node `apply` for each line, plus the mount patching all 500) should take at most 5,000 ms of compute on the reference machine. This is a compute budget, not a limit on how long a model may take to write. The measured times are in [limits.md](limits.md#stage-9-generative-ui). It is for the recorded stream, which draws under 160 elements: every line draws the whole surface again, so 500 single lines that fill 1,500 elements take several times as long. Have the model write a long list as one repeated row and pass the rows with `setData`, or write it in sections.

To restore a surface, do not replay its stream. Use `surface.snapshot()` for a new mount, or `surface.state()` to rebuild the surface (see the [README](../../packages/surface/README.md#saving-and-restoring)).

## `describeSurface`

`describeSurface(registry, profile)` (from `@culmjs/surface`, Node entry only; it is not in `client.js`) returns the text a product gives its model so that the model writes valid lines for a surface with that profile: `{ ok: true, text, version, topics }`, or `{ ok: false, problems }`. `topics` names the [further texts](#topics) it can give.

The text holds, in order:

1. `Culm surface description, version 3.` (`DESCRIBE_VERSION`, raised whenever the structure of the text changes). Since version 3 the main text names a fixed list of settings for each built-in kind, so that a setting added to a kind does not lengthen it; the others are in the topic of the kind. A plug-in kind has all its settings in the main text. A setting a surface refuses or does nothing with is in no text. The Stage 9 figures were measured on version 1.
2. The grammar: one op per line, a JSON object, one of the nine it teaches (a line may also hold `replace`, `setStates` or `bindData`), with one example line for each op. No example has `tree`, and the text does not mention it. Where the profile has nothing an op could name, the text says so in place of an example.
3. The id rule: 1 to 20 lower-case letters or digits.
4. The order rules (`ORDER_RULES`, exported), as above.
5. The profile's kinds with their props, and its blocks with their looks and settings, from core's `catalogue`. A kind a surface never takes (`embed`, `island`) is left out.
6. The ceilings: the profile's elements and depth, and 500 ops in one stream.

After the kinds comes a styles line, which shows the base styles a model may give a text, a block, a row or a column, with the colour names. A data line follows it when the profile has `list` and the registry has sources: it shows `repeat` and `bind` and names each source (at most 8) with its key and fields. When the text would pass 6,000 characters, the names of `document` are left out first, then the data line, then the styles line.

Example lines for blocks and settings are chosen by trying them on a fresh surface with the profile, so each example is one the surface accepts.

The text is at most 6,000 characters. Past that, `describeSurface` returns `RESOURCE_LIMIT_EXCEEDED`, path `profile`, with `measured` and `limit`: list fewer kinds or blocks.

### Topics

The main text teaches the common case and ends with a line that names what it leaves out. Each of those is a text of its own, a topic, also of at most 6,000 characters:

```ts
import { describeSurface } from '@culmjs/surface'

describeSurface(registry, profile, { spelling: 'outline', topic: 'charts' })
```

| Topic         | Teaches                                                                                   |
| ------------- | ----------------------------------------------------------------------------------------- |
| `actions`     | What an action sits on, `value` and `moves` on a button, an action in a row               |
| `charts`      | The chart types, a diagram, a plain figure, `label`                                       |
| `forms`       | `value`, `options`, bounds, `hint`, `error`, `disabled`                                   |
| `layout`      | A child's `slot`, a grid, `queryWidth` and `atWidth`                                      |
| `lists`       | The rows of a source, `bind`, `showIf`, a style by the row's data                         |
| `states`      | A state, tabs, a toggle, `when`, `pressed`                                                |
| `styles`      | The layers, colours let through and mixed, `transition`, `animate`, the names of the site |
| A kind's name | Every setting of the kind that a surface takes, with its values                           |

`topics` in the result lists those this profile has: `charts` needs the kind `shape`, `forms` the kinds `form`, `field` and `button`, `lists` a source, the kind `text` and one of `list`, `table` and `grid`. Another name is refused at `topic`, with the list in `allowed`. The examples of a topic are tried on a throwaway surface as those of the main text are.

There are two ways to use them. When you know what the surface is for, join the topics to the prompt:

```ts
import { describeSurface } from '@culmjs/surface'

const texts = [undefined, 'charts', 'lists'].map(topic =>
  describeSurface(registry, profile, { topic }),
)
const prompt = texts.flatMap(t => (t.ok ? [t.text] : [])).join('\n\n')
```

When you do not, give the model the main text and one tool of your own that takes a topic and answers with its text:

```ts
import { describeSurface } from '@culmjs/surface'

const main = describeSurface(registry, profile)
if (!main.ok) throw new Error(main.problems[0]!.message)
const tool = {
  name: 'surface_topic',
  description: 'How to write one part of the surface. Ask before you use it.',
  input_schema: {
    type: 'object',
    properties: { topic: { type: 'string', enum: main.topics } },
    required: ['topic'],
  },
}
// a call of it: describeSurface(registry, profile, { topic: input.topic })
```

`document`, the site's document or the surface's own, puts the names of its colours and text styles in the styles line while there is room, and in the topic `styles`: `describeSurface(registry, profile, { document })`. A list too long for its place ends in how many more there are.

`describeSurface` refuses a name that is no kind and a kind listed without the kinds it holds. It does not check the rest of the profile: it can return text for one that `createSurface` would refuse. Every block the profile lists is in the text, so a profile should not list a block whose looks hold a setting a surface refuses (a box with `track`, a form marked required): the text would teach an insert that always fails.

## MCP Apps view

`@culmjs/surface/mcp-apps` serves a surface as a view under MCP Apps (SEP-1865, "Stable (2026-01-26)"). The view is minimal: it draws patches and reports what the person does, and nothing else.

| Export                                | What it is                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| ------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `mcpAppsResource({ origin, appear })` | The UI resource: `uri` `ui://culm/surface`, `mimeType` `text/html;profile=mcp-app`, the frame document as `text`, and `_meta.ui.csp.resourceDomains: [origin]`. `origin` is where the surface's images and fonts load from (an https host, an optional port, and at most one leading `*.` before two or more labels; `https://*`, `https://*.com` and values with `;`, `,` or spaces throw a `TypeError`; over http only `http://localhost` and `http://127.0.0.1`, with an optional port, for a server under development): without it the host's default policy allows images only from the frame itself and `data:` `appear`, `'fade'` or `'rise'`, brings in what a later answer adds, as [on the mount](surfaces.md#the-mount); a function is refused, as nothing of the server runs in the frame |
| `mcpAppsActionTool()`                 | The one tool the view calls, with an input schema of one `SurfaceEvent` and `_meta.ui.visibility: ['app']`, so the host keeps it out of the model's tool list                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `MCP_APPS_ACTION_TOOL`                | Its name, `culm_surface_event`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |

What the view does:

- It opens with `ui/initialize` (with `appInfo`), then sends `ui/notifications/initialized`, then `ui/notifications/size-changed` whenever its size changes. The size is the body's own, which has no margin: a frame the host has made tall still reports a shorter height when the content shrinks.
- It draws the patch in `structuredContent` of a `ui/notifications/tool-result`, and of the result of its own `tools/call`.
- Every press, submit and link leaves as `tools/call` of the action tool, `{ event }`. An action name is never a tool name, and a link is never `ui/open-link`. The product's server answers the call, and the patch in its result's `structuredContent` is drawn. The server must check the `event` argument itself, every value in it: a host may not enforce the tool's `inputSchema`, and the view reports what the person did and trusts none of it.
- It answers `ping`, and `ui/resource-teardown`, which also empties the view. Any other host request gets the error `-32601`.

What the view does not do:

- No live streaming from the host's model. The spec sends one `tool-result` per completed tool call, and partial tool input is best-effort, which a view must not rely on. The view does not handle `tool-input`, `tool-input-partial` or `tool-cancelled`.
- No theme or display mode: `host-context-changed` is not handled.
- No recovery from a missed patch. The view draws each patch on arrival and ignores the mount's `false`, so the product sends full state: return `surface.snapshot()` as `structuredContent` of every result the view draws. A snapshot has `from: 0`, so the mount always applies it, and ignores an older one from the same surface. A patch the mount refuses throws inside the view and is logged in the frame's console; the host is not told.
- A failed `tools/call` is silent: the view drops an error answer, and the person sees nothing change.
- Forms need `allow-forms`. A host must grant `allow-forms` to the view frame and to the sandbox proxy frame for a form submit to reach the product: a nested frame keeps the restrictions of the frame around it. The reference host grants it to both. A press and a link do not need it. Without it Chrome sends no submit and WebKit does. Do not use the flag to keep a form from being sent: refuse the call in the host or on the server.

A button outside a form is drawn without a border or padding: the base style gives only a form's own submit button a button look, so a product styles other buttons with `setStyle`.

The view draws each patch as it arrives, with no frame drain. A browser does not paint a hidden frame, so a view the person cannot see shows its last state when it is shown.

A later path, not built: the view could poll an app-only tool for the next patches, to follow a stream while the model is still writing.

The view's exit test runs against the `AppBridge` of `@modelcontextprotocol/ext-apps` 2.0.4 in Chromium, with a test proxy frame: `packages/surface/__browser__/mcpApps.spec.ts`. No real host was tested.

## Not built

- Layout checks at run time (the owner's ruling 3). The comparison harness runs them through the browser instead.
- A pending style for empty content (ruling 9): an empty column or text already matches `:empty`.
- An A2UI adapter (ruling 4). The mapping is recorded in [the Stage 9 exit record](../stage-9-exit.md#the-a2ui-finding).

## Not tested

- Safari and Firefox. The browser tests drive Chromium only.
- A real MCP Apps host, and a host's own proxy frame.
- A model's output: the tests use recorded streams written by hand.
- A model writing the outline spelling: its tests use outlines encoded from recorded JSON lines.
