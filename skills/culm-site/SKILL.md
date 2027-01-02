---
name: culm-site
description: Build or change a website made with Culm. Use when a folder contains culm.json and site.json, when the user asks for a Culm site, or when Culm MCP tools are available. Covers reading the document before writing, making small checked changes, and checking and building the site.
---

# Working on a Culm site

A Culm site is one JSON document, not a folder of HTML. Culm checks every change and compiles static HTML and CSS from it. Your job is to make the change the user asked for through Culm, not around it.

## Before you change anything

1. Confirm this is a Culm site: the folder holds `culm.json`, `site.json` and `pages/`. If it does not, and the user wants a new site, create one with `npx culmjs@latest init <name>`, then install inside it with the package manager the user already uses.
2. Read before you write. With the Culm MCP tools (`culm mcp`), call `describe` first: it gives the pages, the revision and the authoring guide. Use `find` to get the ids of the blocks you are about to change. If the tools are not connected, read and edit `site.json` and the files under `pages/` yourself, then run `npm run check`: it says what is wrong and where.
3. Do not hand-edit the generated output. `dist/` is built from the document; editing it loses the change on the next build.

## Making a change

- Send changes with `write`: up to 32 ordered edits that are checked and saved together. Pass the revision from `describe` as `baseRevision`, then the revision each reply returns; an old one is refused with `REVISION_CONFLICT`.
- Make one small change at a time, then check the reply. Every write is validated, and a refusal names what is wrong and usually what to do instead. Fix that, rather than retrying the same write or working around the check.
- Reuse what is already there: existing sections, theme colours, fonts and spacing. A new colour or font is a design decision, so only add one when the user asked for it or the page plainly needs it.
- Keep text honest and specific. Do not invent prices, dates, testimonials or statistics to fill a layout; leave a clearly marked placeholder or ask.
- Links, images and forms must point at something real. If you do not know the target, ask rather than guessing a URL.
- Check contrast and heading order as you go. Culm refuses some of this for you, but a page that only just passes is still hard to read.

## Checking your work

1. Measure the pages you changed: `measure` with the MCP tools, or `npm run check` (or the same script with pnpm, Yarn or Bun). It loads each page in Chrome at desktop, tablet and phone width and reports layout and reading problems. Fix every finding; they are part of the job, not noise.
2. Look at the result: `render` the changed page, once at a width of 600 or less for the phone layout and once wide. Text that overflows, overlaps or disappears on a phone is a bug even when the build is green.
3. Build the site with `build`, or `npm run build`, which writes it to `dist/`.
4. Report what changed in plain terms: which pages, what the user will see, and anything you left as a placeholder. Do not paste the whole document back at them.

## When something is refused

A refusal is information, not an obstacle. Read it fully: it normally says which node, which rule, and often a value that would pass. Change the write to match, and only ask the user when the refusal is really a choice between two things they might want, such as a colour that fails contrast against their brand colour.
