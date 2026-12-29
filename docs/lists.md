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
- A question that such a layer hides, or a block with questions in it, is not asked: it is not sent, and `required` does not hold the form back until the row shows it. On a [surface](app/surfaces.md) a required checkbox or switch is a consent and still does.
- Any kind with a `tip` takes it from a field, `"bind": { "tip": { "from": "item", "field": "name" } }`: the tooltip and the description a screen reader reads, cut at 120 characters, and none where the field is empty. A chart or another `shape` takes its `label` so, but not in a live list.

For rows that are in the page, the build writes which layers hold, so it needs no script, and every row shares one class. The rows of a [live list](app/live-data.md) are dressed in the browser before they are seen, by one more script, `rows.js` (its size is in the build's report as `rows`, and it does not count against `appScripts`). On a surface a change of the data changes the same element, so the focus stays where it is.

## A row's button knows its row

A click may set a [site value](app/live-data.md#values-and-their-three-lifetimes) from the row the button is in: `to` takes a field in place of a fixed value.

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

`order` is a block outside the list with a `live` setting that sends the value: `"live": { "source": "order", "load": "trigger", "send": { "loaf": { "value": "loaf" } } }`. The two triggers run in order, so what is sent is the row that was pressed. The field has the type of the value; in a list inside a row, `"outer": 1` reads the row around it. In a live list and in a [sheet](#one-sheet-for-every-row) it works on a click.

A button with a `link` takes its row too: by a click, by Enter, and by a middle click, which opens the link in a new tab. A new tab sees the value only where it is kept for `visits`; with `tab` or `view` it starts with none. The browser's own menu ("Open in new tab") presses nothing, so the page it opens has the value of an earlier press; put the row in the address where that matters. A live row's button is off until `rows.js` has given it its row, and with no script there are no live rows. If that file does not arrive, the button stays off and its link does nothing; in a row of the page the same press does nothing where `live.js` did not arrive. Only where neither file arrived is the link of a row of the page followed without its actions.

A press that sets a value from a row empties, at once, each live list that sends this value, and it stays empty if the answer fails: the rows of one row never stand under the name of another. A value set in any other way leaves the old rows until the answer. This takes `rows.js`, which a page has for one of the settings on this page of the guide; a page that only sets values from its own rows, with buttons and no links, does not load it. While a `POST` that sends the value is on its way, a press that would change the value does nothing. Until the answer comes such a button has `aria-disabled="true"`, which a screen reader says, and wears its `disabled` layer: `"style": { "disabled": { "opacity": 0.5 } }`.

In a row whose field holds nothing of that type (it is missing, `null`, or a word where the value is a number) the button is switched off and that click does nothing: with the value left out, what the click loads would be sent for the row pressed before. An empty text is a text. For rows that are in the page the build says in how many rows; for a live row the browser's console names the field.

**Send ids as text.** A number past 9007199254740991 (2^53 - 1) loses its last digits in a browser, so it would name another row: a row with such a number has its button switched off, whether the site value is a number or a text. `"id": "9007199254740993"` with a value of type `text` is sent as it is.

In a row that is in the page the field may hold 200 characters, as a fixed value may. A longer one is never cut, since a cut id could name another row: that row's button is switched off in the same way. A mail address that a button sets as a site value stands in the page with `%40` for its `@`, which a program that decodes addresses can find: set an id instead.

A link in a row whose value cannot be sent becomes a button that is off; in a live row it stays a link, is said to be off (`aria-disabled`, with the `disabled` layer of the button) and is not followed. A [`when` entry](states.md) with `disabled` switches the buttons of the other rows only.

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

A long list shares one dialog or popover. `each` on a block with a `layer`, outside every list, names the source whose rows open it, and the blocks inside read the row whose button was pressed. It may stand inside another block with `each`: one that is to open over a dialog must, as a dialog switches off all that is outside it. It reads the row of its own button only, not that of the block around it. The button that opens it is in a row, also when the layer is in the header or the footer.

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

The button sits in a row of a list or table that repeats the same source, in the page or live: `"props": { "label": "Details", "opens": "sheet", "command": "show-modal" }`. Take `show-popover` for a popover: `toggle-popover` on the button of a second row closes it.

- **What follows the row:** the words and link of a text run, a button's `label` and `link`, an image's `src`, `alt` and `link`, the `link` of a row, column or box, `when` layers on `item.<field>`, and a button's `disabled`, `current` and `pressed`. A button in the sheet may set a site value from the row too.
- **What a row carries:** each row of the page holds the fields the sheet reads, and no others, in a `data-r` attribute. Anyone can read them there, as they can in the sheet; a mail address among them is written so that a program that collects addresses from pages does not find it, as in a link.
- **A list in the sheet:** the sheet cannot repeat a list of its row. Let the row's button set a site value and `load` a live list inside the sheet that sends it. When that value changes, the list is empty and `loading` until the answer for the new row comes, and stays empty if it fails, so give it words for `loading` and `error` ([states of a live node](app/live-data.md)). A live list beside the sheet that sends the value does the same.
- **A form or a `POST` in the sheet:** opened from another row it is as at first (`loading`, and its fields as built), so "Booked" is said of the row that was booked. While a `POST` of the sheet is on its way, no other row opens the sheet, and their buttons say so (`aria-disabled`, and their `disabled` layer). What a reply stored in a site value stays: `clear` it in the click that opens the sheet.
- **What was typed in a form of the sheet** is there when the same row opens it again. Once another row has opened it, the words are gone, for the first row too, also when a `POST` failed. A site value that a field of the form set then goes back as well, with its copy kept for later visits: it is what the field shows, or its first value where the field is not asked or is an empty number. This holds wherever the page uses the value: a list outside the sheet that sends it asks once more. A value the visitor did not change in the form stays, and so does the text of a field outside a form.
- **A sheet that uses no field of its row** is the same for every row: it is not emptied when another row opens it. Where the button sets a site value from its row and a form in the sheet sends that, the words typed for one row go with the value of the next: let the sheet show a field of its row, and it is emptied.
- **The same row:** a row of a live list is known by the [`key` of its source](plug-ins.md), so a new price does not lose what was typed. Give each row a key of its own: two live rows with the same key are one row to the sheet, and words typed for one stand in the other. With no `key`, a live row whose data changed counts as another one. A row of the page is always itself.
- **On hover** a sheet does not open: `openOn` goes with a popover of the row's own.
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

## Filter by a field

`filter` works on a `list`, a `table` or a `grid` whose rows are in the page. A button with only `{ "filter": "<list>" }` keeps the rows that have its `tag`. With a `field`, or on a form field, the row's data is compared.

```json fragment
[
  {
    "id": "find",
    "kind": "field",
    "props": { "input": "search", "label": "Search buses" },
    "on": [
      {
        "on": "change",
        "do": { "filter": "buses", "field": ["bus", "model", "route"] }
      }
    ]
  },
  {
    "id": "faulty",
    "kind": "field",
    "props": { "input": "checkbox", "label": "Faults" },
    "on": [
      {
        "on": "change",
        "do": { "filter": "buses", "field": "status", "is": "Fault" }
      }
    ]
  },
  {
    "id": "most",
    "kind": "field",
    "props": {
      "input": "range",
      "label": "Charge up to",
      "min": 0,
      "max": 100,
      "value": 100
    },
    "on": [
      {
        "on": "change",
        "do": { "filter": "buses", "field": "charge", "bound": "max" }
      }
    ]
  }
]
```

| Key     | Value                                                                                     | When it is left out                                           |
| ------- | ----------------------------------------------------------------------------------------- | ------------------------------------------------------------- |
| `field` | A field of the row. A `search` or `text` field also takes a list of 1 to 8                | A search reads the words of the row, not those of its buttons |
| `is`    | The text, number or boolean the field must be; it goes with a button or a tick box        | A button shows every row; a tick box asks `true`              |
| `bound` | `"min"` or `"max"`, for a `number`, `range` or `date`: the least or the most the field is | Required there                                                |

- **Tick boxes of one field add up:** Fault or Charging. Everything else narrows, a `tag` too.
- **A `select` or a `radio`** keeps the rows whose field is the chosen option. A select's `placeholder` is its empty choice, which keeps every row.
- **A search** finds every typed word, in any order, without regard to capitals or accents; "strasse" finds "Straße". Persian typed with the ي and ك of an Arabic keyboard is found, and the other way, with or without the zero-width non-joiner. Digits are compared as they are written: "12" does not find "۱۲".
- **Buttons with the same `field`** are one choice, and the chosen one is `aria-pressed`.
- A `date` compares the day: a field such as `2026-03-01T10:00` is in the first of March.
- An empty or disabled field does not filter. A row without the field fails a bound.
- A new filter starts `more` and `turn` again at the first rows.
- A row carries the fields that are compared, and no others, in its `data-r` attribute, where anyone can read them.

A live list is filtered by its backend: keep the choice in a site value and send it ([live data](app/live-data.md)).

## Sort

`{ "sort": "buses", "field": "charge" }` on a button sorts up at the first press and turns the order round at the next. With `"dir": "asc"` or `"desc"` the button is one fixed order and is `aria-pressed` while it holds, so it takes no `pressed` of its own. In a header cell of the table such a button gives the cell its `aria-sort`.

On a `select`, `{ "on": "change", "do": { "sort": "buses" } }` takes the order from the chosen option, whose `value` is a field, or a field and ` desc`: `"charge desc"`. The empty choice is the order the page was built in. When a button sorts the list, the select says that order, or its empty choice where it has no option for it.

Numbers sort as numbers and the rest by the page's language. A row without the field is last both ways, and equal rows keep the built order. The build reads no language data, so that the same rows give the same page on every computer; its `repeat.sort` comes near that order: capitals and accents make no difference, "N2" stands before "N10", and the letters at the end of the Swedish, Finnish, Danish, Norwegian, Faroese, Icelandic, Estonian and Persian alphabets stand there. The Cyrillic letters stand in their order, and the parts of a version ("1.10.0") go by their size. A letter with a mark that has a place of its own inside the alphabet, such as ñ in Spanish, ö in Turkish, ł in Polish, á in Icelandic or ž in Estonian, is built beside the letter it is made from, and the first press on a sort button moves it to its place. A text with one decimal point is built as a decimal ("1.25 kg" before "1.9 kg"), and a press compares the digits after the point as a whole number, so it puts "1.9 kg" first; give such a column a number field. A [surface](app/surfaces.md) sorts texts by their characters. The rows move in the page itself, so reading and Tab order follow.

A table that is filtered, sorted, or shown a few rows at a time has one row above the one it repeats, its header, or none.

A `turn` button on a table needs its `chunk`. From its last full window it goes back to the first rows; a list and a grid show the first row after the last.

When the server sorts, as it does for a live list, the header cell says the order with `sorted`: `"asc"` or `"desc"`, or the site value that holds the order.

```json fragment
{ "props": { "sorted": { "value": "sort", "asc": "eta", "desc": "eta-late" } } }
```

`asc` and `desc` are the texts the value has when this column is sorted up or down; one of them is enough. The page is built as the value starts. The plain form needs no script and works on a surface.

## Count the rows

A run of a text counts the rows of a list: `shown` those that show, `total` all of them.

```json fragment
{
  "runs": [
    {
      "text": "",
      "bind": { "from": "list", "list": "buses", "field": "shown" }
    },
    { "text": " of " },
    {
      "text": "",
      "bind": { "from": "list", "list": "buses", "field": "total" }
    },
    { "text": " buses" }
  ]
}
```

A filter, a sort or a count of a list that is itself inside a row sits in that row, since each row has its own. The build writes the numbers. The text is a `role="status"`, so a screen reader hears each new count.

Nothing on the page says by itself that no row matches: the count reads 0. With scripts off every row shows in the built order (a list with `showFirst` its first rows), and the fields and buttons do nothing. A surface refuses `filter` and `sort`: its server sends the rows.
