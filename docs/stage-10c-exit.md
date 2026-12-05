# Stage 10c exit: package pieces in surfaces

Branch `stage-10c-surface-pieces`. Behaviour reference: [surfaces.md](app/surfaces.md#package-pieces).

## The browser test was NOT run

`packages/surface/__browser__/pieces.spec.ts` was written and typechecks and lints, but **Chrome does not start in the environment where this stage was built, so it was not run, and nothing here claims it passes.** Only its Node half ran (the real path from the package to `createSurface` and `apply`: the patch holds the heading text and `c1.go`). The owner must run:

```
npm run test:browser
node --conditions=@culmjs/source --import tsx --test packages/tools/__browser__/tools-off-snapshot.spec.ts   # snapshot must be unchanged
```

That test is also the only proof of Task 10 question (d): that the mount accepts part ids such as `c1.title` (answered from code only).

## The five exit lines of roadmap 10c

| Exit line                                                                                        | Test                                                                                                                                                                                  |
| ------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A surface renders the piece with no island when the product supplied it and the profile names it | `packages/surface/__tests__/pieces.spec.ts`: `a supplied and named piece can be added, and its text is drawn`. In Chrome: `packages/surface/__browser__/pieces.spec.ts` (**not run**) |
| The piece that holds an island is refused                                                        | `pieces.spec.ts`: `a piece holding an island is refused at creation` (`surface.island`); `packages/core/__tests__/validate/surface.spec.ts`                                           |
| A piece the product did not supply is refused                                                    | `pieces.spec.ts`: `a piece the product did not supply is refused` (`UNKNOWN_COMPONENT` on the add; `INVALID_DOCUMENT`, path `profile.pieces`, at creation)                            |
| A piece the profile does not name is refused                                                     | `pieces.spec.ts`: `a piece the profile does not name is refused` (`surface.piece`); `validate/surface.spec.ts`                                                                        |
| An op that would edit a supplied piece is refused                                                | `pieces.spec.ts`: `an op that would edit a supplied piece is refused` (`surface.piece`); `validate/surface.spec.ts`                                                                   |

Also tested: restore with the pieces passed again, duplicate piece ids, a document with components, a bad `pieces` shape, a stream line adding the instance, and an instance's overrides checked on the unrolled tree.

## Bundle

`T scripts/__tests__/build-client.spec.ts`: `client.js: 415828 B raw, 129137 B Brotli`, ceiling 135,000. Recorded in `docs/app/limits.md` (Stage 9 table, client bundle row). Mount and frame unchanged (`gen:scripts` diff clean at Task 12).

## Gate, as run for Task 13

- `npm run typecheck`, `npm run lint`, `npm run check:layers`, `npm run check:terms`, `npm run format-check`: all clean.
- `npm test`: 3,103 tests, 3,088 pass, 8 fail (the dev-server watch tests), 5 cancelled (`pack.spec.ts` fails on the registry, and four spike specs after it do not run), 2 skipped: the known baseline. `pieces.spec.ts` with `validate/surface.spec.ts` alone: 43 pass, 0 fail. `tools-off-snapshot.spec.ts` was also run alone and reported pass 1, fail 0 here, but it is listed above as an owner run because Chrome does not start here and it was not confirmed to have driven a browser
- `npm run test:browser`: not run (no Chrome).

## Task 10's answers (a) to (g)

Full text with raw output: `docs/spikes/stage-10c.md` (git-ignored).

- **(a)** Adding an `instance` of `card` was refused with `surface.document` ("A surface cannot have components") and `surface.kind` (`instance` not in the profile's kinds). Both lifted in Task 11 (a named piece is allowed; `surface.document` now means a document that holds components).
- **(b)** An op with `tree: { component: 'card' }` was applied: nothing limited a surface op to the home page. Task 11 refuses it (`surface.piece`).
- **(c)** An instance carried refused props through `overrides` and `set` (link file, `opens`, fixed position, image `src`, `assetId`, password input): the surface rules read stored trees only. Task 11 runs the node checks on each instance's unrolled tree.
- **(d)** Part ids, from code only: the instance's parts are drawn as `<instance>.<part>` (`i1.title`, `i1.go`) in `data-id`; the patch builder keys by `data-id`, the mount never parses an id with a dot (it splits only on `~`). Not run in a browser; the browser test above is the proof.
- **(e)** `compileSurface` drew the instance once rule `surface.document` and the kind rule were out of the way; no compiler change needed.
- **(f)** The real path: `loaded.doc.components` holds EVERY piece of an approved package, used or not, and the site's own pieces. Ids derive from the file path (`xmrepjlhpt3di` for `pkg/card`). `loaded.map.packageRef(loaded.map.pieceFile(id))` gives `pkg/card`. A product passes only the components it offers. `culm add` refuses a package piece that has an `action` (site rule `surface.action`); a surface allows an action on a node, so the committed `card.json` works as a supplied piece but cannot come in through `culm add`. Still true at the end of 10c.
- **(g)** Outline: `instance.i2 $component=<id>` places an instance (the `$` form sets the node's own field). `instance.i1 component=<id>` does not (it writes a setting). `describeSurface` does not teach either; pieces are placed through that outline spelling or the core spelling.

## Deferred minors

1. `unrollInstances` has no guard in `surfaceProblems` when earlier problems already exist.
2. `describe.sha256.json`: its `of` field should say `.text`.
3. `pieces.spec.ts`: the edit-piece test also passes before Task 12 (it does not pin Task 12's work); the restore assertion should pin `profile.pieces`; a bad `pieces` shape gives a generic message.
