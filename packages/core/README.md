<p align="center">
  <a href="https://culm.dev">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/Culmjs/core/main/docs/brand/culm-logo-reverse.svg">
      <img src="https://raw.githubusercontent.com/Culmjs/core/main/docs/brand/culm-logo.svg" alt="Culm" width="240">
    </picture>
  </a>
</p>

# @culmjs/core

The site document, validation, checked operations and the static compiler behind [Culm](https://culm.dev), the JavaScript framework for websites that an agent builds. No runtime dependencies. It runs in Node 22.18 or later, edge workers and the browser.

<p>
  <a href="https://www.npmjs.com/package/@culmjs/core"><img alt="npm" src="https://img.shields.io/npm/v/@culmjs/core/beta?label=npm%20beta&color=FF9400&labelColor=262626"></a>
  <a href="https://github.com/Culmjs/core/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/Culmjs/core/actions/workflows/ci.yml/badge.svg"></a>
  <a href="https://github.com/Culmjs/core/blob/main/LICENSE"><img alt="MIT licence" src="https://img.shields.io/badge/licence-MIT-FF9400?labelColor=262626"></a>
</p>

[Website](https://culm.dev) · [Documentation](https://docs.culm.dev) · [Source](https://github.com/Culmjs/core) · [Issues](https://github.com/Culmjs/core/issues)

## Install

```sh
npm install @culmjs/core@beta
```

This is a beta, published under the `beta` tag. If you want to build a site, not embed the compiler, start from [`@culmjs/tools`](https://www.npmjs.com/package/@culmjs/tools): `npx -p @culmjs/tools@beta culm init my-site`.

## Use

A site is one JSON document. Culm checks it and compiles nothing from a document that has problems.

```ts
import { createRegistry, validateSite, compileSite } from '@culmjs/core'

const registry = createRegistry() // there is no global registry; register plug-ins with registry.use()

const problems = validateSite(doc, registry) // every problem, none thrown
const site = compileSite(doc, { registry }) // site.files: { path, content }[] for every page that is switched on
```

Culm never fetches data. The caller passes the rows with the `data` option, and Culm checks them against the fields the document declares.

## What it holds

- The document model: pages, a shared header and footer, components, fonts, named styles and the look.
- Validation, with a located problem for every refusal.
- Checked operations with revisions: `apply` a batch, or `restore` an earlier revision as a new one.
- Static compilation to HTML and CSS: `compilePage`, `compileSubtree` and `compileSite`.
- `buildIdentity`: one SHA-256 over what a build depends on.
- Page measurement checks that the `culm check` command runs in Chrome.

## Documentation

- [What Culm is](https://github.com/Culmjs/core/blob/main/docs/overview.md): the document, operations, compiling, plug-ins and the guarantees with their limits.
- [Folder sites](https://github.com/Culmjs/core/blob/main/docs/folder-sites.md) and [the MCP reference](https://github.com/Culmjs/core/blob/main/docs/mcp.md), for the tools built on this package.

MIT licence.
