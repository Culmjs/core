# Live data, values, sign-in and navigation

A site can read from a web service in the visitor's browser: a list of rows, a form that saves, a sign-in. Every page is still its own static HTML file, but a page with live parts is not complete without its scripts: with scripts off a live list has no rows (the build holds a template and no rows), a live form has no `action` and sends nothing, a framed island is a blank frame at its reserved height, and an in-page island keeps its fallback. The parts below are opt-in, loaded only on a page that has a live node, and each has a stated limit.

The sample application in `packages/tools/__browser__/fixtures/app` uses all of this and is the one end-to-end test (`cuj6.spec.ts`).

## The pieces

In `site.json`:

- **`backends`**: the web services pages may call, `{ name, url, reports? }`. A url is `https://host[:port][/base]`, `http://localhost[:port]` or a path of this site such as `/api`; no user name, query or fragment. With a path, one build works on a test host and on the live one, and the browser needs no CORS headers. The server that has the pages must also answer the path: `culm dev` serves files and passes no request on.
- **`values`**: named state that outlives a page view, `{ name, type, initial, keep, secret?, query?, pattern? }`.
- **`liveSources`**: a request a page may make, `{ name, backend, path, method?, cookies? }`. `path` starts with `/` and is literal. `method` is `GET` (the default) or `POST`.
- **`navigation: "swap"`**: pages change in place (below). The other value, `"prefetch"`, fetches the next page as a link is pressed ([policy.md](policy.md#fetching-the-next-page-as-a-link-is-pressed)).

On a node, `live: { source, load, send?, rows?, then?, else? }`:

- `load`: `view` (when the page loads), `enter-view` (when the node comes into view; use it for a block shown only to a signed-in visitor, since `view` asks at page load even while the block is hidden), `trigger` (when a trigger says `{ "load": "<node>" }`), `submit` (when its form is submitted), or `{ "every": seconds }`.
- `send`: what the request carries, by name: `{ "value": "q" }` (a site value), `{ "field": "email" }` (a form field read when the request is sent) or `{ "text": … }` (a fixed text or number).
- `rows`: the name of the key in the reply that holds the list. With none, the reply itself must be a list.
- `then` and `else`: replies, below.

A node with `repeat` and `live` is a live list. A form field takes `key` (the name a live form sends) and `input` (`text`, `email`, `password`, `search`, `number`).

## Decisions of the grammar

These are fixed. Each one is a limit on what a site can say.

- **Where `send` goes.** In the query string for `GET`, in a JSON body for `POST`, in the alphabetical order of the names, whatever the order in the file. A request is never sent as a form encoding.
- **`field` only on a form.** A `{ field }` entry is allowed only on a `form` node (the live setting sits on the form itself), and is read from the field whose `key` it names when the request is sent.
- **A disabled field is left out.** A `{ field }` entry that names a disabled field puts nothing in the request (the key is absent, not empty), and the action that sets a site value from a field, `{ value, from }`, does nothing for one: the value stays as it was.
- **No password in a `GET`.** A `{ field }` that names a password field on a `GET` source is refused at validation (`POLICY_VIOLATION`), so a password cannot land in a URL, a log or a history. Use a `POST` source.
- **A static form posts a password only where the host says so.** A form with no `live` posts to the address of the host's `links.form`, and one that holds a password field is refused unless the host sets `links.passwords: true` and the address is safe to send it to ([overview](../overview.md#compiling)). A live form with a `POST` source needs neither.
- **A live list supports `repeat.max` only.** `filter`, `exclude`, `sort`, `group`, `skip` and a nested repeat on a live list are refused (`UNSUPPORTED_CAPABILITY`): the backend does these through `send`. `repeat.source` still names a data source, which gives the field names the bindings are checked against and the sample rows an editor shows. A list also stops at its share of the 2,000-element page ceiling: the lists of a page share the room that is left equally, and what one does not ask for goes to the others. `culm build` says when a list shows fewer rows than its `repeat.max`.
- **A live list's row fills text, an image source, a button and links.** The page script copies the row once and writes a row's field into the words and address of a paragraph, an image's `src`, a button's `label`, and the `link` of a button, an image, a row, a column or a box. A row may also be dressed by its data (a `when` layer on `item.<field>`), a button take `disabled`, `current` and `pressed` from it, and a click set a value from it: see [lists and rows](../lists.md). Nothing else follows the row. Binding any other prop to a field of the row (`alt`, `fallback`, `summary`, `tag`, an icon's `link`), a code block's words, or a show condition on a field of the row is refused (`UNSUPPORTED_CAPABILITY`): let the source return only the rows to show, and write the other props on the block. A row cannot hold its own state or a trigger that sets a state either, because the copies arrive after the page scripts have wired the page: put the state on a block outside the list.
- **Replies run in the order listed, and `goTo` runs last.** A list holds at most 8. A reply is one of `{ store, field }` (keep a field of the answer in a value), `{ "store": { "eta": "arrives", "status": "status" } }` (keep a whole record: each key is a value, each word a field of the answer, 1 to 32 of them, and it counts as one reply), `{ clear }` (clear a value), `{ show, is }` (set a state), `{ close: true }` (close the dialog or popover the node is in) and `{ goTo }` (go to a named page of the site). A block that stores a person's name must also `send` that value, or a late answer brings the name back after a sign-out; where the sign-out clears a key, the tab in which it does so needs no `send` for that ([below](#the-key-a-secret-value)). There is at most one `goTo` per list, or in `else` one for each `status`, and it is not an address: it names a page, and a page that is off or has no safe address has no entry, so the script does nothing for it. The script goes there as a click on a link does: with `navigation: "swap"` the page changes in place and a `view` value stored by the same list is still set on arrival; any full load drops it, and a `goTo` to the page the visitor is already on is a full load, as is one to or from a page that cannot change in place ([below](#changing-pages-in-place)). So a list that stores into a `view` value and has a `goTo` is refused on a site without `navigation: "swap"`: keep that value for the `tab`.
- **A reply in `else` may name one `status`**, 300 to 599, and then runs for that status alone; `0` is no answer, or one that cannot be read. `else: [{ "status": 401, "goTo": "sign-in" }, { "store": "why", "field": "error" }]` sends an ended session to sign in, and keeps the `error` text of the body of any refusal in the value `why`. The text is written as text, never as HTML, and a refusal that gives none clears the value, as does one of another status. A tool that returns the text of the form returns it too, when the form shows the value.
- **What an error is.** A network error, a status outside 200 to 299, a body that is not JSON, or a `rows` that is not a list sets the node's state to `error` and runs `else`. A live list keeps the rows of its last good answer, except on a 401 or a 403, which clears them, and until a value that it sends goes back to `initial`: they may no longer be the visitor's to see. An HTML answer is an error and none of it enters the page.
- **Superseded replies are dropped.** A new request of a node aborts the one in flight, and a reply to any but the latest is ignored.
- **A `POST` from a form or a trigger is sent once.** Until its answer comes, a second press sends nothing, and a click that would load that block again does nothing at all, on whatever button: no value is set and no dialog opens, so the page goes on naming what was sent.
- **A short `POST` goes on to its end when the visitor leaves the page.** Short is up to about 4,000 characters, where one outside ASCII counts for more. A longer one can be lost then. The next page may ask before the server has the write. A write that the browser refuses, or whose connection is lost, shows `error` and is not sent again by itself: the server may have it already. What an island sends with `ctx.load` ends with the page, whatever its length.
- **After a minute without an answer the block shows `error`, though the server may still finish the write.** The visitor may then send it again. So let the server take the same order twice without harm: send an id with it, such as an order number, by which the server knows an order it already has.
- **A value change reloads once, after 300 ms.** A live node reloads when a value named in its `send` changes, 300 ms after the last change. A form does not: it waits for its own submit. Nor does a `POST` loaded by a trigger: it is sent only when the trigger fires.
- **`every` is in seconds, at least 5.** Validation refuses less. The timer skips a tick if the node is still waiting for an answer. A visitor can still change a filter to start a new request. The timer stops when its node leaves the document. A refresh updates the rows in place by position, so a link keeps keyboard focus while its row and address remain. If the order changes, focus stays at the same position. A row that holds a field or a `details` is drawn anew when its data changes or it moves, so nothing typed or opened in it passes to another row: what the visitor typed there is lost. For a form about a row, open [a sheet](../lists.md), which keeps the words with their row.
- **`{ value, by }` never goes below 0.**
- **No build-time rows.** A live source has no rows at build time (files only): the built page holds a template and the loading appearance. Measure never calls a backend; a live node is measured in its `loading` appearance, then a live list filled with the rows of the file its `repeat.source` names ([other states](../folder-sites.md#the-other-states-of-a-page)); an island is measured as its fallback.

A live node holds the reserved state `live` with values `loading`, `sending` (a `POST` from a form or a trigger is on its way), `ready`, `empty` and `error`. A `when` layer reads it like any state: on the live node and on what is inside it, and nowhere else. A block outside it needs a state of its own, on a block around both, which `then` and `else` set with `{ show, is }`. Three things about it that a site should know:

- **A `submit` or `trigger` node starts at `loading` and stays there until it is used.** Nothing runs it at view, so a `when` layer on `live: loading` shows on a form from first paint. For "a request is in flight" use `sending`; a `GET` form has only `loading`.
- **An `every` reload sets `loading` again** each time, so a `when` layer on `loading` flashes when the next request starts.
- **Words beside a list** ("Looking", "None yet", "Could not load") go in a second live block with the same `source`, `load`, `send` and `rows`, which is `empty` when its rows are. Each text in it is hidden, and shown by a `when` layer on `live`. It is a request of its own.

## Values and their three lifetimes

`keep` says how long a value lives:

- **`view`**: in the page's memory. It survives an in-place page change, and is gone on a reload, a new visit or any full page load (see [Changing pages in place](#changing-pages-in-place) for when a change is not in place).
- **`tab`**: in `sessionStorage`. It survives a reload and is gone when the tab closes.
- **`visits`**: in `localStorage`. It survives visits, and the open tabs of the site share it: a change in one, or its return to `initial`, shows in the others at once. A live block that sends the value asks again in each tab. Another person may be behind the new text, so in the other tabs the block first loses its rows. A text that a tab had less than a minute ago, with nobody doing anything on the site since, is not asked for: the block shows its `error` state, and asks when the visitor next clicks, types or comes back to that tab. A return to `initial` always asks, and takes the rows off at once in this tab too, whatever the next request brings. Only the rows of a good answer whose own `then` puts the value back stay, those of a `GET` until it has asked again: they are what that press asked for. A block that waits for a press or a submit does not ask, and its rows go in the same way. When the value changes while its request is on the way, a `POST` still ends and shows its state, but its rows are not drawn, and `store` leaves that value as it is now, so a late answer does not bring back the name of a person who signed out. All this holds only for a block that sends the value: see `cookies: true` in [The key](#the-key-a-secret-value) for one that does not.

A field that sets a `tab` or `visits` value needs a `bind` to it, or the visitor sends words they do not see: after a new load the field is empty, while the value still holds the old answer. For a box that means consent use `"keep": "view"` and no `bind`. `culm build` and `culm check` say where a request sends such a value and its field does not show it.

A field bound to a shared value keeps what the visitor typed in it. When two tabs change a value at the same time, both end with the text that was stored last. A page on which the name has another `type` or `keep` is not touched. `view` and `tab` values, and every secret, stay in their own tab.

A reply may store a shared value that the block itself sends. Two tabs that get different answers, one in each language for example, would then make each other ask for ever. So a tab asks once for each text it is given; when the same text comes round again it takes the text and does not ask, until the visitor clicks, types or sends a form in one of the tabs. The time of that act is kept in `localStorage` as `culm-t`. A reply that stores a new text every time, such as a clock, has no end in one tab either: do not send a value that the reply writes.

### A value from the address

`query` names the part of the address that gives the value, so a link opens the page on one record:

```json fragment
"values": [
  { "name": "parcel", "type": "text", "initial": "", "keep": "tab", "query": "n", "pattern": "PW-[0-9]{4}-[0-9]{4}" }
]
```

`/track/?n=PW-4471-2085` sets `parcel` before the first request goes out. The address wins over a value that was kept, and an address without the name changes nothing. The value needs `"keep": "tab"` or `"visits"`, and a `secret` takes no `query`.

`pattern` is a regular expression, at most 200 characters, that the whole text must match. A text that does not, one of more than 200 characters, a number that is none and a boolean other than `true` or `false` are not taken. **Anyone can write a link**, so without a `pattern` anyone can put words of their own where the page shows the value; `culm build` and `culm check` say so. For the same reason a node that loads by itself may not send such a value to a `POST` source with `cookies`: let the visitor press a button for it.

A `pattern` that can hold the page up is refused: `(a+)+` can take a minute on a text of 28 letters that does not match, and a link can bring that text. A group that itself repeats is fine where each round starts or ends with a character of its own, as in `[a-z]+(-[a-z]+)*`. A pattern may read a group again (`\1`, `\k<name>`) once and in no repeat. One that the check cannot follow is refused too. The check is an estimate and no promise: it tries texts of up to 200 letters, and some letters stand for all the others of a class, so a rare pattern can still be slow. A slow pattern of your site holds up only the page of its own visitor.

A value is `text`, `number` or `boolean`. The page keeps a value current only in the words of a paragraph (`bind` on a text run, or a text property of a component use), in a [field](../forms.md#a-field-that-starts-from-data) and in a `when` layer; a value bound to any other prop would stay at its `initial`, so that is refused (`UNSUPPORTED_CAPABILITY`). A read of the value on the page is mirrored on `<html data-v-<name>>`; a secret is mirrored only as `set` or `unset`. A `when` layer reads a site value as `{ state: "site.<name>", is }`.

### A page that comes back

A browser may keep a page as it was and show it again on Back. A visitor who signed out in the meantime would leave their data to the next person. So such a page, when it has a secret or a `tab` or `visits` value, or asks a source that sends `cookies`, checks before it shows anything:

- **It loads again** when a secret changed or is gone, when it holds a key kept for the `view` or one the browser would not store, when a value is back at `initial`, when any value changed on a page that uses a live source, and always when one of its sources sends `cookies`. What was typed is then lost, in a form too: the next person may not be the one who typed it.
- **It stays** in every other case, with what was typed. New values are set in place. A typed password is always emptied.
- **It is never blank for good.** When it cannot load again, the visitor sees the browser's own error page, or after 2 seconds the page's title as a link that loads it, with nothing of what the page held. That also comes when scripts are off by then.

The page sees only what is stored in the browser. When a backend ends the session by itself, the page learns of it at its next request. A page with only public live data does not check, and stays as it was.

## The key (a secret value)

`secret: { backend }` marks a value as a key. Its rules:

- **A secret is `view` or `tab`, and never `visits`.** Validation refuses `visits`, so a key does not stay in `localStorage` between visits. A secret is text.
- **`Authorization: Bearer <value>` goes only to its own backend**, and to nothing else: not to another backend, not to a frame, not in a query. Its `initial` is never written into the page.
- **A late answer does not undo a sign-out.** When a key is cleared or changed while a request is on its way, the answer does not store over it. When it is cleared, a good answer stores nothing else either, such as the name: its `then` still runs `clear`, `show`, `close` and `goTo`. Once another key has been set after that, by the next person, nothing of such an answer is done: a refusal that clears the key does not sign them out. Nor is anything done of a 401 to a request that was sent before a refresh of the key, or before the first sign-in: it speaks of the key before, so the block shows its `error` state and the visitor stays signed in. A refusal stores nothing either, unless the press that cleared the key also sent the request: a sign-out that was refused may say why, unless another key has been set by then. So where one press both sends a sign-in and clears the key, put `clear` before `load`: after it, the new key is not stored. A sign-out is the other way round, `load` before `clear`, for its request needs the key. And when another request finds that the old key has ended, and clears it while a sign-in is on its way, that sign-in is not kept: the visitor signs in once more. On a site that signs in with a cookie only, send the name.
- **A cleared key takes the rows with it.** The rows of every live list on that key's backend go at once, and an answer still on its way draws none. The lists do not ask again by themselves. A list that is for everybody and stands on a page with a sign-out goes on a backend entry of its own, with the same `url` and no key: then it keeps its rows. A key that only changes, as by a refresh, touches no rows. So a sign-in over another person's key must clear it first, or the rows and the name of the person before stay: `then: [{ clear: "token" }, { store: "token", field: "token" }]` in the sign-in form, and `store` alone in a refresh. Such a sign-in belongs in a form: a live list whose own answer clears the key loses the rows of that answer too.
- **The password is never stored.** A password field's text is read when the request is sent, never written to a value or storage, and a live form clears its own password fields after any reply, an error included. A trigger that would copy a password field into a value is refused.
- **`cookies: true` on a source** sends cookies with `credentials: "same-origin"`: for a backend on another origin the browser sends none. Without it, no credentials are sent. Culm does not see a cookie change. The server must end the session itself at a sign-out, not only the cookie: a late answer that sets a session cookie puts it back. So a block with a person's own data must also `send` a `visits` value that the sign-out clears, such as the name. Without it the rows stay after a sign-out on every open tab, the one where the visitor signed out too. Hiding the block takes them out of sight only: they are still in the page.
- **Whatever holds the key can use it.** In-page code can read it. See [islands.md](islands.md).

Marking a value secret, or changing where it is sent, is a person's decision: the default guard of the MCP server refuses it (see [mcp.md](../mcp.md)).

## What this does not protect

- **A page marked "signed-in only" is still a public file.** A `when` layer that shows content only when `site.token` is `set` hides it with CSS. Every byte of it is in the HTML that anyone can request. Hiding is not access control. Put private data in the backend's replies, and make the backend check the key.
- **Rows are text.** They are written with `textContent`, never as HTML. A link in a row is used only if it is `http:`, `https:` or `mailto:` after it is resolved against the page (so `javascript:` and its disguised spellings get no `href`), and an image only if `http:` or `https:`.
- **The policy does not restrict where a link goes** ([policy.md](policy.md)).
- **A live form never posts natively.** It has no address, `method="dialog"` (a native submit does nothing; Firefox before 98 does not know `dialog` and may navigate to the same page with no field values), no static form id and no `name` on its fields (only radio inputs carry `r-<key>`, or a fieldset group name when keyless, so a radio group works without shadowing any form element member), so with scripts off, or before the live script has run, nothing a visitor typed is sent anywhere. The script reads the fields by their `key`.
- **The honeypot is not a defence.** A form carries a hidden `website` field; a filled one sends nothing. It stops a form-filling bot and nothing else.
- **A live request is limited by the browser, not by Culm.** There is no rate limit and no retry. `every` is the only repeat.

## Browser floor

The scripts are built for ES2017, and the live script for ES2020. It also uses `Object.hasOwn` (own-property reads of replies, so a key like `__proto__` is never a lookup), which sets its floor at Chrome 93, Safari 15.4 and Firefox 92. The islands script uses `import()` and three observers; their floors were not measured. What a browser below the floor does with a page was not tested. All of it was run in Chromium only.

## Changing pages in place

With `navigation: "swap"`, a click on a link to another page of the site fetches that page and puts its content in place of the current one. Every page is still its own file; with scripts off the links are ordinary links. Values survive (they are held by the live script, which is not run again). The page's own content is replaced, so text typed into a field is not kept.

It is taken over only when all of these hold; otherwise the browser does an ordinary load:

- The link is on the same origin, no modifier key is down, the button is the main one, `target` is not another window, and it is not a download.
- The fetched page answers as HTML with no error, ends on this origin (a redirect from `/about` to `/about/` is followed), and is marked as swappable. A page with a timeline, a GPU effect or a container with `track` is not: the pointer script wires its nodes only as the page loads. A `track` in the header or footer is on every page, so no page of that site is swappable. Nor is a page whose scripts would pass `appScripts` together with `nav.js`: it is not refused, it loads in full.
- **A page that loads in full does not load `nav.js`.** It never swaps, so it needs no script: the file, its hash and the page's tag are left out, and `stats.scriptBytes.nav` is absent. A site with no page that can swap ships no `_culm/nav.js`, and its policy drops the `'self'` that navigation puts in `connect-src`; declared backends stay, and it is `'none'` only with no backend and no island with `fetch: "self"`. Where one page can swap, the file and `'self'` stay, and only that page loads the script.
- **Every `_culm/` script of the fetched page is already loaded on this page, with the same tracker `data-*` attributes.** The three files of list tools (`page.js`, `list-tools.js`, `tools.js`), the search (`search.js`) and the tool scripts for agents (`agent.js`, `agent-tools.js`) are the exception: a swap adds those the new page needs, each once, with its integrity hash, and no other file. One that fails to load is asked for again by the next page that needs it. A change of page loads in full when a tracker tag's `data-*` settings (such as vendor IDs or `consent`) change. To move from a page to a page that draws an island, the page you leave has to load that island's module too. The sample application draws the chart on each of its three live pages for this reason.
- **The fetched page carries the same policy text.** A page of another build, after a redeploy, has other hashes; the visitor gets a full load ([policy.md](policy.md)).

**The list tools after a change of page.** The scheme a visitor chose stays, on every page with a scheme button; a page with none shows as it was built. A filter is in the address, so the back button finds it again. The rows that `more` had shown are not kept. With storage blocked the scheme is not kept either.

The back and forward buttons swap too, and each page opens where the visitor left it, also after a reload. Two pages open at the top: one that is only tall once its live rows are there, and one that this step loads in full. In a browser without the `scrollend` event, Forward opens the page at the top. A view transition is used where the browser has one, unless the visitor asked for reduced motion.

Cost: the navigation script is 2,701 bytes.

## Bytes

A page pays for these scripts only when it uses them. Raw minified UTF-8 bytes, measured from the build:

| Script                                                    |  Bytes |
| --------------------------------------------------------- | -----: |
| live                                                      |  5,466 |
| live, on a site with a list that loads `every`            |  5,787 |
| navigation                                                |  2,701 |
| islands (+broker)                                         |  3,035 |
| pointer (`track`)                                         |  1,065 |
| `page.js`: copy, progress, scheme                         |  1,594 |
| `list-tools.js`: filter, more, turn                       |  2,909 |
| `tools.js`: a page with some of both, in place of the two |  4,229 |
| `rows.js`: rows and lists by their data                   | 11,225 |
| the scheme's restore, on a page with a scheme button      |    276 |
| a frame's runtime                                         |    734 |

`rows.js` ([lists and rows](../lists.md)) is outside `appScripts`, as the states script is.

The scripts, the frame runtimes and the island modules a page loads count together against `appScripts`, 13,508 (12,073 until 0.0.1-beta.11). A page with live, navigation, islands and one frame is 11,936 before any module; each further frame adds 734 and its module. In the sample application the items page is 11,611 with navigation (5,466 + 2,701 + 3,035 + 409 for its chart module). With a `more` list button it is 11,819 without navigation, and loads in full, since navigation would take it over the ceiling. With a scheme button it is 13,481 with navigation.

A page with live data, an island and a scheme button has 3,137 bytes for the island's module (5,466 + 3,035 + 1,594 + 276 are the rest). Live, islands and `tools.js` leave 778, and 502 with a scheme button. A list that loads `every` few seconds takes 321 of them. Such a page is reported with `RESOURCE_LIMIT_EXCEEDED` at `appScripts` when it adds more: `compilePage` still returns the page with that problem, and `culm build` refuses it. A host that offers such pages raises `limits.appScripts` (to at most 48,000) in `createRegistry` ([overview.md](../overview.md#plug-ins)); a folder site sets `limits.appScripts` in `culm.json` ([limits.md](limits.md)).

A plug-in's tool script (`_culm/agent.js`, [actions.md](actions.md)) has its own ceiling, `toolScript`, 3,456 bytes, outside `appScripts`. The second one, `_culm/agent-tools.js`, has the same ceiling, and the one of a [surface](surface-in-a-page.md#page-tools), `_culm/surface-tools.js`, 4,000. A page with tools also has two fewer elements of room for live rows under the 2,000-element ceiling (three with the second script): the tool table and the scripts' tags.
