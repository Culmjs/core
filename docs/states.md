# States, tabs and dialogs

A block may hold a state: a name and the values it can have. A button changes the state, and blocks look different while it has a value. This is how a page gets a toggle, a set of tabs or a form in steps, with no code of its own.

The JSON on this page is built by a test. The same nodes work in a page file, a piece, a block, an MCP `write` and, but for the dialogs and popovers, on a surface.

## A state

```json node
{
  "id": "more",
  "kind": "column",
  "state": [{ "name": "details", "values": "on-off", "initial": "off" }],
  "children": [
    {
      "id": "press",
      "kind": "button",
      "props": { "label": "Ingredients" },
      "on": [{ "on": "click", "do": { "toggle": "details" } }]
    },
    {
      "id": "list",
      "kind": "text",
      "props": { "runs": [{ "text": "Rye flour, water, salt." }] },
      "style": {
        "base": { "hidden": true },
        "when": [
          { "state": "details", "is": "on", "decl": { "hidden": false } }
        ]
      }
    }
  ]
}
```

Three keys do the work.

**`state`** is a list of at most 8 states. The block that holds one, and everything inside that block, can read it and change it. Nothing outside can, so put the state on a block around both the button and what it changes. The one exception is a state on the header's top block: the whole site can read it and change it.

| Key       | Value                                                                                                           |
| --------- | --------------------------------------------------------------------------------------------------------------- |
| `name`    | Lower-case letters, digits and `-`, at most 32. A few words are taken, such as `open`, and the build names them |
| `values`  | A list of such words, or `"on-off"` for the two values `on` and `off`                                           |
| `initial` | The value it has when the page loads                                                                            |
| `follows` | Optional: the `id` of a [field that gives its value](forms.md#a-question-that-depends-on-an-answer)             |
| `lasts`   | Optional: how many ms, 3000 to 60000, any other value stays before the state goes back to `initial`             |

**`on`** is a list of triggers. Each says when, in `on`, and what, in `do`.

| `do`                                              | Does                                                                                               |
| ------------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| `{ "set": "plan", "to": "year" }`                 | Gives a state a value                                                                              |
| `{ "toggle": "details" }`                         | Turns an `on-off` state over                                                                       |
| `{ "step": "page", "by": 1, "over": ["a", "b"] }` | Goes to the next value, or with `-1` to the one before. `over` repeats all the values of the state |

The `on` of a trigger is `click`, `hover`, `enter-view`, `leave-view` or `submit`. A `click` goes on a button and a `submit` on a form. Two more go with one action each: `scroll` with `progress`, and `change`, on a field, with `value`, `clear`, `load`, `filter` or `sort`. The other actions (scroll to a block, play a video, filter a list, change the colour scheme) are in the [overview](overview.md#nodes).

**`style.when`** is a list of layers. Each applies while a `state` has the value `is`. Its `decl` takes the keys that `base` takes, and `hover`, `dark` and `darkHover` beside `decl` apply on top of it. A layer may also follow a field of a repeated row, `item.<field>`: see [lists and rows](lists.md). To show a block with a state, hide it in `base` and set `hidden: false` in the layer.

**`props` in such a layer** changes what the block says. A text takes `runs` there and a button takes `label`, and `decl` may then be left out:

```json node
{
  "id": "offer",
  "kind": "column",
  "state": [
    { "name": "bill", "values": ["month", "year"], "initial": "month" }
  ],
  "children": [
    {
      "id": "yearly",
      "kind": "button",
      "props": { "label": "Pay by the year" },
      "on": [{ "on": "click", "do": { "set": "bill", "to": "year" } }]
    },
    {
      "id": "price",
      "kind": "text",
      "props": { "runs": [{ "text": "£12 a month" }] },
      "style": {
        "when": [
          {
            "state": "bill",
            "is": "year",
            "props": { "runs": [{ "text": "£120 a year" }] }
          }
        ]
      }
    }
  ]
}
```

Every wording is in the page and CSS shows one, so it works with scripts off and a screen reader hears only the one that shows. Words that come from data, and a text a motion splits, cannot change this way.

Two more props go in such a layer. `disabled`, `true` or `false`, is for a field and for a button with no link: `{ "state": "colour", "is": "moss", "props": { "disabled": true } }` on the button of a size serves every colour with one row of sizes. `current` is for a button and a text, and marks the step or the page the visitor is on. A later layer wins over an earlier one and over the node's own `props`. These two need a script, so a surface refuses them; with scripts off the page keeps what holds for the `initial` value.

A [motion](motion.md) may also start on a state.

Buttons side by side that `set` one state, one button for each of its values, are a choice, and a screen reader hears which one is chosen (`aria-pressed`). You write nothing for it. Buttons side by side that each set one text or boolean site value to a different word are a choice too. The [overview](overview.md#nodes) says when buttons are not such a choice.

A button that `toggle`s a state says that it opens something (`aria-expanded`), and Escape turns the state off again. For a button that is simply on or off, write `"pressed": true` or `false` in its `props`: it then says whether it is pressed, and Escape leaves it alone, unless another toggle of the same state has no `pressed`. Its `current` layer is its look while it is on.

## Words that are said when they change

A screen reader does not notice that a price or a message changed. `"announce": true` in the `props` of a text, row, column, grid or box has it say the block's words each time those that show change. It waits its turn and takes no focus. (`alert` interrupts and takes the focus: use it for what went wrong. For words that only come and go in a block that stays, [`role: "status"`](nodes.md#the-kinds) needs no script.)

With `lasts` on the state, a message leaves by itself:

```json node
{
  "id": "app",
  "kind": "column",
  "state": [
    { "name": "saved", "values": "on-off", "initial": "off", "lasts": 6000 }
  ],
  "children": [
    {
      "id": "keep",
      "kind": "button",
      "props": { "label": "Keep this" },
      "on": [{ "on": "click", "do": { "set": "saved", "to": "on" } }]
    },
    {
      "id": "toast",
      "kind": "row",
      "props": { "announce": true },
      "style": {
        "base": { "hidden": true },
        "when": [{ "state": "saved", "is": "on", "decl": { "hidden": false } }]
      },
      "children": [
        {
          "id": "toastwords",
          "kind": "text",
          "props": { "runs": [{ "text": "Kept" }] }
        }
      ]
    }
  ]
}
```

Setting the state again starts its time again. The time waits while the pointer or the focus is in a block of it that has `announce`, and while the tab is hidden. A live form opens such a message with `{ "show": "saved", "is": "on" }`. Put `announce` around a live list, not in its row. Both need a script, and a surface, which announces its own changes, refuses them.

## Tabs

A set of tabs is a state, a list with one button for each value, and one panel for each value. The three `tabs` words tell a screen reader what the parts are, and give the arrow keys their work.

```json node
{
  "id": "plans",
  "kind": "column",
  "state": [
    { "name": "plan", "values": ["month", "year"], "initial": "month" }
  ],
  "style": { "base": { "gap": 16 } },
  "children": [
    {
      "id": "tablist",
      "kind": "row",
      "props": { "tabs": "list" },
      "style": { "base": { "gap": 8 }, "phone": { "direction": "row" } },
      "children": [
        {
          "id": "tabmonth",
          "kind": "button",
          "props": { "tabs": "tab", "label": "Monthly" },
          "on": [{ "on": "click", "do": { "set": "plan", "to": "month" } }],
          "style": {
            "when": [
              { "state": "plan", "is": "month", "decl": { "bg": "accentSoft" } }
            ]
          }
        },
        {
          "id": "tabyear",
          "kind": "button",
          "props": { "tabs": "tab", "label": "Yearly" },
          "on": [{ "on": "click", "do": { "set": "plan", "to": "year" } }],
          "style": {
            "when": [
              { "state": "plan", "is": "year", "decl": { "bg": "accentSoft" } }
            ]
          }
        }
      ]
    },
    {
      "id": "panelmonth",
      "kind": "column",
      "props": { "tabs": "panel" },
      "style": {
        "base": { "hidden": true },
        "when": [
          { "state": "plan", "is": "month", "decl": { "hidden": false } }
        ]
      },
      "children": [
        {
          "id": "pricemonth",
          "kind": "text",
          "props": { "runs": [{ "text": "12 euros a month" }] }
        }
      ]
    },
    {
      "id": "panelyear",
      "kind": "column",
      "props": { "tabs": "panel" },
      "style": {
        "base": { "hidden": true },
        "when": [{ "state": "plan", "is": "year", "decl": { "hidden": false } }]
      },
      "children": [
        {
          "id": "priceyear",
          "kind": "text",
          "props": { "runs": [{ "text": "120 euros a year" }] }
        }
      ]
    }
  ]
}
```

- The list is a `row`, `column` or `box` with `"tabs": "list"`.
- A tab is a `button` with `"tabs": "tab"` and exactly one click that sets the state.
- A panel is a `row`, `column` or `box` with `"tabs": "panel"`, hidden in `base`, with one `when` layer that shows it.
- The state sits on a block around all of them.
- `style.current` of a tab is how it looks while its panel is open.

## Dialogs and popovers

A `free`, `box`, `row` or `column` with a `layer` is closed when the page loads and opens over the page. A button names it in `opens` and says what to do in `command`. No state is needed.

```json node
{
  "id": "visit",
  "kind": "column",
  "children": [
    {
      "id": "open",
      "kind": "button",
      "props": {
        "label": "Opening hours",
        "opens": "hours",
        "command": "show-modal"
      }
    },
    {
      "id": "hours",
      "kind": "column",
      "props": { "layer": "dialog", "closedBy": "any" },
      "style": { "base": { "padding": 24, "gap": 16 } },
      "children": [
        {
          "id": "hourstitle",
          "kind": "text",
          "props": { "level": "h2", "runs": [{ "text": "Opening hours" }] }
        },
        {
          "id": "hoursclose",
          "kind": "button",
          "props": { "label": "Close", "opens": "hours", "command": "close" }
        }
      ]
    }
  ]
}
```

| `layer`          | What it is                                                 | `command`                                        |
| ---------------- | ---------------------------------------------------------- | ------------------------------------------------ |
| `dialog`         | Covers the page until it is closed                         | `show-modal`, `close`                            |
| `popover-auto`   | Lies over the page. A press outside it or Escape closes it | `toggle-popover`, `show-popover`, `hide-popover` |
| `popover-manual` | Lies over the page until a button closes it                | The same                                         |

A dialog needs a name for a screen reader: a heading inside it, or `labelledBy` with the id of a text.

`closedBy` is for a dialog: `any` (a press outside it, or Escape), `closerequest` (Escape) or `none` (only its own buttons, so it must hold one that closes it). `style.base.anchor` puts a popover beside its button, and `style.open` is how a layer looks while it is open. All of it is in the [overview](overview.md#nodes).

A surface has no layers: it refuses `layer`, `opens` and `command`.
