# A surface in a page of a site

A page is written ahead of its visitors, and a [surface](surfaces.md) is drawn for one of them by a server. This puts a surface in a page: practice questions in a lesson, a planner beside an article. It takes three things: an island that names the module, the island on a page, and an address on your server.

Install the package beside the site: `npm install @culmjs/surface@beta`.

## The island

`islands/practice.json`, with no `.js` beside it:

```json file=islands/practice.json
{
  "module": "@culmjs/surface/page",
  "sources": ["practice"],
  "size": { "h": 370 },
  "load": "visible",
  "settings": [
    { "key": "lesson", "label": "Lesson", "type": "text" },
    {
      "key": "failed",
      "label": "Words when the server does not answer",
      "type": "text"
    },
    {
      "key": "restarted",
      "label": "Words when nothing was sent and must be typed again",
      "type": "text"
    }
  ]
}
```

`@culmjs/surface/page` is the only module an island can name. `sources` holds the one live source it asks, a `POST` entry of `liveSources` in `site.json`, so the address, the page policy, cookies and the sign-in key work as for all [live data](live-data.md):

```jsonc add=site.json
{
  "backends": [{ "name": "api", "url": "https://api.example.com" }],
  "liveSources": [
    {
      "name": "practice",
      "backend": "api",
      "path": "/practice",
      "method": "POST",
    },
  ],
}
```

It takes `persistent` and `guide` as any [island](islands.md) does, and no `budget`, `keep` or `fetch`. It may have one act, for [page tools](#page-tools). An agent cannot write it: `islands/` is out of its reach.

## On the page

```json file=pages/lesson.json
{
  "id": "lesson",
  "title": "Fractions",
  "slug": "/fractions",
  "root": {
    "kind": "column",
    "children": [
      {
        "id": "practice",
        "kind": "island",
        "props": {
          "island": "practice",
          "settings": { "lesson": "fractions" }
        },
        "children": [
          {
            "kind": "text",
            "props": {
              "runs": [
                {
                  "text": "Practice needs scripts. The lesson is complete without it."
                }
              ]
            }
          }
        ]
      }
    ]
  }
}
```

The children show with scripts off, until the first answer, and for good when there is none. Write in them what a visitor without the surface should know.

## The server

```ts
import { answerPage, createSurface } from '@culmjs/surface'

const questions = new Map([
  ['fractions', ['What is 1/2 + 1/4?', 'What is 3/4 of 8?']],
])
const words = (text: string) => ({ runs: [{ text }] })

const answer = answerPage({
  open({ settings, layout }) {
    const first = questions.get(String(settings.lesson))?.[0]
    if (!first) throw new Error('No such lesson.')
    const made = createSurface({
      registry,
      profile: { ...profile, layout },
      look,
    })
    if (!made.ok) throw new Error(made.problems[0].message)
    const action = { name: 'next', description: 'The next question' }
    made.surface.apply([
      {
        op: 'add',
        parent: 'homeroot',
        index: 0,
        node: { id: 'question', kind: 'text', props: words(first) },
      },
      {
        op: 'add',
        parent: 'homeroot',
        index: 1,
        node: { id: 'next', kind: 'button', props: { label: 'Next' }, action },
      },
    ])
    return made.surface
  },
  onEvent(surface, event) {
    if (event.kind === 'press' && event.action === 'next')
      surface.apply([
        { op: 'setProps', id: 'question', props: words('What is 3/4 of 8?') },
      ])
  },
})

// what your server runs for POST /practice
export const practice = async (request: Request) =>
  Response.json(await answer(await request.json()))
```

- `open` makes the surface of a visitor who has none yet. `onEvent` changes it with `apply`, `setData` or a stream; the page gets every patch that was made while it ran, in order.
- **The body comes from a visitor.** `answerPage` refuses one of another shape with a `TypeError`. `settings` may still hold anything, not only what the page says, and an event may name an action that is not on show: check both. Decide who may open a surface before you call `answer`. Leave `id` out of `createSurface`: a second surface with the same id is refused.
- It holds the surfaces in the memory of one process, the `keep` last used (500). When they are too many, a `person` with more than a tenth of them loses their own oldest first, and so do the visitors with no `person`, together, past half: nobody pushes out everyone else's by opening many under one `person`. Visitors nobody knows can still push out each other's. `person` must be something a visitor cannot get many of, such as an account: with an id you hand to anyone who asks, as a cookie of a first visit, limit how many you hand out, or leave `person` out.
- Requests about one surface wait for each other, for at most a minute: an `onEvent` that never ends does not hold up the ones after it for good. What it changes later goes with the answer that is made then. At most 20 wait or still run, one that never ends among them: one more rejects, as an `onEvent` that throws does. So 20 that never end stop the requests of that surface until one ends or the visitor loads the page again: give what `onEvent` waits for a time limit of its own.
- After a restart, or when a surface was dropped, the page gets a new one from `open`, the event it sent is dropped with the old one, and what was typed is cleared, since the old one may have been another person's. When the visitor had typed or pressed something, a status line then says that nothing was sent, with the text of the setting `restarted`, or an English sentence without it. Keep what must last in your own store, in `onEvent` or [`onChange`](surfaces.md#operations), and read it in `open`.
- Each event names the surface it was made on (`event.surface`). One made on another than it finds is dropped, and the page gets the whole state, with every field put back.
- Each event is given to `onEvent` once. The page sends one again when the answer was lost, with the same `event.id`, and gets the state as it is. One whose `onEvent` threw runs again, so change your own store last, or by that id.
- To refuse a `move`, send a [`reset`](surfaces.md#rows-a-person-moves) of its handle: with no change the row stays where the person put it.
- An `onEvent` that throws rejects: answer with an error status. The page then says so, and its next request gets the whole state as it is.

The page sends `{ settings, layout, surface?, v?, event? }`, and the answer is a JSON list of [patches](surfaces.md#the-patch), for a server that is not Node. Such a server drops an event whose `event.surface` is not the surface it has.

## Who a surface belongs to

A surface belongs to the person it was made for. Tell `answerPage` who is signed in, from your session or the key of the request and never from its body:

```ts
declare const answer: ReturnType<typeof import('@culmjs/surface').answerPage>
declare function personOf(request: Request): Promise<string | undefined>

export const practice = async (request: Request) =>
  Response.json(await answer(await request.json(), await personOf(request)))
```

`open` gets it as `person`. A request about a surface of another person gets a new one from `open`, its event is dropped, and what the first person typed is cleared. **Without it, whoever has the id of a surface can use it**, which is right only where nobody signs in.

With a sign-in key the page ends the surface itself when the key changes ([below](#in-the-page)). **With a cookie alone it cannot see that somebody signed out**, so what the first person saw stays on the screen until the next request, and until `open` has answered it. Then:

- Load the page again after a sign-in and a sign-out, as a form that posts to your server and is sent back does. Do not sign out with a request of a script and leave the page as it is, above all with `persistent`.
- Send the page with `Cache-Control: no-store`, so Back asks for it again and does not show it as it was left.

Signing out in another tab changes nothing in this one, with a key or a cookie: the surface stays on the screen. Refuse the old key or session on your server with a 401, and the surface goes at the next request.

## In the page

- One request at a time. Events wait, each with the surface and the state it was made on, and are dropped when an answer puts another surface in its place. What waits when the island leaves the page is still sent, also a text whose sending failed before: each once, and one that fails then is lost.
- The surface follows the light and dark of the page and its scheme button.
- `layout` is `phone` under 600 pixels of the island's width, `tablet` under 900, and `desktop` above. A new one is asked for when that changes.
- A link of the surface is followed as a click on a link of the page.
- When the server refuses, or does not answer in 30 seconds, a status line under the surface says the text of the setting `failed`, or an English sentence without it. An answer that comes later is not drawn. The presses, submits and moves that waited are dropped, and the visitor does them again; what they wrote or chose is still in its field, and is sent before the next one. The same press made again has the `id` of the first, so `answerPage` does not do it twice when only the answer was lost. This holds for the first answer too, and with none in time the children stay: answer from `open` at once, and fill the surface in answer to an event if that takes long.
- **A 401 ends the surface**, as a sign-in key that goes does: what was typed and what waits are gone and the children of the island show, until the key changes or the page is loaded again. So answer 401 when the session is over, and another status, such as 403, when only this press is not allowed.
- **A surface belongs to the person it was made for.** When the sign-in key for the server changes or goes, the surface is taken away with all that was typed in it, what waits is dropped, and the children of the island show again. Then the page asks for a new surface with the key of now, or with none, and `open` decides. A page the browser shows again on Back, with a key that is no longer the one of the tab, loads again. With `persistent` the surface stays over a change of page, with the settings of the first, but not over a change of key. With a cookie the page cannot see who is signed in: see [below](#who-a-surface-belongs-to).
- When an answer holds something the page's module does not know, since the server is newer than the page, the page loads again, once in a tab. A page kept open over an update so gets the new module; what was typed in it is lost.
- A script of the page that makes tools of a surface listens to `culm:surface` on `document`. Its `detail` is `{ el, view }`: the element of the island, and the view when the surface is drawn or another has taken its place, or no `view` when it goes. **Each time it hears one, it drops all the tools it made for that `el` before it makes new ones.** After a restart, or a change of person the page cannot see, the view is the same object with the surface of the next person in it, so an old tool would act on that one. The script of [page tools](#page-tools) does this for you.

## Page tools

A visiting agent can use the surface as a person does. Give its island one act, and offer it on the page, on a site with [tools on](actions.md):

```json fragment
"acts": [{ "name": "practice", "description": "What the practice panel can do now.", "class": "send", "changes": true }]
```

The page's island node then has `"acts": ["practice"]`. The act has `"changes": true` and the class `"send"`, as each call is a press that your server hears. What the surface offers now becomes the tools:

| On the surface                                                    | Tool                                                                                                   |
| ----------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| A form, a field or a button with an `action`                      | `practice.<action name>`, with the action's description and input                                      |
| The same one in the rows of a list                                | One tool with a required `row`, whose description gives the first words of each row                    |
| Buttons outside a list with one name, each with its own value     | One tool, with all the values                                                                          |
| Other blocks with one name, such as a button in each of two lists | One tool each, `practice.<name>.<block id>`                                                            |
| Always                                                            | `practice.read`: the words it shows, 4,000 characters at most. It is `read_` where an action is `read` |

- **A call is a press.** It fills the form and presses its button, so your server gets the same event as from a person, and checks it the same way. It waits for the answer of the server and says `{ "ok": true, "text": "…" }` with the words the surface then shows, and `kept`, the fields the agent left out that hold something, which were sent too.
- **What it does not do** it says in `reason`. `invalid`: with the `field`, or because there was nothing to send. `busy`: another call is on its way, or a form of the page waits for the visitor. `not-ready`: what it was for is no longer on show. `failed`: the server did not take it. `timeout`: no answer in 10 seconds. A call is judged before anything on the page is touched, so one that is refused changes no field and tells your server nothing. Two cases are left: a listener of your own page that stops the press, and a number field that the agent left out and in which the visitor typed something that is no number, such as `1e`. Then the answer is `invalid` too, nothing is sent, the fields hold what the agent gave, and a field with an action of its own has told its change. After `failed`, `timeout`, or a `not-ready` because the surface went during the call, your server may have heard the press. A change of a field with an action of its own that `failed` may still arrive with the next press, as a visitor's does; the same call again takes its place, so it arrives once.
- A question that does not show is not asked for, and a box in a closed `details` is not ticked. A form or a field with a required tick box has no tool: only the visitor ticks it.
- **No words of one person reach the call of another.** A call that began on a surface which another has taken the place of, or that is gone, answers `not-ready` and gives no text. In each tool's schema `$comment` is the number of the surface on this page, 1 for the first: it is how a tool of an earlier surface is known, and says nothing else.
- If a script of yours replaces `window._culmTool` and does not call the function that was there, the tools of the surface answer `not-ready`.
- It is `_culm/surface-tools.js`, 3,994 bytes, with a ceiling of its own of 4,000, only on a page that offers the act. It counts in `scriptBytes.tool` and not in `appScripts`. In a browser without `document.modelContext` it does nothing. In one that has it, on a surface of 134 elements with 60 buttons in rows it took 4.5 ms at each change.

## Size

The module is 29,988 bytes (12,053 with Brotli). It counts as `scriptBytes.surface`, with a ceiling of its own of 30,000, and not in `appScripts`; a page with several surfaces loads it once. `culm build` and `culm check` print its size when a page has a surface, and the `measure` tool returns it as `surface`. The live script and the islands script count in `appScripts` as always. See [limits.md](limits.md#a-surface-in-a-page).

## Not possible

- An answer is drawn when it is whole, not while the server still writes it.
- A visiting agent does not get a tool for a tick that only the visitor gives, a move of a row, a tab or a `details`.
- An island with `drawn: "host"` in such a surface shows its children: the page has no code of yours to draw it.
