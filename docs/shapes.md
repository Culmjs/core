# Charts and shapes

A `shape` node draws its `geometry`: a chart, a diagram, a plain figure or a path. It becomes SVG in the page, with no script. This page lists every geometry and its keys. The JSON on it is built by a test.

## Charts

```json node
{
  "id": "output",
  "kind": "shape",
  "props": {
    "label": "Loaves baked: 280 in the first quarter, 910 in the last",
    "geometry": {
      "type": "chart",
      "chart": "bar",
      "labels": ["Q1", "Q2", "Q3", "Q4"],
      "series": [
        { "name": "Rye", "values": [120, 210, 260, 400], "color": "brand" },
        { "name": "Wheat", "values": [160, 250, 360, 510], "color": "muted" }
      ],
      "legend": true
    }
  },
  "style": { "base": { "width": "fill" } }
}
```

| `chart` | Draws                                                           |
| ------- | --------------------------------------------------------------- |
| `bar`   | A bar for each value. Several series stand side by side         |
| `line`  | A line through the values of each series                        |
| `area`  | A line with the space under it filled                           |
| `spark` | A small line with no axis and no grid, to stand beside a number |
| `donut` | A ring with a slice for each value of its one series            |

| Key          | Value                                                                                                                                |
| ------------ | ------------------------------------------------------------------------------------------------------------------------------------ |
| `series`     | 1 to 8 of `{ "values", "name"?, "color"? }`. `values` holds 1 to 64 numbers, `name` at most 40 characters                            |
| `labels`     | The words under the values, in order: at most 64 of at most 40 characters. For a donut, the names of the slices. A spark prints none |
| `legend`     | `true` prints the names of the series above the chart. A donut prints its `labels` beside the ring without it                        |
| `grid`       | `false` leaves out the lines and the numbers of the axis                                                                             |
| `colors`     | For a donut only: a colour for each slice, as many as there are values                                                               |
| `min`, `max` | The ends of the axis, for every chart but a donut                                                                                    |
| `format`     | How the numbers of the axis are written, see [below](#numbers-and-languages)                                                         |
| `dir`        | `"ltr"` or `"rtl"`, when a chart must not follow [the direction of its page](#numbers-and-languages)                                 |
| `view`       | `[width, height]` of the drawing, 480 by 260 when left out. A larger `view` in the same space makes the words smaller                |
| `phone`      | `{ "view": [width, height] }`, a second view for screens up to 600 px wide, see [below](#a-chart-on-a-phone)                         |

The axis starts at 0, or below it when a value is negative. Its lines stand at round numbers, 1, 2 or 5 times a power of ten apart, and it ends at the first of them past the values. There are up to six steps, or eight where six would leave over a fifth of the plot empty. A low chart has fewer lines, so that the numbers do not touch, but always two numbers. An end you give with `min` or `max` gets its number where fewer than two round ones have room.

`min` and `max` set the ends. An end you give is exact, and the other still follows from the values. A line that moves between 20,900 and 21,300 is flat on an axis from 0, and shows its shape with a `min`:

```json node
{
  "id": "balance",
  "kind": "shape",
  "props": {
    "label": "The balance fell from 21,265 to 20,878 and rose to 21,040",
    "geometry": {
      "type": "chart",
      "chart": "area",
      "view": [720, 220],
      "min": 20600,
      "labels": ["1 Sep", "8 Sep", "15 Sep"],
      "series": [{ "values": [21265, 20878, 21040] }]
    }
  },
  "style": { "base": { "width": "fill" } }
}
```

A value outside the ends is refused. So is a bar chart whose axis leaves out 0, because the length of a bar is its value.

```json node
{
  "id": "shares",
  "kind": "shape",
  "props": {
    "label": "Rye 60%, wheat 30%, spelt 10%",
    "geometry": {
      "type": "chart",
      "chart": "donut",
      "labels": ["Rye", "Wheat", "Spelt"],
      "series": [{ "values": [60, 30, 10] }],
      "colors": ["brand", "ink", "muted"]
    }
  },
  "style": { "base": { "width": "fill" } }
}
```

Give a chart a `label` that says what it shows: it is what a screen reader reads. Without one the reader says nothing of the chart, and `culm check` advises one (`chart-label`). Where the text beside the chart already says it, keep it so with `"accept": { "chart-label": "<why>" }` on the chart. In a `group` the chart keeps its own label: the group is one image, and its name is its own label and then those of its charts, each text once. The values are fixed in the page. A chart cannot be bound to a data source, so put its numbers in when you write the page.

### A chart on a phone

A drawing shrinks with its space, and its words with it: a chart of 760 by 280 has words of 5 px on a phone. `phone` draws the chart a second time in a narrower view, and the page shows that one on screens up to 600 px wide:

```json node
{
  "id": "visitors",
  "kind": "shape",
  "props": {
    "label": "Visitors rose from 4 in January to 11 in June",
    "geometry": {
      "type": "chart",
      "chart": "line",
      "view": [760, 280],
      "phone": { "view": [360, 240] },
      "labels": ["January", "February", "March", "April", "May", "June"],
      "series": [{ "values": [4, 5, 5, 8, 7, 11] }]
    }
  },
  "style": { "base": { "width": "fill" } }
}
```

The values, the ends of the axis and `format` are the same in both. In the narrow one a label that would touch the next is left out: every second or third stays. Leave `height` and `aspect` out of the style, so that each view keeps its own shape. An exported SVG file and a live surface hold one view.

### Numbers and languages

The numbers of the axis, and the shares of a donut, are written as the page's language writes them: `21,000` in English, `21.000` in German, `۲۱٬۰۰۰` in Persian. The thousands mark comes from five digits up. Your `labels` and names stay as you wrote them, so a year is never changed. The way of each language is a table in Culm, so a page is the same whichever machine builds it. It has some 145 languages, and their countries where these write in another way: `es-MX`, `de-CH`, `pt-PT`. A page in another one gets English numbers, and `culm check` says so in a line of advice (`chart-language`). `ar` writes the digits 0 to 9; `ar-EG` and other countries that use them write the Arabic ones.

On a right-to-left page a chart is turned round: the first value stands at the right, and so do the numbers of the axis and the start of the legend. Write your values and labels in their own order, first to last, in every language. `"dir": "ltr"` or `"dir": "rtl"` on a chart keeps one direction on every page.

`format` on a bar, line or area chart adds a currency, a unit, or both. It is refused with `"grid": false`, which draws no numbers:

| Key        | Value                                                                                                                                                                                                                                 |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `currency` | Three capital letters, such as `"GBP"`. The sign and its place follow the language: `£21,000`, `21.000 £`. Money of another country has a sign that is not taken for the reader's own: `US$` in `en-CA` and in `en-GB`, `JP¥` in `zh` |
| `unit`     | 1 to 12 characters, written after the number as they are. Write the space yourself: `" °C"`, `"%"`, `"k"`. With a currency: `"/kg"`                                                                                                   |

```json node
{
  "id": "price",
  "kind": "shape",
  "props": {
    "label": "Rye flour rose from £1.10 to £1.40 a kilo",
    "geometry": {
      "type": "chart",
      "chart": "line",
      "format": { "currency": "GBP", "unit": "/kg" },
      "labels": ["2024", "2025", "2026"],
      "series": [{ "values": [1.1, 1.25, 1.4] }]
    }
  },
  "style": { "base": { "width": "fill" } }
}
```

## Diagrams

```json node
{
  "id": "steps",
  "kind": "shape",
  "props": {
    "label": "Flour and water become dough, and dough becomes bread",
    "geometry": {
      "type": "diagram",
      "dir": "LR",
      "nodes": [
        { "id": "mix", "label": "Mix", "sub": "flour, water" },
        { "id": "rest", "label": "Rest", "sub": "a day" },
        { "id": "bake", "label": "Bake", "fill": "accentSoft" }
      ],
      "edges": [
        ["mix", "rest"],
        ["rest", "bake", "250 degrees"]
      ]
    }
  },
  "style": { "base": { "width": "fill" } }
}
```

`dir` is `LR` (left to right) or `TB` (top to bottom). There are at most 32 `nodes` and 64 `edges`. An edge is the id it starts from, the id it goes to, and a label if you want one. `col` and `row`, whole numbers from 0, place a node by hand.

## Every geometry

| `type`     | Keys                                                                                                               |
| ---------- | ------------------------------------------------------------------------------------------------------------------ |
| `rect`     | `radius` (a number, or four)                                                                                       |
| `ellipse`  |                                                                                                                    |
| `polygon`  | `sides` (3 to 12), `rotate`                                                                                        |
| `star`     | `points` (3 to 24), `inner` (0.1 to 0.95), `rotate`                                                                |
| `line`     | `from` and `to`, each `[x, y]` from 0 to 100                                                                       |
| `blob`     | `seed` (a whole number), `smooth` (0 to 1), `points` (3 to 12)                                                     |
| `path`     | `d`, SVG path data of at most 8,000 characters                                                                     |
| `curve`    | `points` (2 to 128 of `[x, y]`), `closed`, `tension` (0 to 1)                                                      |
| `arc`      | `start` and `end` in degrees, `cx`, `cy`, `r`, `inner`                                                             |
| `wave`     | `amp`, `freq`, `y`, `phase`, `closeBottom`                                                                         |
| `contours` | `seed`, `bands` (2 to 24), `scale` (0.25 to 4)                                                                     |
| `stamp`    | `text` (at most 120 characters, set on a ring), `center`, `rings` (1 or 2), `teeth` (8 to 64), `rotate`            |
| `group`    | `combine` (`layer`, `union` or `subtract`). Its `children` are shapes, each with a `slot` of `x`, `y`, `w` and `h` |
| `scene`    | None. It draws the `marks` of the shape                                                                            |
| `chart`    | See [Charts](#charts)                                                                                              |
| `diagram`  | See [Diagrams](#diagrams)                                                                                          |

These keys are needed: `sides`, the `points` and `inner` of a star, `from` and `to`, `seed`, `d`, the `points` of a curve, the `start` and `end` of an arc, `amp` and `freq`, and `text`. Any other may be left out.

All but `polygon`, `star` and `blob` also take `view`, `[width, height]` from 1 to 10,000: the size of the drawing's own units, and its proportion.

Beside `geometry`, a shape takes these in `props`:

| Key      | Value                                                                                                                         |
| -------- | ----------------------------------------------------------------------------------------------------------------------------- |
| `fill`   | A colour, `"currentColor"`, `"none"`, `{ "from", "to", "angle"? }`, or `{ "stops": [{ "color", "at", "alpha"? }], "angle"? }` |
| `stroke` | `{ "color", "width", "dash"?, "cap"?, "join"?, "vectorEffect"? }`, width 0 to 200. See [Stroke options](#stroke-options)      |
| `label`  | What a screen reader reads. A shape with none is decoration                                                                   |
| `fit`    | `contain`, `cover` or `stretch`: how the drawing sits in a box of another proportion                                          |
| `marks`  | A list of small figures, with the geometry `scene` only: any other draws none. See [Marks](#marks)                            |

### Stroke options

Beside `color`, `width` (0 to 200) and `dash` (`[on, off]`), `stroke` takes three optional SVG keys on standalone shapes, group shapes and their parts, and scene marks:

- `cap`: `"butt"`, `"round"` or `"square"` (`stroke-linecap`)
- `join`: `"miter"`, `"round"` or `"bevel"` (`stroke-linejoin`)
- `vectorEffect`: `"none"` or `"non-scaling-stroke"` (`vector-effect`, written on each drawn geometry element so scaled paths and grouped parts keep their CSS pixel stroke width)

Leaving any of them out writes nothing for it, so existing SVG output stays byte-for-byte unchanged. `@culmjs/core` exports these allowlists as `STROKE_CAPS`, `STROKE_JOINS` and `STROKE_VECTOR_EFFECTS`, which the authoring schema uses as its accepted values.

A `draw` motion targeting a path with effective `vectorEffect: "non-scaling-stroke"` (including values inherited from a group) is refused during validation; remove `vectorEffect` or set it to `"none"` (for example on a `layer` part) to animate `draw`. Regular shapes, groups, marks, dashes, `along` paths and non-`draw` motions support `"non-scaling-stroke"`.

```json node
{
  "id": "chevron",
  "kind": "shape",
  "props": {
    "geometry": {
      "type": "path",
      "d": "M10 30L50 70L90 30",
      "view": [100, 100]
    },
    "fill": "none",
    "stroke": {
      "color": "ink",
      "width": 2,
      "cap": "round",
      "join": "round",
      "vectorEffect": "non-scaling-stroke"
    }
  },
  "style": { "base": { "width": { "n": 48, "unit": "px" } } }
}
```

### Marks

A mark is one figure, in the units of the `view`: `rect` (`[x, y, w, h, radius?]`), `circle` (`[cx, cy, r]`), `ellipse` (`[cx, cy, rx, ry]`), `line` (`[x1, y1, x2, y2]`), `curve`, `arc`, `wave`, `grid` (`{ "cols", "rows" }`), `path` or `label`. Each takes its own `fill`, `stroke`, `opacity`, `blur` and `rotate`. `repeat` draws it `count` times, each one `step` further.

```json node
{
  "id": "window",
  "kind": "shape",
  "props": {
    "geometry": { "type": "scene", "view": [200, 80] },
    "marks": [
      { "rect": [0, 0, 200, 80, 8], "fill": "accentSoft" },
      {
        "circle": [20, 40, 8],
        "fill": "brand",
        "repeat": { "count": 6, "step": [32, 0] }
      },
      { "label": "Six loaves", "at": [100, 70], "anchor": "middle", "size": 11 }
    ]
  },
  "style": { "base": { "width": "fill" } }
}
```

In an MCP `write`, `chart`, `diagram`, `contours`, `stamp`, `wave`, `curve` and `arc` may stand on the node itself: `{ "kind": "shape", "chart": { "chart": "bar", "series": [...] } }`. A file takes `chart` this way too, and wants the long form of this page for the others.
