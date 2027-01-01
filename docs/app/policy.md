# The site policy

Every built site carries one Content-Security-Policy. This page says what it holds, how it reaches a visitor on each host, and what it does not do. The claim is limited, and the limits below are part of it. It also stops holding in one case you choose: a site that adds a vendor script (Google Analytics, Tag Manager, Meta Pixel, Fathom, Cloudflare) widens its own policy, and Culm says so each time it builds ([When you add a vendor script](#when-you-add-a-vendor-script)).

**The claim.** On a host that sends the header, the page's resources, the requests its scripts make and its form posts go only to origins the site declares. Navigation of the page itself (a link, `location.href`) is not restricted by any policy a browser supports, so it is not restricted here. A form post is covered, by `form-action`.

## What the policy holds

One text, written by the compiler for the whole site. It starts from nothing allowed and opens each kind of resource to the site itself and to the origins the site declares:

- `default-src 'none'`.
- `script-src`: only the hashes of the scripts the site runs (until you add a vendor script: see [When you add a vendor script](#when-you-add-a-vendor-script)), and `'wasm-unsafe-eval'` when a page of the site runs a WebAssembly effect. No `'self'`, no `'unsafe-inline'`, no `'strict-dynamic'`. Every inline script, every `_culm/` file (live, navigation, islands, the GPU host, the tool script `_culm/agent.js`), every island module and every frame document's script is listed by hash, and each `_culm/` tag carries an `integrity` that matches. The tool script is one more hashed file; it adds no directive. `_culm/beacon.js`, the page-view beacon of a site with Plausible or Umami, is one more hashed file of the same kind, and so is `_culm/vendors.js`, the loader of a site with a vendor script. A product that compiles pages can add its own scripts (`hostScripts`): they too are listed by hash only, never by origin. Only a vendor script you opt into adds origins to `script-src`.
- `style-src 'unsafe-inline'`. See "Styles" below.
- `img-src`: `'self'`, `data:`, either `https:` (see "Images") or the origins in `origins.img`, and the asset origin when a host serves the site's files from elsewhere. With `origins.img` declared, a vendor script adds its image origins too.
- `font-src` and `media-src`: `'self'`, and that asset origin.
- `frame-src`: the embed providers the site uses and the origins a product declares for its own frames (`frameOrigins`: `https:` origins, or a local `http://localhost` or `http://<name>.localhost` origin for development), otherwise `'none'`.
- `connect-src`: the declared backends (`'self'` for one on a path of the site), plus `'self'` when the site has `navigation: "swap"` (the pages fetch each other) or when any page draws an in-page island with `fetch: "self"` (it reads the site's own files, [islands.md](islands.md#reading-the-site)) or a [search list](../folder-sites.md#search); otherwise `'none'`. Like `worker-src`, it is one text for the whole site, so one such island or list opens `'self'` on every page. A site that counts page views with Plausible or Umami (`analytics` in `culm.json`) adds the one origin of each provider (`https://plausible.io`, `https://gateway.umami.is`, or the self-hosted `api` origin). It is a separate input to the policy (`connect`) and not a backend: a backend also opens `form-action`, and this opens nothing else. `script-src` gains only the hash of `_culm/beacon.js`. A vendor script adds its own `connect-src` origins as well (see "When you add a vendor script").
- `form-action`: `'self'` or the origin a form posts to, plus the declared backends.
- `worker-src`: `blob:` when any page of the site needs the GPU worker (the policy is one text for the whole site, so every page gets it); otherwise `'none'`.
- `base-uri 'none'` and `object-src 'none'`.

The header form adds `frame-ancestors 'self'`, and `report-uri <backend>/csp-report` when a backend is declared with `reports: true`. A `<meta>` cannot carry either.

The policy is written first in every page as a `<meta>`, and for hosts that read one as a header, from the same function (`sitePolicy`, with `policyHeader` adding the two header-only parts). A test asserts that every page's `<meta>` holds the site's one policy text.

## How it reaches a visitor, by host

The host goes in `culm.json` as `"host"`: `netlify`, `cloudflare`, `vercel`, `firebase`, `github-pages` or `other`. With no `host` key the build behaves as for `other`.

- **`_headers`** is written for every host, with the policy for every path (on `github-pages` too, where nothing reads it). Netlify and Cloudflare Pages read it.
- **`vercel.json`** is written as well when the host is `vercel`, and **`firebase.json`** when it is `firebase`, each with the same header for every path. All three files also hold the pages' `cache` ([below](#how-long-a-browser-keeps-a-page)).
- **`github-pages`** cannot send a header. Its build reports the policy as `meta-only`: the visitor gets the `<meta>` in each page and nothing else. A `<meta>` policy ignores `frame-ancestors` and `report-uri`, so on that host nothing stops another site framing yours and no violation reports are sent. Its build also writes an empty `.nojekyll`: without it a site deployed from a branch loses `_culm/` and `_fonts/`, because GitHub Pages runs Jekyll, which leaves out names that start with an underscore.
- **`other`, and no `host` at all,** are treated as a host that reads `_headers`. Culm cannot know whether yours does. If it does not, you are in the `meta-only` case without being told.

Every address the build writes starts at the root (`/about`, `/assets/…`, `/_fonts/…`), and there is no base-path setting. The site must be served at the root of its origin: a GitHub Pages user site or a custom domain works, a project site at `user.github.io/repo/` does not.

`culm build` says which of the two applies when it finishes. A host that sends its own Content-Security-Policy header in addition does not replace this one: the browser applies every policy it is sent, so the result can only be narrower.

## How long a browser keeps a page

`cache` in `site.json` is for every page, and `cache` in a page's file is for that page and wins. With neither, the build writes nothing and the host's own default holds.

| `cache`                 | What is sent                                        | What it does                                                                                                               |
| ----------------------- | --------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| `false`                 | `Cache-Control: no-store`                           | Nobody keeps a copy; every visit downloads the page                                                                        |
| `true`                  | `Cache-Control: public, max-age=0, must-revalidate` | A copy is kept and checked with the host before each use                                                                   |
| a number, 1 to 31536000 | `Cache-Control: public, max-age=<n>`                | A copy is used for that many seconds without asking. **After a deploy a visitor can see the old page for as long as that** |

`0` is refused: write `true`. The build writes one rule for each page whose value is set, at the address the page is served at, in `_headers` and in `vercel.json` or `firebase.json`. The rule of the policy stays first and unchanged, and no two rules that set `Cache-Control` match one address, because Cloudflare Pages joins their values. The rule is for the page and nothing else: images, fonts, `_culm/` files, `llms.txt` and the Markdown twins keep the host's default. It covers the page's own address, such as `/menu/`, not the file's (`/menu/index.html`), which no link of the site uses. A page changed in place (`navigation: "swap"`) is fetched through the same browser cache, so its header holds there too. `culm dev` always answers `no-cache`.

What it does not reach:

- **The host's own network may still hold a copy.** `cache` speaks to browsers. Netlify keeps static files on its own network until the next deploy, and Vercel does not let a static file bypass its cache, whatever the header says.
- **A Cloudflare Cache Rule can override the header.** Look at the response header of a deployed page.
- **Cloudflare Pages reads at most 100 rules of `_headers`**, and the policy is one. With `"host": "cloudflare"` a build with more than 99 pages whose `cache` is set is refused; with `"host": "other"`, or no `host`, it prints a notice.
- **GitHub Pages sends its own header.** With `"host": "github-pages"` a `cache` is refused where it is written.

## Looking up linked hosts early

Before a browser follows a link to another site it has to look up that site's address. `dnsPrefetch` in `site.json` is for every page, and in a page's file for that page, where it wins. With neither, nothing is written and the browser decides; on an `https:` page browsers do not look up link hosts by themselves.

- **`true`** writes `<link rel="dns-prefetch" href="https://<host>">` for each different outside `http` or `https` host the page's links point to, in document order, 8 at most. An IP address or `localhost` needs no lookup and has none. Email links and links between your pages write none, and neither does a link the page does not draw or one a live list fills in later. Culm knows your own host only when the caller gives it (an absolute `Links.page`, a `canonical` tag or the page's alternate), so in a folder site write links to your own pages as page links, not full addresses.
- **`false`** writes `<meta http-equiv="x-dns-prefetch-control" content="off">`, which tells a browser that knows it to look none up.

**What `true` tells others.** The visitor's DNS resolver (their provider, employer or a public service) is asked for those hosts as soon as the page opens, so it can learn which sites the page links to, and from that which page was read, before any click and without one. Leave it off, or set `false`, on a page whose links say something about the reader.

Only live pages have the tags: the editor and a measured page have none. The policy does not change. **On a site with `navigation: "swap"` a page changed in place keeps the tags of the page the visitor first loaded**, because a swap does not replace the head: a `false` there stays in force on every page they go on to, and a page with `false` that is reached by a swap from a page with `true` does not get its own. If a page must have `false` however it is reached, set `false` for the whole site.

## Fetching the next page as a link is pressed

`"navigation": "prefetch"` in `site.json` has the browser fetch the next page as the visitor presses a link, before they let go. The page then opens as usual, with that answer in place of a new request. It is off unless you write it, and it takes the place of `"swap"`: a site has one or the other ([Changing pages in place](live-data.md#changing-pages-in-place)).

- **Which browsers.** Those with speculation rules, such as Chrome and Edge. Any other ignores the rules and opens the page as before.
- **Which links.** Links to another page of the site. A link to a file, to an address your host answers itself (a sign-out), to another site, to a part of the same page, or one whose address a live list fills in is not fetched early.
- **When.** On a press of the mouse or a touch, never on hover. A visitor who presses a link and then moves off it has fetched one page they do not open.
- **What is counted.** The fetched page runs no script until it opens, so the trackers of `analytics` count it only then. The log of your host sees the request at the press, with the header `Sec-Purpose: prefetch`.
- **`"cache": false` still holds for the next visit**, but the page that opens is the one fetched at the press, a moment older.

It adds no script file. A page with such a link has one line of rules, the same on every page, and `script-src` lists its hash. The editor and a measured page have none.

## When you add a vendor script

`analytics.vendors` in `culm.json` loads a vendor's own script: Google Analytics 4 (`ga4`), Google Tag Manager (`gtm`), Meta Pixel (`metaPixel`), Fathom (`fathom`) or Cloudflare Web Analytics (`cloudflare`). You type the vendor's ID and nothing else; Culm holds the origins in a frozen table (`VENDORS`, in `@culmjs/core/document`, like `EMBEDS`), so you never type an origin or a wildcard. You must also write `"widenPolicy": true` beside `vendors`: without it the build, and core's compile, refuse `vendors` with a sentence that says so. The opt-in is a deliberate second word, because of what follows.

**Culm's claim no longer holds for such a site.** Everywhere else in this page, `script-src` lists the hashes of the scripts the site runs and never an origin. With a vendor, `script-src` also lists the vendor's host, and a browser runs any script that host serves, now or after the vendor changes it, and any script that script inserts from the same host. A hash cannot pin a vendor's script: Google, Meta, Fathom and Cloudflare serve their files unversioned, and Cloudflare says a hash cannot be applied to its beacon. What stays true: the policy adds no `'unsafe-inline'`, no `'unsafe-eval'` and no `'strict-dynamic'`, no origin outside the table, and an inline script an injected or vendor script writes is still blocked. A site with no vendor builds byte for byte as before. A vendor's script runs in the page, so it can read what a visitor types in any field, a password included. It loads on every page of the site, so think twice before you add one to a site where people sign in.

**Culm says so each time.** `culm build`, the start of `culm dev` and `culm check` each print one notice on standard error that names the vendors that widened the policy, the origins added to each directive, and that the claim no longer holds. `culm-manifest.json` carries `policy: { widened: ["ga4", ...] }` (the key is absent without a vendor), and the MCP `describe` reply carries the same `policy` object with the notice text, read-only: no operation writes `culm.json`, so an agent cannot add or remove a vendor.

**How it loads.** Every page of the site loads one file, `_culm/vendors.js`, with an `integrity` hash like every Culm script, so a swap never meets a page that needs a file this page lacks. Its settings are `data-` attributes on its own tag (`data-ga4`, `data-gtm`, `data-meta-pixel`, `data-fathom`, `data-cloudflare`, each the ID you typed), so no inline script is written and in-place navigation stays on. The file writes each vendor's documented bootstrap (`dataLayer` and `gtag`, `fbq`) and inserts the vendor's own `<script src>`. Its size is reported as its own `vendors` row, reported and not capped, outside `appScripts`. It starts nothing on `file://`, `localhost`, `*.localhost`, `0.0.0.0`, `127.x` and `::1`/`[::1]`, so `culm dev` and local checks send no visit to your account. What it waits for is [Consent](#consent), below.

**Page views on a swap.** GA4, Meta Pixel, Fathom and Cloudflare count history page views themselves, and Culm adds no swap handling for them. Google Tag Manager counts a swap only if the container has a History Change trigger. Fathom is given `data-spa="auto"`. GA4 counts them through its Enhanced Measurement setting "Page changes based on browser history events", which Google turns on by default for a web stream: if you turned it off, turn it on. Culm's navigation script replaces the page's title before it pushes the new address, so a vendor that reads `document.title` on a history event reads the new one.

### Consent

`analytics.consent` says what a page does before a vendor script loads. It is `"ask"` or `"none"`, and it defaults to `"ask"` when `vendors` names any.

- **`"ask"`** (the default). Every page of the site holds Culm's cookie prompt: a region named "Cookie choice", hidden until the loader finds no stored choice, with one sentence that names the vendors and two buttons, Accept and Decline. Nothing from a vendor is asked for before the visitor presses Accept. Accept stores `granted` in the browser's `localStorage` (key `culm-consent`) and starts each vendor once; Decline stores `denied` and loads nothing, now or on any later page. The choice holds across in-place navigation and reloads, and syncs across open tabs via the `storage` event. A browser whose storage refuses the page still shows the prompt, and keeps the choice for that page only, so it asks again after a reload. Without JavaScript the prompt stays hidden, and no vendor runs either. The prompt comes right after the skip link, or first when the page has none, so Tab reaches the skip link, then the prompt, before the page; its buttons are native, so Enter and Space work; it does not take focus when the page loads, and when it closes after a choice focus moves to the page's `<main>`. Its rule (427 bytes, a bar over the foot of the window at `z-index: 30000`, above every layer a page can author) is written only on a page that has the prompt, and does not count against the `css` limit. The prompt's elements, like the skip link, do not count toward the 2,000-element ceiling either.
- **`"none"`**. The vendors start as the page loads, and no prompt is written. The build notice then adds that visitors in the EU may need to give consent first, and that this site has set `consent` to `"none"`. Choose it only when the site has its own consent step or no visitor needs one.

The prompt's words (its region name, its sentence, Accept and Decline) are English by default and translate through `Language.labels` like the skip link: `consent`, `consentText` (up to 200 characters, not 60, and ends where the vendors' names follow, for example "This site would like to use analytics cookies from:"), `accept` and `decline`. A vendor's own name is not translated. An agent cannot change these four labels (the MCP default guard refuses it, [mcp.md](../mcp.md#what-protect-refuses)): a person edits them in `site.json`.

**Changing the choice.** A visitor can change their mind as easily as they chose. A link to `#culm-consent` anywhere on the site, as the link of a button or a text link, opens the prompt again and puts keyboard focus on Accept, with no change to the address. So the site's footer can hold a button labelled "Change cookie choice" whose link is `{ "url": "#culm-consent" }`. Accept after that starts the vendors if they have not started; Decline after the vendors ran stores `denied` and reloads the page, so none of them runs on. Withdrawing consent stops the vendors from loading on the reloaded page and on later pages, but it does not delete the cookies they already set (such as `_ga` or `_fbp`); a visitor clears those in the browser. A `#culm-consent` link inside an open modal dialog shows the prompt only after the dialog closes, because the dialog makes the rest of the page inert, so put the link outside a dialog. On a site with `consent: "none"`, or with no vendor, a link to `#culm-consent` does nothing: there is no prompt and no loader to hear it. While the bar shows, the page keeps room for it below the content and scrolls a focused element in above it, so the bar never covers the element that has focus. (No new button action was added: an action would sit in the action table that every surface carries, and an ordinary link already reaches the loader.)

**Plausible and Umami are not asked.** The page-view beacon (`_culm/beacon.js`) sets no cookie, reads no storage and sends no identifier, so Culm writes no prompt for it and a site with only those two services has no prompt. That is the site's claim, not Culm's: Culm does not check what your provider does with the request, and whether a service is exempt from consent where you operate is for you to judge.

**The prompt is a mechanism, not legal advice.** Culm asks, remembers and obeys the answer. Whether the sentence is enough, whether a vendor needs more words, and what the law of your visitors' countries requires are for you and your lawyer.

### What each vendor adds

Each row adds exactly these origins and no others. `img-src` gains the image origins only when the site declares `origins.img` (see "Images stay open until you declare them"): otherwise it already allows every `https:` image. No vendor adds a `frame-src` origin.

| Vendor                                  | `script-src` adds                       | `connect-src` adds                                                                                                                     | `img-src` adds (with `origins.img`)                                                                                                    |
| --------------------------------------- | --------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| `ga4` (Google Analytics 4)              | `https://www.googletagmanager.com`      | `https://www.googletagmanager.com`, `https://*.google-analytics.com`, `https://analytics.google.com`, `https://*.analytics.google.com` | `https://www.googletagmanager.com`, `https://*.google-analytics.com`, `https://analytics.google.com`, `https://*.analytics.google.com` |
| `gtm` (Google Tag Manager)              | the same as `ga4`                       | the same as `ga4`                                                                                                                      | the same as `ga4`                                                                                                                      |
| `metaPixel` (Meta Pixel)                | `https://connect.facebook.net`          | `https://www.facebook.com`                                                                                                             | `https://www.facebook.com`                                                                                                             |
| `fathom` (Fathom)                       | `https://cdn.usefathom.com`             | `https://cdn.usefathom.com`                                                                                                            | `https://cdn.usefathom.com` (observed, not documented)                                                                                 |
| `cloudflare` (Cloudflare Web Analytics) | `https://static.cloudflareinsights.com` | `https://cloudflareinsights.com`                                                                                                       | none                                                                                                                                   |

The Google rows are Google's own list for GA4 without Google Ads or Google Signals ([Content Security Policy guide](https://developers.google.com/tag-platform/security/guides/csp)): the hosts of Ads and Signals (`*.google.com`, `*.google.<TLD>`, `*.g.doubleclick.net`) are not added, and both `https://analytics.google.com` and `https://*.analytics.google.com` are listed because CSP's `*.analytics.google.com` matches regional hosts (such as `region1.analytics.google.com`) and not the bare host. **The Meta Pixel origins are third-party guidance, not Meta's documentation**: Meta publishes no list of origins for a content security policy, so these come from the pixel's own base code and from guides that report what it requests. If the pixel does not report with them, the policy blocks it and the browser console names the origin. Fathom and Cloudflare publish no policy page either; their rows are the hosts their scripts load from and report to. Fathom's image origin is observed, not documented: its script may send a page view as an image request to its own host, so a site that declares `origins.img` would otherwise count nothing.

### Google Tag Manager runs only its built-in tag templates

A hash-only policy has no `'unsafe-inline'` that takes effect (once a hash is listed, a browser ignores `'unsafe-inline'`), no `'unsafe-eval'` and no nonce, because a static site has no per-request value. So, with `gtm`:

- Tags built from GTM's own templates (a Google Analytics tag, say) work.
- **Custom HTML tags are blocked**: they inject inline script.
- **Custom JavaScript variables are blocked**: they need `'unsafe-eval'`.
- **Any other vendor GTM loads is blocked**: GTM is a meta-loader, and every tag brings origins Culm cannot know at build time. `gtm` gets the Google Analytics origins in the table above and no more. The browser console and, when a backend takes reports, `report-uri` show what was refused.

A site that needs custom HTML tags, custom JavaScript variables or other vendors through GTM needs a policy Culm does not write, and has to leave Culm's policy to get one.

## Limits

These are stated, not tested away.

### Navigation is not restricted

No policy browsers support can stop a link, a redirect or `location.href = …`. A script that can run can send the visitor, and what it knows, elsewhere by navigating (a URL can carry data). The policy limits what the page loads and sends in the background; it does not limit where the visitor can be sent. Treat any code you let run on a page as able to do this.

### Styles: `'unsafe-inline'`

`style-src` allows inline styles because the compiler writes `style` attributes itself (the background of a hero, the margin of an icon, the paint of every shape). A policy with no inline style would break the pages Culm writes. Scripts stay hash-only. An injected style is therefore not stopped by this policy; an injected script is. This was a plan decision, recorded with its evidence in [limits.md](limits.md), not an owner ruling.

### Images stay open until you declare them

With no `origins` key in `site.json`, `img-src` keeps `https:`: a remote image keeps working, and so does a script that makes an image request to any `https` address (an image request is a way to send a short message out). Once `origins.img` is declared, only those origins are listed (and the poster origin of each embed provider the site uses), and the build refuses a remote image outside them with a `POLICY_VIOLATION`. Declare `origins.img` for any site that holds sign-in. An agent cannot declare it: `setOrigins` is refused by the default guard (see [mcp.md](../mcp.md)).

### The policy is per build

The hashes are the build's. A page from another build has hashes this document's policy does not list. So when you redeploy while a visitor has a tab open, the in-place navigation script compares the policy of the page it fetched with the one it holds, finds them different, and does a full page load instead of a swap. Nothing breaks; the visitor gets an ordinary page load. The same rule means a swap can never add a script the current policy does not allow.

### What is checked in a browser, and where

Every claim above that depends on browser behaviour was measured in Chromium only (a driver on the repository's own DevTools code, with no playwright). Safari and Firefox have not been run on the hash-only `script-src` with `integrity`, on `import()` against that policy, or on policy inheritance by `srcdoc` frames. Until someone does, treat those as Chromium results. This is an open item for the owner and is also listed in [limits.md](limits.md).

### What the policy does not cover

- It does not stop a script that is allowed to run from doing what scripts do within the page: reading the page, its storage and its form fields, and sending what it reads to a declared origin. That is why an island from a package runs in a sandboxed frame by default (see [islands.md](islands.md)).
- It does not stop WebRTC, which has no directive. It is open from a framed island: measured in Chromium with the test driver's two flags dropped, and not run in Safari or Firefox. The test driver launches Chromium with two flags that hide it (see [islands.md](islands.md) and [limits.md](limits.md)).
- It does not give an outside tool a place to run a script in the page. A form, a scheduling page or a player from another service is a frame: its provider's origin is in `frame-src`, and what runs in the frame runs on that provider's origin, under that provider's rules. `script-src` lists hashes and never an origin (with one exception, above), so there is no trusted script origin, and a vendor's own script tag cannot be added by hand, through `hostScripts` or by an agent: only the five vendors of `analytics.vendors` can, each with `widenPolicy`, and that widens the policy (see "When you add a vendor script"). Culm also writes no script that makes the frame: the page holds a link, and a product that wants the frame passes its own script through `hostScripts` (see [overview.md](../overview.md)).
- It is not a replacement for a backend that checks the key. The page is public; see [live-data.md](live-data.md).

## What a person does

- Set `host` in `culm.json`.
- Declare `origins.img` once the site has sign-in.
- Add `analytics.vendors` and `widenPolicy` only when you accept that the vendor's host can serve the site any script; read the notice the build prints.
- Deploy `_headers` (and `vercel.json` or `firebase.json`) with the site, and look at the response header of a deployed page. A `<meta>` in the page is not proof that the header is sent.
- Redeploy knowing that open tabs will load in full once.
