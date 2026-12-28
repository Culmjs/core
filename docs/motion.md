# Motion

A node may hold a `motion`: a trigger, and either a named `effect` or a list of `steps`. It may also hold [a list of motions](#several-motions-on-one-block), each with its own trigger. It sits beside `props` and `style`, on any kind of node, in a page file, a piece, a block or an MCP `write`.

This page is the reference for the grammar. The JSON on it is built by a test. For motion through MCP, see [mcp.md](mcp.md#motion-on-a-heading). For shaders, see [the GPU summary](gpu/exit.md).

A visitor who asks for reduced motion sees the page still, in its finished state. With scripts off, a motion that CSS plays still plays and any other is in its finished state: [What it costs](#what-it-costs) says which is which. A surface takes no motion.

## A named effect

```json node
{
  "id": "title",
  "kind": "text",
  "props": { "level": "h1", "runs": [{ "text": "Open studio" }] },
  "motion": {
    "trigger": "enter-view",
    "effect": "rise",
    "settings": { "distance": 24 }
  }
}
```

`rise` is the one effect in the core: the node fades in and moves up by `distance` pixels (0 to 100, 16 when left out). Plug-ins may register more. `catalogue effects` in the full MCP profile lists what a site has.

## Steps

```json node
{
  "id": "headline",
  "kind": "text",
  "props": { "level": "h1", "runs": [{ "text": "Made by hand" }] },
  "motion": {
    "trigger": "load",
    "steps": [
      {
        "target": "words",
        "from": { "opacity": 0, "yPx": 24 },
        "to": { "opacity": 1, "yPx": 0 },
        "durationMs": 600,
        "staggerMs": 60,
        "ease": "expo-out"
      }
    ]
  }
}
```

A motion has 1 to 64 steps. A step has:

| Key          | Value                                                                                                              |
| ------------ | ------------------------------------------------------------------------------------------------------------------ |
| `target`     | What moves, see [Targets](#targets)                                                                                |
| `from`, `to` | The first and the last frame. Both name the same properties, see [Frames](#frames)                                 |
| `durationMs` | 1 to 10,000                                                                                                        |
| `delayMs`    | 0 to 10,000, counted from the end of the step before it, or from its start when the step has `with`                |
| `with`       | `"previous"`: starts together with the step before it. Not on the first step                                       |
| `staggerMs`  | 0 to 1,000: how much later each next child, line, word or letter starts                                            |
| `ease`       | How the speed changes, see [Eases](#eases). `linear` when left out                                                 |
| `path`       | The id of a `shape` with a `path`: the line that `along` follows, see [Along a line](#along-a-line)                |
| `mask`       | `true`: each line, word or letter moves inside a box of its own that hides what is outside it. For split text only |

Times are whole numbers. Steps run one after the other, unless a step has `with`. The next step without it waits until all of them have ended. Steps that run together may not move the same property of the same target.

### Triggers

| `trigger`                         | When it plays                                                                                                       |
| --------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| `"load"`                          | When the page loads                                                                                                 |
| `"enter-view"`                    | Once, when the node comes into view                                                                                 |
| `"hover"`                         | While the pointer is over the node, or it has the keyboard focus                                                    |
| `"press"`                         | While the node is pressed                                                                                           |
| `"scroll"`                        | Follows the scroll of the page, forwards and backwards. The times of the steps are then shares of the way, not time |
| `"pointer-x"`                     | Follows the pointer from the left edge of the node to its right edge                                                |
| `{ "state": "menu", "is": "on" }` | When a [state](states.md) of the node, or of a node around it, gets that value                                      |

### Targets

| `target`                                | What moves                                                                              |
| --------------------------------------- | --------------------------------------------------------------------------------------- |
| `"self"`                                | The node that holds the motion                                                          |
| `"children"`                            | Each of its children, one after the other when there is a `staggerMs`                   |
| `"lines"`, `"words"`, `"letters"`       | The parts of a text. The node must be a `text`                                          |
| `"path"`                                | The line of a `shape` whose geometry is a `path`. To animate `draw` it needs a `stroke` |
| `{ "id": "photo" }`                     | A node inside this one, by its id                                                       |
| `{ "id": "mark", "part": "path" }`      | The same line of a shape inside this one                                                |
| `{ "id": "lamps", "part": "children" }` | Each child of a node inside this one, one after the other when there is a `staggerMs`   |

A node can move only itself and what is inside it. To move something from outside, put the motion on a node around both.

### Frames

| Property                                         | Range                   | Moves                                                     |
| ------------------------------------------------ | ----------------------- | --------------------------------------------------------- |
| `opacity`                                        | 0 to 1                  |                                                           |
| `xPx`, `yPx`                                     | -2,000 to 2,000         | Pixels                                                    |
| `xPercent`                                       | -200 to 200             | Percent of the target's own width                         |
| `yPercent`                                       | -200 to 200             | Percent of the target's own height                        |
| `scale`                                          | 0 to 8                  | Both ways                                                 |
| `scaleX`, `scaleY`                               | 0 to 8                  | Width only, height only                                   |
| `rotateDeg`                                      | -360 to 360             | Degrees                                                   |
| `blur`                                           | 0 to 100                | Pixels                                                    |
| `draw`                                           | 0 to 1                  | How much of a line is drawn. The target is a `path`       |
| `clipTop`, `clipRight`, `clipBottom`, `clipLeft` | 0 to 100                | How much of that side is hidden, in percent               |
| `along`                                          | 0 to 1                  | How far along the line of the step's `path` the target is |
| `color`, `bg`                                    | A colour, as in `style` | The text colour, the fill                                 |

A frame may not hold `xPx` with `xPercent`, `yPx` with `yPercent`, or `scale` with `scaleX` or `scaleY`. On a right-to-left page `xPx` and `xPercent` are turned around, and `clipLeft` and `clipRight` change places; `"physical": true` beside `trigger` keeps them as written.

`blur` is refused on a target that has a `filter` of its own, a clip on one that has a `clip` circle or blob or a `cut`, and `bg` on one with a gradient or a picture, which would cover it. Put the motion on a block around it.

This block is wiped in from its left edge. When the wipe has ended open, the clip is gone, so a shadow or a focus ring shows again.

```json node
{
  "id": "reveal",
  "kind": "box",
  "style": { "base": { "bg": "brand", "height": { "n": 240, "unit": "px" } } },
  "motion": {
    "trigger": "enter-view",
    "steps": [
      {
        "target": "self",
        "from": { "clipRight": 100 },
        "to": { "clipRight": 0 },
        "durationMs": 900,
        "ease": [0.76, 0, 0.24, 1]
      }
    ]
  }
}
```

### Along a line

`along` takes a block along the line of a `shape`. The step names the line in `path`. Both must be inside the block that holds the motion, and the line may not be inside the block that moves.

Here the line is drawn, and a dot goes along with it.

```json node
{
  "id": "flight",
  "kind": "column",
  "motion": {
    "trigger": "enter-view",
    "steps": [
      {
        "target": { "id": "swash", "part": "path" },
        "from": { "draw": 0 },
        "to": { "draw": 1 },
        "durationMs": 1800
      },
      {
        "target": { "id": "dot" },
        "with": "previous",
        "path": "swash",
        "from": { "along": 0 },
        "to": { "along": 1 },
        "durationMs": 1800
      }
    ]
  },
  "children": [
    {
      "id": "swash",
      "kind": "shape",
      "props": {
        "geometry": {
          "type": "path",
          "view": [240, 40],
          "d": "M4 30 Q60 4 120 22 T236 12"
        },
        "fill": "none",
        "stroke": { "color": "brand", "width": 3 }
      },
      "style": {
        "base": { "width": "fill", "height": { "n": 100, "unit": "px" } }
      }
    },
    {
      "id": "dot",
      "kind": "box",
      "style": {
        "base": {
          "width": { "n": 16, "unit": "px" },
          "height": { "n": 16, "unit": "px" },
          "bg": "brand",
          "radius": 8
        }
      }
    }
  ]
}
```

The middle of the target stays on the line, wherever the two stand in the layout, and it does not lean with the line. The way is measured again when the block changes width. A line with no stroke is not seen and works as well.

With motion off or scripts off the target stays where the layout puts it, so put it where it should end. A turn or a scale in the style of a block around the two is not taken into account.

`along` already sets where the target is, so no other step of the motion may set `xPx`, `yPx`, `xPercent` or `yPercent` of it.

### Eases

`ease` is one of these words:

- `linear`: the same speed all the way
- `ease-out`, `expo-out`: fast, then slower; `expo-out` more so
- `smooth`, `out`, `in-out`, `spring`, `sine`, `ease`: the same curves as in `style.transition`. `spring` goes a little past its end and comes back

Or it is a curve of your own as four numbers, `[x1, y1, x2, y2]`, like `cubic-bezier` in CSS. The `x` are 0 to 1, the `y` -2 to 3.

## Several motions on one block

`motion` takes a list of 1 to 4. Each runs by its own trigger. Here the lamps light one after the other when the card comes into view, and the title lifts while the pointer is on the card.

```json node
{
  "id": "lampcard",
  "kind": "column",
  "style": { "base": { "gap": 12 } },
  "motion": [
    {
      "trigger": "enter-view",
      "steps": [
        {
          "target": { "id": "lamps", "part": "children" },
          "from": { "opacity": 0 },
          "to": { "opacity": 1 },
          "durationMs": 400,
          "staggerMs": 60
        }
      ]
    },
    {
      "trigger": "hover",
      "steps": [
        {
          "target": { "id": "lamptitle" },
          "from": { "yPx": 0 },
          "to": { "yPx": -6 },
          "durationMs": 200
        }
      ]
    }
  ],
  "children": [
    {
      "id": "lamptitle",
      "kind": "text",
      "props": { "level": "h3", "runs": [{ "text": "Three lamps" }] }
    },
    {
      "id": "lamps",
      "kind": "row",
      "style": { "base": { "gap": 8 } },
      "children": [
        {
          "id": "lampa",
          "kind": "text",
          "props": { "runs": [{ "text": "Desk" }] }
        },
        {
          "id": "lampb",
          "kind": "text",
          "props": { "runs": [{ "text": "Wall" }] }
        },
        {
          "id": "lampc",
          "kind": "text",
          "props": { "runs": [{ "text": "Floor" }] }
        }
      ]
    }
  ]
}
```

Two motions of a list may not move the same thing of the same target, whatever their triggers: each holds its first or last frame at rest, so one would hide the other. What sets the position (`xPx`, `xPercent`, `yPx`, `yPercent`) counts as one thing, and so do the scales, and so do the clips. To rise on enter and lift on hover, put one of the two on a block around the other. One list holds at most one motion with `pinPx`, one with `gpu` and one that splits text.

An operation or an update replaces the whole value: send the list again with every motion that stays. In a live list a motion that CSS plays works in each row; one that needs the script shows its finished state.

## A card whose picture zooms

Put the motion on the link and point it at the picture. It then plays from anywhere on the card, and when the card has the keyboard focus. A hover motion on the picture itself plays only while the pointer is on the picture.

```json node
{
  "id": "card",
  "kind": "column",
  "props": { "link": { "page": "/" } },
  "style": { "base": { "gap": 12 } },
  "motion": {
    "trigger": "hover",
    "steps": [
      {
        "target": { "id": "photo" },
        "from": { "scale": 1 },
        "to": { "scale": 1.05 },
        "durationMs": 300,
        "ease": "ease-out"
      }
    ]
  },
  "children": [
    {
      "id": "frame",
      "kind": "box",
      "style": { "base": { "overflow": "clip" } },
      "children": [
        {
          "id": "photo",
          "kind": "shape",
          "props": {
            "geometry": { "type": "rect", "view": [320, 200] },
            "fill": "accentSoft",
            "label": "A loaf of rye"
          },
          "style": { "base": { "width": "fill" } }
        }
      ]
    },
    {
      "id": "words",
      "kind": "text",
      "props": { "runs": [{ "text": "Rye, baked on Fridays" }] }
    }
  ]
}
```

On the link itself a hover motion may have several targets, a `staggerMs` or a `host`. On a block inside the link it may have none of these: one that needs the motion script is refused there.

## Drawing a line

```json node
{
  "id": "swash",
  "kind": "shape",
  "props": {
    "geometry": {
      "type": "path",
      "view": [240, 40],
      "d": "M4 30 Q60 4 120 22 T236 12"
    },
    "fill": "none",
    "stroke": { "color": "brand", "width": 3 }
  },
  "style": {
    "base": {
      "width": { "n": 240, "unit": "px" },
      "height": { "n": 40, "unit": "px" }
    }
  },
  "motion": {
    "trigger": "enter-view",
    "steps": [
      {
        "target": "path",
        "from": { "draw": 0 },
        "to": { "draw": 1 },
        "durationMs": 900,
        "ease": "ease-out"
      }
    ]
  }
}
```

## A part that stays while the page scrolls

`pinPx` (1 to 4,000) holds the block in place for that many pixels of scrolling while its steps play. It needs the `scroll` trigger, on a container with one child that shows.

When the keyboard focus goes to something in the scene that is outside the window, or not yet to be seen, the page scrolls to the part of the scene that shows it. An address (`#id`) of something in the scene does the same, on the page and from another page. Find in page and a screen reader that moves without the focus do not: they may show an earlier part of the scene, which goes on from there when the visitor scrolls. With motion off nothing is pinned, and what a row holds past its side is reached by scrolling the row: give the block around it `"overflow": "scroll-x"`, not `"clip"`. `culm check` says so (`pinned-clip`).

```json node
{
  "id": "pinned",
  "kind": "box",
  "motion": {
    "trigger": "scroll",
    "pinPx": 600,
    "steps": [
      {
        "target": { "id": "gauge" },
        "from": { "scaleX": 0 },
        "to": { "scaleX": 1 },
        "durationMs": 1000
      }
    ]
  },
  "children": [
    {
      "id": "panel",
      "kind": "column",
      "style": { "base": { "padding": 32, "gap": 16 } },
      "children": [
        {
          "id": "say",
          "kind": "text",
          "props": { "runs": [{ "text": "The dough rests for a day" }] }
        },
        {
          "id": "gauge",
          "kind": "box",
          "style": {
            "base": {
              "width": "fill",
              "height": { "n": 8, "unit": "px" },
              "bg": "brand",
              "origin": "left"
            }
          }
        }
      ]
    }
  ]
}
```

## A scroll motion with a start and an end

A `scroll` motion runs for the whole way of the node through the window. `startPercent` and `endPercent` (0 to 100) make it run for a part of the way: 0 is the top of the node at the bottom of the window, 50 is its middle in the middle of the window, 100 is its bottom at the top of the window. The start is below the end. They are refused with `pinPx`. Here the caption starts a little after the title, and both are there before the block reaches the middle:

```json node
{
  "id": "bakery",
  "kind": "column",
  "motion": {
    "trigger": "scroll",
    "startPercent": 10,
    "endPercent": 45,
    "steps": [
      {
        "target": { "id": "bakerytitle" },
        "from": { "opacity": 0 },
        "to": { "opacity": 1 },
        "durationMs": 600
      },
      {
        "target": { "id": "bakerynote" },
        "with": "previous",
        "delayMs": 200,
        "from": { "opacity": 0 },
        "to": { "opacity": 1 },
        "durationMs": 600
      }
    ]
  },
  "children": [
    {
      "id": "bakerytitle",
      "kind": "text",
      "props": { "level": "h2", "runs": [{ "text": "From the oven" }] }
    },
    {
      "id": "bakerynote",
      "kind": "text",
      "props": { "runs": [{ "text": "Every morning at seven" }] }
    }
  ]
}
```

## Other keys

| Key                          | Value                                                                                                    |
| ---------------------------- | -------------------------------------------------------------------------------------------------------- |
| `repeat`                     | `"loop"`: after the last step the first one starts again. For `load` and `enter-view`                    |
| `startPercent`, `endPercent` | See [the scroll motion](#a-scroll-motion-with-a-start-and-an-end)                                        |
| `scrollFallback`             | `"timeline"`: a `scroll` motion is played by the script in a browser that has no scroll timelines in CSS |
| `physical`                   | `true`: see [Frames](#frames)                                                                            |
| `host`                       | `true`: the script plays steps that CSS could play. For `steps` only                                     |

## What it costs

`load`, `hover`, `scroll` and a state play in CSS when every step has the same target (`self`, `children` or one id) and there is no `staggerMs` or `with`. So does `press` on a button. Everything else loads the motion script: `enter-view`, `pointer-x`, `pinPx`, `repeat`, split text, a drawn line, `along`. On a site with `navigation: "swap"` a page that loads this script is loaded in full ([live-data.md](app/live-data.md#changing-pages-in-place)).

For a loop that never stops there is no need for a motion. `style.base.animate` is `spin`, `pulse` or, on a text or a button, `shimmer`, and `style.base.transition` eases a change of a hover or a state.
