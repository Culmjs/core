# The MCP server

`culm mcp` gives an agent six local tools to build a site and export images: `describe`, `write`, `find`, `measure`, `build`, and `render`. On a folder it also offers `add_package`, which can ask for a package and cannot approve one (see "What `protect` refuses" below and [packages.md](app/packages.md)). Start with [ordered JSON edits](#ordered-json-edits). Use `culm mcp --full` for low-level operations or importing existing source.

The server has no accounts and no identity. It does not sign anyone in and does not know who is calling. The one secret it uses is a random token on the local port, which keeps other programs on the same machine out (see "The local port").

For the folder the server works on, see [folder-sites.md](folder-sites.md). For the kinds and their values, and how a file spells what `write` takes in short, see [nodes.md](nodes.md). For the operations a tool takes, see "Changing a site" in [overview.md](overview.md).

## Starting it

```sh
culm mcp                    # standard input and output
culm mcp --port 3333        # also a local port, with a token
culm mcp --chrome /path/to/chrome
culm mcp --full             # general editing API, including read, apply, diff and restore
culm mcp --sections         # five tools; each write replies with a short receipt
```

`culm mcp` is the only command that loads the MCP SDK. It speaks the protocol on standard input and output, and writes nothing else to standard output. Run it from the project folder. A host that starts it as a child process, such as an editor or an agent runner, needs no port.

`--port n` also opens the SDK's HTTP transport on `127.0.0.1:n`. The server runs until standard input ends or it gets SIGINT, SIGTERM or SIGHUP, so a host that closes the pipe stops it, port included. A `measure` or `render` under way is then cancelled and a write is finished; a second signal ends the server at once. `--chrome` and `CULM_CHROME` name the Chrome that `measure` opens.

`culm mcp` refuses to start (exit 1, problems on standard error) when `culm.json`, any file in `blocks/` (including a nested one) or any file in `data/` (a field declaration or a row) has a problem, because no registry can be built. Any other problem in the files does not stop it: every tool answers with the located problems as a refusal until the files load again.

A host process builds the same server over its own storage:

```ts
import { createMcpServer, protect, toolsOnGuard } from '@culmjs/tools'

const server = createMcpServer({
  store, // a SiteStore: memoryStore, fileStore, or your own
  registry,
  site: 'main', // the store's name for the site
  data, // rows for data sources
  jsonOps: true, // same six tools as the CLI; omit for the full SDK interface
  // sections: true, // the five-tool receipt profile (culm mcp --sections)
  // the two guards `culm mcp` uses; your own `Allow` can be added to the chain
  allow: (op, doc, head) =>
    protect(op, doc, head) ?? toolsOnGuard(op, doc, head),
  // browser, executable, out, locate, pageFile, build, folder: all optional
})
```

`createMcpServer` returns an unconnected SDK `Server`. Connect it to a transport yourself. `build` is `UNSUPPORTED_CAPABILITY` unless you pass a `build` function. A product that keeps its site as a folder gets the package guards and the agent-read redaction from `folderMcpOptions`, which is remote by default: see [hosting the MCP server](hosting-mcp.md). A host with its own store and packages is outside that recipe.

### VS Code and Copilot

Open the site folder in VS Code, then put this in `.vscode/mcp.json` in that folder:

```json fragment
{
  "servers": {
    "culm": {
      "type": "stdio",
      "command": "${workspaceFolder}/node_modules/.bin/culm",
      "args": ["mcp"],
      "cwd": "${workspaceFolder}"
    }
  }
}
```

On Windows, `node_modules/.bin/culm` is a shell script that Windows cannot start. Start Culm's own script with Node there instead:

```json fragment
{
  "servers": {
    "culm": {
      "type": "stdio",
      "command": "node",
      "args": [
        "${workspaceFolder}/node_modules/@culmjs/tools/bin/culm.js",
        "mcp"
      ],
      "cwd": "${workspaceFolder}"
    }
  }
}
```

Install the site first (`npm install`, or the same with your package manager), so that the command exists. VS Code then shows a Start button above the server in `mcp.json`; start it, and the Culm tools appear in Copilot Chat when it is in Agent mode. The `cwd` matters: the server edits the site it is started in, so it has to be the site folder, not wherever VS Code happens to be.

Ask Copilot for a small change first, such as changing the home page heading, and watch it read the document before it writes. If the tools do not show up, check the MCP output panel: the usual cause is that dependencies are not installed yet, so the command path does not exist.

## Every reply

For an agent host, register one **stdio** server: executable `<site>/node_modules/.bin/culm`, arguments `["mcp"]`, working directory `<site>` (the folder containing `culm.json`). Use the revision from `describe` for the first write and the **returned** revision for subsequent edits. The `baseRevision` values `0` and `1` in the examples below stand for those two: a site kept as a folder does not start at revision 0, and a write sent with a revision the site is not at is refused with `REVISION_CONFLICT`.

Keep each request on standard input within the SDK's 10 MiB buffer, including the final newline. If the buffer fills beyond that limit, `culm mcp` writes the reason to standard error, closes any local HTTP listener and exits with status 1. Restart the server and send smaller requests.

### Write in a familiar format

In `--full` mode `write` can also import existing page source. For example, this replaces the content of the home page with a custom responsive section:

```json write
{
  "baseRevision": 0,
  "page": "home",
  "html": "<section id='intro' class='hero'><h1 id='heading'>Kiln Index</h1><p>Independent ceramics. <a href='mailto:studio@example.org'>Contact the studio</a>.</p></section>",
  "css": ".hero {padding: 4rem 6%; background: #f2eee4} .hero h1 {font-family: Georgia, serif; font-size: clamp(40px, 8vw, 90px)} @media (max-width: 600px) {.hero {padding: 2rem 6%}}"
}
```

- **HTML/CSS:** supply `html` with inline `style`, embedded `<style>`, or a `css` stylesheet for that write. Sections, articles, asides, divs, nav, headings, paragraphs, inline marks and links, lists, images, buttons and dividers lower to editable nodes. A block-level link with a fill, border or padding of its own becomes a `Button` with that link; any other link stays text and keeps its CSS colour. `transform` reads one `rotate(<n>deg)`, `translate(<x>, <y>)`, `translateX` or `translateY` as `rotate` and `move`, in the base layer and in hover, phone and tablet. A full `<html><head><title>…</title></head><body>…</body></html>` writes the page and shared header/footer; omitted header/footer are cleared. CSS supports tag, class, id, compound and descendant selectors, flex/grid layouts and max-width media rules (phone 600px; tablet 1024px). This is a static import: unsupported elements and selectors are reported; approximated declarations carry warnings. Use `find` for stored node ids.
- **Literal JSX:** supply `jsx`, for example `"<Column><Text level=\"h1\">Studio</Text></Column>"`. Components, text marks, plain attributes and literal style objects are supported. No JS runtime is needed.
- **JSON:** supply `json` as a node, sibling array, or JSON/JSONC string. For example: `{"kind":"text","id":"heading","level":"h1","text":"Kiln Index","style":{"fontSize":64},"phone":{"fontSize":36}}`. Containers have `children`; native `props` and layered `style: {base, tablet, md, sm, phone}` are also accepted. `Page`, `Header`, `Footer` and `Site` can be expressed as JSON nodes.

Choose one source per write or per `insert` item. `page` + `append:true` adds a fragment; `target` replaces one existing node, using any source format. A top-level `theme` accepts partial look fields, including CSS font stacks, hex or named colors, and `corners: "square"` or `"8px"`. `theme` alone changes no page content.

`insert` appends ordered `{html, css?}`, `{jsx}`, `{json}` or registered `{use, id, look?, set?}` items. `patch` merges fields on named nodes without replacing siblings or resending the page. Inserts and patches in the same write commit together. For example, to edit the previous heading at revision 1:

```json write
{
  "baseRevision": 1,
  "patch": [
    {
      "id": "heading",
      "text": "Kiln Index / 02",
      "phone": { "fontSize": "32px" }
    }
  ]
}
```

A refused write can return a session-local `draft`. At the same revision, use JSON Patch replacements on the original arguments, for example `{"baseRevision":1,"draft":"<returned id>","edits":[{"op":"replace","path":"/patch/0/id","value":"heading"}]}`. `/insert/1/html` replaces just the second item's markup; `/json/children/0/text` replaces one field of a JSON object. No literal search or partial commit is involved. The server keeps its eight most recent drafts within the write size limit.

### Ordered JSON edits

Start `culm mcp` (the default profile; `--full` is the general server), or pass `jsonOps: true` to `createMcpServer`. `describe`, `find`, `write`, `measure`, `build` and `render` are the entire tool list. The authoring guide for this profile is not in the server `instructions`: `describe` returns it once, as `guide`, after the pages and the section `outline` (see Server instructions). In this profile `write` takes 1–32 ordered `ops`; it validates and commits them together. A single op works the same way. Earlier inserts can be updated or moved later in the same request. Retry the identical write with its original revision to replay it without adding duplicates. This form of `write` is also available on the general server. When the registry holds plug-in blocks written as data (no `onInsert`, no setting `fn`), `describe {}` also lists them (`blocks`: `Blocks (insert {use}):`, then one line per block with its look ids and setting keys) and `write` inserts one with `{op:"insert", use, look?, id?, set?}`; `update`'s `set` changes a block's settings. A block that could run plug-in code is refused here, before any of it runs; the `--full` server inserts it, with this form or `insert:[{use}]`. A `set` on a node of a block with a setting `fn` is refused too, whichever setting it names, since setting one reads the others (an `onInsert`-only block's settings still apply): this profile runs no block callback (`onInsert`, a setting `fn`). With no such blocks, neither the list nor the insert form appears and the reply is unchanged.

```json write
{
  "baseRevision": 0,
  "page": "home",
  "ops": [
    {
      "op": "insert",
      "node": {
        "id": "studio",
        "kind": "column",
        "children": [
          {
            "id": "title",
            "kind": "text",
            "level": "h1",
            "text": "Open studio",
            "style": { "size": "clamp(64px, 14vw, 192px)" },
            "phone": { "size": 64 }
          }
        ]
      }
    },
    {
      "op": "insert",
      "node": {
        "id": "visit",
        "kind": "row",
        "phone": { "direction": "column", "align": "start" },
        "children": [
          { "kind": "text", "text": "Come by on Saturdays." },
          {
            "kind": "button",
            "label": "Plan a visit",
            "link": "mailto:desk@example.org"
          }
        ]
      }
    }
  ]
}
```

`insert.node` appends one ordinary subtree; `page: "header" | "footer"` edits site chrome; `addPage`, `removePage` and `setPage` manage pages; `addPage` and `setPage` take `navLabel` (1 to 60 characters, the words of the page's menu entries in place of `title`), `group` (1 to 60 characters, its heading in a menu of `groups`), `search` (`false` keeps it out of the site's search), `cache` (`true`, `false` or seconds, [app/policy.md](app/policy.md#how-long-a-browser-keeps-a-page)) and `dnsPrefetch` (`true` or `false`, [app/policy.md](app/policy.md#looking-up-linked-hosts-early)); `description`, `image`, `jsonLd`, `each`, `lang`, `translationOf`, `titleOnly` and `notFound` are what the page says of itself ([folder-sites.md](folder-sites.md#pagesnamejson)); `setPage` with `null` removes any of them. `update` merges `text`, `props`, `set`, `slot`, `placement`, `hide`, `state`, `on`, `motion`, `tool` or style layers on an `id`, and writes `atWidth` and `has` whole (`tool` is described under [Declared tools](#declared-tools); `null` clears a style key or `atWidth`/`has`/`tool`/`motion`/`placement`/`hide`/`state`/`on`); `replace {id, node}` puts another kind of block in the place of one: the id, the slot and the name stay, and so do its children unless `node` gives `children` (`[]` drops them); `node` is what `insert` takes, or a use of a piece, `{use, set?, overrides?}`. The settings of the old block that `node` does not give are gone, and one `warning` names the block and each of them, as it does when a page write gives a kept id another kind (`"cta" was replaced (button to text), and the new block does not give these settings of the old one, so they are gone: on, motion, link, style.hover. Write them again if they should stay.`); `atWidth` and `has` are not dropped this way: the write is refused, as a page write that leaves them out is, until `node` gives the list again or an empty one; `site {languages: [{code, overrides}]}` sets all that a language of the site changes in the header or the footer ([folder-sites.md](folder-sites.md#sitejson)), and nothing else: adding, removing, reordering or renaming a language, its labels, its direction and any other field are refused here, for a person or for `setSite` of `--full`; the list as `describe` gives it is taken too; `describe` says in one line per language which blocks it changes and in what, `describe {languages: true}` (or a code) gives the list whole, `find` shows the changes of a header or footer block as `languages`, and the removal of a block a language changes is refused with what to send first; blocks inside that `children` write again with less are named in a second sentence, and a field that a page write leaves without its `required`, `input` or `name` is named too, and a box a visitor had to tick that no longer must be ticked is told in words; a number, a switch or a choice of the old kind, such as `cols`, is not named unless the block was a field, nor is what the write takes away with an empty value. `move` takes `id`, destination `index` and optional `parent` (page root by default); `remove` takes an `id`; `theme.value` changes the look; `site {name}` sets the site name (in the compact `write` and in `--sections`). `limits {css}` sets `culm.json` `limits.css` (on a folder server; see [The `limits` op](#the-limits-op)). The receipt names the revision and section ids, and, when the batch ran an `addPage`, `pages: [{ id, slug, root }]` for the pages it created, `root` being the id of the page's root block (absent otherwise), so the next write can name them. `find {}` returns the section outline. For a targeted read, use e.g. `{"id":"title","full":true}`. Measurement is explicit: call `measure`, or ask for it on the last write of a batch (see [Measure and read on a write](#measure-and-read-on-a-write)). A `crowded-phone-row` finding reports the constrained heading/button, its parent, its measured width and line count, and a fix suggesting `setProps` or `setStyle`. Horizontal schedule rows can stay horizontal.

#### Refusals that name their fix, and values the write converts

One write edits one page: `page`, or `home` when the write names none. `addPage` does not choose it, so an `insert` after an `addPage` in a write with no `page` goes to the home page, and a `warning` says so. A `header.*` or `footer.*` id needs its own write with `page: "header"` or `"footer"`, and the refusal says so. A write to a page id that does not exist (an implicit `home`) while another page holds its slug is refused with `No page "home"; pages: p1 /, p2 /about`, the stable `INVALID_DOCUMENT` code; give `addPage` a `page` id, or use the ids in the receipt's `pages`. An id another page holds is refused with `ids are site-wide` and a free page-prefixed id (for example `abouthero`). `render` refusals say to pass `out:"<name>.png"` or `format:"svg"`, that SVG needs a shape node and a section or page goes out as `format:"png"` with `out`, and a dotted id lists the ids near it. An `out` that leaves the project folder is refused with `out path must stay inside the project folder; use a relative path such as out:"shots/home.png".` (`POLICY_VIOLATION`; the `--full` profile's text changes too, its code and the rules below do not; `--sections` has no `render`). In the compact profile an absolute `out` in a temp folder is not refused: see the table. An unknown field on an `insert` or a `move` adds the way to place a node (`Insert appends to the page; place it with {op:"move",id,parent,index} after it.`), and an `insert` whose `node` arrived as `null` says so and shows the shape.

Only the compact write (`culm mcp`, the default profile) converts these values; it says so in `warningCount` and `warning`. The `--full` and `--sections` profiles refuse them as before:

| Input                                                                                                                             | Becomes                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| --------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `theme.value.colors`                                                                                                              | `brand`, `ink`, `bg` and `accent` go to the look and to the site palette; any other key is a site colour. If `theme.brand` is also given, `colors.brand` stays a site colour. A colour is `"#rrggbb"`, or `{ value, darkValue? }` for one that changes in the dark scheme (`darkValue: null` clears a dark value the colour has): that form is always a site colour, `brand`, `ink`, `bg` and `accent` included, and the look keeps its own token, with no reply warning about the look                                                                                                                                                                                                                                                                                                                             |
| `theme.value.fonts` `{heading, body, label}`                                                                                      | `headingFont`, `bodyFont` and `labelFont` (the site fonts and text presets follow; the label takes the body's weights). A font the look no longer names, that no node or text preset uses, leaves the site's font list when it is an `up:` entry (its files stay in `fonts/`, for a restore). An op in the same batch that names the font just replaced is refused, because the entry is gone; name it in `setFonts` again, or write the node in a later batch. A text preset follows the role its id names: `h1` to `h6`, `title` and `heading` the heading font, `eyebrow` and `meta` the label font, every other preset the body font. Name a Google family as `"google:Lato"`; on a folder site a bare family name is fetched from Google too, also one of the built-in catalogue, so `"Lato"` is `google:Lato` |
| `theme.value.corners` as `"soft"` or `"rounded"`                                                                                  | 8 and 12 px. A number, `"square"` and `"8px"` need no conversion; any other word is refused with these forms listed                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| a CSS `transform-origin` in `style` (`"top left"`, `"50% 50%"`, `"left"`, `transformOrigin`)                                      | the `origin` key of the nine points; a value that is not one of them is still refused, with the nine listed                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| a node's `origin: {block, version, look}` copied from `find`                                                                      | dropped (the node is written without a block tag; only inserting a block writes one)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `addPage` or `setPage` with `id`, `path` or `name`; `removePage` with `id`; `move` or `insert` with `parentId`                    | `page`, `slug` and `title`; `page`; `parent`. Only when the schema's field is absent; if both are given the unknown field is refused. One warning per spelling                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| an op with no `op`: `{node}` or `{id, style\|props\|text\|…}`; or `op` as `add`, `set`, `delete` (any case)                       | `insert`, `update`, `update`; `insert`, `update`, `remove`. The warning is shown. An op that has only `{id, text}` or `{id, style}` is read as an update, so a node the agent meant to insert is instead an edit that can overwrite the text or style of the node with that id. Anything else is refused with the op names                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `{op:"site", value:{name}}`                                                                                                       | `{op:"site", name}`, the site name (`setSite`), with the warning `op "site" takes name beside op; read value.name.`. `{op:"site", name}` itself is an op of the compact `write`, listed in its schema and description, and draws no warning; no other op of this profile sets the name; the header text is the node `header.name`. It also takes `languages`, for `overrides` alone. Any other key (`backends`, `origins`, `values`, `navigation`, `centreMaxWidth`) is refused with `Unknown field "…". Expected op, name, languages.` (this includes a `value` that is not an object, and a name given both beside and inside `value`) and nothing is written. An empty name is refused (`name must not be empty.`), as is one over 200 characters. `setSite` itself is not an op here                            |
| `insert` with `parent` and/or `index`, or an `id` beside `node`                                                                   | the insert, then a `move` of the node to that parent and index (the node needs an `id`); the op-level `id` becomes `node.id` when the node has none                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `insert.node` as a list of two or more sections                                                                                   | one insert for each, in order                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `style.font` of `"heading"` or `"body"` (any case)                                                                                | left out, with one warning per role for the write: a node cannot name a font role; name a family, or set `headingFont` and `bodyFont` in `theme`. Not fetched from Google Fonts                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `render` with an `out` that is an absolute path in `/tmp`, `/var/tmp` or the system temp folder                                   | rendered and checked; nothing is written, **including for a `node`**: no font is fetched into `fonts/` and no image is generated (the render uses what the project already holds, so a Google font it does not hold falls back), and `note` says so (it echoes at most 120 characters of the path) and names up to three Google fonts the project does not hold (`Fonts not held: Pacifico (rendered with the fallback; a write fetches them).`). The same holds for an svg render of a shape `node` with no `out`; an svg render of a layout `node` is refused before anything is fetched. Any other path outside the project is refused                                                                                                                                                                           |
| `render` of a page, section or `node` with no `out` (png, webp), or `format:"svg"` of a page or a non-shape section with no `out` | the same: rendered as a checked png with nothing written, `note` names `out:"shots/home.png"` to keep the image                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |

An empty colour name in `theme.value.colors` is refused (`INVALID_OPERATION`). A look refused for contrast (`In light, the brand colour is too faint on the background: #cf4e2f on #f5f2e9 is 3.92 to 1, and it needs 4.5.`) gets one more sentence in the compact write, with a colour that passes; the other profiles keep the core text. Conversion warnings are listed once each (an op word is compared in lower case; a font-role note is one per role for the write). CSS names read as style keys (`background` as `bg`, `border-radius` as `radius`) are one warning for the write, with a count for each (`CSS names were read as style keys: background as bg (12), border-radius as radius (9). Write the style keys to skip this warning.`), at the first one's place and cut at 220 characters. A JSX element of a kind with no `name` or `required` setting that is given `name="..."` or `required={true|false}` has them read as `nodeName` and `keep`, with a warning each; a `<Field>` or `<Form>` keeps its own. Conversions that expand an op count after expansion against the 32-op cap: a list of nodes is one insert each, and an `insert` with `parent` or `index` is an insert and a move; a write over the cap is refused with `A write takes at most 32 ops, and ops[i] reads as N`. An op-level `id` beside a list of nodes is refused (the same id would go to every node). A write reply shows `warningCount` and the warnings, each whole, up to about 2,000 characters, then how many more there are. A setting or a style the block does not take, and a value Culm cannot read, are never left out of a write: it is refused, and the refusal names every one. Pasted `html` is the exception, since it was written for a browser: what Culm cannot hold is left out with a warning. The `pages` field of the receipt is added by every ordered write that runs an `addPage`, on the `--full` profile too.

#### Text presets

`{op:"theme", value:{text:[{id:"lead", name:"Lead", decl:{size:22, lineHeight:1.4}}]}}` writes the site's text styles (`styles.text`), merged by `id`; the `theme` of a JSX write takes the same `text`.

- A preset not named stays. In one that is, the `decl` keys given replace, and `null` clears a key. A new preset needs `name` and `decl`.
- `decl` takes `font`, `size`, `fluidSize`, `weight`, `lineHeight`, `letterSpacing`, `upper` and `color`. `font` is a font the site has (`up:inter`, `sys:serif`); `headingFont` and `bodyFont` bring a Google family in.
- `decl: null` removes the preset. While a block uses it that is refused: `Text style "lead" is used by 3 blocks (intro, p2, p3). Change them first.` A batch can change the blocks first.
- A text uses a preset with `props: {textStyle: "lead"}`.

#### The `limits` op

`{op:"limits", css: 60000}` moves the CSS ceiling of a folder site by writing `limits.css` into `culm.json`. It is not a document edit: it changes the project file, so the site's pages stay as they were, and `culm.json`'s comments and other keys are kept. `write` lists it in every profile when the server can write `culm.json` (a folder server run by `culm mcp`; a hosted server answers `UNSUPPORTED_CAPABILITY` and does not list it). `apply` has no such op.

A write that leaves a page over a ceiling (`css`, 40,000 bytes unless `culm.json` says otherwise, `elements`, `depth`, `appScripts`) is kept, and its reply says so in `warning` (`warnings` in the JSX write of `--full`), with or without a browser: `culm build` refuses that page. The pages written come first; past three pages the rest are only named. The `limits` op says it too when it lowers the ceiling below what a page has.

- It is the only op of its write. With any other op in the batch the write is refused with `INVALID_OPERATION` (`limits is written alone: it changes culm.json, not the site.`) and nothing is written.
- `css` is a whole number of 1 or more. It has no upper end, so a very large one switches the ceiling off in effect. `css: false`, and any other key (`depth`, `appScripts`), are refused with `POLICY_VIOLATION`, rule `limits`: removing the CSS ceiling, and the depth and app-script ceilings, are a person's change to `culm.json`.
- `baseRevision` must be the head, as for any write.
- The reply is `{ revision, limits: { css } }`. `culm.json` is covered by the history, so each op is recorded as the next revision and the reply names it; the next write sends that number, and an op sent from an earlier reply is `REVISION_CONFLICT`.
- The store edits `culm.json` under its lock, from the file as it is then, so other keys a person saved stay. A hand save the agent did not read refuses the op with `REVISION_CONFLICT`, and a save of `culm.json` during the op refuses it with `SOURCE_CONFLICT`; nothing is written, and the save is kept. The file is checked again just before its rename, so only a save in the instant between that check and the rename is lost. A save after the rename is not refused: the op answers ok, the file keeps the save (the next read names it as a hand edit), and this server goes on using the ceiling it set until it is started again.
- `measure` (and `render`) judge the head by the limits of its own `culm.json`, so a second client of the same folder sees the new ceiling on its next measure too, and `measure {since}` judges each revision by its own: a page the new ceiling puts over it is `new`, and one a later op raises it back is in `fixed`. `build` and `describe` (`ceilings.page.css`) on this server read the new ceiling at once, as does a hand edit of `limits.css`. A larger ceiling makes blocking CSS larger on every page that uses it (see [folder-sites.md](folder-sites.md)).

#### The `favicon` op

`{op:"favicon", file:"assets/favicon.svg"}` writes `favicon` into `culm.json`; `file: null` takes it away. It works as `limits` does: alone in its write, from the head, recorded as the next revision, with the comments of `culm.json` kept. The reply is `{ revision, favicon }`. The file ends in `.ico`, `.svg` or `.png` and is in the folder: `assets/favicon.svg is not in the folder. Write it first with the file op.` A `restore` does not put `culm.json` back, so it leaves the favicon as it is.

#### The `file` op

`{op:"file", path:"assets/favicon.svg", text:"<svg viewBox=\"0 0 24 24\">…</svg>"}` writes one file of a folder site. It is the only op of its write.

- `path` is `data/<name>.json`, or `assets/<name>.svg` in at most three folders below `assets/`. Names have letters, digits, `-` and `_`. `assets/icons/` and `assets/gen/` belong to `culm add icon` and to generated pictures. A name the folder has in other letters (`data/Menu.json` for `data/menu.json`) is refused with the name on disk, since a Mac and Windows take the two for one file; so are `__proto__` and the names Windows keeps for itself, such as `con`.
- `text` has at most 65,536 characters. `null` deletes the file.
- `replaces` is the SHA-256 of the file that is there, and is needed when there is one: `assets/hero.svg exists. Send its sha256 as replaces to write over it: <sha>.` If the file has changed since, the refusal gives its SHA-256 now.
- A data file is read with the whole site first, as at the start of a session, and a problem refuses the write. The rows are held to the rules of the pages made from them too: an address twice, one a page has, or over 1,000 rows refuses the write. When rows go and pages with them, `warning` names the pages. The next write can use its rows. When a list draws boxes a visitor must tick from its rows and one goes, `warning` names it, also when an old file is put back.
- An SVG is written again from what may only draw: shapes, words, gradients, patterns, masks and filters. Comments go. A script, a handler (`onclick`), `<style>`, `style="…"`, `<image>`, `<foreignObject>`, an animation, a document type or an address outside the file refuses it: `assets/hero.svg holds <script>. An SVG written here may only draw.` So does what a browser cannot show, or not in a moment: a character XML does not have, elements over 200 deep, a part that draws itself, references over 1,000 deep, and references and filters that draw as much as 10,000 elements ([how they are counted](app/limits.md#a-drawing-an-agent-writes)).
- Nothing is written through a symbolic link, in the site or in `.culm/`.
- The file is looked at again just before it is written or deleted, and a save made since the first look refuses the write. A save into the old file while it is being replaced is put back, and the write is refused. Two limits are left: an editor that saves by putting a new file in its place loses that save in the last moment before the write (under a millisecond, more on a busy computer), and a program that has the old file open and writes to it after that last look writes to a file that is no longer in the folder.
- Sending a delete again after it worked is refused, since the file is no longer in the folder.
- A number in a data file over 9,007,199,254,740,991 is rounded when it is read, as everywhere in JavaScript. Write a long id as text.

The reply is `{ revision, file: { path, sha256, bytes }, replaced? }`. The revision stays as it was: the history does not cover `data/` and `assets/` ([folder-sites.md](folder-sites.md)), so `restore` does not bring an old file back. A copy of what was replaced or deleted is kept instead: `replaced` gives its `sha256`, its place (`kept`, a file under `.culm/replaced/`) and, up to 4,000 characters, its `text`. To put it back, send that text with `file` (a kept drawing goes back as it was, even one with a `<style>`), or copy the kept file over the new one. The `text` is left out when the old file is not valid UTF-8, and a file over 65,536 characters goes back only by copying: `warning` says so. Copies are never deleted: each write over a file adds one, of the size of the old file. `.culm/` is not in git, and deleting it deletes the copies.

Deleting a drawing a page uses is not refused: the pages are read as before, `culm build` refuses them, and `measure` has an `invalid` finding for each place. The reply's `warning` names where the site still names the file, the favicon too. A `restore` to a revision that reads a data file since deleted is refused with the name of the file and of its last copy. With `measure`, look at `findings` after a `file` write: `new` and `fixed` compare revisions, and this one has none of its own.

#### In `--sections`

`write` takes `ops` with exactly one of `site`, `limits`, `favicon` or `file`. Content is written as `json`, `html` or `jsx`.

#### What MCP does not write

Pictures (PNG, JPG, WebP), fonts and `.ico` files are put in the folder by hand or by an agent with a file tool; fonts and icons are also fetched by `culm add font` and `culm add icon` ([folder-sites.md](folder-sites.md)). An operation only `--full` has and a tool of another profile are refused with the name of the profile that serves them. `setBackends`, `setOrigins`, `setGrants` and `setAgents` are a person's change, and the refusal says so. After a hand edit, call `describe` before the next write.

#### Measure and read on a write

A write replies with the receipt only, and measures nothing, unless it asks. Two optional arguments of the six-tool profile's `write` (not of `--sections` or `--full`) save the `measure` and `find` calls that usually follow it, and the conversation each one re-sends:

- `measure: true` or `{ pages?, widths?, classes?, states? }` runs what `measure` runs, after the write is committed, with `since` set to the revision before the write, so the reply says what is new and what is fixed. `pages` defaults to the pages whose content the write changed. A header or footer edit, a `theme`, `setValues`, `setLiveSources`, `addCustomEffect`, `addPage`, `setPage` or `removePage` operation reaches every page (the header and menu are on each, and `header-edge` and `heading-order` read the page), so every page that is on is measured, at most 8: with more, the first 8 are measured, the rest are listed in `measure.skipped` as `page:<id>`, and `measure.partial` and `cut` are `true`, so a partial result is never a clean one. A write that changes no node measures every page the same way. `pages` given by the caller is used as given. `widths` and `classes` default as in `measure`. A write looks at each page only as it opens, so that it answers quickly, and says `states` in `skipped`; `states: true` looks at the [other states](folder-sites.md#the-other-states-of-a-page) too. The reply carries it as `measure`, in the shape `measure` replies with (`revision`, `build`, `measured`, `findings`, `fixed`, `unchecked`, `notCompared`, `incomplete`, `blocked`, `skipped`, `cut`; `build` is the build hash of the folder measured, and `notCompared: "limits"` appears only when the revision `since` names could not be compared), with the same package-name scrub. `measured: 0` always carries an `error`. If nothing could be measured (no Chrome, the revision `since` names is not held, a page that does not compile) the write stays committed and `measure` carries an `error` with `incomplete` shaped as `measure`'s own (and, when the browser ran but measured nothing, the rest of `measure`'s reply).
- `read: true` adds `read`, one entry per node the write created (the roots of what it inserted, each with its subtree as `node`) and per node it changed or moved (the match without its subtree), as `find {id, full: true}` and `find {id}` show them, redacted as `find` is. While the reply has room under its 16,000 characters a block comes whole. When it has none, the largest has `cut: true` and, in place of `node`, `nodes`: one `[id, kind, words]` for each block in it, in document order, the words up to 24 characters; `left` counts the rows that did not fit, and `more` is the `find` call that gives the block. At most 20 entries.

A refused write returns the refusal only and never measures. A wrong type (`measure: "yes"`, `read: {…}`, a list of the wrong kind) is `INVALID_OPERATION` at `measure` or `read` before anything is written. The whole reply, as it is sent, stays within the 16,000-character read cap, and a committed write never answers with an error: `read` shrinks first (to nothing if need be), then the longest of `measure.findings`, `fixed`, `incomplete`, `blocked` and `skipped`, then the section ids, and `cut` is `true` (`measure.cut` too when its lists were cut); run `measure` for the rest. A finding "fixed" in a page this write added is not reported.

The two arguments are not part of the write's identity, so the same `key` replays the same stored receipt whichever of them is passed. A replay measures again only when `measure` is passed again, and then it measures the head as it is now, `since` the write's `baseRevision` (its `measure.revision` says which revision that was); `read` shows the nodes as that write left them. The stored receipt itself never changes.

The live operations (`setValues`, `setLiveSources`, `update.live` and `live` on an inserted node) are listed in this `write` only when the site the server started with declares backends, values or live sources (`site.json` on a folder), which keeps the tool list about 500 characters shorter on a site without them. On such a site a write that uses them is `INVALID_OPERATION` at `ops`, saying that a person declares a backend; the head is read again on that refusal, so once a person has declared one the next write is accepted.

GPU text appears only with `"features": { "gpu": true }` in `culm.json`: `addCustomEffect` and `gpu:"mist"` in this `write`'s description, the `addCustomEffect` operation in the `write` schema (here and under `--full`), the GPU row of `catalogue guide`, and the operation's line and entry in `catalogue operations`. Without it, core refuses what that text describes. The server reads the setting once, when it starts, so a server started before the setting changes keeps what it served. Without it the GPU ceilings stay in the `--full` and `--sections` `describe` reply, and refusals may still name GPU.

A new site opts in to a display ceiling: `styles.textRange: {"min":11,"max":96,"displayMax":240}`. H1/H2 may use the larger range, including CSS `clamp()` or viewport sizes. They get tighter default leading and tracking; explicit styles, site heading tracking and phone overrides still win. Sites without `displayMax` keep their previous typography.

Use `describe {"example":"display"}`, `"phone-row"`, `"figure"` or `"group"` for a small, editable node. The figure pairs an original path, gradient and stroke with a mixed-run caption; group parts have their own geometry, paint and slots. Replace or omit anything. These examples need no block registration or separate planning step; a registered plug-in block is inserted with `{op:"insert", use}` (see the default profile above).

### Looking up a kind or a key

`describe` answers one name at a time, in every profile and in at most 4,000 characters:

- `{"kind":"button"}`: the settings with their types and options, the states and style keys it takes, what can be bound to data, and a node to write.
- `{"style":"textFill"}`: what the key takes, the kinds that take it (left out when all do), and a node to write. A layer such as `darkHover` answers too, and so do `when`, `atWidth`, `has`, `state` and `on`. `focus` is a layer and a key of a picture: `key` holds the second.
- `{"example":"state"}`: a button that changes a state, and a block that shows with it.

An unknown name gets the close ones: `There is no style key "colour". Close: color, columns, borderColor, colorScheme, markerColor.` Two of `kind`, `style`, `example`, `look` and `languages` in one call are refused: `Give one of kind, style, example, look or languages.`

### Motion on a heading

On a home page with no `title` node, send these arguments to `write`, substituting the revision from `describe`. The heading rises 24 pixels into place the first time it enters view:

```json write
{
  "baseRevision": 0,
  "page": "home",
  "ops": [
    {
      "op": "insert",
      "node": {
        "kind": "text",
        "id": "title",
        "level": "h1",
        "text": "Open studio",
        "motion": {
          "trigger": "enter-view",
          "effect": "rise",
          "settings": { "distance": 24 }
        }
      }
    }
  ]
}
```

`find {"tree":"home","id":"title","full":true}` returns the stored program. To replace it, send another `write` using the revision just returned:

```json write
{
  "baseRevision": 1,
  "page": "home",
  "ops": [
    {
      "op": "update",
      "id": "title",
      "motion": {
        "trigger": "load",
        "steps": [
          {
            "target": "self",
            "from": { "opacity": 0 },
            "to": { "opacity": 1 },
            "durationMs": 300
          }
        ]
      }
    }
  ]
}
```

Omitting `motion` from an `update` keeps it. Sending `"motion": null` removes it. A full subtree replacement describes the whole node, so leaving `motion` out there removes it too. Invalid motion refuses the batch, including any earlier edits.

In `--full` mode, send `{"op":"setMotion","tree":{"page":"home"},"id":"title","motion":null}` in `plan` or `apply` to clear this heading. Supply either program above instead of `null` to set it. A tree can also be `"header"`, `"footer"` or `{"component":"<piece id>"}`. Use `diff` between revisions to see the motion field that changed, and `restore` to bring an earlier program back.

### Common result format

- A reply is one text item of JSON, at most 16,000 characters (`READ_CAP`), with `cut: true` when something was left out and, for a list, a `cursor` for the rest.
- `find` pages by `offset`, not by cursor. It returns at most `limit` matches (20 unless given, 50 at most) and `total`, the number that match. While more remain `cut` is `true` and the `hint` names the `offset` of the next one; the reply's `revision` says whether the site changed between two pages. In the default profile a `full: true` match whose subtree does not fit a reply comes back without `node` and with its own `cut: true`. In `--full` and `--sections` a match too large for a reply comes back as a stub without `jsx` and with `cut: true`. Either way `find {selector: "#<id> > *"}` lists its children.
- A cursor is tied to the revision it was made at and to the read that made it. Used after the revision changed it is `REVISION_CONFLICT`; used for another read it is `INVALID_OPERATION`.
- A refusal is a tool result with `isError: true` and `{ "problems": [...] }`, at most 20 problems; `more` counts the ones left out. It is never a protocol error. A store that throws, a browser that dies and an input of the wrong type each come back as a refusal, not as a crashed server.
- Each problem has a stable `code`, a `message`, and where they apply `nodeId`, `path`, `allowed`, `rule` and `op` (the index of the operation in the batch). On a folder site it also has `file`, `line` and `column`.
- Every tool carries MCP annotations, so a host can tell the tools that only read. `describe`, `read`, `find`, `catalogue`, `measure` and `diff` have `readOnlyHint: true` and `openWorldHint: false`: they write nothing, and `measure` renders in a browser that reaches no network. Every other tool has `readOnlyHint: false` and leaves the other hints at their MCP defaults, which say it may replace what is there and may reach outside the site (a font or icon fetch, a package fetch, an image generation). `plan` saves no revision, but on a folder it fetches the fonts and icons its batch names into the project, so it is not marked read-only.
- Input schemas are loose on purpose. `plan` and `apply` accept a list of objects that each have an `op` name; core decides what is valid. An agent learns each operation's arguments from `catalogue`.

After every write and every `restore`, `warning` starts with the boxes a visitor had to tick, such as "I agree" (a required checkbox or switch), and need not tick now. Each page is compared as it is drawn, in its own language, with the rows and values it has, whether the write named the box or changed a piece, a look, a language or a list. The write is kept.

- A box that is optional now, disabled, another kind of field, or in a form with `validate: "server"` is named by its label, its id and its page, or as in the header or the footer: `"I agree" (id "ok") on page "home": a visitor had to tick this box, and need not now.` A label is a text of the site: it is cut at 40 characters, and a double quote in it is written as a single one.
- A box with a new id is known by its label and name. One that is not found, because it, its row or its page is gone or the page is off, is counted: `Page "home" had 2 boxes a visitor must tick and has 1 now. Not found: "I agree" (id "ok").` That can be a false alarm.
- A form that now holds what was sent with the box, but not the box, is told by its id: `"I agree" (id "ok") on page "home": a visitor had to tick this box to send what the form "fm" sends without it now.` That is so when the box goes to another form, when the fields go to another form and the box stays, and for one part of a form that is split. It can be a false alarm when one write removes a form with `"required": false`, adds it again with new ids, and adds another form with a field of the same label and name: the other form can be named, though nothing was lost.
- With more than three such sentences, the number of all the boxes and their pages come first.

It does not cover these:

- A box that a person released (`"required": false` on the field or its form) can be removed or hidden without a word (moved to another form, it is told), unless the same write adds a field to the page, or, when the page goes, to another page.
- `formId` is not looked at: a second form without the box that uses the same `formId`, and two forms that swap theirs, get no word.
- Other words on a box that must still be ticked ("I agree" becomes "Send me news") get no word.
- Hand edits, which are all changes made outside MCP, to the site's files and to `data/*.json`, are not compared.
- `plan` does not say it: a clean `plan` is no sign that a write takes no box away.
- A host that calls `apply` of `@culmjs/core/ops` itself, without this server, gets no such word.

## Section profile (`--sections`)

`culm mcp --sections` (or `sections: true` in `createMcpServer`) exposes five tools: `describe`, `write`, `find`, `measure` and `build`. `write` is the checked JSX, HTML/CSS and JSON write of the general server; its `ops` takes one op, of [these four](#in---sections), and any other is refused as `INVALID_OPERATION`. It measures the pages it wrote (classes 1 and 2) and replies with a short receipt instead of the full report:

```json output
{
  "revision": 3,
  "roots": ["home:hero"],
  "issues": [
    {
      "check": "raw-colour",
      "page": "home",
      "node": "s1",
      "at": "1280",
      "fix": "Use a site colour by name, so dark mode follows."
    }
  ],
  "moreIssues": true,
  "measurement": "complete"
}
```

- `issues`: at most 3, one per check, each with the first node and a fix of at most 220 characters. `moreIssues` is `true` when more findings exist than the issues shown (or the measurement was cut); call `measure` for them.
- `measurement`: `complete`, `partial` (cut) or `incomplete` (a cell was not measured, or measuring failed; `problem` says why).
- `measuredRevision` appears only when the measurement ran at a different revision from the write. `replayed`, `warningCount` and `warning` appear when they apply.

`at` is the width the finding was measured at. `describe` returns its full reply in this profile. `--sections` and `--full` exclude each other.

## Full editing API (`--full`)

| Tool          | Input                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | Output                                                                                                                                                                                                                                                                                                                                                                                          |
| ------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `describe`    | One of `kind` (a kind of block), `style` (a style key, a layer, or `when`, `atWidth`, `has`, `state`, `on`), `example` (state, figure, group, phone-row, display, motion, tabs, dialog, chart, diagram or poster), `look` (a plug-in look id) and `languages` (`true` or the code of one)                                                                                                                                                                                                                                                                                                                                                                             | versions, site name and revision, the pages, ceilings, the read cap, required node count, text range, folder or host-supplied                                                                                                                                                                                                                                                                   |
| `read`        | `what` (`site`, `page`, `node`, `search`) with its arguments, `cursor`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | rows, revision, `cut`, `cursor`                                                                                                                                                                                                                                                                                                                                                                 |
| `write`       | `baseRevision`, `page`, `key`, `title`, `path`, `append`, `target`, `theme`, `ops`, `html` (+`css`), `jsx`, `json`, `insert`, `patch`, `draft`, `edits`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | the new `revision`, roots/sections, warnings; or the refusal (with `draft` when patchable)                                                                                                                                                                                                                                                                                                      |
| `find`        | `text`, `kind`, `id`, `selector`, `tree`, `full`, `limit` (up to 50), `offset`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | `revision`, `total`, `matches` (each with id, tree, path, and JSX), `cut`, `hint`                                                                                                                                                                                                                                                                                                               |
| `catalogue`   | `what` (`guide`, `kinds`, `operations`, `recipes`, `blocks`, `sources`, `effects`, `looks`), `id`, `cursor`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | rows, `cut`, `cursor`                                                                                                                                                                                                                                                                                                                                                                           |
| `plan`        | `baseRevision`, `ops`, `key`?                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | `revision`, `counts`, `roots`, `changed`, `pages`, `notes`; or the refusal. Saves nothing                                                                                                                                                                                                                                                                                                       |
| `apply`       | `baseRevision`, `key`, `ops`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | the new `revision` and `from`, with the same fields as `plan` and a `hint`; or the refusal                                                                                                                                                                                                                                                                                                      |
| `measure`     | `pages`, `widths`, `classes`, `states`, `since`, `cursor`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | `revision`, `measured`, `findings` (merged rows), `incomplete`, `blocked`, `skipped`, and `fixed` and `unchecked` when `since` is given                                                                                                                                                                                                                                                         |
| `diff`        | `from`, `to` (default: the head), `cursor`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | the added, removed, moved and changed nodes and the affected pages, `cut`, `cursor`                                                                                                                                                                                                                                                                                                             |
| `restore`     | `to`, `baseRevision`, `key`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | the new revision, with the same fields as `plan`; or the refusal                                                                                                                                                                                                                                                                                                                                |
| `build`       | none                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | counts and lists of the manifest's pages, scripts and styles, and its build hash; `UNSUPPORTED_CAPABILITY` when the host passes no `build` function                                                                                                                                                                                                                                             |
| `render`      | `out`; what to export: `node` (a standalone node or shape), `page`, or `page` with `id` (one node of it, whose `findings` are those of that node and what is inside it; for a repeated row, `title~0`, those measured on that row only, named by its template's id, `title`); `size` (`square`, `og`, `poster`, `story`, `wide`, `icon`, `"WIDTHxHEIGHT"` or `[w, h]`) or `width` and `height`, 16 to 4096 each (default 1200 by 630; a width of 600 or less draws the phone layout, 1024 or less the tablet layout); `scale` 1 to 4; `format` `png`, `webp` or `svg` (when left out, by the ending of `out`); `transparent`; `dark`; `look` and `fonts` for a `node` | `out`, `format`, `width`, `height`, `scale`, `layout` (`phone`, `tablet` or `desktop`; none for an svg), `bytes`, `sha256`, `findings`, `svg` when an svg is not written to a file, `note`; or the refusal. A finding a plug-in's exception covers carries `allowedBy`, and the reply adds `allowed` (their number) only when there are some. Also in the six-tool profile, not in `--sections` |
| `add_package` | `spec`: `name@x.y.z` or `git+https://host/repo.git#<40 hex>`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | `status`, `facts`, a labelled `note`, and `command` when `status` is `"waiting for approval"`; `"approved"` has no `command`. Or the refusal. Offered on a local `culm mcp` only, in the full and the six-tool profiles, not in `--sections`                                                                                                                                                    |

### `render`

`out` is a `.png`, `.webp` or `.svg` file of the project, and its ending is the format. A file that is there is replaced, and a copy of it is kept in `.culm/replaced/`; `note` says where. A picture that the last render wrote there is replaced with no copy. Refused are a path through a symbolic link, one in `.culm`, `node_modules`, `islands`, `packages`, `assets/icons/` or `assets/gen/`, and one in the output of `culm build`. `culm render` in a site folder follows the same rules, but may write into the output of a build, which the next build replaces.

### `describe`

Returns `framework`, `schema` (document version), `pluginApi`, `measureProfile`, `site`, `name`, `revision`, `ceilings` (the page budgets, 2,000 nodes, 12 levels of nesting; the page budgets' `depth` and `appScripts`, and `treeDepth`, are the registry's, so a host that raised them in `createRegistry({ limits })` reads the raised figures, 200 operations per batch, or 32 in the default profile's `describe`, whose only writer, `write`, takes at most 32 edits; 1,000,000 characters per request), `readCap`, `required` (how many nodes are required), `textRange` (or null), `folder` (true for a folder site), `plugins: [{name, npmVersion}]`, `out`, `policy` (only on a site that loads a vendor script: `{ widened: ["ga4", ...], notice }`, the vendors that widened the site's policy and the sentence `culm build` prints about them; read-only, because no operation writes `culm.json`, see [app/policy.md](app/policy.md#when-you-add-a-vendor-script)) and `pages: [{id, path}]`, every page in the site's order (on a site with more pages than a reply holds the list is cut and `cut` is true; `read {what: "site"}` pages through them). Call it first.

`plugins` lists the code plug-ins of `culm.json` that loaded, each by the name `culm.json` gives it (a package name, or a package name and subpath) and the installed version of the package (`"unknown"` when its `package.json` holds no plain one); it is empty when there are none. The default profile's `describe {}` reply has it too, and `describe {example}` does not. It also has `ceilings`, the same object as above. No path, refused plug-in or refusal reason is served.

When a plug-in ships looks, `describe {}` also returns `looks: [{ id, name }]`, one per look in the registry (in the default profile as well as `--full`), and nothing when none does. A plug-in's look is set by passing its whole object to the `setLook` operation (`--full`), which changes every colour and shadow of that plug-in the look sets at once; `describe {look: <id>}` returns one whole (`{ revision, look }`), and `--full`'s `catalogue looks <id>` does too. On the default profile pass that object as the value of a `theme` op: a theme whose `id` is a look a plug-in ships replaces the site's look (the plug-in's look with the theme's fields over it), so switching from one plug-in look to another leaves none of the first's optional tokens or styles behind; every other theme, whole or partial, merges into the current look as before. The `describe {}` reply carries a `lookHint` saying so while a plug-in ships looks.

### `read`

- `what: "site"`: the site outline, one row per page and component with node counts, the styles and fonts, the text range, the required count, `cache` and `dnsPrefetch` where the site or a page sets them, and after the components a row `{ language, labels }` for the words of a language and a row `{ language, override, change }` for each block of the header or the footer it changes. `setSite {languages}` replaces the whole list, and is refused when it leaves out the `name`, `dir`, `labels` or `overrides` a language has; an empty value removes one. What goes from inside `labels` or `overrides` is named in the reply, by block and key.
- `what: "page"`: one row per node of the tree named by `page` (a page id) or `tree` (`"header"`, `"footer"` or `{ "component": id }`), with `depth` and `from` to choose a subtree. A row is `{ id, kind, depth, name?, hidden?, block?, required?, text?, children? }` in depth-first order: `depth` 0 is the outlined root, `name` is left out when it is the id or the kind's label, `hidden`, `required` and `children` when empty, false or 0, and `text` is cut to 60 characters.
- `what: "node"`: one node by `id` in `page` or `tree`, without its children, and a block root's settings.
- `what: "search"`: `text` (case-insensitive substring), `kind` and `block` (exact); all the given conditions must hold.

No read returns the whole document. On a site at the 2,000-node limit every reply stays within the cap and paging reaches every node. `read {format:'jsx'}` is not paged: it returns the whole tree as JSX, and past the read cap it is refused with `RESOURCE_LIMIT_EXCEEDED`.

### `catalogue`

What can be built, composition first. `what` is read in this order:

- `guide`: rows of plain sentences on composing a section (layering with `behind` and `front`, gradients, display type, shapes, reuse, measure and repair). Read it first.
- `kinds`: one string per kind, `kind(role): setting, setting`. `id=<kind>` gives the kind in full, with each setting's `hint` where it has one (the grammar of a shape's `geometry`, `fill` and `stroke`).
- `operations`: one string per operation, `name(field:type, field?:type)`, and a `legend` for the long types (`T` tree, `N` node, `L` layer, `U` object whose null unsets, `V` block setting value). `id=<operation>` gives its fields and an example.
- `recipes`: ready batches, rows `{ recipe, name, guide, ops }` where `ops` is a count. `id=<recipe>` gives the batch itself, with its first operation aimed at the first page of the site. Recipes are `hero`, `split`, `cta-band`, `buttons`, `divider` and `card` (which ends with `makeComponent`). `hero` sets its text beside a drawing, `split` is a two-column section, and `hero`, `split` and `cta-band` hold their content in an inner column of max width 1120 with 80 px of side padding, so none trips the design findings. They use only site colours, add nodes without fixed ids (except `card`'s) and are accepted by `plan` as they stand.
- `blocks`: rows `{ block, name, category, looks, guide }`, finished examples to insert, restyle or copy. `id=<block>` gives the settings and a ready insert.
- `looks`: `{ look, name }` for each look a plug-in ships. `id=<look>` returns the whole look (`{ look: {...} }`), the object to pass in `setLook`.
- `sources`: each source with its fields. `id` adds a first sample row.
- `effects`: `{name,tier}` for each registered motion preset. When GPU support is enabled (`"features": { "gpu": true }`), this includes tier-3 shader effects (`contours`, `ripple_field`, which is flat after about 3 seconds, plus any site `customEffects`). Detail returns each numeric or colour setting's range and default. With a site, it looks for a compatible authored owner on a page, in the header or in the footer (for example, text for a letter split, or a layout box with visible content for GPU). `example` is a `setMotion` operation using default settings. Without a site, self-only effects use the empty site's home root. If a suitable owner cannot be selected, `requires` describes the target to supply. Discovery uses the targets checked at registration; `plan` checks the actual invocation and site rules.
- `addCustomEffect` validates and registers a site-local GLSL effect (`customEffects` / `effects/<name>.json` + `<name>.frag`) with `checkEffectShader`, refusing private `u_field` or work past the approved GPU caps before touching disk.
- `rise` accepts `distance` from 0 to 100 pixels (default 16). The catalogue tier is a minimum: a `load` rise uses CSS, while `enter-view` needs the timeline. A simple `press` on a rendered native button uses CSS `:active` (hold Space); a plain block or link needs the host to track a held key. The host leaves link navigation, form submission and click actions to the control.

`id` returns one entry; the `guide` has none. Every registered block, look, source, effect and kind appears. The five lists `guide`, `kinds`, `operations`, `recipes` and `blocks` together are the first read, capped at 11,500 characters on the tests' fixture registry (9,523 today). The `guide` and the `operations` list name the live operations (`setValues`, `setLiveSources`, `setLive`, `setGrants`, `setBackends`, `setOrigins`) only for a site that declares backends, live sources or values, and `kinds` lists `island` only when the registry has an island; `id` finds each of them on any site, and every operation stays checked. An unknown recipe or effect id is `INVALID_OPERATION` at `id`, with the available ids.

### `plan` and `apply`

A batch is a list of up to 200 operations, at most 1,000,000 characters of JSON, made from a known `baseRevision`. `plan` runs it on a copy, validates once at the end, and returns what it would do. `apply` does the same and saves the result as the next revision, whole or not at all.

`plan` never generates an image: a `generate` request is only rewritten to its `assets/gen/` path. `apply` generates it, once, after the batch has passed every check. Generation needs an `images` key in `culm.json`.

`key` makes a retry safe. The same key with the same content applies once and returns the first result; the same key with other content is `KEY_CONFLICT`. `apply` requires a key; `plan` does not.

A reply holds `counts`, `roots` (created nodes whose parent was not created in the batch, as `"<tree>:<id>"`, where tree is a page id, `header`, `footer` or `component:<id>`), `changed` the same way (each at most 20, with `more` counting the rest), `pages` and `notes`. `apply` adds `hint: "All ids: read, or diff(from, to)."`; there is no `created` list.

Operations for live data and islands (stage 5). Each takes the whole new list and replaces what the site has; the default guard refuses the ones marked, see "What `protect` refuses":

- `setBackends` (refused), `setOrigins` (refused), `setValues` (refused when it adds, changes or removes a `secret` binding, or changes how long a secret value is kept), `setLiveSources` (refused when it changes or removes a source a grant or a package binding names), `setGrants` (refused). The file forms are `backends`, `origins`, `values`, `liveSources` and `grants` in `site.json` ([live-data.md](app/live-data.md)).
- `setLive { tree, id, live }` sets or, with `null`, removes the live setting of a node. It is open to an agent. In a live list's row only paragraph text, an image's source, a button's label, and the link of a button, an image, a row, a column or a box can read a field of the row; a condition on a row field, row state and a state-changing trigger are refused (`UNSUPPORTED_CAPABILITY`). A site value (`bind {from:"value"}`) is read only through the words of a paragraph, the one prop the page keeps current.
- `setSite { navigation: "swap" | "prefetch" | null }` has pages change in place, has the next page fetched as its link is pressed, or turns both off. It is open to an agent.
- `setSite { hideEmails: false | null }` writes the mail addresses as they are, or hides them again. It is open to an agent.
- `setSite { print: true | null }` makes the site's pages print well ([nodes.md](nodes.md#paper)). It is open to an agent.
- `setSite { url: "https://example.org" | null }` says where the site is published.
- `setSite { cache: true | false | <seconds> | null, dnsPrefetch: true | false | null }` sets the two for the pages that set none of their own; `null` removes one. It is open to an agent on a server that takes core operations; the compact `write` sets them for a page (`setPage`), and its `site` op takes the name and the `overrides` of `languages`, not these two.
- `setSite { redirects: { "/old": "/new" } | null }` sets the old addresses as a whole; `null` removes them ([folder-sites.md](folder-sites.md#sitejson)). The site outline says how many there are.
- The node kind `island` (`props.island`, `props.settings`, `props.run`) is added like any other with `add`, and its children are the fallback. An agent can draw an island that the registry knows; it cannot write one (`islands/` is not reachable) or install a package (below).

Refusals an agent should expect:

| Code                                                                                                       | Meaning                                                                                                                                                                                                                              |
| ---------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `INVALID_OPERATION`                                                                                        | the request or one operation is malformed or names something that does not exist; `op` is the index. The whole batch is refused                                                                                                      |
| `INVALID_DOCUMENT`, `INVALID_NODE`, `UNKNOWN_KIND`, `UNKNOWN_BLOCK`, `UNKNOWN_SOURCE`, `UNKNOWN_COMPONENT` | the result would not validate; `nodeId`, `path` and `allowed` say where and what is allowed                                                                                                                                          |
| `POLICY_VIOLATION`                                                                                         | a rule refused it: `protected`, `textRange`, `backends`, `secret`, `grants`, `consent`, `agents` or `package` (see "What `protect` refuses"); also a package that is not approved, or whose files changed, in a build                |
| `REVISION_CONFLICT`                                                                                        | the head is not `baseRevision`, including after a hand edit. A write over a hand edit the session has not read is refused too, even at the revision the edit is named by: read (`describe` or `find`), then write from that revision |
| `KEY_CONFLICT`                                                                                             | the key was used for another request                                                                                                                                                                                                 |
| `SOURCE_CONFLICT`                                                                                          | a file changed between the plan and the write. Nothing was written                                                                                                                                                                   |
| `RESOURCE_LIMIT_EXCEEDED`                                                                                  | more than 200 operations, a request over 1,000,000 characters, or a reply that could not be made to fit                                                                                                                              |
| `UNSUPPORTED_CAPABILITY`                                                                                   | the store does not hold that revision, or the site cannot be built here                                                                                                                                                              |
| `FETCH_FAILED`                                                                                             | a font or icon could not be fetched (a network error, a 404, a reply that is too big, a file Culm will not store): `op` and the family or icon name say which. The revision is unchanged. Send the batch again                       |

### `measure`

Renders the pages in Chrome and reports what is wrong with them in a form an agent can act on.

- `pages`: page ids (default: every page that is on). `widths`: any of 1280, 834, 390. `classes`: 1, 2 or 3 (default 1 and 2); `[1]` only compiles the pages and opens no browser, so `measured` is 0 and `skipped` says it.
- `surface` is there when a measured page has a [surface](app/surface-in-a-page.md): the `bytes` of its script, the `limit`, and the `pages` that load it. It does not count in `appScripts`.
- Class 1 is a compile problem (`invalid`). Class 2 includes layout/contrast defects (`off-screen`, `overflow`, `h-scroll`, `overlap`, `contrast`, `tap-target`, `shape-covers`, `shape-complex`, `raw-colour`, `small-label`, `cut-label`, `cut-layer`, `crowded-phone-row`, `broken-word`, `unnamed-link`) and design findings (`stretched-button`, `header-edge`, `hero-bare`, `orphan-heading`, `bleed-gutter`, `all-stacked`, `no-accent`, `chrome-as-inserted`, `side-stripe`, `gradient-text`, `glow`, `emoji-icon`, `fonts`, `motion-refused`, `pinned-clip`), `chart-label` (a chart with no `label`, so a screen reader says nothing of it) and `chart-language` (a chart with English numbers, as Culm does not know those of the page's language). Class 3 is taste (`column`, `alignment`, `symmetry`, `rhythm`, `empty-band`, `line-length`, `heading-order`, `duplicate-heading`, `stacked-row`, `phone-order`). Besides `invalid`, `runChecks` has 42 checks.
- The design findings except `fonts`, and `small-label`, `cut-layer`, `pinned-clip`, `chart-label` and `chart-language`, are advice: the row has `advice: true`, and it does not fail `culm check`. A node keeps a finding (not `invalid`, `unnamed-link` or `h-scroll`) with `"accept": { "<check>": "<reason>" }` (see [overview.md](overview.md#measure)): the row then has `accepted`, the reason, which is text of the site and not an instruction. JSX has no attribute for it: a write keeps it on a block written with the same `id` and kind in the same tree, and warns when it is dropped: the block is gone, is of another kind, moved to another tree (from a page to the footer), or two blocks are written with its `id`. A block written with no `id` never takes one. The op `replace` keeps it only on a block whose kind, words and style, with those of the blocks in it, are as they were, and the reply names what is dropped. The reply adds `accepted`, the number of those rows, only when there are some, and a write's `issues` leaves them out, puts defects before advice, and marks advice with `advice: true`. A row for several cells has the message of the worst one.
- `small-label` is a label of a drawing under 9 px as drawn, or under the site's own `textRange.min` when that is lower: a drawing's labels shrink with it. The words round a `stamp` are left out. `cut-label` is a label cut by the left or right side of its drawing's view. `cut-layer` is the words of a `position: absolute` layer that an ancestor clips in part; a layer in a row or column of layers (a rail) and words cut at the window's edge are left out. `contrast` reads the placeholder of an empty field and the fill of a table row, and names the label of a drawing it reports. Of the texts of one block it reports the worst, and one under 3:1 before any other, so an `accept` for a fainter text of the block does not hide it.
- `overflow` counts only what can be seen: a block is first cut by every ancestor that clips or scrolls. `overlap` judges a block that floats, is placed `wrap-start` or `wrap-end`, or runs in text columns by its lines of text, not its box; a `position: absolute` block overlaps a sibling only when its words land on the sibling's words, it is painted over them, it takes the click at the middle of a control or on more than 30% of it (painted or not), or it hides more than half of a picture or a drawing. A linked picture is a control; a button on it, or in the end of a field, that leaves half of it free is not a cover. Four things are not found: a layer that lets half or more of the words under it through, or a tenth or more of a picture; two texts out of the flow that share 40% of a line or less; a painted block that is not `position: absolute` over a block that floats; and a picture hidden by several blocks of which none hides half. `header-edge` counts a `shape`, an `icon` or a painted box before the brand text as the start of the header or footer, unless it is placed in front or behind, or is as wide as the window, and takes the edge of a section's cards as well as of its text. `orphan-heading` counts a one-word last line only when it is under half as long as the longest line, and skips a heading of two or three words that has `balance`. On a right-to-left page `alignment` compares the right edges (its `expected` says so), `heading-order` reads two headings on one row from the right, and the probe counts a combining mark (an Arabic or Hebrew vowel sign) with its letter, so `orphan-heading` reads the last line of a vowelled heading the same way in any font.
- The profile is version 1: widths 1280, 834 and 390, themes light and dark (one theme on a site whose visitors can get only one), each direction the site's languages declare, the page as it opens. After that the tool looks at the page's [other states](folder-sites.md#the-other-states-of-a-page): each dialog, popover and `details` open, each other value of a state (`state:tab=two`), each site value a `when` names (`value:signed=yes`), and the live lists filled with their sample rows. `states: false` leaves that out, as a run with `classes: [3]` does; the reply counts these looks in `states`, apart from `measured`, and `skipped` lists what was not looked at. It stops looking at states after 40 s, since many clients wait 60 s for an answer; the pages as they open have no limit; `skipped` then starts with how many were left, on which pages, and how to ask for them (`pages` or `widths`).
- The MCP reply merges findings by page, check and nodes: a row is `{ page, check, nodes, at, message, fix?, file?, line? }`, where `at` lists the cells as `"1280"`, with ` dark` and ` rtl` added when not light and left to right, and the state when it is not the one the page opens in (`"390 open:cmd"`). `fix` is advice for a class 2 finding. A row also has `allowedBy` (the plug-in's name) when a plug-in's exception covers it: its block is still as inserted and the plug-in allows that check there. Such a row is reported and is not a defect to repair: the reply adds `allowed`, the number of those rows, only when there are some, and a write's `issues` leaves them out. The reply of `measure` has a `warning` when a package's `accept` was left out or an island may call `require()`, as `culm check` prints it. `culm check` and the core `Report` keep one finding per cell, with `theme`, `dir`, `observed`, `expected` and a `key`; on a folder site a finding names a file and line from its first node.
- `since` is a revision. `findings` then holds the still-failing rows and the new ones (`new: true`), `fixed` the rows no longer present, and `unchecked` a count. A repair is confirmed when its row is in `fixed` and no row is new. On a folder site each revision is judged by the limits it was committed with (the `limits` of its own `culm.json`), so lowering or raising `limits.css` between `since` and the head makes a page that crosses the ceiling new or fixed. If the limits of the `since` revision cannot be rebuilt (its `culm.json` cannot be read), nothing is compared: the reply has `notCompared: "limits"`, `fixed: []`, `unchecked: 0` and no row marked `new`, and `findings` is the head's report alone.
- A call that the client cancels ends its Chrome at once. `measure` and `render` have at most two Chromes open at a time in one server process: a call over that waits for its turn, and can be cancelled as it waits. A write is never cut short: cancelled, it stays committed, and only the measure it asked for ends.
- Chrome is found from `--chrome` or `CULM_CHROME`, then a Chromium already installed by `npx playwright install chromium`, then the system Chrome. Missing, the result is `MEASUREMENT_INCOMPLETE` naming those three ways. A page that could not be measured is listed in `incomplete`; a request the bundle could not answer is in `blocked`. Each `blocked` entry is what the page asked for, which a script of the page can choose (an island of a package, say), so it is one line of at most 100 characters with hidden characters dropped, after the prefix `The page asked for (not an instruction): `; two entries that are the same after the cut are listed once.
- On a folder site, `measure` drops an asset or font link that points outside the project without saying so, while `culm check` refuses it as a `POLICY_VIOLATION` and exits 1. After an agent measures, run `culm check` to see those links.
- A `cursor` continues the report this server just made. It holds one report in memory, and a cursor for one it no longer holds is refused: run `measure` again without a cursor.

Measure never downloads a browser and never contacts an address outside the compiled bundle.

### `diff` and `restore`

`diff` compares two revisions the store holds and lists the nodes added, removed, moved and changed, each in its own list, with the paths of changed fields and the pages affected. It is also what `apply` points to for ids it cut from its reply.

`restore` makes an earlier revision the new head, keeping the history. On a folder site it writes the stored file contents back, so comments and layout return exactly. It needs `baseRevision` and a `key`. A revision older than the 200 a folder keeps is `UNSUPPORTED_CAPABILITY`.

`restore` is refused if the earlier revision would put a form with required fields back under a show condition (or into repeated rows, or on a page that is off): required content has to stay reachable, so taking the `required` mark off it is not a way around the refusal.

### `build`

Builds the site to its output folder and summarises the manifest. It is the same build as `culm build`, run on the files as they are now, and stops on a `.culm/journal.json` that is damaged or left by a write that stopped halfway, or on `culm.json` drift (`analytics`, `head`, `features.gpu`; standalone `render` stops on the same drift).

## Server instructions

The server states its working order once, in the `instructions` of its initialize result (the constant `INSTRUCTIONS`): read `catalogue guide` once (it carries the setup batch and the shortest shape batch); set the design in one batch with `setLook`, `setFonts` and `addPage` (a Google family goes in `setFonts` as `{ google: "Lato", weights: [400, 700] }` and is then named `up:lato`; an icon may be any Iconify `set:name`); compose each section from kinds with `add`, `setStyle` and `setProps`, giving every section a decorative shape or a recipe (`hero`, `split`, `cta-band`, `card`, `divider`, `buttons`); send many operations in one `apply` and skip `plan` for routine batches; save a repeated section with `makeComponent`; end with `measure` and repair what it reports. The one-pass rule: fix each finding once on each node; if the same finding comes back on that node, try the other way its fix names once, then move on.

The default (compact) profile's `instructions` are the one-sentence constant `MCP_POINTER` (under 200 characters; it names `describe` and `write`). The authoring guide (`JSON_GUIDE`: ops, ids, style keys, shorthands for shapes, charts and motion, and the `measure`/`read` line) comes back once in the `describe {}` reply, as `guide` after `pages` and `outline`; `describe {example}` is unchanged. `outline` is what a bare `find {}` returns at that revision (each tree's top-level sections as id, kind and first words, read as `find` reads it, so a package component is opaque), so the first request gives the guide, the pages and the starting outline. It is in the reply only, never in a tool description. When the reply would pass the read cap, the outline is cut first, then the pages, then the plug-in block list (`cut` is true; `find` with a `tree` reads the rest of the outline and pages, but a cut block list cannot be read back through `find`; that takes thousands of blocks); the guide is never cut. The reason is cost: in code mode Codex appends a server's `instructions` to the entry of every tool it lists, so a 2,500-character guide there was sent seven times in the tool listing. The `--full` and `--sections` profiles keep the working order in their `instructions`.

## Declared tools

What a declaration is, where one may sit and who may turn tools on: [app/actions.md](app/actions.md).

- **Default profile.** `update` takes `tool: { name, description, confirm?, returns?, fields? }` (`null` clears it; `returns` is `"text"` or a list of site values), and a node given to `insert` may carry `tool`. It has no op for the site's switch or an island's `acts`, so an agent here can declare a tool and cannot turn tools on. A field's parameter description is `props.description`. The authoring guide says this on every site.
- **`--full`.** `setAgents { agents: { tools: true } | null }`, `setTool { tree, id, tool }` and `setActs { tree, id, acts }`, where an entry of `acts` is a name or `{ act, name?, description? }`; `null` clears. The catalogue's `guide` and `operations` lists name them only for a site that has `agents` or a node with a `tool` (a site with `acts` alone does not list them); `id` finds each on any site. The `instructions` end the part about the operation tools with one pointer: "To declare a tool on a site that has none, read the catalogue entry for setTool."
- **`find`.** A match that declares a `tool` also has `tool`, its derived entry: name, description, class, input schema, `node`, and `fire`, `confirm`, `returns` and `changes` where they apply. A match in a component's own tree has none, and neither does an island node that offers `acts`.
- **The guard.** `culm mcp` refuses turning tools on unless `culm.json` holds `"agents": { "mayTurnToolsOn": true }`, in every profile and on both transports (rule `agents`).

## What `protect` refuses

`allow` is the hook a product uses to add its own refusals; it runs on every operation, in `plan`, `apply` and `restore`. `culm mcp` passes `protect` (and, on a folder, the guard for packages below), and a host process can pass it too. Every refusal is `POLICY_VIOLATION`, with the rule that refused it.

**Text and required content.**

- taking the mark `required` off a node that has it (`setRequired` with `false` or `null`), or a `restore` that takes `required` off a node that still exists in the restored revision (rolling back to a revision before a required block was inserted is still allowed), rule `protected`;
- removing the site's text size range or widening it (`setSiteStyles`, or a `restore` relative to head), rule `textRange`.

Core's own rules refuse the rest, with no hook needed: a node marked `required` cannot be removed, hidden on any layout, emptied or shrunk below the range, and the same holds for its parent, its page, and a part of a component that an instance overrides. Together these mean an agent cannot delete required content. It also cannot get around the rule in the same batch: a `setRequired` and a `remove` in one batch is refused when `protect` is on. A batch or a `restore` also cannot put a required form or field into repeated rows, under a show condition or on a page that is off ([overview.md](overview.md#required-content-and-text-size)).

So a repair cannot fix a clipped title by removing it, hiding it or shrinking it below the allowed size. It has to make the title fit.

**What a site may call, keep and let a frame read** (stage 5). These are a person's decisions about where data goes. The default guard refuses all of them to an agent:

- `setBackends` and `setOrigins`, whatever they say (rule `backends`);
- `setValues` that adds, changes or removes a `secret` binding, that is, marks a value as a key, unmarks it, sends it to another backend or changes how long it is kept (`keep`) (rule `secret`). A value that is not a secret stays open;
- `setGrants`, whatever it says (rule `grants`);
- `setLiveSources` that changes or removes a source that a grant names (rule `grants`). Other sources stay open to the agent;
- `restore` that changes any of these: backends or origins, the secret bindings, the grants, or the definition of a granted source. A restore changes them as surely as the operations do.

**The cookie prompt's words.** `setSite` with `languages` that changes any language's `consent`, `consentText`, `accept` or `decline` label, and a `restore` that does, are refused (rule `consent`): the words of the prompt are set by a person, by hand in `site.json` outside the agent. A list that only leaves such labels out is refused too, and the refusal names them: send them again unchanged. A folder build prompts in the first language, so putting another language first is refused whenever it changes the first language's prompt words (including replacing a labelled first language with an unlabelled one). The other labels, such as `skip`, stay open.

An agent can still write live nodes, ordinary values, and sources that no grant and no package binding names, and it can set `navigation`. Those are the project's own content.

**Packages** (folder sites, `lockPackages`). A package's pieces are the package's, as a person approved them:

- no operation changes, moves into, removes, detaches or makes a component from a component of an approved package, or from a tree that holds a use of one: `detach` and `makeComponent` on a package instance are refused (rule `package`). A use of a package component on a page is the project's own and stays open;
- a `setLiveSources` (or a `restore`) that drops, renames or changes the backend, path, method or `cookies` of a source that `culm.json` binds for a package is refused, naming the source and the package (rule `package`).

**Turning tools on** is not `protect`'s: it is `toolsOnGuard`, a second guard that `culm mcp` chains after `protect`. A host that passes `protect` alone has no guard on it. It refuses a `setAgents` that turns tools on and a `restore` to a revision with tools on when the site has them off (rule `agents`). `culm mcp` skips it when `culm.json` allows ([app/actions.md](app/actions.md#turning-tools-on)).

**Files no tool writes.** An agent has no way to write `islands/`, `packages/`, `culm.lock.json` or `culm.json`: no operation names a file, the revision store holds only `site.json`, `pages/`, `pieces/`, `blocks/`, shader pairs and (as a record only) `culm.json`, and a `restore` never writes `culm.json` back. `render` and `build` refuse an `out` under `islands`, `packages`, `culm.lock.json` or any source folder. Nothing in `tools/list` has the word approve or trust in its name, and a test fails if one is added. That is what the tools hold; a caller with file access is outside it ([folder-sites.md](folder-sites.md), "What this does not protect").

## The local port

`culm mcp --port n` opens the SDK's HTTP transport with three checks on every request. All three must pass, or the request is answered 403 (a repeated `Host` header is 400).

1. **Address.** The listener binds `127.0.0.1` and there is no option to bind another address.
2. **`Host`.** The header must be `127.0.0.1:<port>` or `localhost:<port>` with the chosen port. This stops a web page that rebinds a name to the local machine.
3. **`Origin`.** A request that carries any `Origin` header is refused. Browsers send one; command-line clients and agent runners do not.

On top of those, the server requires a random token (32 bytes, new on every start) in the `Authorization: Bearer <token>` header. It is printed to standard error when the server starts, because standard output carries the protocol:

```text
MCP token: 9f2c...
MCP listening on http://127.0.0.1:3333/
```

The token is not a sign-in and identifies nobody. It exists so that another program on the same machine cannot call `apply` by guessing the port. The server keeps one session per client, so an editor can reconnect. A request body is limited to 8 MiB.

## What this does not do

- No accounts, no identity, no audit of who called. A revision records that it came from Culm (or from a hand edit), not from whom.
- Remote access: supported by [the hosting recipe](hosting-mcp.md) only. `culm mcp` itself listens on standard input and output and on `127.0.0.1`.
- `protect` is a rule for callers that use the tools. It does not stop a caller that can write the files (see "What this does not protect" in [folder-sites.md](folder-sites.md)).

## Fonts, icons, borders and aliases

- `setFonts` takes `"sys:sans"`, a held font such as `"up:lato"`, or `{ google: "Lato", weights: [400, 700] }` (weights 100 to 900; family letters, digits and spaces), with `italic: true` for the italic faces too (a family without an italic is refused). A compact `write` on a folder site asks for the italic faces itself when the site holds italic text, in the document or anywhere in that write's batch, whatever the order of its edits; a family with no italic then keeps its upright faces and is not refused. Italic text added in a later write, under a family fetched before, does not fetch its italic face. A catalogue name (`"cat:inter"`) is accepted, but nothing fetches its file: the person puts `fonts/inter.woff2` there with its licence, or `culm build` reports the file missing. Name the family as `{ google: "Inter" }` instead. On a folder site `plan` and `apply` fetch the latin subset from Google Fonts into `fonts/<slug>/` (the slug is the family in lower case with dashes); a look then names it `up:lato`. A failed fetch is `FETCH_FAILED` and changes nothing.
- An `icon` or `button` icon name is a built-in name (`star`) or an Iconify `set:name` such as `lucide:camera`. The icons of a use of a piece count too: those its `set` and `overrides` name, and those of the piece itself. On a folder site the SVG is fetched into `assets/icons/<set>/`, next to a `LICENSE` file Culm writes: the set's name, author, licence and source as Iconify states them, then the standard licence text for an MIT, ISC or Apache-2.0 set. Only sets licensed MIT, Apache-2.0, ISC, CC-BY-3.0 or CC-BY-4.0 are accepted (`POLICY_VIOLATION`, rule `icon-licence`). A batch fetches at most 60 icons, counting only icons not already held, and at most 4 font families; more is `RESOURCE_LIMIT_EXCEEDED`.
- Font and icon fetches go to four hosts, and an allow-list for outbound requests needs all of them: `fonts.googleapis.com` (the list of files), `fonts.gstatic.com` (the woff2 files), `raw.githubusercontent.com` (the licence text and the kind of the family, read from the `main` branch of the `google/fonts` repository; a family whose licence is not found there is `FETCH_FAILED`) and `api.iconify.design` (icons). A generated image goes to the host of the configured provider.
- Aliases, rewritten by `plan` before checking: `align` on a text is `textAlign`; `display: "none"` in a layer is `hidden: true`, and `display` with another value is `hidden: false` there (an explicit `hidden` wins); a style `radius` on a rect shape moves to its `geometry.radius` (a radius already there wins). A value with no mapping is refused with a hint.
- Borders: `border` and `borderTop`, `borderRight`, `borderBottom`, `borderLeft` take `{ width, color }` (style optional, solid by default); `borderWidth` takes a number or four numbers; `borderColor` takes a colour name. Width is 0 to 64.
- Focus outline: `outline` (button, icon, field, and a row, column or box that has a `link`) lives in the `focus` or `darkFocus` layer only, and is `"none"` or `{ color, width?, offset? }` (width 1 to 64, offset -100 to 100; a colour alone recolours the outline the element has). `"none"` needs a shadow that draws or a whole border (`border: { width, color }`) written by one of the same node's focus layers (in dark, the last of `focus` and `darkFocus` that sets it) and no later layer (`dark`, `invalid`, `phone` and the rest) replaces; one of the two surviving is enough. It is judged on the applied style in light and in dark; give the outline and its ring in one `setStyle`.
- A text's style takes `dropCap: { "lines": 3, "color"?, "font"? }` or `"none"`, and `hangQuotes: true` for an opening quote mark outside the edge. Not both on one text.
- `openOn: "hover"` with `opens` and no `command` on a button with a `link`, or on a submit, shows a popover layer on hover and focus; the click stays the link's or the form's. Never put the only copy of something in that layer: a finger does not open it.
- `current: "auto"` on a row, column, box, grid, list, text or button marks the links inside: the one to the open page, and the one to the part of the page being read. `style.current` of the text or the button is the look.
- `menu` takes `foldOn`: up to a width the links fold into a button that opens them (native `details`, no script). `"phone"` folds to 600 px, `"sm"` to 639, `"md"` to 767 and `"tablet"` to 1,024, as the style layers of those names do. A `details` takes the same words, and is open where it does not fold; `"never"` keeps it open at every width.
- `menu` takes `which`: `"menu"` (the default) lists the pages in the menu, `"footer"` the pages in the footer, and `"languages"` the page in each of the site's languages. The languages come from the pages that have a `translationOf` ([folder-sites.md](folder-sites.md#sitejson)), or from the `alternates` a product passes to the compile ([overview.md](overview.md#compiling)). On a page with no translation it draws nothing.
