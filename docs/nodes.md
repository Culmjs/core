# Nodes at a glance

A short list of the kinds, what each may hold and its own settings, and the shapes of the values that turn up everywhere: a link, a run of text, a binding, a slot, a placement. The JSON on this page is built by a test. The rules behind each key are in the [overview](overview.md#nodes).

A node in a file is `{ "id", "kind", "props"?, "style"?, "children"? }`, and may add `slot`, `placement`, `hide`, `bind`, `repeat`, `showIf`, `state`, `on`, `live`, `motion` and `accept` (a finding of `culm check` kept on purpose, [with its reason](overview.md#measure)).

## The kinds

| Kind                   | May hold                                                          | Main settings in `props`                                                                                                     |
| ---------------------- | ----------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| `column`, `row`, `box` | Anything                                                          | `as`, `link`, `divide` (not on a `box`), `tabs`, `layer`, `labelledBy`                                                       |
| `grid`                 | Anything                                                          | `cols`, `tabletCols`, `phoneCols`                                                                                            |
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
| `video`                |                                                                   | `assetId`, `poster`, `controls`, `loop`, `muted`                                                                             |
| `embed`                |                                                                   | `provider`, `id`                                                                                                             |
| `menu`                 |                                                                   | `which` (`menu`, `footer`, `languages`, `groups`, `next`, `page`), `under`, `levels`, `as`, `foldOn`, `currentMark`, `links` |
| `form`                 | `field`, `button`, `text`, `row`, `column`, `grid`, `box`, `free` | `formId`, `validate`. See [forms.md](forms.md)                                                                               |
| `field`                |                                                                   | `input`, `label`, `name`, `post`, `key`, `required`. See [forms.md](forms.md)                                                |
| `details`              | Anything, shown when it is open                                   | `summary`, `name`, `open`, `marker`                                                                                          |
| `shape`                | `shape`                                                           | `geometry`, `fill`, `stroke`, `label`. See [shapes.md](shapes.md)                                                            |
| `island`               | What stands there until its script has loaded                     | `island`, `settings`. See [app/islands.md](app/islands.md)                                                                   |

`culm schema` writes a schema that an editor completes from. `catalogue kinds` in the full MCP profile gives every setting of a kind.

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

A run's `style` takes `weight` (100 to 900 in hundreds), `italic`, `underline`, `strike`, `upper`, `smallCaps`, `color`, `size`, `font`, `letterSpacing`, `bg`, `radius`, `baseline` (`super` or `sub`), `underlineColor`, `underlineOffset` and `nowrap`. `{ "br": true }`, a run of its own, starts a new line. Beside `text`, a run may have `link`, `bind`, `bindHref`, `code` and `lang`. A run with `math`, plain MathML, has no `text`.

`"visuallyHidden": true` on a text keeps its words for a screen reader and draws nothing: "Opens in a new tab" beside an icon, or the name a dialog's `labelledBy` points at. It takes no link and no motion.

Some styles for a printed page, in `style.base` of a text:

| Style         | Does                                                                               |
| ------------- | ---------------------------------------------------------------------------------- |
| `textColumns` | Sets the text in 1 to 4 columns                                                    |
| `balance`     | Makes the lines of a heading about as long as each other                           |
| `clampLines`  | Cuts the text after 1 to 10 lines                                                  |
| `fitWidth`    | Makes one line as wide as the block                                                |
| `smallCaps`   | Small capitals                                                                     |
| `float`       | `start` or `end`: the block goes to that side and the text after it runs around it |

A link is one of these, in a run, a button, an icon, an image or a block:

| Link                               | Goes to                                                                       |
| ---------------------------------- | ----------------------------------------------------------------------------- |
| `{ "page": "/about" }`             | A page of the site, by its address                                            |
| `{ "file": "menu.pdf" }`           | A file of the site                                                            |
| `{ "url": "https://example.org" }` | Another site. `"#hours"` is the heading of this page with `"anchor": "hours"` |
| `{ "email": "hello@example.org" }` | A mail address                                                                |

A linked run takes the brand colour and, outside a header or a `nav`, an underline. Give the run a `color` and `"underline": false` where that does not fit, such as on a dark section. There is no setting for all the links of a site.

**A mail address is not in the page as you wrote it.** The link has no address until the visitor presses it, moves the focus to it or types on it, and a link whose words are the address reads `hello [at] example.org` until then. This keeps the address from programs that collect them. With scripts off the link does nothing. No setting turns it off, so use words such as "Write to us" where the look matters. Only an address with a subject, `{ "url": "mailto:hello@example.org?subject=Order" }`, stands in the page as written.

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

- **A row stacks on a phone.** At 600 pixels and narrower a `row` becomes a column, and `direction` in `base` does not stop it. To keep a toolbar or a logo beside its menu, write `"phone": { "direction": "row" }`. A row with `as: "nav"` wraps instead. A site with `"centreMaxWidth": true` in `site.json`, which `culm init` writes, keeps its rows: there, a row stacks only where a layer says so. A [surface](app/surfaces.md) stacks them unless its document sets `centreMaxWidth`.
- **A picture made by `culm render` follows the same layers.** `--size 600x800` is a phone. Give the rows a `phone` direction, or draw larger.
- **A side header folds at 900 pixels**, which is none of the layers. To change its children there, set `queryWidth` on the header's block and `atWidth` on them.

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
