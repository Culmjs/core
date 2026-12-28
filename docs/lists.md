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

The build writes which layers hold on the row, so a page needs no script for it, and every row shares one class. On a surface a change of the data changes the same element, so the focus stays where it is.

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

`order` is a block outside the list with a `live` setting that sends the value: `"live": { "source": "order", "load": "trigger", "send": { "loaf": { "value": "loaf" } } }`. The two triggers run in order, so what is sent is the row that was pressed. The field has the type of the value; in a list inside a row, `"outer": 1` reads the row around it.
