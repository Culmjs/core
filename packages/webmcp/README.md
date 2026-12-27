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

## What is listed

The script registers a tool when the element a visitor would press is visible by `checkVisibility()`: it and everything around it is displayed, and it is not inside a closed `details` or an `inert` subtree, and is not `aria-disabled="true"` (a `more` button once its list shows every row). While a modal `dialog` is open (`showModal()`), only the tools inside it are listed, and with several modals open (one opened from another) only the tools inside all of them: the page behind it is not reachable by a visitor. Two modals open side by side, neither inside the other (a dialog that opens another with `do: { open }`), list no tool until one closes: the page does not say which modal is on top, and the script, held to 3,456 bytes, does not track the order they opened in, so it lists none rather than one a visitor cannot reach. For a trigger-loaded tool that is the firing element; for an island's act it is the island's element. It checks again, once at most every 99 ms, after a window `resize`, a `toggle` anywhere in the document (a `details`, a popover or a dialog opening or closing), the end of a transition (a layer that fades out is displayed until then) or an attribute written anywhere in it (a state change, a style), and registers again if the set of such elements has changed.

A class `read` tool carries the read-only hint and a class `send` tool the consequential hint. An island's act and a tool with `returns: "text"` also carry the untrusted-content hint.

## What a call does

| Tool                | What the script does                                                                                               | Result                                                          |
| ------------------- | ------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------- |
| Click               | Clicks the element                                                                                                 | `{ "state": … }` or `{}`                                        |
| Live form           | Sets the fields, checks the form's validity, calls `requestSubmit()`                                               | `{ "state": … }`, with `text` for a tool with `returns: "text"` |
| Static form         | The same                                                                                                           | None: the page navigates                                        |
| Form that waits     | Sets the fields, checks each parameter's field, focuses the form's first `[type=submit]` button. Sends nothing     | `{ "pending": "visitor" }`                                      |
| Trigger-loaded node | Sets and checks the form on or around the node, if any, then presses the firing element                            | `{ "state": … }`, with `text` for a tool with `returns: "text"` |
| Act of an island    | Dispatches [`culm-act`](https://github.com/Culmjs/core/blob/main/docs/app/islands.md#acts) on the island's element | The island's reply                                              |

- A click on a tool that changes a state returns `{ "state": … }`, the state's new value (`null` if no element around the button holds it). Any other click returns `{}`, as do the `filter`, `more`, `turn` and `scheme` buttons (a `copy` button is not offered as a tool).
- A live result's state is `ready`, `empty` or `error`, written by the live script when the request settles. A click, form or trigger result holds no text the backend sent, unless the tool has `returns: "text"`. An act's result is whatever the island replies.
- A live form or a trigger-loaded tool with `returns: "text"` returns `{ "state": …, "text": …, "truncated": … }`. `text` is the `innerText` of the tool's node once the request has settled, at most 4,000 UTF-16 code units, ending on a whole character (a character that would be cut at 4,000 is left out), and `""` when the node is not visible by `checkVisibility()`. `truncated` is `true` when the node holds more than that. It holds no input's value and nothing that is not displayed. It can hold anything the backend sent the visitor and the page shows there, so treat it as untrusted.
- To answer with a reference or the reason of a refusal, store it with the form's `then` or `else` and show the value inside the form. The text of a form also holds its labels and the options of its selects, so put those words before a long select. A form in a dialog that its reply closes has no visible text: `text` is `""`.
- An island's reply is copied through JSON. A reply that cannot be copied is `null`.
- A form that waits (`confirm: "visitor"`) has the field of each parameter checked. One that fails is `invalid` and the submit button is not focused. A checkbox, switch or radio still to be set, and a field that is no parameter, are left to the visitor: the browser asks for them at the press.
- The call of a form that waits is over before the visitor presses, so its result cannot say what they did. Offer a second tool that reads the outcome (a trigger-loaded node with `returns: "text"`), and name it in the first tool's description.

### Fields

- A checkbox, a switch or a radio is clicked, and only when that changes it. Any other field has its `value` written and `input` and `change` dispatched. A number is written as its text. In a textarea, CRLF and CR become LF.
- An optional parameter the agent leaves out keeps whatever its field already holds, including text the visitor typed, and that is sent.
- In a live form or a trigger-loaded tool, the first control with the field's `data-key` outside `.s-trap` is set. In a static form, whether it waits or not, where several controls share a name: the first that is not `type="hidden"`, not inside `.s-trap` and is visible, else the first that is not hidden and not inside `.s-trap`.

## Failures

A refused call returns `{ "ok": false, "reason": … }`. An `invalid` one also has `field`, the name of the first parameter found wrong, unless the fault is not one parameter's (the input is no object, or a field that is no parameter fails its check).

| `reason`      | When                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| ------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `invalid`     | The input does not fit the tool's schema (a missing required name, an unknown name, a wrong type, a value outside the parameter's `enum`, `minimum` or `maximum`). A parameter has no matching field, or a tool with parameters has no form. A field would change the value (a text input strips line breaks, an email field trims spaces) or the value is longer than the field allows. A field fails its own check in the browser (a step, an email address, a required tick), or the form fails `checkValidity()` |
| `busy`        | A list button (`more`) was already busy, its rows on the way, or a live form or node was still sending an earlier `POST`: the call set no field and pressed nothing                                                                                                                                                                                                                                                                                                                                                  |
| `not-started` | A live gesture started no request, for example because the form's trap field is filled                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `not-ready`   | The element is no longer visible or is `aria-disabled="true"`, or an island did not acknowledge the act                                                                                                                                                                                                                                                                                                                                                                                                              |
| `timeout`     | The outcome is unknown: nothing settled in 10 seconds, (including an island that never replies and a list button that still says busy), or a later `GET` on the same live node replaced the call's own                                                                                                                                                                                                                                                                                                               |

Nothing is sent after `invalid`. A missing field is found before any field is written. After the other `invalid` cases that follow writing, fields may be left holding the agent's text: when a field changes the value, finds it too long or fails its check, that field and the ones filled before it; when the form fails its own, every field set.

An unforeseen error rejects the call instead of returning a reason; an island that replies with a promise that rejects is one.

## Limits

- A call sends more than the agent's parameters. It does what the visitor's press does, so a live request is the one the page declares, made as the visitor: the fields, stored values and fixed text its `send` names, the signed-in key as `Authorization` to its own backend, and cookies when the source has `cookies: true` (only to a backend on the page's own origin). This is so whatever the tool's class. A reply that stores a value makes each live node that sends it, has already asked and does not send on submit ask again. A static form posts all its fields, not only the parameters.
- A tool inside a popover, dialog or `details` that is closed when the page loads is not listed. It is listed within about 100 ms of the one that holds it opening, and unlisted within about 100 ms of its closing.
- An element hidden with `visibility: hidden` or `opacity: 0` is still listed, and a call acts on it, because entrance animations start at `visibility: hidden`.
- A tool whose element stops being visible without a `toggle` or an attribute written (a stylesheet change, a node removed) stays listed until the next of those or a window resize; a call returns `not-ready`.
- An act is listed before its island has mounted, and returns `not-ready` until it has: an island that loads when `visible` until it is within 200 pixels of the screen, `interact` until the visitor points at, presses or focuses it, `idle` until the browser is idle. An island that fails to mount stays `not-ready`.
- `input` and `change` fire once per field, not once per keystroke.
- A static form, and a live reply that navigates, promise no result: the document that would answer is gone.
- After a `timeout`, or a navigation during a call, the outcome is unknown: a send may or may not have gone out.
- A later request on the same live node (a second call, the visitor's press, a re-run on a value change, an `every` reload) replaces a `GET` in flight: the earlier call returns `timeout` at once. A `POST` in flight is not replaced: a second call is `busy`, and a press of the visitor's sends nothing.
- A scripted click does not move focus to the button as a pointer does. Only a form that waits sets focus; one with no `[type=submit]` button leaves focus where it is and still returns `{ "pending": "visitor" }`.
- A `filter` pressed while a `more` call waits for its rows (the button is `aria-busy`) ends that wait: the `more` call returns `{}`, as if it had shown its rows, though the filter's rows replaced them.
- If the browser refuses to register a tool, the script says nothing and registers the rest.
