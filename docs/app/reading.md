# Reading: Markdown twins and `llms.txt`

This page is the behaviour reference for the `features.llms` setting. It makes the build write, beside each page, a plain Markdown file of that page's text, and at the site root `llms.txt`, which lists them, and `llms-full.txt`, which holds them all. A reader that does not run a browser (a program fetching the page, a model given the page as text) can read the twin and not the HTML.

## The setting

```jsonc file=culm.json
// culm.json
{ "features": { "llms": true } }
```

- It is a boolean. Any other value is refused with a problem at `features.llms`.
- **New projects have it on.** `culm init` writes `"features": { "llms": true }` into `culm.json` (owner ruling 20).
- **Existing projects stay off.** A `culm.json` without the key is the same as `false`.
- **With it off, the build output is byte-equal to a build before the setting existed.** `packages/tools/__tests__/build/bundle.spec.ts` checks every file of the `site-basic` build against a recorded set of hashes, for no `features`, `{ "llms": false }` and `{ "llms": false, "gpu": false }`.
- With it on, the build adds files, and each page with a twin has one tag more in its head, `<link rel="alternate" type="text/markdown" href="/about/index.html.md">`. `culm-manifest.json` and all else are byte-equal to the off build (same test file, "llms on").
- `culm dev` serves them. `culm check` measures the pages without them (`measure/run.ts`).
- A [redirect](../folder-sites.md) may not start at `/llms-full.txt` while it is on.

## The files

For each page that builds, the twin has the page's html path with `.md` added:

| html file          | twin                  |
| ------------------ | --------------------- |
| `index.html`       | `index.html.md`       |
| `about/index.html` | `about/index.html.md` |

`llms.txt` is at the site root. It is an H1 with the site's name, the `description` of the home page as a quote, a `## Pages` heading, and one list item per page, in page order: a link to the page's twin, and the page's `description` after it:

```md
# Basic

> A small bakery in Leeds.

## Pages

- [Home](https://example.org/index.html.md): A small bakery in Leeds.
- [About](https://example.org/about/index.html.md)
```

A page with no `description` has none in the list, and with none on the home page there is no quote. Links are full addresses when `site.json` has a `url`, else root-relative paths; so is the one in a page's head. Characters that would end a link target (whitespace, parentheses, `<`, `>`, backslash) are percent-encoded. A page that fails to compile has no twin and no line in `llms.txt`.

`llms-full.txt` starts with the same name and quote. Then comes each twin as it is, in page order, under a comment with its address: `<!-- https://example.org/about/index.html.md -->`. Past 1,000,000 bytes a build says so in a notice.

A host that calls `compileSite` with its own `links.page` gets each twin named beside the address that gives its page: `/docs/about` has `/docs/about/index.html.md`.

Culm writes no `robots.txt`: a folder site has no place for one of its own that would win over it, and without the file every crawler may read everything. Add yours to the output folder after `culm build`.

**The twin path rule is Culm's choice.** The llms.txt convention (llmstxt.org, read on 2026-12-05 through a web-fetch summary, not as raw text; the commit of the convention's repository was not confirmed) says a page's Markdown version is its address with `.md` added, or its extension replaced by `.md`. For an address with no file name it was not confirmed what the rule gives: the fetched text was garbled. Culm therefore does not claim to follow the convention there. It appends `.md` to the html path, so a twin is a file the build writes at a path nobody has to guess. The owner is to confirm this rule.

## What a twin leaves out

A twin is the page's text and structure: headings, paragraphs, lists, tables, code blocks (a `pre`), links (a button that is a link is one) and labels. The page's title is its first line, and is not written again when the first `h1` says the same. Two links that follow each other, and two inline elements that are separate nodes side by side (two `span` texts in one box), are written with one space between them; the runs of one text (a styled run, a link run) are written as they are, so a word split across styled runs stays whole. It leaves out:

- **Live content.** A node that reads a live source (a list or a table; a live form is written the same way in the code, but no test covers it) is written as a line `Live content: <source>`, naming the source and not showing any row. A published live page holds no rows anyway; they come from the backend when the page runs.
- **Nodes hidden on every layout.** The page does not draw them, so the twin does not hold them. A node hidden on the phone only is still in the twin.
- **Nodes the style hides at every width as the page loads.** The last `when` entry with `hidden` that holds in the state the page starts in decides: the first value of a state, of a site value, or the row's own field. Where none holds, a node with `base.hidden` is left out unless `tablet`, `md`, `sm` or `phone` has `hidden: false`. So the open panel of a set of tabs is in the twin and in the search index, and the closed ones are not. A node only an `atWidth` entry would show is left out (the twin has no width to ask). The page marks a left-out node `data-tw-hidden` (live pages only) so the twin can tell it from content.
- **The way round the site.** The site's header and footer, every menu and breadcrumb (`nav`), and buttons that are no link. `llms.txt` lists the pages.
- **Dialogs and popovers,** with everything in them.
- **Styling.** No colour, size, spacing or layout.
- **Mail addresses.** A plain `mailto:` link on a live page is already written without its address in the page, unless the site has `"hideEmails": false`; the twin does not write it either. A hidden `mailto:` whose text is the address itself is still written as `user [at] domain`, the same as the page.
- **Images, as their alt text.** An image is written as `Image: <alt>`, and nothing if it has no alt text.
- Inputs, selects, text areas, scripts, styles, SVG and anything marked `aria-hidden` or `hidden`.

**Rows a list shows later are kept.** A list with `showFirst` and a `chunk` draws only its first rows and hides the rest until `more` or `turn` shows them (`hidden`, plus `data-tw-more` on each, 13 bytes of HTML a row). The twin holds every row, the hidden ones included.

A value from the site's own data (`data-v-text`) is written as `Site value: <text>`.

## Text stays text: the escape rule

The twin has its own Markdown writer and its own escape. The HTML escape is not reused, because it does not protect Markdown. Author text reaches the file only through `escapeMarkdown`, which:

- puts a backslash before `\`, a backtick, `*`, `[`, `]`, `<` and `~`; before `_` at the edge of a word (`snake_case` stays as it is); before `&` where a character reference would start; and before `|` in a table;
- at the start of a line, puts one in what would start a heading, a quote, a list, a rule or an underline: `1. Not a list` is written `1\. Not a list`;
- writes `https\://`, `www\.` and `a\@b.co`, so plain words do not become links;
- makes each run of whitespace, line breaks included, one space, with none at either end.

Everything else comes out as it was typed: `Photograph: acediscovery, CC BY 4.0.` has no backslash. The runs of one text are escaped where they meet too, so `!` before a link makes no image.

**A `pre` is the one exception.** It is written as a fenced code block, its text as it is (line breaks and indents kept, hidden and `raw` nodes left out), inside a fence of backticks one longer than the longest run of backticks in it, and at least three. A parser reads a fenced block as literal code, so no escape is needed or written there, and nothing in it can end the fence. The fence names the `language` of a code text that has one.

So `[x](javascript:alert(1))` in a page's text is written as `\[x\](javascript:alert(1))`, and a line that starts `# ` in the text is not a heading in the twin. Link destinations from the page are written inside `<...>` with `<`, `>`, whitespace, backslash and `|` percent-encoded.

**What checked it, and what did not.** The tests read the twins with the Markdown parser that prettier carries (remark, with tables, strikethrough and bare addresses): 4,000 texts of random marks and words, cut into random runs, come back as the same words from a paragraph, a heading, a list item, a link and a table cell, with nothing else in the tree. One risk is left: a parser that looks for mail addresses after it has taken the backslashes out (GitHub's does) can still link `a\@b.co`, with the same words.

## Sizes

What a reader gets without running JavaScript, counted with `o200k_base` (`js-tiktoken` 1.0.21): see [Stage 10a](limits.md#stage-10a-markdown-twins). In short, the seven sample pages are 21,787 tokens as HTML and 404 as twins (0.019). The sample application's live pages hold almost no text in the file, so that ratio describes a reader that does not run JavaScript, not a person's page.

Whether a model answers questions as well from a twin as from the HTML was run on 2026-12-05, after [the stage 10a exit record](../stage-10a-exit.md) was written: on those seven pages two models answered 350 of 350 correctly from each. See [the run](../comparison/stage-10a.md), with what it holds for.
