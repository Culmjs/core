# Nodes at a glance

A short list of the kinds, what each may hold and its own settings, and the shapes of the values that turn up everywhere: a link, a run of text, a binding, a slot, a placement. The JSON on this page is built by a test. The rules behind each key are in the [overview](overview.md#nodes).

A node in a file is `{ "id", "kind", "props"?, "style"?, "children"? }`, and may add `slot`, `placement`, `hide`, `bind`, `repeat`, `showIf`, `state`, `on`, `live`, `motion` and `accept` (a finding of `culm check` kept on purpose, [with its reason](overview.md#measure)).

## The kinds

| Kind                   | May hold                                                          | Main settings in `props`                                                                                                     |
| ---------------------- | ----------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| `column`, `row`, `box` | Anything                                                          | `as`, `dir`, `role`, `link`, `divide` (not on a `box`), `tabs`, `layer`, `labelledBy`                                        |
| `grid`                 | Anything                                                          | `cols`, `tabletCols`, `phoneCols`, `dir`, `role`                                                                             |
| `free`                 | Anything but a `field`, each with a place of its own              | `cols`, `layer`                                                                                                              |
| `list`                 | `box`, `row`, `column` or `grid`. Put a text or a button in one   | `marker`, `start`, `reversed`, `divide`, `chunk`, [`search`](folder-sites.md#search)                                         |
| `table`                | `table-row`                                                       | `header`, `rowHeader`, `caption`                                                                                             |
| `table-row`            | `table-cell`                                                      |                                                                                                                              |
| `table-cell`           | Anything                                                          | `span`                                                                                                                       |
| `text`                 |                                                                   | `level` (`h1` to `h6`, `p`, `span`, `code`), `language`, `runs`, `textStyle`, `anchor`, `lang`, `visuallyHidden`             |
| `image`                |                                                                   | `assetId` or `src`, `alt`, `fit`, `width`, `height`, `link`                                                                  |
| `icon`                 |                                                                   | `name`, `label`, `link`                                                                                                      |
| `button`               | Up to 4 `shape`                                                   | `label`, `link`, `icon`, `iconAfter`, `iconOnly`, `opens`, `command`, `type`, `tabs`                                         |
| `divider`              |                                                                   |                                                                                                                              |
| `video`                |                                                                   | `assetId`, `poster`, `controls`, `loop`, `muted`, `autoplay`, `playing`                                                      |
| `embed`                |                                                                   | `provider`, `id`                                                                                                             |
| `menu`                 |                                                                   | `which` (`menu`, `footer`, `languages`, `groups`, `next`, `page`), `under`, `levels`, `as`, `foldOn`, `currentMark`, `links` |
| `form`                 | `field`, `button`, `text`, `row`, `column`, `grid`, `box`, `free` | `formId`, `validate`. See [forms.md](forms.md)                                                                               |
| `field`                |                                                                   | `input`, `label`, `name`, `post`, `key`, `required`. See [forms.md](forms.md)                                                |
| `details`              | Anything, shown when it is open                                   | `summary`, `name`, `open`, `marker`                                                                                          |
| `shape`                | `shape`                                                           | `geometry`, `fill`, `stroke`, `label`. See [shapes.md](shapes.md)                                                            |
| `island`               | What stands there until its script has loaded                     | `island`, `settings`. See [app/islands.md](app/islands.md)                                                                   |

`culm schema` writes a schema that an editor completes from. `catalogue kinds` in the full MCP profile gives every setting of a kind.

`dir` (`"ltr"` or `"rtl"`) on `row`, `column`, `grid` or `box` sets the reading direction of that container and its subtree, overriding the page's or an outer container's direction while leaving siblings and omitted output unchanged (see [right-to-left pages](overview.md#right-to-left-pages)).

`role` on `row`, `column`, `grid` or `box` tells a screen reader what the block is: `"status"` for a block whose words come and go, such as "Thinking…", which are read out when they change (keep the block itself on the page, and show and hide what is in it: a screen reader may miss a block that only now appears), `"toolbar"` for a row of controls (with `keys: "arrows"` the arrow keys move along it), or `"group"` for controls that belong together. Name a toolbar or a group with `labelledBy`, which a `grid` does not take: put the grid in a `box` with the role and the name. It is refused on a block that is something else already: one with an `as` other than `div`, a `link`, `tabs`, `alert` or a dialog's `layer`, and an item of a list. Where a component's override brings the two together, the role is left out. A `status` is also refused beside `announce`, which does the same with a script, and on a surface, which announces its own changes.

## Text and links

The words of a `text` are `runs`, each a piece with its own style or link:

```json node
{
  "id": "note",
  "kind": "text",
  "props": {
    "level": "p",
    "runs": [
      { "text": "Order by " },
      { "text": "Thursday", "style": { "weight": 700 } },
      { "text": ", or " },
      {
        "text": "write to us",
        "link": { "email": "hello@example.org" },
        "style": { "color": "ink", "underline": true }
      },
      { "text": "." },
      { "br": true },
      { "text": "We bake on Friday." }
    ]
  }
}
```

A run's `style` takes `weight` (100 to 900 in hundreds), `italic`, `underline`, `strike`, `upper`, `smallCaps`, `figures`, `color`, `size`, `font`, `letterSpacing`, `bg`, `radius`, `baseline` (`super` or `sub`), `underlineColor`, `underlineOffset` and `nowrap`. `{ "br": true }`, a run of its own, starts a new line. Beside `text`, a run may have `link`, `bind`, `bindHref`, `code` and `lang`. A run with `math`, plain MathML, has no `text`.

`"visuallyHidden": true` on a text keeps its words for a screen reader and draws nothing: "Opens in a new tab" beside an icon, or the name a dialog's `labelledBy` points at. It takes no link and no motion.

Some styles for a printed page, in `style.base` of a text:

| Style         | Does                                                                                                                                                                                                                                                                                                                                                            |
| ------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `textColumns` | Sets the text in 1 to 4 columns                                                                                                                                                                                                                                                                                                                                 |
| `hyphens`     | `"auto"` divides long words at the end of a line, and evens the last lines                                                                                                                                                                                                                                                                                      |
| `indent`      | Sets the first line in, 0 to 8 em                                                                                                                                                                                                                                                                                                                               |
| `figures`     | `"tabular"` makes every digit equally wide, for numbers that stand in columns                                                                                                                                                                                                                                                                                   |
| `balance`     | Makes the lines of a heading about as long as each other                                                                                                                                                                                                                                                                                                        |
| `clampLines`  | Cuts the text after 1 to 10 lines                                                                                                                                                                                                                                                                                                                               |
| `truncate`    | `true`: keeps a single line and ends overflowing words with an ellipsis (`…`), keeping the full text in the DOM. Not with `fitWidth`, `clampLines`, `dropCap` or `level: "code"`                                                                                                                                                                                |
| `dropCap`     | `{ "lines": 3 }`: the first letter as tall as 2 to 6 lines, with a `color` and a `font` of its own; `"none"` takes it back in a later layer                                                                                                                                                                                                                     |
| `hangQuotes`  | `true`: an opening quote mark stands outside the edge, and the first word starts at it                                                                                                                                                                                                                                                                          |
| `fitWidth`    | Makes one line exactly as wide as the block. A line with type of its own inside it (a run with a font, size or weight), a mail link or an icon gets an estimated size, as does every line on a surface. A text or button with words that only the browser knows (a site value, a field of a live row, a count) is not fitted: it keeps its own `size` and wraps |
| `smallCaps`   | Small capitals                                                                                                                                                                                                                                                                                                                                                  |
| `float`       | `start` or `end`: the block goes to that side and the text after it runs around it                                                                                                                                                                                                                                                                              |

`textColumns` also takes the gap between the columns and a line in it: `{ "count": 3, "gap": 32, "rule": { "width": 1, "color": "line" } }`. A narrower layer that gives only a number, `"phone": { "textColumns": 1 }`, changes the count and keeps the rest. A block inside the columns takes `"spanColumns": true` to go across all of them, as a heading does, and `"keepWhole": true` to stay in one.

`hyphens`, `indent` and `figures` on a box or a column hold for every text in it. Words are divided by the rules of the page's language, or of the text's own `lang`. No browser has rules for Persian or Arabic, so nothing changes there.

`overflowWrap` on a `text` takes `"anywhere"` or `"normal"`. Under `centreMaxWidth`, `"anywhere"` lets an overlong word such as a long URL break across lines and lets that text shrink inside a narrow column, row or grid track, including linked or styled runs inside it, while other blocks and sibling texts keep their defaults; `"normal"` keeps words whole, so a width or state layer such as `"phone": { "overflowWrap": "anywhere" }` can switch per layout.

`preWrap: true` on a `text` wraps long lines and keeps the spaces and line breaks of the words, so a `level: "code"` text fits a narrow box without a scrollbar; `false` in a later layer takes it back on a screen (on paper a `code` text always wraps). A word longer than the line breaks with `overflowWrap: "anywhere"` beside it. Not with `truncate` or `fitWidth`, nor with `nowrap` in the same layer.

A link is one of these, in a run, a button, an icon, an image or a block:

| Link                               | Goes to                                                                       |
| ---------------------------------- | ----------------------------------------------------------------------------- |
| `{ "page": "/about" }`             | A page of the site, by its address                                            |
| `{ "file": "menu.pdf" }`           | A file of the site                                                            |
| `{ "url": "https://example.org" }` | Another site. `"#hours"` is the heading of this page with `"anchor": "hours"` |
| `{ "email": "hello@example.org" }` | A mail address                                                                |

A linked run takes the brand colour and, outside a header or a `nav`, an underline. The `links` style changes that for every link in the texts inside a block, and `styles.links` in `site.json` for the whole site:

```json node
{
  "id": "band",
  "kind": "column",
  "style": {
    "base": {
      "bg": "ink",
      "color": "bg",
      "links": { "color": "inherit", "hover": { "underline": false } }
    }
  },
  "children": [
    {
      "id": "bandtext",
      "kind": "text",
      "props": {
        "level": "p",
        "runs": [
          { "text": "Read " },
          { "text": "the notes", "link": { "url": "https://example.org" } }
        ]
      }
    }
  ]
}
```

`links` takes `color`, `underline` and `hover`, which takes the first two again; `"inherit"` is the colour of the words round the link. A block that sets `color` or `underline` sets it for the hover too, unless its own `hover` says otherwise, so a dark section never keeps a hover colour made for a light one. A run's own style wins. Buttons, linked blocks and menus keep their own settings. A site whose links have neither a colour nor a line of their own is refused: give `"underline": false` to the titles that link instead.

**A link can say that it is the open one.** `"current": "auto"` on a text, a button, a row, a column, a box, a grid or a list marks the links in it: a link to the open page, and, as the page scrolls, the link to the part of the page being read.

```json node
{
  "id": "contents",
  "kind": "column",
  "props": { "current": "auto" },
  "children": [
    {
      "id": "contentlinks",
      "kind": "text",
      "style": {
        "base": { "color": "muted" },
        "current": { "color": "ink" }
      },
      "props": {
        "level": "p",
        "runs": [{ "text": "Install", "link": { "url": "#install" } }]
      }
    },
    {
      "id": "installhead",
      "kind": "text",
      "props": {
        "level": "h2",
        "anchor": "install",
        "runs": [{ "text": "Install" }]
      }
    }
  ]
}
```

The mark is `aria-current`, which a screen reader says, and it underlines the link. The `current` layer of a text or a button is its look then; a text wears it while any link in it is marked, so give each link of a list of contents a text of its own. The open page is marked when the page is built, so it needs no script; the part being read needs the page's script. A link that a live list fills is not marked. `"current": true` marks a text or a button by hand, and `"current": false` says that none is meant, so nothing reports a `current` layer that never shows.

**A mail address is not in the page as you wrote it.** The link has no address until the visitor presses it, moves the focus to it or types on it, and a link whose words are the address is `hello [at] example.org` in the file; the words are put right as the page loads. This keeps the address from programs that collect them. With scripts off the link leads nowhere and its words stay as they are in the file. `"hideEmails": false` in `site.json` writes every address as it is, in the page and in its Markdown twin. Only an address with a subject, `{ "url": "mailto:hello@example.org?subject=Order" }`, stands in the page as written.

A `list` numbers or marks its items with `marker`: `none`, `disc`, `circle`, `square`, `decimal` (1.), `decimal-leading-zero` (01), `lower-roman`, `upper-roman`, `lower-alpha`, `persian` (۱.) or `arabic-indic` (١.). The digits do not follow the page's language by themselves.

## A film that plays by itself

```json node
{
  "id": "reelbox",
  "kind": "box",
  "state": [{ "name": "reelon", "values": "on-off", "initial": "off" }],
  "children": [
    {
      "id": "reel",
      "kind": "video",
      "props": {
        "assetId": "walk.mp4",
        "poster": "walk.jpg",
        "muted": true,
        "loop": true,
        "autoplay": true,
        "controls": false,
        "playing": "reelon"
      }
    },
    {
      "id": "stop",
      "kind": "button",
      "props": { "label": "Pause the film" },
      "on": [{ "on": "click", "do": { "pause": "reel" } }],
      "style": {
        "when": [{ "state": "reelon", "is": "off", "decl": { "hidden": true } }]
      }
    },
    {
      "id": "start",
      "kind": "button",
      "props": { "label": "Play the film" },
      "on": [{ "on": "click", "do": { "play": "reel" } }],
      "style": {
        "when": [{ "state": "reelon", "is": "on", "decl": { "hidden": true } }]
      }
    }
  ]
}
```

- `autoplay` starts the film when it comes into view. It stops when it leaves the view or the tab is hidden, and goes on when it is back. A film that the visitor stopped stays stopped.
- It never starts by itself for a visitor who asks for less motion or to save data. They can still play it. Without scripts the poster stays, so give one.
- `muted` is needed: a browser starts only a silent film.
- A visitor must be able to stop it. Leave the controls on, or add a button with `{ "pause": "<video id>" }`.
- `playing` may be left out. It names an on-off state on the video or a block around it, and the film writes that state, so the right button shows.
- A film in a row of a live list, or on a surface, cannot start by itself.
- To put a film behind a title, give it `"placement": { "mode": "behind", "x": 0, "y": 0 }`.
- Culm does not look into a film. Do not use one that flashes more than three times in a second: it can cause a seizure.

A page with such a film carries 884 more bytes of script.

## Values from a data source

A `list` or a `table` with `repeat` draws one child for each row. Inside it, `bind` puts a field of the row in a setting, and in a text the run has the `bind`:

```json file=data/loaves.json
{
  "fields": { "name": "text", "price": "text", "photo": "text" },
  "rows": [
    { "name": "Rye", "price": "6", "photo": "https://example.org/rye.jpg" }
  ]
}
```

```json file=pages/loaves.json
{
  "id": "loaves",
  "title": "Loaves",
  "slug": "/loaves",
  "root": {
    "kind": "column",
    "children": [
      {
        "id": "cards",
        "kind": "list",
        "repeat": {
          "source": "loaves",
          "sort": { "field": "name", "dir": "asc" },
          "max": 20
        },
        "children": [
          {
            "id": "card",
            "kind": "column",
            "children": [
              {
                "id": "photo",
                "kind": "image",
                "bind": {
                  "src": { "from": "item", "field": "photo" },
                  "alt": { "from": "item", "field": "name" }
                }
              },
              {
                "id": "name",
                "kind": "text",
                "props": {
                  "runs": [
                    { "text": "", "bind": { "from": "item", "field": "name" } }
                  ]
                }
              }
            ]
          }
        ]
      },
      {
        "id": "prices",
        "kind": "table",
        "props": { "header": true, "caption": "Prices" },
        "repeat": { "source": "loaves" },
        "children": [
          {
            "id": "head",
            "kind": "table-row",
            "children": [
              {
                "id": "headcell",
                "kind": "table-cell",
                "children": [
                  {
                    "id": "headtext",
                    "kind": "text",
                    "props": { "runs": [{ "text": "Price" }] }
                  }
                ]
              }
            ]
          },
          {
            "id": "row",
            "kind": "table-row",
            "children": [
              {
                "id": "cell",
                "kind": "table-cell",
                "children": [
                  {
                    "id": "price",
                    "kind": "text",
                    "props": {
                      "runs": [
                        {
                          "text": "",
                          "bind": { "from": "item", "field": "price" }
                        }
                      ]
                    }
                  }
                ]
              }
            ]
          }
        ]
      }
    ]
  }
}
```

- `from` is `item` (the row), `site` (a value the host passes in `data.values`) or `value` (a value of [live-data.md](app/live-data.md)). `outer: 1` reads the row of the list around this one.
- `repeat` takes `source`, `filter`, `exclude`, `sort`, `skip`, `max` (at most 200) and `group`.
- **A table repeats its last row.** Put `repeat` on the `table`. The rows before the last one are drawn once, so they are the head.
- What takes a `bind`: `link` of a `box`, `row`, `column`, `icon`, `image` and `button`; `src`, `alt` and `fallback` of an `image`; `label` of a `button`; `summary` of a `details`; `value` and `checked` of a [`field`](forms.md#a-field-that-starts-from-data); the settings of a piece, on a use; and `tag` of a block a filter button looks at. A chart takes none.

## A place in the parent

`slot` says how a node sits among its brothers. Its keys follow the parent:

| Parent                          | `slot`                                                                                                      |
| ------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| `row`, `column`, `list`, `form` | `{ "grow": 1 }`, `{ "basis": size }`, `{ "align": "start" }` (`start`, `center`, `end` or `stretch`)        |
| `grid`                          | `{ "cols": 2, "rows": 1 }`: how many tracks it spans                                                        |
| `free`                          | `{ "x", "y", "w", "h", "z" }`, all five, and the same under `tablet` and `phone`. `x` and `w` count columns |
| a `shape` that is a group       | `{ "x", "y", "w", "h" }` in the units of the group                                                          |

`placement` takes a node out of the order. `{ "mode": "behind", "x": 0, "y": 0 }` puts it behind its brothers, `front` before them, and `wrap-start` or `wrap-end` lets text run around an `image` or a `video`, the only kinds that take these two.

## Sizes, and the two spellings

A file takes these short forms, as an MCP `write` does. The document keeps the long form, which is also what Culm writes; a block that nobody changed keeps the text you gave it.

| Short                                                                   | Long                                                                        |
| ----------------------------------------------------------------------- | --------------------------------------------------------------------------- |
| `{ "kind": "text", "text": "Hi" }`                                      | `{ "kind": "text", "props": { "runs": [{ "text": "Hi" }] } }`               |
| `level`, `label` or any other setting, on the block                     | the same under `props`                                                      |
| `"link": "/about"`, `"https://example.org"`, `"mailto:a@example.org"`   | `{ "page": "/about" }`, `{ "url": … }`, `{ "email": … }`                    |
| `"width": 40`, and the other sizes that have no plain number            | `"width": { "n": 40, "unit": "px" }`                                        |
| `"style": { "size": 20 }`                                               | `"style": { "base": { "size": 20 } }`                                       |
| `"hover": { … }`, `"phone": { … }` and the other layers, beside `style` | the same inside `style`                                                     |
| `chart` on a shape                                                      | `props.geometry` with `"type": "chart"`                                     |
| `"font": "google:Overpass"`                                             | `"up:overpass"`, a font the site holds: `culm add font Overpass` fetches it |

- One value has one spelling: `text` and `props.runs` on one block are refused, and so is a `style` that holds layers and plain keys.
- A key of the block itself (`name`, `slot`, `hide`, `bind`, `on` and the rest) is always that key. The `name` of a field or an icon is written in `props`.
- In a use of a piece every other key is a setting of the piece, so none of these apply there, but for `text` in `overrides`: `{ "title": { "text": "Hi" } }`.
- A `write` also corrects what is nearly right and says so in its reply. A file is refused instead, at the line.

A size is `"fit"`, `"fill"` or a number with `px`, `%`, `ch`, `vh` or `vw`.

## Width layers

A style has a `base` and may have `tablet`, `md`, `sm` and `phone` layers. A layer holds only what changes.

- **A `maxWidth` sits in the middle.** `"centreMaxWidth": true` in `site.json`, which `culm init` writes, centres a box, row, column, grid, list or form that has a `maxWidth` and is narrower than the column it is in. A text, a picture, a table or a details stays at the start. `"centreMaxWidth": "all"` centres those too, so a paragraph, a figure and a quote of one `maxWidth` stand on one line. A picture and a button are centred at their own width, in a column and in a box. A button with a `maxWidth` that fills a column up to it under `true` is as wide as its words under `"all"`: add `"width": "fill"` to have it full and centred. To keep every block of a section at the start, give the column `"align": "start"`; to keep one, give the block `"slot": { "align": "start" }`.
- **A row stacks on a phone.** At 600 pixels and narrower a `row` becomes a column, and `direction` in `base` does not stop it. To keep a toolbar or a logo beside its menu, write `"phone": { "direction": "row" }`. A row with `as: "nav"` wraps instead. A site with `"centreMaxWidth": true` in `site.json`, which `culm init` writes, keeps its rows: there, a row stacks only where a layer says so. A [surface](app/surfaces.md) stacks them unless its document sets `centreMaxWidth`.
- **A picture made by `culm render` follows the same layers.** `--size 600x800` is a phone. Give the rows a `phone` direction, or draw larger.
- **A side header folds at 900 pixels**, which is none of the layers. Name the layer it folds on instead: with `"side": { "width": 240, "foldOn": "tablet" }` it is a column from 1,025 pixels up, and the `tablet` layer is the look of the folded header. `foldOn` takes `phone`, `sm`, `md` or `tablet`, as it does on a `menu` and a `details`.

## Paper

`print` is a style layer for the printed page, on every kind. It is written after every other layer: `"print": { "hidden": true }` leaves a block out of paper, and `"print": { "hidden": false }` shows one that another layer hides, such as an address only paper carries. On A4 with narrow margins the page is about 718 pixels wide, so `tablet` and `md` hold on it too. `transition`, `animate`, `cursor`, `userSelect`, `pointerEvents`, `sticky`, `pin`, `follow` and `anchor` have no use on paper and are refused there. A block that is `required` may be left out of paper.

`"print": true` in `site.json`, which `culm init` writes, makes the whole page print well:

- The ground is white, and each block keeps its own colours. A site with a light scheme prints light, also for a visitor in dark or one who pressed a `scheme` button; a site that is only dark, or whose light scheme has a dark `bg`, keeps its ground.
- Words stay readable. Where the ground under light words is not printed (the page's own, a video, a shader, a fill that `print` replaces), they print dark. Words on a printed picture or on a band of its own colour keep theirs, and so does a block with a `color` in its `print` layer. A block that a state or a width dresses is read in every look it can have, so a chosen card keeps its own pair of colours. Where no one colour reads in all of them, the fill that changes is left out, and the look that has it prints with a line round it.
- A `button`, a `menu`, a `video`, an `embed`, the drawing of a shader, a block with `pin` or `position: "fixed"`, the skip link and the cookie prompt are left out. `"print": { "hidden": false }` on the block brings it back.
- An open dialog or popover is left out too: a person who prints from inside a dialog gets the page without it. Put what must be printed, such as a receipt, on the page.
- Every panel of a set of [tabs](states.md) prints, each under the name of its tab and in the look of the `when` entry that shows it, with what is inside it, and the bar of tabs does not. `"print": { "hidden": true }` on a panel leaves it out. A form in steps prints the step that is open and no other.
- A closed `details` prints open, a block that scrolls prints whole (a row wraps), so does a text cut by `clampLines` or `truncate` (one cut by a `height` and `overflow: "clip"` stays cut), a sticky block stays in its place, and what a motion moves prints as the motion leaves it, but in its own place and no larger than it is: a dim, moved or hidden block, a text split into letters and a drawn line are all there. A block that its motion takes away prints as it starts, unless another block comes in its place, and so does one whose motion repeats. Words, a formula and a chart that a motion wipes in or away print whole, a block that goes along a line prints where it stands without the motion, and one whose colours a motion changes prints in the colours it ends with. A cover is printed opened: a block with a fill and nothing in it that lies over words or a picture until its motion takes it away, or one with words of its own that fills the block it is in and has no more words than are under it. A filled label with words that covers only a part prints as it starts, over that part, and so does a picture over another one unless it fills the block they are in; `"print": { "hidden": true }` leaves it out. Things that lie in one place, such as a deck of cards or captions that take turns, print as one: a card that is taken away gives way to the one below it. `"print": { "position": "relative" }` on each of them, or `"print": { "margin": 0 }` on one that a negative margin draws up over the one before it, lays them out one after the other, and all print.
- A scene that is pinned while it plays (`pinPx`) prints once, without the room its pin takes on the screen, and stays on one page where it fits. A `row` that the scene moves sideways wraps, so all of it is there. Only a row does: for another block that moves its content sideways, give the parts a width that fits in its `print` layer, or print a copy of its own (`"print": { "hidden": false }`).
- No page ends right after a heading, or inside a picture or a table row.

`culm check` measures the screen and does not look at paper. A site without the key prints as it did.

## A table whose head stays

For a long table, let a box around it scroll. The browser then scrolls it both ways, and the head stays at the top of the box:

```json node
{
  "id": "prices",
  "kind": "box",
  "style": {
    "base": {
      "overflow": "scroll-y",
      "maxHeight": { "n": 400, "unit": "px" }
    }
  },
  "children": [
    {
      "id": "table",
      "kind": "table",
      "props": { "header": true, "caption": "Prices" },
      "children": [
        {
          "id": "head",
          "kind": "table-row",
          "children": [
            {
              "id": "hbread",
              "kind": "table-cell",
              "style": { "base": { "sticky": "top", "bg": "bg" } },
              "children": [
                {
                  "id": "hbreadt",
                  "kind": "text",
                  "props": { "runs": [{ "text": "Bread" }] }
                }
              ]
            }
          ]
        },
        {
          "id": "rye",
          "kind": "table-row",
          "children": [
            {
              "id": "ryec",
              "kind": "table-cell",
              "children": [
                {
                  "id": "ryet",
                  "kind": "text",
                  "props": { "runs": [{ "text": "Rye" }] }
                }
              ]
            }
          ]
        }
      ]
    }
  ]
}
```
