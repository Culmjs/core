# Forms

A form posts in one of two ways.

- **A static form** posts to an address as every HTML form does, and the visitor leaves the page for the answer. It works with scripts off.
- **A live form** sends its fields to a web service from the page, and the page shows the answer.

The files on this page are built by a test. The server that takes the answers is yours: Culm builds files and runs nothing.

## A static form

```jsonc file=culm.json
{
  "out": "dist",
  // the formId of a form, and where it posts
  "forms": { "Order": "https://forms.example.org/order" },
}
```

```jsonc file=pages/order.json
{
  "id": "order",
  "title": "Order",
  "slug": "/order",
  "root": {
    "kind": "column",
    "children": [
      {
        "id": "orderform",
        "kind": "form",
        "props": { "formId": "Order" },
        "style": { "base": { "gap": 16 } },
        "children": [
          {
            "id": "email",
            "kind": "field",
            "props": {
              "name": "email",
              "input": "email",
              "label": "Email",
              "required": true,
              "hint": "We write once, when your bread is ready.",
              "autocomplete": "email",
            },
          },
          {
            "id": "loaf",
            "kind": "field",
            "props": {
              "input": "select",
              "post": "loaf",
              "label": "Bread",
              "placeholder": "Choose one",
              "required": true,
              "options": [
                { "value": "rye", "label": "Rye" },
                { "value": "wheat", "label": "Wheat" },
              ],
            },
          },
          {
            "id": "count",
            "kind": "field",
            "props": {
              "input": "number",
              "post": "count",
              "label": "How many",
              "min": 1,
              "max": 12,
            },
          },
          { "id": "send", "kind": "button", "props": { "label": "Order" } },
        ],
      },
    ],
  },
}
```

- `formId` is a name you choose. A form with none is `Contact`.
- The address is `https:`, a path of the site such as `/send`, or `http://localhost` for a test. A form with no address posts to its own page, which a file host does not answer. `culm build` and `culm check` name such a form.
- The request is a `POST` with the fields, `form` (the `formId`) and `website`, a field no visitor sees. Drop a request where `website` is filled: a robot did it.
- A field posts under its `post` name. With none, it posts as `email`, `message`, `subject` or `name`, by its `name` setting. Give each field a `post` name when a form has more than those four.

To show what was wrong after a post, let the server answer with a page that says so. Culm has no page of its own for it. `validate: "server"` on the form turns the checks of the browser off, and `error` on a field prints a sentence under it. See [the notes on `state` and `on`](overview.md#nodes).

A form cannot be inside another form, also when a piece brings it or a piece has its slot in a form: HTML has no such thing, and the browser would end the outer form where the inner one ends.

## A live form

This form sends an address to a service, shows a thank-you when it is taken, and shows the service's own sentence when it is not. Put these keys in `site.json`:

```jsonc add=site.json
{
  "backends": [{ "name": "api", "url": "https://api.example.org" }],
  "liveSources": [
    {
      "name": "signup",
      "backend": "api",
      "path": "/signup",
      "method": "POST",
    },
  ],
  "values": [{ "name": "why", "type": "text", "initial": "", "keep": "view" }],
}
```

```jsonc file=pages/news.json
{
  "id": "news",
  "title": "News",
  "slug": "/news",
  "root": {
    "kind": "column",
    "children": [
      {
        "id": "signup",
        "kind": "form",
        "state": [{ "name": "sent", "values": "on-off", "initial": "off" }],
        "live": {
          "source": "signup",
          "load": "submit",
          "send": { "email": { "field": "email" } },
          "then": [{ "show": "sent", "is": "on" }, { "clear": "why" }],
          "else": [{ "store": "why", "field": "error" }],
        },
        "children": [
          {
            "id": "address",
            "kind": "field",
            "props": {
              "key": "email",
              "input": "email",
              "label": "Email",
              "required": true,
            },
          },
          { "id": "join", "kind": "button", "props": { "label": "Join" } },
          {
            "id": "thanks",
            "kind": "text",
            "props": { "runs": [{ "text": "Thank you. We will write." }] },
            "style": {
              "base": { "hidden": true },
              "when": [
                { "state": "sent", "is": "on", "decl": { "hidden": false } },
              ],
            },
          },
          {
            "id": "refused",
            "kind": "text",
            "props": {
              "runs": [
                { "text": "", "bind": { "from": "value", "field": "why" } },
              ],
            },
          },
        ],
      },
    ],
  },
}
```

- A field takes a `key`, and `send` names it: `{ "email": { "field": "email" } }` posts `{"email": "…"}` as JSON.
- `then` runs after an answer from 200 to 299. `else` runs after any other. The service sends its reason as JSON, here `{"error": "That address is not valid."}`, and the page writes it as text.
- The service must answer from its own address with the CORS headers a browser asks for, unless it is on the site's own address.

Everything a live form can do, and what it refuses, is in [live-data.md](app/live-data.md).

## Fields

| `input`                              | The visitor gives                 | More settings                                                                 |
| ------------------------------------ | --------------------------------- | ----------------------------------------------------------------------------- |
| `text` (or none)                     | A line of text                    | `placeholder`, `value`, `autocomplete`                                        |
| `email`, `tel`, `search`, `password` | The same, with the right keyboard | The same. A `password` takes no `value`                                       |
| `number`                             | A number                          | `min`, `max`, `step`, and `value` as text: `"2"`                              |
| `range`                              | A number, on a slider             | `min`, `max`, `step`, `orientation`, and `value` as a number: `2`             |
| `date`                               | A day                             | `min` and `max` as `YYYY-MM-DD` or `"today"`, `step` in days, `days`, `value` |
| `time`                               | A time of day                     | `min` and `max` as `HH:MM` (or `HH:MM:SS`), `step` in seconds, `value`        |
| `select`, `radio`                    | One of a list                     | `options`, `value`                                                            |
| `checkbox`, `switch`                 | Yes or no                         | `checked`                                                                     |
| `file`                               | A file                            | `fileTypes`, `multiple`, `icon`                                               |

A field with `"name": "message"`, and `text` or no `input`, is a box of several lines, and `rows` says how many.

Every field takes `label`, `required`, `disabled`, `hint` and `error`. A `hint` and an `error` are texts of at most 200 characters, printed under the field and read out with it. An `error` also marks the field as wrong, and `style.invalid` is how it then looks. The words a browser says of an empty or a wrong field can be set for each language, with `missing` and `wrong` in its [labels](folder-sites.md#sitejson).

The words of a radio's question are styled apart from its choices with `legend`: `"style": { "base": { "size": 16, "legend": { "size": 24, "weight": 700 } } }`. It takes `size`, `weight`, `color`, `font`, `lineHeight` and `letterSpacing`, in the layers that take `input`.

In a page that runs from right to left, `"dir": "ltr"` on a field sets the direction of what is typed, for a phone number or an email. A checkbox, a radio, a switch and a range have no text of their own and take none.

A `range` with a list as its `value` has a handle for each number, 2 to 10 of them: `"value": [20, 80]` for a lowest and a highest price. It needs `"style": { "base": { "appearance": "none" } }`. A form posts the numbers under one name, one after the other, and a live form sends a list. `"orientation": "vertical"` stands a range up, as long as the field's `height`.

A `file` field takes a file, or more with `"multiple": true`. `fileTypes` names what may be chosen, by the ending of the name or by media type: `".pdf,image/*"`. Its form must be a static one: it then posts as `multipart/form-data`, so check that your form service takes files. A live form sends JSON, which holds no file, so it takes no such field, and neither does a form with a live block inside it, which the page does not send; nor can a [tool](app/actions.md) or a [surface](app/surfaces.md) use it. The size and the kind of a file are for the server to check.

For a round button with a paper clip or a plus, take the browser's own button away and give an icon. The `placeholder` names it for a screen reader; with a `label` the words stand above it, or beside it with `"direction": "row"`:

```json fragment
{
  "id": "attach",
  "kind": "field",
  "props": {
    "input": "file",
    "post": "attachment",
    "placeholder": "Attach a file",
    "icon": "plus"
  },
  "style": {
    "base": {
      "appearance": "none",
      "input": { "width": 36, "height": 36 },
      "radius": 999
    }
  }
}
```

It does not show which file was chosen. A [state that follows the field](states.md) is `on` once there is one.

## A date

`min` and `max` of a `date` may be `"today"`, the visitor's own day, and `days` names the days of the week that can be chosen, 1 to 6 of `mon`, `tue`, `wed`, `thu`, `fri`, `sat` and `sun`:

```json fragment
{
  "kind": "field",
  "props": {
    "input": "date",
    "label": "Date",
    "post": "day",
    "min": "today",
    "days": ["tue", "wed", "sun"]
  }
}
```

Another day is refused with "Choose Tuesday, Wednesday, or Sunday.": the browser names the days in the page's language, and the [label](folder-sites.md#sitejson) `wrongDay` is the sentence, with `{days}` where they go. The browser's calendar cannot grey out a day of the week, so the visitor hears of it on choosing one. Both need a script: the server checks the day too, which it must for a page with scripts off.

`"calendar": "persian"` on a `date` puts three lists in place of the browser's control: day, month and year, with the names and digits of the page's language. The form still sends `YYYY-MM-DD`. The years run from `min` to `max`, or from 100 years back to 10 ahead, and a day outside `min`, `max`, `days` and `step` cannot be chosen. With scripts off, or in a browser that does not know the calendar, the browser's own control stays.

A `time` field uses the browser's native `<input type="time">` with 24-hour times from `00:00` to `23:59` (optional `:SS` and `.sss`; invalid times such as `24:00` are refused). With no `step` the browser takes whole minutes only, counted from `min`, else from `value`: set `"step": 1` for a time to the second. `"today"`, `days` and `calendar` apply to `date` fields only, so a `time` field never loads the date calendar or days script.

## A field that starts from data

`bind` fills a field: `value` on every field but a password, a checkbox and a switch, and `checked` on those last two.

```json fragment
{
  "id": "femail",
  "kind": "field",
  "props": { "input": "email", "post": "email", "label": "Email" },
  "bind": { "value": { "from": "value", "field": "email" } }
}
```

- **`"from": "value"`** follows a [site value](app/live-data.md). The field shows the value until the visitor changes the field; then it is the visitor's, until the form is reset. Where the field also sets the value (`on: "change"`), a reset gives the value back what it held before the visitor changed the field, unless something else has set it since. After a form was saved, a reset gives back what was saved. To fill a form with a saved record, load the record, `store` its fields in values, and bind each field to its value.
- **`"from": "item"` and `"from": "site"`** fill the field when the page is built, or when a surface is drawn: one checkbox for each row of a list, ticked where the row says so. A live list cannot fill the fields of its rows.

`checked` needs a field that is true or false. A `value` that is none of the options chooses nothing. A field takes `value` or a binding of it, not both. A required checkbox or switch takes no binding and no `"checked": true`, since only the visitor may tick it (a [surface](app/surfaces.md) refuses both too), and a secret fills no field. With scripts off the field holds the value's `initial`.

**Do not bind a box that means consent, even one that is not required.** Where the value has a `query`, a link ticks the box. Where it is kept for `visits`, another tab does.

## A question that depends on an answer

A [state](states.md) with `follows` takes its value from a field inside its block. A question is then hidden until the answer that asks for it.

```jsonc file=pages/street.json
{
  "id": "street",
  "title": "Close a street",
  "slug": "/street",
  "root": {
    "kind": "column",
    "children": [
      {
        "id": "streetform",
        "kind": "form",
        "props": { "formId": "Order" },
        "required": false,
        "state": [
          {
            "name": "closed",
            "values": ["none", "yes", "no"],
            "initial": "none",
            "follows": "fclose",
          },
        ],
        "children": [
          {
            "id": "fclose",
            "kind": "field",
            "props": {
              "input": "radio",
              "post": "closed",
              "label": "Do you want it closed to cars?",
              "options": [
                { "value": "yes", "label": "Yes, for part of the day" },
                { "value": "no", "label": "No, traffic can pass" },
              ],
            },
          },
          {
            "id": "hours",
            "kind": "field",
            "props": {
              "post": "hours",
              "label": "Closing hours",
              "required": true,
            },
            "style": {
              "base": { "hidden": true },
              "when": [
                { "state": "closed", "is": "yes", "decl": { "hidden": false } },
              ],
            },
          },
          {
            "id": "streetsend",
            "kind": "button",
            "props": { "label": "Send" },
          },
        ],
      },
    ],
  },
}
```

| `follows` names                    | The value of the state                                            |
| ---------------------------------- | ----------------------------------------------------------------- |
| A radio or a select                | The value of the chosen option, or `initial` while none is chosen |
| A checkbox or a switch             | `on` or `off`                                                     |
| Any other field                    | `on` when it is filled and right, else `off`                      |
| A form, row, column, grid or a box | `on` when every field in it is right, else `off`                  |

A field that an answer hides does not count in the last row. A block that an answer hides is `off` itself, since nobody was asked what is in it.

The values of the state are values of the field's options, and one more for "none chosen". For the last three they are `"on-off"`. Nothing else can set such a state.

A question that hides gives no answer, so a third question that waits for it hides too, wherever the three stand in the form.

A state may not hide or disable what it waits for, itself or through another state: it would switch for ever, and validation refuses it. A field that shows when a block is right stands outside that block.

While the question is hidden its answer is not sent and not checked, even one that was typed before, and `required` counts only while it shows. A field that a button's state hides, such as one in another step, is sent as before. A form keeps its fields on the page, so write `"required": false` beside the `kind` of a form, or of a field, that a state may hide.

**With scripts off** the question still shows and hides by CSS after a radio, a select, a checkbox or a switch. The browser then sends the hidden field too:

| The hidden control                              | Before anyone answers it                            | After an answer that was then hidden |
| ----------------------------------------------- | --------------------------------------------------- | ------------------------------------ |
| A checkbox, a switch or a radio                 | Nothing                                             | What was ticked or chosen            |
| A text, message, number, date or time; a select | An empty value                                      | What was typed or picked             |
| `"input": "range"`                              | A number: its `value`, else the middle of its range | The number it was moved to           |

A `value` or `checked` on such a field is not in the page's HTML, or a ticked box would be sent as an agreement nobody gave. The script sets it when the question first shows; with scripts off the question starts empty. The browser does not count a `time`'s steps from a `value` set so, but from `min`, else from `00:00`: give a field that starts at `09:00:30` a `min`, or a `step` that reaches it. A range cannot be empty, so it keeps its `value`. A state that follows such a field therefore starts at "none chosen", or at `off`.

A visitor who goes on and then presses Back finds the form as they left it: a box they unticked stays unticked and a text they cleared stays empty, though a `value`, a `checked` or a `bind` would fill it. What they never touched starts as on a first visit, a choice made in advance too. On an iPhone this is lost when a script of your own replaces `history.state` after the visitor's last change: keep what is in it when you write to it.

So the server decides by the first answer whether to read the second, and checks that a required one is there. With scripts off a hidden question still counts as answered for a third one that waits for it: put the third inside the block that hides the second, and both hide. A state that follows a text field or a block stays at `initial`.

`{ "values": "on-off", "initial": "off", "follows": "step1" }`, where `step1` is the block of a step, is `on` when that step is filled in. A button waits for it with `disabled` in a [`when` entry](states.md#a-state). With scripts off that button is not disabled.

A [tool](app/actions.md) for such a form asks the question first, does not require the answer that may stay hidden, and says when it is asked.

A form in steps is a [state](states.md) with one block for each step. A button that moves it with `{ "step": …, "valid": true }` does so only when the fields that show are right.
