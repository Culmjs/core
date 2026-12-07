<p align="center">
  <a href="https://culm.dev">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/Culmjs/core/main/docs/brand/culm-logo-reverse.svg">
      <img src="https://raw.githubusercontent.com/Culmjs/core/main/docs/brand/culm-logo.svg" alt="Culm" width="240">
    </picture>
  </a>
</p>

# culmjs

The short name for the `culm` command of [Culm](https://culm.dev), the JavaScript framework for websites that an agent builds. This package holds no code of its own: it runs `culm` from [`@culmjs/tools`](https://www.npmjs.com/package/@culmjs/tools) with the same arguments and the same exit code.

[Website](https://culm.dev) · [Documentation](https://docs.culm.dev) · [Source](https://github.com/Culmjs/core) · [Issues](https://github.com/Culmjs/core/issues)

## Get started

Needs Node.js 22.18 or later.

```sh
npx culmjs init my-site
cd my-site
npm install
npm run dev
```

`init` writes a blank one-page site. The site depends on `@culmjs/core` and `@culmjs/tools`, so inside it the command is `culm`, run through the scripts of its `package.json` (`npm run dev`, `npm run build`, `npm run check`). `culmjs` is only for starting a site.

The same start without this package is `npx -p @culmjs/tools@beta culm init my-site`.
