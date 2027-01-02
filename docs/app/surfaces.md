# Surfaces

A surface is a one-page Culm document that a product (the program that embeds Culm) draws inside its own web page while that page runs. The product sets a profile (the limits for one surface), changes the surface with checked operations, and gets back a patch (the data that says how the drawn surface changes). The mount, a script in the product's page, applies each patch and reports what the person using the product does.

This page is the behaviour reference. For setup, wiring and the page policy, see the [package README](../../packages/surface/README.md). For a surface in a page of a Culm site, see [surface-in-a-page.md](surface-in-a-page.md). For a model writing operations line by line, and for the MCP Apps view, see [generative-ui.md](generative-ui.md).

## Profile and limits

A profile is `{ kinds, blocks, layout, elements, depth }`, and may add `pieces` (see [Package pieces](#package-pieces)).

| Field      | Rule                                                                                                                                                                                                                                                                                                                                                             |
| ---------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `kinds`    | A list of kind names. It must list `column`. A kind inside an allowed block must also be in `kinds`, or drawing that block is refused with `surface.kind`. A name that is no kind is refused at `profile.kinds.<n>`, by `createSurface` and `describeSurface`, and so is a kind listed without the kinds it holds (`table` without `table-row` and `table-cell`) |
| `blocks`   | A list of block names the surface may hold                                                                                                                                                                                                                                                                                                                       |
| `layout`   | `desktop`, `tablet` or `phone`, drawn 1200, 800 or 390 px wide. Every `vw` length is rewritten to pixels of that width                                                                                                                                                                                                                                           |
| `elements` | A whole number from 1 to 1,500                                                                                                                                                                                                                                                                                                                                   |
| `depth`    | A whole number from 1 to the registry's `limits.depth` minus 4: 8 by default, 28 at most                                                                                                                                                                                                                                                                         |

A profile that breaks the `column`, `layout`, `elements` and `depth` rules is refused with `INVALID_DOCUMENT`, path `profile`. The drawn result is then held to the profile's own numbers: more elements or more depth than the profile allows is `RESOURCE_LIMIT_EXCEEDED`, path `elements` or `depth`, and the batch is not kept.

Every drawn element counts, the parts of a `shape` and of an icon included: a stroked path shape is 2 elements. The answer of `apply`, `setData`, `setLayout` and `setScheme`, and `state()`, have the count and the depth of what is drawn, as `elements` and `depth`. The whole surface is compiled again for each batch, so the time of one grows with the count: at 1,400 elements it is about eight times what it is at 160.

An `icon` takes the same names on a surface as on a site, the five of `thumbs-up`, `thumbs-down`, `refresh-cw`, `chevrons-up-down` and `loader-circle` included. In client mode the names are known and the drawings are not: the host passes them from `@culmjs/surface/client-icons`. A name outside core's icon table (and outside the `icons` the host passes) validates and draws nothing on a surface: the name is left for the host to resolve, and a [notice](#notices) names it.

A batch holds at most 200 operations. `data` and `setData` hold at most 1,000,000 characters of JSON. Past either, the call is refused with `RESOURCE_LIMIT_EXCEEDED`. Every such refusal for a ceiling (`elements`, `depth`, `data`, `ops`) carries `measured` and `limit`. The measured figures are in [limits.md](limits.md#culmjssurface).

## Package pieces

A product can let a surface hold pieces (components) from a package it has approved. Culm does not prove the approval: the product approves the package first (`approvePackage`, or `culm add` and `culm approve`), and only passes pieces from packages it trusts.

```ts
import { createRegistry } from '@culmjs/core'
import { createSurface } from '@culmjs/surface'
import { loadFolder, openProject } from '@culmjs/tools'

const project = await openProject(dir)
const loaded = await loadFolder(dir, project.registry)
// An approved package puts ALL its pieces in `loaded.doc.components`, used or not, and the site's own pieces too.
// Pass only the ones you offer, picked by their package name.
const card = loaded.doc!.components.find(
  c => loaded.map.packageRef(loaded.map.pieceFile(c.id) ?? '') === 'pkg/card',
)!
const made = createSurface({
  registry: createRegistry(),
  profile: { ...profile, pieces: [card.id] },
  look,
  id: 's1',
  pieces: [card],
})
```

- `profile.pieces` and `pieces` use the component ids the folder loader derives (for example `xmrepjlhpt3di`), not `pkg/card`. `loaded.map.packageRef(loaded.map.pieceFile(id))` maps an id to its `pkg/card` name.
- The profile does not list `instance` in `kinds`: an instance is allowed when its component is in `profile.pieces`.
- A name in `profile.pieces` that the product did not supply is refused at `createSurface` (`INVALID_DOCUMENT`, path `profile.pieces`). Two supplied pieces with one id are refused (`INVALID_DOCUMENT`, path `pieces`). A document with components is refused (`surface.document`).
- A supplied piece the profile does not name is refused when an instance of it is added (`surface.piece`).
- A piece holding an island is refused (`surface.island`). The product draws the islands a surface may hold, see [What the page draws itself](#what-the-page-draws-itself).
- The generating agent may place a supplied piece (an `instance` node) and set its settings and overrides. Those are checked on the unrolled tree, with the same rules as a plain node, so a link file, a layer, a fixed position, an image `src` or a password field cannot come in through an override. The agent never edits the piece's own tree: an operation aimed at `{ component: <id> }` is refused (`surface.piece`), and so is an operation on any page but `home`.
- In a stream the outline spelling places a piece as `instance.i2 $component=<id>`; the `$` form sets the node's own field (`component=<id>` would be a setting, and is refused). The core spelling is `{ "op": "add", ..., "node": { "id": "i2", "kind": "instance", "component": "<id>" } }`. No text of `describeSurface` teaches either spelling; tell the model in your own prompt.
- The parts of an instance are drawn with ids `<instance>.<part>` (`c1.title`), and a press on a part's button reports that id as `node`.
- The pieces are held outside the document: `state().document.components` is always `[]`. Pass the same `pieces` again on restore, as you pass rows. Restoring without them is refused with a problem.
- A piece may hold a button with an `action`: a surface allows an action on a node, and a press reaches `onAction`. `culm add` cannot take a package piece that has an action today (a site refuses it, `surface.action`), so a package piece cannot carry one through `culm add`; a product adds the action itself, or goes without.

## Operations

`createSurface` takes `onChange`, a function that gets the answer of every `apply`, `setData`, `setLayout`, `setScheme` and stream line that was accepted, after it is kept: one place to send patches and to save. It is not called for a refusal, nor for a retry with the same key. It may read the surface or change it again, and what it throws is thrown once more on a microtask while the change stands.

Only these operations pass: `add`, `setProps`, `setText`, `setStyle`, `move`, `remove`, `setAction`, `insertBlock`, `setBlockSetting`, `replace`, `setStates`, `bindData` and `reset`. They work on the one page `home`, whose root is `homeroot` (`surface.page` on a created surface); an op may leave `tree` out, in `apply` as in a stream. Any other operation is `INVALID_OPERATION`, and the refusal lists those that are allowed.

`replace` puts another block in the place of `id`, which may be `homeroot`: `{ "op": "replace", "id": "homeroot", "node": { "kind": "column", "children": [...] } }` makes the surface look like a tree. The patch holds only what differs, and what the person typed or opened stays where the ids are the same. A block the product marked must be in the new tree, with its id and kind (`surface.required`); its mark is kept, and the tree may not write `required`. `setStates` changes `state` and `on` of a block that exists, `bindData` its `repeat`, `bind`, `showIf` and `showIfAny`, and `setStyle` with `list` its `atWidth` and `has`. A new `initial` alone does not move a state the person changed. When `setStates` removes a button's last `toggle`, the mount removes `aria-expanded` from that button.

A patch never takes away what a person typed or chose. `reset` asks for that: `{ "op": "reset", "id": "note" }` puts a field back to what the document says after the batch, a form with every field in it, the states of a block with the marks of their buttons, whether a `details` is open, and, for a handle, the order of its rows. It does not reach into the blocks below, `row` names one row by the key an event reports, and `id` may be a part of a piece (`c1.note`). It changes no document, but counts as a revision. The patch has `reset`, by `data-id` the `v` it was made at, and a full state has every one of what is still drawn, so a page that missed a patch loses none. Put `setProps` with the new value before it to give a field another value whatever was typed.

A block with nothing to put back is refused, as is a row that is not there (`INVALID_OPERATION`). No event is reported for a reset. The surface forgets a reset of a block that is gone after 1,000 more versions, so a page that missed all of them still shows its old words if a block with that id comes back. A mount before 0.0.1-beta.11 does nothing with it.

`insertBlock` is limited to the profile's `blocks`; a block the profile does not list is refused with rule `surface.block`. Untouched sample text in an inserted block is not drawn. In the outline spelling a block id may contain dots, and the `&` line reads the name as the longest block the profile lists, so `&ui.card.c1` is block `ui.card`, id `c1`. A bare name two listed blocks could both read (`&ui.card` with `ui` and `ui.card` listed: block `ui.card`, or block `ui` with id `card`) is refused, naming both; give the id.

What a model is told of all this: the main text of `describeSurface` has the common settings, its [topics](generative-ui.md#topics) have every setting of each kind and the common styles, and a style key in neither is one to teach with an example of your own.

A `button`, `icon`, `field` or `details` (and a `row`, `column` or `box` with a `link`) takes `outline` on a surface as on a site, in the `focus` or `darkFocus` layer, and draws the same rule. The focus-mark rule applies too: `outline: "none"` is refused, at that `outline` when the focus layers set no shadow or border key and at the key that fails otherwise, unless the node's `focus` layer writes a shadow that draws or a whole border (`border: { width, color }`), and a layer written after the ring (`dark`, `invalid`, `disabled`, `phone`) that replaces every mark the focus layers draw is refused at that layer's key. A surface checks each operation, so give `focus` the outline and its ring in one `setStyle`: taking the ring away while `none` is set is refused. On a `details` the ring is `style.focus.summary.shadow` and nothing else counts, as on a site.

A `details` takes `props.summaryIcon`, `style.<layer>.summary` and `style.<layer>.markerColor` on a surface as on a site (the summary's `gap` and `transition` too, with the same refusal of a `gap` that has no row to space), validated and drawn the same way, the icon inside the mount's shadow root.
The `print` layer works on a surface as on a site: it dresses a block for the printed page the surface sits in. `describeSurface` does not teach it.

A `button` takes `style.<layer>.iconSize` on a surface as on a site (px from 4 to 128; the icon is marked `s-bi` and sized by one rule), validated and drawn the same way.

A `button` takes `props.type: "button"` on a surface as on a site: it is written `type="button"` in a form with an action, where a plain button is `type="submit"`, and it does not count as the button that presses the form (the form still needs one with no action, trigger or link and not of type `"button"`; a `type: "submit"` button is one, or `surface.submit` refuses it). It takes `"submit"` too, in a form with an action only (anywhere else a surface submits nothing, so `surface.submit` refuses it), and any other value is refused at `props.type`.

A `row`, `column` or `box` takes `props.link` on a surface as on a site, and with it the `focus` and `darkFocus` layers and the `outline` decl: the block is written as an `<a>` in the host's tree, validated and drawn the same way, and a block that holds a button, a field, a form, a details, a menu, a video or another link is refused as it is on a site (at `props.link`). A link whose `file` is not a plain asset id is refused as it is on a button (`surface.src`).

A `button` takes `props.current` (a switch that writes `aria-current="page"` and lets the button's `current` layer dress it) on a surface as on a site, validated and written the same way; any other value is refused at `props.current`.

A `shape`'s `fill` and `stroke.color` take `"currentColor"` on a surface as on a site, validated and drawn the same way (`fill:currentColor`, one class with the surface's other styles). It is refused where a site refuses it: in a mark, a gradient, a chart series and a diagram node.

A `shape`'s `stroke` (including parts of a group and scene marks) also takes `cap` (`"butt"`, `"round"` or `"square"`), `join` (`"miter"`, `"round"` or `"bevel"`) and `vectorEffect` (`"none"` or `"non-scaling-stroke"`) on a surface as on a site, lifted to surface CSS classes with no new element attributes and refused at `props.stroke` (or `props.marks`) for values outside those lists.

A style's `bgClip` (`"padding"`, written as `background-clip:padding-box`) is taken on a surface as on a site, in every layer that takes a fill, validated and written the same way, and refused where a site refuses it. A `textFill` beside a fill of its block keeps that fill, as on a site.

A node's `placement.from` (`"start"` or `"end"`, in the base, `tablet` and `phone` layers) is taken on a surface as on a site, validated and drawn the same way (`inset-inline-end` for `"end"`), and refused where a site refuses it.

`darkHover` and `darkFocus` are style layers on a surface as on a site, validated and drawn the same way (`darkHover` on every kind, `darkFocus` on a `button`, `icon`, `field` or `details`, refused elsewhere as `style.darkFocus does not apply to <kind>`; both take paint only, and any other key is refused at its path, as on a site).

`focusWithin` is a style layer of every container on a surface as on a site, validated and drawn the same way (`:focus-within`, after the dark layers; a leaf kind refuses it as `style.focusWithin does not apply to <kind>`, and any key but paint is refused at its path).

`md` (below 768 px) and `sm` (below 640 px) are style layers on a surface as on a site, validated and drawn the same way (every kind takes both; `z` and `clampLines` are refused at their own path, as on a site). A surface answers the width of its layout, 1,200, 800 or 390 px, so a `desktop` or a `tablet` surface holds neither band and a `phone` surface writes both, `md` first and `sm` over it.

A field's `placeholder` colour, `input.size` and `colorScheme`, and a button's `colorScheme`, are accepted on a surface as on a site, validated and drawn the same way (the placeholder's own class, `--s-fs` with the control's font-size reading it, and `color-scheme` on the control or the button); the surface's root resets `--s-fs` as it does every variable a page writes. They are refused where a site refuses them, at their own path.

A message field's `rows` (1 to 20), a field's `fieldSizing` and a message field's `resize` are accepted on a surface as on a site, validated and drawn the same way (the `rows` attribute of the textarea, `field-sizing:content` and `resize` on the control), and refused where a site refuses them, at their own path.

`maxWidth` and `maxHeight` take `{ fillLess: n }` and `"none"` on a surface as on a site, in every layer (CSS only; a `vh` size stays refused under `surface.height`).

A block whose look lists an optional part (`optional`, put in or taken out by a `choose` option's `parts`) is judged on the nodes it holds: inserted without the part it has no node of the part's kind, so a profile that does not list that kind accepts it, and once a setting puts the part in the profile refuses the block with `surface.kind` at the part, as for any node. `describeSurface` and its hash are unchanged.

A `field` takes every `input` a site's does but `password` and `file`: a select, checkbox, radio, switch and range are drawn as on a site, with `options`, `min`, `max`, `step` and `checked`. A number field with no `step` takes decimals.

A `when` entry takes `hover`, `dark` and `darkHover` beside its `decl` on a surface as on a site, and `setStyle` names one as `{ when: { state, is, layer } }`. Its `state` may be a field of the row, `item.<field>`, and a button takes `current` and `disabled` from one with `bind` ([lists and rows](../lists.md#dress-a-row-by-its-data)): a `setData` that changes the field changes attributes of the same element, so the focus stays and no style is sent again. A button's `expanded` layer follows the popover or dialog it opens, which a surface does not have, so a surface refuses it (`surface.overlay`), and `anchor`, `backdrop` and `closedBy` with it: the sentence says to remove the setting.

`queryWidth`, `atWidth` and `has` work on a surface as on a site, validated and drawn the same way, and no rule is added for a surface; a surface refuses what a site refuses, an `atWidth` with no block above it that sets `queryWidth` and a `queryWidth` on a row's child with no room, or with a `width` of `"fit"`, included. `has` is resolved when the surface is compiled (the entries that match are merged over the base layer), so it needs no browser feature. `atWidth` is written as an `@container` rule, which `forLayout` passes as it is (it answers only `@media` width queries). A decl that a surface refuses in a layer (a pinned block, a block that follows the pointer, a scroll-driven style) is refused in an entry too.

`scrollbar`, `scrollbarGutter`, `scrollPadding`, `overscroll` and `edgeFade` work on a surface as on a site, validated and drawn the same way, and no rule is added for a surface. `edgeFade` follows the block's own scroll (`scroll(self inline)`), not the page's, so a surface may use it; its `@property` and keyframes rule is written once in the surface's CSS under `@supports (animation-timeline: scroll())`.

A `field` takes the `disabled` style layer on a surface as on a site (paint and `opacity` only, any other key refused at its path), and every field takes `props.disabled`; a submission leaves a disabled one out. A `button` takes the prop and the layer too: while it is disabled it reports no press and submits nothing, and a patch that turns it off enables the same element. A `text`, `row`, `column`, `box` or `grid` takes both as well, marked with the `data-off` and `aria-disabled` a site writes and refused where a site refuses it: a disabled block switches off nothing inside it, so one that holds an enabled field or button is refused at `props.disabled`. A patch that sets or clears the prop changes the attributes and the look of the same element. A text field or a textarea also takes `props.value`, the text it starts with: it is drawn, a patch that sets it changes a control nobody has typed in (a control the visitor typed in keeps its text), and a submission sends what the control holds. A `type: "submit"` button is a button that presses its form, as one with no `type`.

A `button` takes `props.pressed` on a surface as on a site ([overview](../overview.md)), and the text names it. With a click that sets or toggles a state, the button follows the state in the browser. With an `action`, the product holds the choice: a patch from `setProps` with `pressed`, or from new rows where it is bound to a field, changes `aria-pressed` on the same element.

A text field or a textarea takes `direction` (and `gap`) on a surface as on a site: `style.base.direction: "row"` puts its label beside its control, and a width layer can set it back to `"column"`.

## Refusals

| Case                                                                                                                       | Code                                |
| -------------------------------------------------------------------------------------------------------------------------- | ----------------------------------- |
| Anything the surface context refuses                                                                                       | `POLICY_VIOLATION`                  |
| A malformed `action`, or bad row key values. A repeat that may not be interactive is `POLICY_VIOLATION` (`surface.rowKey`) | `INVALID_DOCUMENT`                  |
| A ceiling, or the row-data size cap                                                                                        | `RESOURCE_LIMIT_EXCEEDED`           |
| An operation outside the list                                                                                              | `INVALID_OPERATION`                 |
| Retries                                                                                                                    | `KEY_CONFLICT`, `REVISION_CONFLICT` |

Surface refusals carry `rule: 'surface.<name>'`, and `nodeId` and `path` where a node is at fault; the sentence ends with what to do. A refused kind carries `allowed`, the kinds of the profile a surface can draw. A fault a node has in two places is told once for each, up to five; the fifth says how many more there are. A refusal holds at most 50 problems and about 32,000 characters, and its last problem says how many are not listed. The code is `POLICY_VIOLATION` unless the table says otherwise. The same checks run on a document passed to `createSurface`, and again when the surface is drawn. With a profile, the `surface.*` problems come first, in the order found.

`createSurface`, `apply` and `compileSurface` leave out the site's own checks of what a surface refuses anyway: motion programs, tools and posted names, app entries and image origins. So a refused motion or tool lists its `surface.*` problem without the follow-on problem a site would also get. A `values`, `liveSources`, `grants`, `backends` or `origins` that holds anything is refused before the tree is checked, as `surface.value` or `surface.backend`, whatever its entries hold. One of the wrong type, even empty (`backends: {}`, `origins: []`), and a `navigation` other than `"swap"`, are `INVALID_DOCUMENT` with the site's message. `validateSite(doc, registry, profile)` and `plan(…, profile)` still run the site's checks, so they can list more problems than `createSurface` for the same document.

| Rule                   | What is refused                                                                                                                                                                                                                                                                             |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `surface.action`       | An action that is not a name and a plain-text description and nothing else (`INVALID_DOCUMENT`), or an action on a kind other than a form or a button. A site document with an action is refused under this rule too                                                                        |
| `surface.backend`      | Backends, origins, live sources or grants on the document, and live data on a node                                                                                                                                                                                                          |
| `surface.block`        | A block the profile does not list                                                                                                                                                                                                                                                           |
| `surface.consent`      | A required checkbox or switch that starts ticked: with `checked: true`, or with a data binding of `checked`. Only the visitor ticks it, also where a piece or a use of one sets one of the two                                                                                              |
| `surface.buttonAction` | A button in a form with an action, or with a link, that has its own action                                                                                                                                                                                                                  |
| `surface.cursor`       | A pattern that follows the pointer, a `track` prop, and a `follow` or `spotlight` style                                                                                                                                                                                                     |
| `surface.document`     | Anything but one page `home` with the top block `homeroot`; `navigation`; `hideEmails`; `print`; `redirects`; `cache` and `dnsPrefetch` (a surface has no page of its own, so no head and no host file to write them in); components; header or footer content                              |
| `surface.embed`        | An embed                                                                                                                                                                                                                                                                                    |
| `surface.fieldKey`     | A field of a form with an action that has no key                                                                                                                                                                                                                                            |
| `surface.formRepeat`   | A form with an action that repeats its fields or submit buttons                                                                                                                                                                                                                             |
| `surface.height`       | A size written in `vh`, because a surface has no set height                                                                                                                                                                                                                                 |
| `surface.island`       | An island, unless the profile's `islands` names it and it is registered with `drawn: "host"`; one in repeated rows or in a piece                                                                                                                                                            |
| `surface.kind`         | A kind its profile does not list                                                                                                                                                                                                                                                            |
| `surface.math`         | Math in a text run                                                                                                                                                                                                                                                                          |
| `surface.motion`       | Motion on a node, and custom effects on the document                                                                                                                                                                                                                                        |
| `surface.nestedForm`   | A form inside another form                                                                                                                                                                                                                                                                  |
| `surface.overlay`      | A pinned or fixed block, one that lets a click through (`pointerEvents: "none"`), a layer, a command that opens one (or `openOn`), and a trigger that opens or closes one                                                                                                                   |
| `surface.post`         | A field with a `post` name: a surface posts nothing, so the name would do nothing                                                                                                                                                                                                           |
| `surface.dir`          | A text with a `dir`: a surface does not write a text's direction, so it would do nothing                                                                                                                                                                                                    |
| `surface.lang`         | A text, a run or a button with a `lang`: a surface does not write a text's language, so it would do nothing                                                                                                                                                                                 |
| `surface.password`     | A password field                                                                                                                                                                                                                                                                            |
| `surface.required`     | Three cases, see [Required content](#required-content)                                                                                                                                                                                                                                      |
| `surface.rowKey`       | Rows that can be used outside a top-level, ungrouped repeat over a source with a key; and bad row key values (`INVALID_DOCUMENT`), see [Rows](#rows)                                                                                                                                        |
| `surface.src`          | A `src` prop on any kind, a data binding to `src`, and any `assetId`, `poster` or link `file` (on a link, `viewAll`, a text run or a `goTo` trigger) that is not a plain asset id; an address in an `asset` or `link` setting of an island, and a `color` setting that is no colour of Culm |
| `surface.submit`       | A form with an action and no button that presses it: a button with no action, trigger or link and not of type `"button"`, outside repeated rows and show conditions; or a `type: "submit"` button in no form with an action                                                                 |
| `surface.tool`         | Tools, acts and `agents`                                                                                                                                                                                                                                                                    |
| `surface.menu`         | A menu with `which` as `groups`, `next` or `page`: they list the pages of a site and the headings of one                                                                                                                                                                                    |
| `surface.toggle`       | A menu with `toggle` and no `foldOn`: the toggle glyph is drawn only on a menu that folds, so `toggle` would do nothing                                                                                                                                                                     |
| `surface.trigger`      | A trigger other than a click, a trigger action on values or live data, a list, clipboard, scheme or progress action, a style that reacts to scrolling, and a `tag`, `bind.tag`, `chunk`, `showFirst`, `done` or `busy` setting, or a row, column, box or list's `keys` setting              |
| `surface.value`        | Site values                                                                                                                                                                                                                                                                                 |

`keys` (the arrow keys move focus between a container's buttons and links) is the base script's, and a surface runs no page script (its mount and its states script only, and the mount draws no `data-keys`), so `props.keys` on a row, column, box or list is refused under `surface.trigger` (a plug-in kind's own `keys` setting is not touched) ("A surface cannot have a setting that moves focus with the arrow keys."). A video's `autoplay` and `playing` are refused in the same way: a surface's film starts when a person starts it. A tab list's own arrow keys do work in a surface.
| `surface.current` | `current: "auto"` on any block: a surface has no pages, so no link in it is the open one |

`pulse`, `animate` (a spin, a pulse or a shimmer, so a spinner, a skeleton and a loading title work in a surface), a pattern `drift` and `transition` are CSS, so a surface allows them, and they hold still under reduced motion. A `transition` with `opening: true` is CSS too (`@starting-style`, `transition-behavior`, `::details-content`): a surface takes it on a `details` and on a block a state shows and hides, and writes the same rules a site does; on a dialog or a popover it is refused with the rest of the layer (`surface.overlay`). The same holds for a dialog's `backdrop` decl and `props.closedBy`: they reach a surface only on a dialog, which is refused with its layer (`surface.overlay`), and on any other block each is refused at `style.base.backdrop` or `props.closedBy`, as on a site. A popover layer's `anchor` is the same: the layer is refused (`surface.overlay`), so an anchor never reaches a surface, and on a block that is no popover it is refused at `style.base.anchor`, as on a site. A site colour at an `alpha` and a `mix` of two site colours are colours like `{ "style" }`: a surface takes them wherever it takes that, runs the same checks and writes the same `color-mix` CSS, so none is refused under a `surface.*` rule. `maxHeight` is CSS like `maxWidth`, so a surface takes it (a `vh` length is refused, as for `height`). A surface compiles in measure mode, yet it plays them: a site page holds a `pulse` and a `drift` still in the editor and under `culm check`, a surface does not.

## Notices

`createSurface`, the answer of a change and the entry of an accepted stream line may have `notices`: problems that refuse nothing, so a saved surface opens whatever is missing. Each is told once in the life of a surface, by the change that brings it. They are:

- an `up:` font that is used and not in `fonts` (path `fonts.<slug>`), or whose entry cannot be read (the path of the first field that is wrong, as `fonts.literata.files.0.file`). The system font is drawn, of the entry's `kind` when that can be read;
- a `cat:` or `up:` font that is used with no `fontBase` (path `fontBase`);
- an icon of a block that has no drawing here, neither in core's table nor in `icons` (`nodeId` and the path of the setting);
- a required checkbox or switch in a form that a state, a field of the row, a width, the layout or the scheme can hide (rule `surface.consent`, `nodeId`, path `props.required`): while it is hidden, ticked or not, its form cannot be sent. Hide the whole form instead. It looks at the layout the surface has now: a box that only another layout hides is told by the `setLayout` that draws that layout. A box that a layer of the person's own doing hides (`hover`, `focus`, `checked` or `invalid`) or the `print` layer gets no notice.

Those of fonts and icons are for the product, not for the model: it cannot pass a font or an icon.

## Required content

In a surface only an explicit `required: true` protects a node. A form and its fields are not required by default, so a batch can replace a form.

No batch may add, change or remove any node's `required` value, by any operation (`surface.required`). The product marks a node in the `document` it passes to `createSurface`.

A node marked `required: true` may not be in repeated rows or under a show condition, nor carry one (`surface.required`). Removing a marked node is refused with the same rule: `"pay" must stay on this surface. Keep a block with this id and kind.` Leaving it with only sample text is refused with rule `required`, and so is a change that would hide it. The sample-text case comes from the shared plan rule, which has no surface test.

A marked node inside a `details` that is closed when the page loads (`props.open` not `true` and `foldOn` not `never`) is hidden, so a change that moves it there, adds it there or closes the `details` is refused with rule `required`.

Not covered: emptying a marked form, and a block setting that turns a marked form into another kind.

Surfaces do not run the site rule in [overview.md](../overview.md#required-content-and-text-size). The two refusals above replace it.

## Actions and events

`action` is `{ name, description }`, on a button also with a `value`, a text of 1 to 200 characters that its press carries, or with `moves: "row"`, which makes it the handle of its row.

| Node                                          | Rule for `action`                                                                                                                                                                                                                                                                             | How it is drawn                                                                                      |
| --------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| A `form`                                      | Allowed. Every field in it needs a field key. It needs a submit button outside any repeat or show condition inside it. A repeat inside it that holds fields or submit buttons is refused, so field keys are unique and a press never has to name a row. A form inside another form is refused | `method="dialog"`, with no address, no field names, no hidden input and no trap input                |
| A `button` inside a form that has an `action` | Refused                                                                                                                                                                                                                                                                                       | `type="submit"` if it has no action, trigger or link and is not of type `"button"`; the form reports |
| Any other `button`                            | Allowed, unless it also has a link                                                                                                                                                                                                                                                            | With no link, `type="button"`; it reports a press. A linked button stays an `a`                      |

A `field`, a `details` and any block with a `state` may have an `action` too. A field with one needs no form. In a list with a `key` each row then has its own: a box to tick, a number to change. The start of a box that must be ticked (`required`) is never `checked`: only the person ticks it. On any other node an action is refused (`surface.action`).

The mount reports six events:

```ts
export type SurfaceEvent = {
  id?: string
  surface?: string
  v: number
  revision?: number
} & (
  | {
      kind: 'submit'
      node: string
      row?: string
      action: string
      input: Record<string, string | number | boolean>
    }
  | {
      kind: 'press'
      node: string
      row?: string
      action: string
      value?: string
    }
  | {
      kind: 'change'
      node: string
      row?: string
      action: string
      key?: string
      value: string | number | boolean | null
    }
  | {
      kind: 'state'
      node: string
      row?: string
      action: string
      state: string
      value: string
    }
  | {
      kind: 'move'
      node: string
      row: string
      action: string
      after?: string
      before?: string
    }
  | { kind: 'goTo'; href: string }
)
```

`node` is the stored node id, and `row` is the row key of the keyed row the node is in. `action` is the action's name. A `number` or `range` input gives a number, a checkbox or a switch `true` or `false`, and everything else text. An empty optional number, and a radio with no choice made, are left out. Only fields with a key that show, or that a closed `details` folds away, are read. Check every value again on your server.

A question the person cannot see is not asked: hidden by a state, by a field of its row, by the width or by the scheme, it is not sent, and `required` does not hold the form back. A required checkbox or switch is a consent and is never skipped: while it is hidden the form is not sent, ticked or not. The form then says so at its end, to a screen reader too, until it may be sent: the `missing` of the language's `labels` (the browser's own words without it) and the label of the box. A patch that changes that label leaves the older words until the next press. No event is reported. A notice tells you, the author, where one can be hidden. What a closed `details` folds away is still asked and still sent, but for a checkbox or switch that starts ticked (`checked: true`) and that the person has not ticked by hand: it is sent only while it shows, as a tick nobody saw is no answer. **A missing key means "not asked"**, never "yes".

**Only what shows when the person presses is asked and sent.** In a form cut into steps or tabs by a state, the button of step two sends nothing that was typed in step one, and does not ask for what is missing there. Use one form for each step, or give each question an `action` of its own, so that you are told every change.

A `change` has the field's value: text, a number, `true` or `false`, or `null` for an emptied number. A text, number, date or range tells it when it has rested for 300 ms, and at once when the person leaves it or presses Enter; the others tell it at once. Nothing is told while an input method composes a word, the same value is never told twice, and what waits is told before the next `press` or `submit`, and when a patch takes the field away, another surface is drawn in the same view or the view is destroyed. Its `v` and `revision` are those of the last key, not of a patch that came while it rested. A `state` has the name of the state (`open` for a details, `on` or `off`) and its new value. What a patch changes is reported by neither.

### Rows a person moves

```json fragment
{
  "id": "grip",
  "kind": "button",
  "props": { "label": "Move" },
  "action": { "name": "order", "description": "Move an item", "moves": "row" }
}
```

In a keyed repeat, of a list, a grid or a table, this button moves the row it is in: by a drag with a mouse, a finger or a pen, by the arrow keys, and by two presses, one on the row's handle and one on the handle of the row whose place it takes (Escape lets go). It is `aria-pressed` while its row is picked up, which its `current` layer dresses. A screen reader hears its name and the place, `Move 2/5`, unless the surface is mounted with `announce: false`.

A `move` has the row and the keys of the rows it is between now. Put the rows in that order and call `setData`. The row stays where the person put it until a patch changes the rows or a full state comes. When the person has moved on before your answer to an earlier move arrives, the later moves are done again on the rows of that answer, and a row in the hand stays there; an order that none of their moves leads to is taken as yours. So answer the moves in the order they come; to refuse the move, send `{ "op": "reset", "id": "grip", "row": "..." }`.

### The actions on show

`surface.actions()` gives `{ node, name, description, input? }` for each node with an action, in tree order, whatever it repeats. `input` is a JSON Schema of what its event will carry: the fields of a form under their keys, the `value` of a field or a button, the `state` and `value` of a block, `after` and `before` for a moved row. A box that must be ticked is left out, and the schema's description names it. `patch.actions` holds the list whenever it changed, and a full state always has it. `view.actions()` in the browser gives the ones a person can use at that moment, one for each row, with its `row`.

`id` is one event's own. When your transport sends an event again because the answer was lost, send the same event, and let your server do each `id` once: keep the last ones of a surface, or pass it on as `key`, `apply(ops, { key: event.id })`, when the event is one batch and nothing else is changed in between. Without it a lost answer makes one press run twice.

`surface` is the `id` of the surface the event was made on. When one mount can show one surface after another, drop an event that names another than the one you have: it may be another person's. With a transport of your own, refuse events with no `surface` too, once no page with the mount of 0.0.1-beta.10 is open any more. For another person, destroy the view and mount again, as a full state with no `reset` keeps what was typed.

`v` and `revision` say which state the person was looking at. Pass `revision` on, and a batch that answers an event made on an older document is refused: `apply(ops, { baseRevision: event.revision })`. `v` also changes when only the rows, the layout or the scheme did. `surface.revision`, `surface.v` and `surface.id` read the present ones. A mount before 0.0.1-beta.11 sends none of these, and no `id`.

## What the page draws itself

A map, a chart library or a player has code of its own, and a surface runs none. An island with `drawn: "host"` is a place for it: the product declares it, and the page that mounts the surface draws it.

```ts
import { API_VERSION } from '@culmjs/core'

registry.use({
  name: 'trip',
  version: 1,
  api: [API_VERSION],
  runs: ['build'],
  trust: 'declarative',
  islands: [
    {
      name: 'map',
      drawn: 'host',
      size: { h: 320 },
      settings: [
        { key: 'places', label: 'Place ids, with commas', type: 'text' },
        { key: 'zoom', label: 'Zoom', type: 'number', min: 1, max: 18 },
      ],
    },
  ],
})
const withMap = { ...profile, islands: ['map'] }
```

```json fragment
{
  "id": "m",
  "kind": "island",
  "props": { "island": "map", "settings": { "places": "louvre,orsay" } },
  "children": [
    {
      "id": "mf",
      "kind": "text",
      "props": { "runs": [{ "text": "The two are 15 minutes apart on foot." }] }
    }
  ]
}
```

```ts
import { mountSurface } from '@culmjs/surface/mount'

mountSurface(el, {
  onAction: send,
  islands: {
    map(box, settings, ctx) {
      // here your map library draws in `box`
      const show = (now: Record<string, unknown>) => {
        box.textContent = `Map of ${now.places}`
      }
      show(settings)
      ctx.on('settings', show)
      return () => console.log('the map is gone')
    },
  },
})
```

`profile.islands` names every island this surface may hold; any other is refused (`surface.island`), and so is a name in it that is not registered with `drawn: "host"` (`INVALID_DOCUMENT`). `island` need not be in `profile.kinds`. Such an island has no `module`, `budget` or `load`, and a page of a site cannot hold it. No text of `describeSurface` names the islands: give the model the example of yours in your own prompt.

`box` is an element of the page's own DOM, shown through a slot, so the page's style sheets and scripts reach it and nothing else of the surface. It is as high as `size.h`. New settings go to the `settings` listener, or, without one, the function runs again after its clean-up. The clean-up also runs when the island goes, before another surface is drawn in the same view, whose island is a new one, and on `destroy`. A patch sent from a clean-up is not drawn: `view.patch` returns `false`. The children show when the page has no function of that name, as in an MCP Apps host and with a mount before 0.0.1-beta.11, or when it throws.

The model may have chosen the settings. Each is of its declared type and inside its bounds, and an address in one is refused (`surface.src`): an `asset` is a plain id of a file you supply, a `link` holds what any link of a surface may, and a `color` is `#rrggbb`, `#rrggbbaa` or a colour name of the look, such as `brand`. **A `text` or a `textarea` can hold anything**, also markup or an address. Treat it as text, as the example does with `textContent`: never as HTML, CSS, code, or an address to load or go to. For a file or a place to go to, declare an `asset` or a `link`; look an id up as an own key (`Object.hasOwn`), as `__proto__` is a plain id too; a `link` with a `url` is an outside address, to be followed only when the person asks.

## Rows

A data source may declare `key`, naming a text or number field. Key values are checked only when a surface is compiled. Site builds ignore `key`.

- A row is interactive when the repeated template holds, at any depth, a `field`, `details`, `video` or `menu`, or any node with an `action`, a trigger or a state.
- An interactive repeat must be a top-level repeat (inside no other) over a registry source with a `key`, and not grouped. Anything else interactive is refused (`surface.rowKey`): nested, grouped and plain-value lists may only display.
- A key value is a non-empty text or a finite number, compared as text, at most 128 UTF-8 bytes. A missing or duplicate value is refused (`surface.rowKey`, `INVALID_DOCUMENT`, with the path `<source>.<row index>.<key>`).
- In a top-level, ungrouped repeat over a keyed source, the id of each copy ends in `~k` plus the hex of the key's UTF-8 bytes. Every other copy keeps its position. Site builds are unchanged.

The source comes from a plug-in on the registry; the [README](../../packages/surface/README.md#rows-for-a-list) registers one.

## Layout

In the `phone` layout a `row` is drawn as a column, whatever its `base` says and however wide the panel is. Give a row that must stay one `"phone": { "direction": "row" }`.

`surface.setLayout(layout)` redraws the held document and rows for `desktop`, `tablet` or `phone`, and keeps that layout for later batches and `setData`. It returns `{ ok: true, revision, patch }` with the revision unchanged, like `setData`. A layout of another word is refused with `INVALID_OPERATION`, path `layout`. A redraw past the profile's `elements` or `depth` is refused as a batch is. A refused call changes nothing. The client entry has it too.

The first entry of the document's `languages` is the surface's language: a chart writes its numbers as that language does, a menu takes its words from the entry's `labels`, and `"dir": "rtl"` lays the surface out from right to left. The other entries do nothing, and numbers in a text stay as the data has them.

A `row`, `column`, `grid` or `box` may also set `props.dir` (`"ltr"` or `"rtl"`) to override the surface's or an outer container's reading direction for that subtree while leaving siblings and omitted output unchanged; a `text`'s `props.dir` remains refused under `surface.dir`.

## Light and dark

`look.dark` is what a surface starts with: `light`, `dark`, or `auto`, which follows the visitor's system. A page with a switch of its own passes it on in one of two ways.

- `surface.setScheme('light' | 'dark' | 'auto')` redraws the surface, and returns what `setLayout` does. It stays for later batches. The document is not changed, so a surface made again from `state()` starts with its look's own.
- `view.setScheme(...)`, on the mounted view, needs no server, and throws on another word. It wins over what every later patch says. A shimmer keeps its light colours on a look that is `light`, as the dark ones are not sent.

The MCP Apps view does not follow its host's theme.

## The patch

A patch is `{ surface, from, v, revision, css?, fonts?, nodes, newer? }`.

- `surface` is an id fixed for one `createSurface` instance.
- `v` counts drawn states. It goes up on every batch, `setData`, `setLayout` or `setScheme` that changes the output, and it is separate from the document revision.
- `revision` is the document's. Send a patch that changes nothing on the screen too: without it the mount reports the revision before.
- `from: 0` marks a full state, so the first `v` is 1. A call that changes nothing returns `from` equal to `v` and no nodes.
- `nodes` is keyed by each element's `data-id`, and `''` is the root. Each entry has the tag, attributes and content in order: child ids, text, and inner elements that have no id.
- `newer` holds, whole, the entries of `nodes` that a mount of this release draws more fully: a table header's `scope`, a number field's `step`, whether a choice button is pressed. There `nodes` has what the mount of 0.0.1-beta.10 can draw, so a page that is open while the server is updated goes on. For a control that mount would report wrong or never (a checkbox, switch, radio, select or range field; a field, a `details` or a block with a state that has an `action`; a button whose `action` has a `value` or `moves`), `nodes` has an entry with the tag `needs-newer-mount`: that mount refuses the patch and changes nothing. Read an entry as `patch.newer?.[id] ?? patch.nodes[id]`.
- `css` holds the CSS, and `fonts` the font faces, apart from the rest of the CSS. In a partial patch `nodes`, `newer`, `css` and `fonts` hold only what changed. A full state holds everything.
- In a partial patch `css` is most often a list of edits, `[at, remove, text]`: at the character `at` of the CSS that was shown before, `remove` characters go and `text` comes in. They are in order and do not overlap. It is the whole text where that is shorter, and always in a full state. The mount of 0.0.1-beta.10 refuses a list, as it does a `needs-newer-mount`, and takes the full state. A class is named by what it says, not by its place, so a card put first sends no other card again. A product that joins patches itself applies them so:

```ts
import type { Patch } from '@culmjs/surface'

export const cssAfter = (shown: string, css: Patch['css'] = shown) =>
  typeof css === 'string'
    ? css
    : css.reduceRight(
        (text, [at, remove, put]) =>
          text.slice(0, at) + put + text.slice(at + remove),
        shown,
      )
```

| The mount receives                                       | It does                          |
| -------------------------------------------------------- | -------------------------------- |
| A full state from a new `surface` id                     | Applies it                       |
| A full state from the shown id, `v` not older than shown | Applies it                       |
| An older full state from the shown id                    | Ignores it, returns `true`       |
| A partial patch whose `from` is the shown `v`, same id   | Applies it                       |
| A partial patch already shown, same id                   | Ignores it, returns `true`       |
| Any other partial patch                                  | Returns `false`: send a snapshot |

A full state is reconciled with the elements already there, so typed text survives it.

## The mount

`mountSurface(el, { onAction, announce, fill, appear })` draws into a shadow root on `el`.

- It sets `contain: layout paint` on `el`, inline with `!important`, and `destroy` restores what was there. `el` is a block unless a rule of the page says otherwise: `hidden`, `display: none` and any other `display` work on it. The surface's own root is contained too, so it stays in its box whatever the page makes of `el`.
- `fill: true` makes the surface at least as high as `el`, whose `height` or `min-height` the page sets, and its top block as high as the surface. `vh` inside a surface stays refused.
- `appear: 'fade'` or `'rise'` brings in what a later patch adds, over 400 ms: `rise` also from 16 px lower. It is for the outermost new elements, a section or a new row, and what is in them comes along. The first drawing does not move, nor an element that is drawn again or only changes its place, and nothing moves for a visitor who asks for less motion. It uses `element.animate`, so it adds no CSS and needs nothing of the page's policy. `appear: elements => ...` hands those elements to the page once they are drawn, whatever the visitor asks for: ask `matchMedia('(prefers-reduced-motion: reduce)')` in it. Any other value throws. Without `appear` nothing moves.
- `css` goes to the shadow root through `adoptedStyleSheets`. Edits outside the text, or out of order, throw before anything changes.
- `fonts` goes to a sheet on the product document, which `destroy` removes. Its face rules are built only from core's font catalogue and the product's `fonts`, with addresses under `fontBase`. A batch chooses which faces are used, never their text or address. Before adopting `patch.fonts` onto the outer document, `mountSurface` verifies every parsed rule is a `@font-face` rule whose `src` URLs are `http(s)` or root-relative; any other rule or URL throws before outer adoption and changes nothing.
- It never parses markup. Tags, attribute names and address schemes come from fixed lists. A patch outside them throws before anything changes. After a patch re-wires tablists, each tablist with visible enabled tabs keeps a `tabindex="0"` tab stop.
- An element is kept while its tag, `type`, field key and parent stay the same. The rest lose typed text and focus, and the browser may fire `blur`.
- The focused element is not moved within its parent, but it can still move across inline wrappers.
- A patch does not lose the focus. When it removes, hides or disables the focused element, the focus goes to the same element drawn again in the same form, or else to the nearest block around it, and back when the element can be used again. The focus is never taken from the page outside the surface.
- What a person typed or chose stays through a patch. When the field with the focus is drawn again (moved, say) in the same form, with the same id, type and starting value, what was typed goes with it. A field with another id starts afresh, as it may be another record's. Once they send the form, a patch that changes a field's `value` or `checked` changes the field. To empty a text, number or date field that has no `value`, set `value` to `""`, and the next time to `null`: each is a change. A `message` field that starts empty has no such pair: once the form is sent, take it out and add it again under another id, with the same `key`.
- Text that a patch changes is read out by a screen reader, half a second after the patches stop, up to 500 characters. A text that grew is read on from where it was. The first drawing is not read. `announce: false` turns it off, for a product that says so itself.
- A surface draws no `<main>`: the page around it has one.
- Every submit is cancelled. A form with an action reports `submit`.
- A link click is cancelled and reports `goTo` once with the absolute address. Every middle-button click (`auxclick`) on a link is cancelled, and only button 1 reports `goTo`. An address that `URL` refuses is cancelled and not reported. A click on an `a` with no `href` is not cancelled. Links and `goTo` triggers resolve against `document.baseURI`.
- A second `mountSurface` on the same element takes it over.
- `view.patch` returns `true` for a patch it applied or ignored, and `false` for a missed patch. It throws on a refused or malformed patch (the message starts "The patch ") and after `destroy`. The README of `@culmjs/surface` has [what to do then](https://github.com/Culmjs/core/blob/main/packages/surface/README.md#when-a-patch-is-missed-or-refused).

## Security

A generating model chooses what a surface holds, and the surface runs inside the product's page. Each row has a passing test.

| Threat                                                            | Control                                                                                                                                                                                                                                                     | Test                                                                                                                                                                                                                                                                                    |
| ----------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Generated UI injects markup or script                             | Operations are validated. The mount never parses markup and accepts only listed tags, attribute names and address schemes                                                                                                                                   | `packages/surface/__browser__/surface.spec.ts`: `security: injected markup and script are refused`. `packages/surface/__browser__/mount.spec.ts`: `a refused patch throws and changes nothing`                                                                                          |
| Generated UI navigates the product page                           | Links, submits and `goTo` never navigate. They are reported                                                                                                                                                                                                 | `packages/surface/__browser__/surface.spec.ts`: `CUJ 9: a link reaches onAction and the page stays; a form with no action goes nowhere`. `packages/surface/__browser__/mount.spec.ts`: `a goTo trigger reaches onAction and the page stays`                                             |
| Generated UI imitates a sign-in form                              | Password fields are refused. A profile can leave out fields                                                                                                                                                                                                 | `packages/core/__tests__/validate/surface.spec.ts` (`surface.password`)                                                                                                                                                                                                                 |
| A surface reads or writes the page's storage or styles            | No script that touches storage runs. Shadow root                                                                                                                                                                                                            | `packages/surface/__browser__/surface.spec.ts`: `CUJ 9 and security: the page storage and styles are untouched`                                                                                                                                                                         |
| Generated UI sends data out, or calls the product's own addresses | `src` is refused. Every document file address goes through `links.file`                                                                                                                                                                                     | `packages/core/__tests__/compile/surface.spec.ts`: `the only file addresses are the ones links.file gave`. `packages/surface/__browser__/surface.spec.ts`: `CUJ 9 and security: hostile values load only what links.file returned, and nothing escapes the host`                        |
| Generated UI draws over the product page                          | Pinned, fixed, popover and dialog content is refused. The host is contained                                                                                                                                                                                 | `packages/surface/__browser__/surface.spec.ts`: `CUJ 9 and security: hostile values load only what links.file returned, and nothing escapes the host`. `packages/core/__tests__/validate/surface.spec.ts`: `a surface refuses what a generated panel must not hold` (`surface.overlay`) |
| Generated UI runs the product's own drawing code as it likes      | Only an island named in `profile.islands` is placed, with settings of its declared types. A file is a plain id, and a link follows the rule of every link. A text setting is only text, which the product's function must not take for markup or an address | `packages/surface/__tests__/create.spec.ts`: `a surface holds an island the page draws, only one its profile lists, and nothing else of an island`, `no address reaches the page through the settings of an island it draws, whichever way they come`                                   |
| Generated UI shows other words over a button of the host          | A block that lets a click through (`pointerEvents: "none"`) is refused, so what lies over a button takes the click                                                                                                                                          | `packages/core/__tests__/validate/surface.spec.ts`: `a surface refuses what a generated panel must not hold` (`surface.overlay`)                                                                                                                                                        |
| Generated UI agrees to something for the person                   | A field with `required` cannot be `checked` by the document, and no schema of an action offers it                                                                                                                                                           | `packages/surface/__tests__/create.spec.ts`: `a box that must be ticked is ticked by the person alone`                                                                                                                                                                                  |

## Not prevented

"Open link in new tab" from the browser menu, and dragging a link out. The mount handles only `click` and `auxclick`.

A form that asks for something sensitive in an ordinary text field.

Anything the product does with a value it did not check on its server.

A patch must come from the product's own code, over its own transport. A model never writes one: it writes operations, and the compiler writes the CSS, the fonts and the settings of a patch. The mount still refuses a tag, an attribute, an address or a font rule the compiler does not write, and a style rule for the element of the surface (`:host`, or any `@scope`), so that a wrong patch stays in its box. No other rule of a patch lets the surface out of an element that has a box. One that your page makes `inline` or `contents` has none, and there such a rule can still move the surface or lay it over the page: leave the element `block` or `flex`. The mount does not judge the rest: such a patch can load a picture or a font from any `https` address the page's policy allows, name a font as one of the page's own, and give an island the page draws any settings.

## Not tested

- Safari and Firefox. The browser tests drive Chromium only.
- A real middle click. The test dispatches a synthetic `auxclick`.
- IME composition while a patch lands.
