// What the main text of `describeSurface` leaves out, by subject: each is prose and examples, written once as outline sections.
// describe.ts tries each section on a throwaway surface and prints it, in the spelling asked for, only when it is accepted.

export type Topic = {
  /** The kinds a profile has to list for it. */
  needs: readonly string[]
  /** And one of these. */
  oneOf?: readonly string[]
  /** It is about the rows of a source: a registry with none does not have it. */
  rows?: true
  prose: readonly string[]
  /** Sections in order: a later one may name a node of an earlier one. */
  examples: readonly string[]
}

const FIELD = '{"from":"item","field":"<field>"}'
const SOURCE = '{"source":"<source>"}'

export const TOPICS: Readonly<Record<string, Topic>> = {
  actions: {
    needs: ['button'],
    prose: [
      'An action tells the product what a person did. It has a name and a description that says what it is for.',
      'It goes on a form (sent with its fields, each with a key), on a button that is in no such form and has no link, on a field (told when it changes), on a details (opened or closed), or on a block with a state (its new value). Any other node refuses one.',
      "In a row of a source with a key, the product is also told which row: the row's action needs no name of its own.",
      'A button\'s action may have a value, a text of 1 to 200 characters, so buttons side by side can share one action. Or it has moves "row": the button is then the handle a person moves its row by.',
    ],
    examples: [
      'button.save !save="Save the plan" Save',
      '{"op":"setAction","id":"save","action":{"name":"save","description":"Save the plan","value":"draft"}}',
      'details.terms !terms="Opened the terms" The terms\n text You can cancel at any time.',
      `list.todo $repeat=${SOURCE}\n row\n  button $action={"name":"order","description":"Move a row","moves":"row"} Move\n  text runs=[{"text":"","bind":${FIELD}}]\n  button !done="Mark done" Done`,
    ],
  },
  charts: {
    needs: ['shape'],
    prose: [
      'A chart, a diagram or another drawing is a shape. Its geometry says what is drawn. Its label says what that shows, which is all a screen reader hears: put the numbers that matter in it.',
      'chart is bar, line, area, donut, or spark (a small line with no axis). series is 1 to 8 of {"values":[...],"name":"...","color":"brand"}, each with 1 to 64 numbers; a donut has one. labels are the words under the values, or the names of the slices of a donut. "legend":true prints the names of the series, "grid":false leaves the axis out, and "colors":[...] is a colour for each slice of a donut.',
      'view is [width, height] of the drawing, 480 by 260 when left out: make it as wide as the place it is in, or its words come out small.',
      'A diagram has nodes, each {"id":"a","label":"Sent"} and may be a "sub" below the label, edges ["a","b"] or ["a","b","words on it"], and a dir, LR or TB.',
      'Its numbers stand in the line: a chart cannot read the rows of a source. To change one, set its geometry again, whole.',
    ],
    examples: [
      'shape.cash label="Cash: 3 in January, 5 in February, 2 in March" geometry={"type":"chart","view":[320,160],"chart":"bar","labels":["Jan","Feb","Mar"],"series":[{"values":[3,5,2],"color":"brand"}]} | width=fill',
      'shape.trend label="Orders grew from 3 to 9, returns stayed at 1" geometry={"type":"chart","chart":"line","legend":true,"series":[{"name":"Orders","values":[3,5,9],"color":"brand"},{"name":"Returns","values":[1,1,1],"color":"muted"}]} | width=fill',
      'shape.share label="Rent 60%, food 40%" geometry={"type":"chart","chart":"donut","labels":["Rent","Food"],"series":[{"values":[60,40]}],"colors":["brand","muted"]} | width=fill',
      'shape.claim label="A claim is sent, then paid" geometry={"type":"diagram","view":[320,120],"nodes":[{"id":"a","label":"Sent"},{"id":"b","label":"Paid"}],"edges":[["a","b"]]} | width=fill',
      'shape.dot fill=brand geometry={"type":"ellipse"} | width={"n":12,"unit":"px"} height={"n":12,"unit":"px"}',
      '~cash geometry={"type":"chart","view":[320,160],"chart":"bar","labels":["Jan","Feb","Mar"],"series":[{"values":[3,5,4],"color":"brand"}]}',
    ],
  },
  forms: {
    needs: ['form', 'field', 'button'],
    prose: [
      'name is what a field is about, one of a few words; key is your own name for it, which the form sends its value under. Two fields of a form cannot share a key.',
      'value is what a field starts with: words, "120" in quotes for a number, a date as "2026-12-31", a time as "09:05", or the value of one of its options. Only a range takes a bare number. checked starts a checkbox or a switch ticked.',
      'options are for a select and a radio, which need them. min, max and step are for a number, a range, a date and a time.',
      'hint is a line under the field that helps. error is one that says what is wrong with what was typed: set it when an answer is refused, and take it out with null.',
      'disabled shows a field or a button as not available, and what is in such a field is not sent.',
      'A message field is an area of several lines.',
    ],
    examples: [
      'form.pay !pay="Pay an invoice"\n field key=to name=name value="Rye & Co" To\n field.amount key=amount name=message input=number value="120" min=1 max=500 hint="Up to 500" Amount\n field key=when name=message input=select options=[{"value":"now","label":"Now"},{"value":"later","label":"Later"}] value=now When\n field key=day name=message input=date value="2026-12-31" Day\n field key=receipt name=message input=checkbox checked Send a receipt\n field key=note name=message Note\n button Pay',
      '~amount error="There is 80 left on the account."',
      '~amount error=null',
    ],
  },
  layout: {
    needs: ['row'],
    prose: [
      'A column puts its children below each other and a row side by side, with gap between them. justify places them along that line and align across it. wrap lets a row go on to a new line.',
      'In the phone layout a row is a column. One that must stay a row says so in its phone layer.',
      'slot is a child\'s place in a row or a column: {"grow":1} takes the space that is left, and "align" (start, center, end or stretch) places this child alone. In a grid, "cols" is how many columns it takes.',
      'A grid has cols, and tabletCols and phoneCols for a narrower surface.',
      'A block with queryWidth lets the blocks in it follow its width: each atWidth is a decl for when it is at least min or less than below px wide.',
    ],
    examples: [
      'row.line | gap=8 align=center\n text $slot={"grow":1} Rent\n text Paid',
      '*line @phone direction=row',
      'grid.tiles cols=3 phoneCols=1 | gap=16\n box $slot={"cols":2}\n  text One\n box\n  text Two',
      'column.wide | queryWidth\n column $style={"atWidth":[{"min":400,"decl":{"direction":"row","gap":16}}]}\n  text Left\n  text Right',
    ],
  },
  lists: {
    needs: ['text'],
    oneOf: ['list', 'table', 'grid'],
    rows: true,
    prose: [
      'A list, a table or a grid with repeat draws its one child once for each row of a source (a table its last row). The product sends the rows: write one row, never the rows themselves.',
      'repeat also takes "max":5, "sort":{"field":"<field>","dir":"asc"}, "filter":{"field":"<field>","is":"open"} and "exclude", which is the same turned round.',
      'A text shows a field through the bind of a run. bind on a node fills one of its settings from a field, such as its tip, or the label or the link of a button.',
      'showIf draws a node only in the rows where a field has a value.',
      'A when with "state":"item.<field>" gives a node a style in the rows where the field is that value.',
      'A row that holds a field, an action, a details or a state needs a source with a key.',
    ],
    examples: [
      `list.items $repeat={"source":"<source>","max":5}\n row | gap=8\n  text $slot={"grow":1} runs=[{"text":"","bind":${FIELD}}]\n  text $showIf=${FIELD} $style={"when":[{"state":"item.<field>","is":"late","decl":{"color":"brand"}}]} Open\n  button !open="Open the row" $bind={"label":${FIELD}} Open`,
      `table.sheet $repeat=${SOURCE}\n table-row\n  table-cell\n   text runs=[{"text":"","bind":${FIELD}}]`,
    ],
  },
  states: {
    needs: ['button', 'text', 'row'],
    prose: [
      'A block may hold a state: a name, its values and the one it starts with. A button in that block changes it, and a node in that block looks different while it has a value. No product is asked.',
      'values is a list of words in lower case, or "on-off". A trigger on a button is {"on":"click","do":...}, and do is {"set":"view","to":"week"} or {"toggle":"more"}.',
      'when in a style is a list of {"state":"view","is":"week","decl":{...}}. To show a node only then, hide it in base and set "hidden":false in the decl.',
      'Tabs are a state with three marks: tabs=list on the row of buttons, tabs=tab on each button and tabs=panel on each block they show.',
      'pressed, true or false, on a button makes it one that is on or off; its current layer is its look while it is on.',
    ],
    examples: [
      'column.info $state=[{"name":"more","values":"on-off","initial":"off"}]\n button $on=[{"on":"click","do":{"toggle":"more"}}] Details\n text $style={"base":{"hidden":true},"when":[{"state":"more","is":"on","decl":{"hidden":false}}]} Paid by card.',
      'column.plan $state=[{"name":"view","values":["day","week"],"initial":"day"}]\n row tabs=list | gap=8\n  button tabs=tab $on=[{"on":"click","do":{"set":"view","to":"day"}}] Day\n  button tabs=tab $on=[{"on":"click","do":{"set":"view","to":"week"}}] Week\n column tabs=panel $style={"base":{"hidden":true},"when":[{"state":"view","is":"day","decl":{"hidden":false}}]}\n  text The day\n column tabs=panel $style={"base":{"hidden":true},"when":[{"state":"view","is":"week","decl":{"hidden":false}}]}\n  text The week',
    ],
  },
  styles: {
    needs: [],
    prose: [
      'A style is in a layer. base is always on; the others hold only what differs: hover, pressed, focus and current for a pointer, the keyboard and the place a person is at; dark, darkHover and darkFocus for a dark surface; tablet, md, sm and phone for a narrower one, each narrower than the one before.',
      'A colour is one of the names, "#rrggbb", or a colour of the site by its name, {"style":"<name>"}. With "alpha":0.1 in it the colour is let through; {"mix":[{"style":"<name>"},{"style":"<name>"},80]} is two mixed, 80 being the share of the second. accentSoft is a soft tint every site has.',
      'padding is a number of px, or [top, right, bottom, left]. width and height are "fit", "fill" or a length, {"n":320,"unit":"px"} or {"n":50,"unit":"%"}.',
      'transition makes a change of layer smooth: what is colour, paint (the colours and the shadow), transform, opacity, size or all. animate is pulse, spin or shimmer, for what is not ready yet.',
      'null takes a style out again.',
    ],
    examples: [
      'column.card | padding=16 bg=muted radius=8 width={"n":320,"unit":"px"}\n text.name | italic size=20 A card',
      '*card @hover bg=accentSoft',
      '*card @dark bg=deep color=on-deep',
      '*card @phone padding=8',
      '*card transition={"what":"colour","ms":200,"ease":"smooth"}',
      '*card padding=[8,16,8,16] animate=pulse',
      '*card animate=null',
    ],
  },
}
