<p align="center">
  <a href="https://culm.dev">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/Culmjs/core/main/docs/brand/culm-logo-reverse.svg">
      <img src="https://raw.githubusercontent.com/Culmjs/core/main/docs/brand/culm-logo.svg" alt="Culm" width="240">
    </picture>
  </a>
</p>

# @culmjs/webmcp

Experimental. A Culm plug-in whose one content is a script that registers a page's [declared tools](https://github.com/Culmjs/core/blob/main/docs/app/actions.md) with the browser's `document.modelContext`. A browser without `document.modelContext` gets no tools: the script returns at once.

<p>
  <a href="https://www.npmjs.com/package/@culmjs/webmcp"><img alt="npm" src="https://img.shields.io/npm/v/@culmjs/webmcp/beta?label=npm%20beta&color=FF9400&labelColor=262626"></a>
  <a href="https://github.com/Culmjs/core/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/Culmjs/core/actions/workflows/ci.yml/badge.svg"></a>
  <a href="https://github.com/Culmjs/core/blob/main/LICENSE"><img alt="MIT licence" src="https://img.shields.io/badge/licence-MIT-FF9400?labelColor=262626"></a>
</p>

[Website](https://culm.dev) · [Documentation](https://docs.culm.dev) · [Source](https://github.com/Culmjs/core) · [Issues](https://github.com/Culmjs/core/issues)

The tools are proved only in Chromium launched with `--enable-features=WebMCPTesting,WebMCP`: HeadlessChrome 156 (CI) and Chrome 158. On Chrome 158, `WebMCPTesting` alone leaves `document.modelContext` undefined. `--enable-experimental-web-platform-features` also turns it on. No trial token has been tried. Safari and Firefox were not run.

## Set up

In the site folder:

1. `npm install @culmjs/webmcp@beta`. `culm init` does not add this package.
2. In `culm.json`, add the package to `plugins`: `"plugins": ["@culmjs/webmcp"]`.
3. Run `culm agents on` and type the site's name. It needs a terminal.

The script is on a built page only when that page has a tool that is drawn. `culm check` lists each page's declared tools.

On a site with `navigation: "swap"` a page that has a tool changes in place like any other. The tools of the page left behind are gone before those of the new page are there. A call that is still open then ends as `timeout`.

## Test your tools

Start Chrome with `--enable-features=WebMCPTesting,WebMCP`, open a built page, and list and call its tools from the page:

```ts
const { modelContext } = document as any
const tools = await modelContext.getTools() // each with a name and a description
const tool = tools.find((t: { name: string }) => t.name === 'sendContact')
const answer = await modelContext.executeTool(tool, {
  email: 'a@example.org',
  message: 'Hello',
})
JSON.parse(answer) // the result, or { ok: false, reason }
```

The second argument is an object, not JSON text, and the answer is JSON text. A static form gives no answer: the page goes to where the form posts.

## What is listed

The script registers a tool when the element a visitor would press is visible by `checkVisibility()`: it and everything around it is displayed, and it is not inside a closed `details` or an `inert` subtree, and is not `aria-disabled="true"` (a `more` button once its list shows every row). While a modal `dialog` is open (`showModal()`), only the tools inside it are listed, and with several modals open (one opened from another) only the tools inside all of them: the page behind it is not reachable by a visitor. Two modals open side by side, neither inside the other (a dialog that opens another with `do: { open }`), list no tool until one closes: the page does not say which modal is on top, and the script, held to 3,456 bytes, does not track the order they opened in, so it lists none rather than one a visitor cannot reach. For a trigger-loaded tool that is the firing element; for an island's act it is the island's element. It checks again, once at most every 99 ms, after a window `resize`, a `toggle` anywhere in the document (a `details`, a popover or a dialog opening or closing) or an attribute written anywhere in it (a state change, a style), and registers again if the set of such elements has changed. While a CSS transition runs it goes on checking, because a layer that fades out is displayed until its fade ends.

A class `read` tool carries the read-only hint and a class `send` tool the consequential hint. An island's act and a tool with `returns: "text"` also carry the untrusted-content hint.

## What a call does

| Tool                | What the script does                                                                                                                                                   | Result                                                          |
| ------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------- |
| Click               | Clicks the element                                                                                                                                                     | `{ "state": … }` or `{}`                                        |
| Live form           | Sets the fields, checks the form's validity, calls `requestSubmit()`                                                                                                   | `{ "state": … }`, with `text` for a tool with `returns: "text"` |
| Static form         | The same                                                                                                                                                               | None: the page navigates                                        |
| Form that waits     | Sets the fields, checks each parameter's field, scrolls to them, has a screen reader say the button's name (`ariaNotify`). Leaves the focus where it is. Sends nothing | `{ "pending": "visitor" }`                                      |
| Trigger-loaded node | Sets and checks the form on or around the node, if any, then presses the firing element                                                                                | `{ "state": … }`, with `text` for a tool with `returns: "text"` |
| Act of an island    | Dispatches [`culm-act`](https://github.com/Culmjs/core/blob/main/docs/app/islands.md#acts) on the island's element                                                     | The island's reply                                              |

- A click on a tool that changes a state returns `{ "state": … }`, the state's new value (`null` if no element around the button holds it). The tool of a button in the rows of a list takes the field that says which row, presses that row's button and returns `{ "state": … }` of the block it loads, or `{}`. A `scheme` button returns the scheme the page then has, `{ "state": "dark" }`. A `filter`, `more` or `sort` button returns how many rows of its list show, `{ "shown": 5, "total": 8 }`, once they show; a `turn` button returns the same and `"end"`, `true` when a strip that scrolls has reached its end, once it stands still. Any other click returns `{}` (a `copy` button is not offered as a tool).
- A live result's state is `ready`, `empty` or `error`, written by the live script when the request settles. A click, form or trigger result holds no text the backend sent, unless the tool has `returns: "text"`. An act's result is whatever the island replies.
- A live form or a trigger-loaded tool with `returns: "text"` returns `{ "state": …, "text": …, "truncated": … }`. `text` is the `innerText` of the tool's node once the request has settled, at most 4,000 UTF-16 code units, ending on a whole character (a character that would be cut at 4,000 is left out), and `""` when the node is not visible by `checkVisibility()`. `truncated` is `true` when the node holds more than that. It holds no input's value, nothing that is not displayed and not the label of the form's spam trap. It can hold anything the backend sent the visitor and the page shows there, so treat it as untrusted.
- To answer with a reference or the reason of a refusal, store it with the form's `then` or `else` and show the value inside the form. The text of a form also holds its labels and the options of its selects, so put those words before a long select. A form in a dialog that its reply closes has no visible text: `text` is `""`.
- An island's reply is copied through JSON. A reply that cannot be copied is `null`.
- A form that waits (`confirm: "visitor"`) has the field of each parameter checked. One that fails is `invalid`. A radio still to be chosen, and a field that is no parameter, are left to the visitor: the browser asks for them at the press. A required checkbox or switch is never a parameter; the input schema's `description` names it, so an agent can tell the visitor what to set before they press.
- The call of a form that waits is over before the visitor presses, so its result cannot say what they did. Give a live form `returns` beside `confirm`: the call then stays open, at most 5 minutes, and answers what the server said after the press. A second call before the press fills the form anew and ends the first with `{ "pending": "visitor" }`, as the end of the 5 minutes and a change of page do. Once the visitor has sent the form, the call no longer says that it waits: if it ends before the answer comes, it is `{ "ok": false, "reason": "timeout", "sent": true }`. The form was sent and what came of it is not known, so do not call again: ask the visitor.
- **While a form waits, no other call changes what the visitor will send.** Every tool of the page but a class `read` one answers `{ "ok": false, "reason": "busy", "tool": "book" }`, with the name of the tool whose form waits. Its own tool may be called again, and writes the fields anew. The form waits until the visitor has sent it and the server has answered, or its page goes, and only while it shows: one the visitor put away, as with Escape on its dialog, holds no other tool, but no second form waits in its place. It waits also after the five minutes in which a call with `returns` stays open. A press that something stops, and an answer that is an error, leave it waiting. A form does not begin to wait while another call that acts is on its way: that call is then named. A call is on its way until its own reply is there or its part of the page is gone, also after it answered `timeout`; one that never replies counts for a minute. What visitors change themselves is theirs.
- **While a form waits, the visitor can see what the call wrote.** A value for a field that is not on the screen is `invalid`, `field` names every such field and all fields are put back. That is a field that is not displayed, hidden (`visibility: hidden`), transparent (`opacity: 0`), without a size, off the page or under another block. The call scrolls to each field and gives one that fades in about a second. In a form of steps, whose submit button is not in sight yet either, a field of a later step is filled, as the visitor passes it on the way to the button, and the answer names it: `{ "pending": "visitor", "unseen": ["vat"] }`. `unseen` also names a hidden field that was left out and holds something. A field of a step already passed is named there too, unless the button is in sight: then it is `invalid`. **A press counts only for words the visitor could see.** While any are unseen, no press, Enter or button elsewhere sends the form: a press on its own button, or Enter, opens the step with the first of them. The same holds while the call still looks, about a second at most, also when it writes other words into a form that waits already; the answer then has `"stopped": true`, so tell the visitor to press again. A form that no agent filled is never held. **What to tell the visitor:** that the form is filled in and waits for their press, as nothing on the page says so, and a screen reader hears only the name of the button; then what is in `unseen` and `kept`, for example "I also filled in the VAT number, two steps further on. Look at it before you send the form; if you press too early, the page takes you there."
- `returns: ["ref", "why"]` answers with site values that the reply has stored: `{ "state": "ready", "values": { "ref": "R-1" } }`, or after a refusal `{ "state": "error", "values": { "why": "full" } }`. Use it when the form hides itself, or its dialog closes, once it is sent.

### Fields

- A checkbox, a switch or a radio is clicked, and only when that changes it. One the visitor cannot see (in a step they have not reached) or that is disabled is not: the call is `invalid`. A text field that is not visible is still filled and sent, unless the form waits for the visitor (above). Any other field has its `value` written and `input` and `change` dispatched. A number is written as its text. In a textarea, CRLF and CR become LF.
- An optional parameter the agent leaves out keeps whatever its field already holds, including text the visitor typed, and that is sent. The answer of a live form, of a trigger-loaded tool in a form and of a form that waits names each such field in `kept`, unless it holds what it starts with (the `default` of its schema): `{ "state": "ready", "kept": ["note"] }`. It gives names, never the visitor's words. To empty a text field, send `""`.
- The answers of a call may come in any order. One may open the question of another, and that one the next: each is written once its question is there. What is switched off is judged when all are written and the page has settled, so an answer to a question that a later answer closed is refused too.
- A value for a question that is switched off, such as one the page asks only after another answer, is never dropped without a word: the call is `invalid`, `field` names every such question (`"hours,note"`), nothing is sent and all fields are put back. Leave them out, or give the answer that makes the page ask them: a field is looked up when its turn comes. A question that the page opens later than in the event itself (by a timer, a frame or a request) is always refused, by a second call too: such a form is the visitor's to fill in.
- In a live form or a trigger-loaded tool, the first control with the field's `data-key` outside `.s-trap` that is not switched off is set. In a static form, whether it waits or not, where several controls share a name: the first of these that is visible, else the first.

## Failures

A refused call returns `{ "ok": false, "reason": … }`. An `invalid` one also has `field`, the name of the first parameter found wrong, unless the fault is not one parameter's (the input is no object, or a field that is no parameter fails its check).

| `reason`      | When                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `invalid`     | The input does not fit the tool's schema (a missing required name, an unknown name, a wrong type, a value outside the parameter's `enum`, `minimum`, `maximum` or `maxLength`). A parameter has no matching field, or a tool with parameters has no form. A field would change the value (a text input strips line breaks, an email field trims spaces). A tick or a choice is asked of a control the visitor cannot see. A field fails its own check in the browser (a step, an email address), or the form fails `checkValidity()` |
| `too-long`    | The tool of a row's button was asked for a row whose value has more than 200 characters. In a list drawn with the page such a row cannot be chosen, by a visitor either: bind a shorter field, such as an id. A live list sets all the characters. Where a list drawn with the page has such a row, a value of that length that no row holds is `too-long` too.                                                                                                                                                                      |
| `many`        | The tool of a row's button was asked for a value that two rows hold. None was pressed: which is meant only the visitor can say.                                                                                                                                                                                                                                                                                                                                                                                                      |
| `busy`        | A list button (`more`) was already busy, its rows on the way, a live form or node was still sending an earlier `POST`, or an earlier call on the same node had no answer yet: the call set no field and pressed nothing. With `tool`, a form waits for the visitor, and this is its tool                                                                                                                                                                                                                                             |
| `not-started` | A live gesture started no request, for example because the form's trap field is filled                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `not-ready`   | The element is no longer visible or is `aria-disabled="true"`, an island did not acknowledge the act, or every submit button of the form is switched off                                                                                                                                                                                                                                                                                                                                                                             |
| `timeout`     | The outcome is unknown: nothing settled in 10 seconds, (including an island that never replies and a list button that still says busy), or a later `GET` on the same live node replaced the call's own. With `"sent": true`, the visitor has sent a form that waited                                                                                                                                                                                                                                                                 |

Nothing is sent after `invalid`, and every field is put back as it was before the call, with an `input` and a `change` event for each one put back.

An unforeseen error rejects the call instead of returning a reason; an island that replies with a promise that rejects is one.

## Limits

- A call sends more than the agent's parameters. It does what the visitor's press does, so a live request is the one the page declares, made as the visitor: the fields, stored values and fixed text its `send` names, the signed-in key as `Authorization` to its own backend, and cookies when the source has `cookies: true` (only to a backend on the page's own origin). This is so whatever the tool's class. A reply that stores a value makes each live node that sends it, has already asked and does not send on submit ask again. A static form posts all its fields, not only the parameters.
- A tool inside a popover, dialog or `details` that is closed when the page loads is not listed. It is listed within about 100 ms of the one that holds it opening, and unlisted within about 100 ms of its closing, or of the end of its closing fade. A `details` that closes with an `opening` transition is the exception: the browser does not report that transition to the page, so its tool stays listed until the next `toggle`, attribute written or resize; a call returns `not-ready`.
- A form that waits does not know what the visitor reads. It cannot tell a field under a cover that takes no clicks (`pointer-events: none`), words in the colour of their ground or nearly transparent ones, or a field with only its middle in sight. "Seen" means that the field was on the screen for a moment, not that its words were read. Words longer than the field are accepted though their end is out of sight, and so are characters that turn the direction of the text. A site value its `send` names is not a field, and `unseen` does not name it. A tool can change it before the form waits, or after the visitor has put the form away, so the build refuses a form that does not show such a value in a text of its own. That proves the visitor could see it, not that they noticed the change: tell them. A tool whose reply stores, clears, shows or closes something is never of class `read`, nor is one whose node holds such a form, so it is `busy` while a form waits. An island's own act of class `read` goes through: such an act must not set a value or hide the form.
- An element hidden with `visibility: hidden` or `opacity: 0` is still listed, and a call that does not wait for the visitor acts on it, because entrance animations start at `visibility: hidden`.
- A tool whose element stops being visible without a `toggle` or an attribute written (a stylesheet change, a node removed) stays listed until the next of those or a window resize; a call returns `not-ready`.
- An act is listed before its island has mounted, and returns `not-ready` until it has: an island that loads when `visible` until it is within 200 pixels of the screen, `interact` until the visitor points at, presses or focuses it, `idle` until the browser is idle. An island that fails to mount stays `not-ready`.
- `input` and `change` fire once per field, not once per keystroke.
- A static form, and a live reply that navigates, promise no result: the document that would answer is gone.
- After a `timeout`, or a navigation during a call, the outcome is unknown: a send may or may not have gone out.
- A later request on the same live node (the visitor's press, a re-run on a value change, an `every` reload) replaces a `GET` in flight: the earlier call returns `timeout` at once, and on a class `read` tool it can be made again. A second call does not: while the first has no answer it is `busy`. A `POST` in flight is not replaced, and a press of the visitor's sends nothing.
- A scripted click does not move focus to the button as a pointer does, and no call moves the focus: the visitor's next Space or Enter would press what it is on. Only a press that came too early puts it in the field with the unseen words.
- A form with unseen words gets `autocomplete="off"`, so that a browser that comes back to the page does not put the words in again.
- A `filter` pressed while a `more` call waits for its rows (the button is `aria-busy`) ends that wait: the `more` call returns the counts of the rows the filter shows.
- If the browser refuses to register a tool, the script says nothing and registers the rest.
