# Lists and rows

A list, a table or a grid with `repeat` shows one block for each row of a data source. This page is about what a row can do: look different by its data, act on its own values, and be found, sorted and opened. How rows are declared and bound is in the [overview](overview.md#data); a list filled in the browser is in [live data](app/live-data.md).

The examples read these rows, in `data/loaves.json`:

```json file=data/loaves.json
{
  "fields": {
    "name": "text",
    "sort": "text",
    "left": "number",
    "sold": "boolean"
  },
  "rows": [
    { "name": "Seeded rye", "sort": "Rye", "left": 4, "sold": false },
    { "name": "White tin", "sort": "Wheat", "left": 0, "sold": true }
  ]
}
```

## Dress a row by its data

A layer of `style.when` may follow a field of the row, `item.<field>`, as it follows a state.

```json file=pages/breads.json
{
  "id": "breads",
  "title": "Breads",
  "slug": "/breads",
  "root": {
    "kind": "column",
    "children": [
      {
        "id": "shelf",
        "kind": "list",
        "repeat": { "source": "loaves" },
        "children": [
          {
            "id": "bread",
            "kind": "column",
            "style": {
              "base": { "bg": "bg", "padding": [12, 12, 12, 12] },
              "when": [
                {
                  "state": "item.sort",
                  "is": "Rye",
                  "decl": { "bg": "accentSoft" }
                },
                { "state": "item.left", "is": 0, "decl": { "opacity": 0.6 } }
              ]
            },
            "children": [
              {
                "id": "choose",
                "kind": "button",
                "props": { "label": "Choose" },
                "bind": { "disabled": { "from": "item", "field": "sold" } }
              }
            ]
          }
        ]
      }
    ]
  }
}
```

- The field is one of the nearest row. `is` is a text of 1 to 100 characters, a number or a boolean, of the type of the field, and is compared exactly. For a `list` field it means "holds".
- Any block of the row may have such a layer, with `hover`, `dark`, `darkHover` and `hidden` as in any layer.
- A `button` takes `disabled`, `current` and `pressed` from a field that is true or false.

For rows that are in the page, the build writes which layers hold, so it needs no script, and every row shares one class. The rows of a [live list](app/live-data.md) are dressed in the browser before they are seen, by one more script, `rows.js` (its size is in the build's report as `rows`, and it does not count against `appScripts`). On a surface a change of the data changes the same element, so the focus stays where it is.

## A row's button knows its row

A click may set a [site value](app/live-data.md#site-values) from the row the button is in: `to` takes a field in place of a fixed value.

```json fragment
{
  "id": "choose",
  "kind": "button",
  "props": { "label": "Choose" },
  "on": [
    {
      "on": "click",
      "do": { "value": "loaf", "to": { "from": "item", "field": "name" } }
    },
    { "on": "click", "do": { "load": "order" } }
  ]
}
```

`order` is a block outside the list with a `live` setting that sends the value: `"live": { "source": "order", "load": "trigger", "send": { "loaf": { "value": "loaf" } } }`. The two triggers run in order, so what is sent is the row that was pressed. The field has the type of the value; in a list inside a row, `"outer": 1` reads the row around it. In a live list it works on a click, and where the row has no such field the value is emptied.

On a site that changes its pages in place, the first step to a page with `rows.js` loads that page in full, and the build says so.

## What repeats

`repeat` goes on a `list`, a `table` or a `grid`. A list and a grid hold one block, which is drawn once for each row; a table repeats its last row. A grid that repeats is written as a list (`ul` and `li`) laid out as the grid, so a screen reader hears how many items it has. What it holds is a box, a row, a column or a grid.

`chunk` on any of the three is how many rows a `more` button shows at a time, and `showFirst` draws only those at first.

## A menu or a dialog in each row

A block with a `layer` may sit in a row, beside the button that opens it. Each row then has its own, and the browser opens it with no script. An `anchor` places it against the button of its row.

```json fragment
[
  {
    "id": "more",
    "kind": "button",
    "props": { "label": "More", "opens": "menu", "command": "toggle-popover" }
  },
  {
    "id": "menu",
    "kind": "column",
    "props": { "layer": "popover-auto" },
    "style": { "base": { "anchor": { "side": "bottom", "align": "end" } } },
    "children": []
  }
]
```

The button and the layer go in the same row. Everything in a layer counts toward the 2,000 elements of a page, once for each row, so a long list shares one layer instead. A live list has no layer in its row.

## One sheet for every row

A long list shares one dialog or popover. `each` on a block with a `layer`, outside every list, names the source whose rows open it, and the blocks inside read the row whose button was pressed.

```json fragment
{
  "id": "sheet",
  "kind": "column",
  "each": "fleet",
  "props": { "layer": "dialog", "closedBy": "any" },
  "children": [
    {
      "id": "sheethead",
      "kind": "text",
      "props": {
        "level": "h2",
        "runs": [
          { "text": "Bus " },
          { "text": "", "bind": { "from": "item", "field": "bus" } }
        ]
      }
    },
    {
      "id": "sheetclose",
      "kind": "button",
      "props": { "label": "Close", "opens": "sheet", "command": "close" }
    }
  ]
}
```

The button sits in a row of a list or table that repeats the same source, in the page or live: `"props": { "label": "Details", "opens": "sheet", "command": "show-modal" }`.

- **What follows the row:** the words and link of a text run, a button's `label` and `link`, an image's `src`, `alt` and `link`, the `link` of a row, column or box, `when` layers on `item.<field>`, and a button's `disabled`, `current` and `pressed`. A button in the sheet may set a site value from the row too.
- **What a row carries:** each row of the page holds the fields the sheet reads, and no others, in a `data-r` attribute. Anyone can read them there, as they can in the sheet.
- **A list in the sheet:** the sheet cannot repeat a list of its row. Let the row's button set a site value and `load` a live list inside the sheet that sends it.
- **With scripts off** the button does nothing. A page that must work without scripts puts a layer in each row.
- An `anchor` needs one button, so a sheet that every row opens has none.

The operation that sets it is `bindData`, with `each` beside `repeat`; in JSX it is `each="fleet"`.

## A field outside a form

A search box or a tick box that moves something on the page needs no form around it. Give it a `change` trigger:

```json fragment
{
  "id": "find",
  "kind": "field",
  "props": { "input": "search", "label": "Search", "key": "q" },
  "on": [{ "on": "change", "do": { "value": "q", "from": "q" } }]
}
```

`from` then names the field's own `key`. Such a field posts nothing and has no `name` in the page. A radio group keeps one, `r-` and the field's id, so in a repeated row a choice in one row leaves the others alone. In the row of a live list a radio group needs a form, or is a select. A field that nothing uses is refused outside a form.
