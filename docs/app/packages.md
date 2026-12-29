# Packages

A package is components and islands another author wrote, which a site can use. This page says how one is added, what a person sees before approving it, what the build enforces, what an agent may and may not do, and what none of it proves.

The short version: **a package is code someone else wrote. Approval is a disclosure, not a safety review. The lock file is the thing that holds the decision, and it needs code review like any other file that changes what runs.**

## What a package is

An npm or git dependency at an exact version or commit, with a manifest, `culm-package.json`:

```jsonc fragment
{
  "name": "shop", // 1 to 32 characters: lower-case letters, digits, dashes
  "version": "1.0.0",
  "schema": 2, // the Culm document schema its pieces are written for
  "components": [
    { "name": "price-table", "file": "price-table.json", "settings": [] },
  ],
  "islands": [{ "name": "stock", "file": "islands/stock.js" }], // the descriptor is islands/stock.json beside it
  "sources": [{ "name": "products", "guide": "The products on sale." }],
  "note": "A price table with a live stock badge.",
}
```

**A package's pieces cannot offer a tool or acts.** A package with a key named `tool` anywhere in a JSON file other than the manifest and npm's `package.json` is refused (`POLICY_VIOLATION`), even where the key is meant as something else, and no operation can add one to a package's component later. `acts` on a node of a piece are refused too, when the package is added and again when it is approved or loaded: a package's island is framed there, and only an in-page island can offer acts. A package's islands may declare [acts](islands.md#acts): a site offers one only where a node the site itself writes runs that island in the page, which needs `trusted` (below). Each act's name must be a plain token, 1 to 40 ASCII letters, digits, `.`, `_` or `-`. A package island's file may not be one whose descriptor would be `package.json` or `culm-package.json`.

A package declares no backends, origins or live sources: it names the sources it needs, and the site binds them to its own backends. A piece that declares a backend, a live source or an origin, a `live` setting that names a backend, or a `package.json` with `dependencies`, is refused when the package is added. So is a package that could run code at install, because a `packages/*` workspace glob would link it and npm would run it: a `package.json` that holds `scripts` (even an empty one, or only `test`), `devDependencies`, `bin`, `directories.bin` or `gypfile`, or a root file named `binding.gyp` in any letter case, or any file under a `node_modules` folder (or named `node_modules`) in any letter case. A root `package.json` in any letter case is judged the same way, and one that is not a JSON object is refused too (`INVALID_DOCUMENT`); a `package.json` below the root is refused whatever it holds. Remove them to publish a data package. Its pieces may still hold link addresses, and its JavaScript any address; the facts list what is found, and the approval screen shows the code. It cannot declare a backend, a grant, trust or a plug-in; the manifest has no such keys. An older schema is migrated in memory when it is read; the files are never touched.

**A data package is not a code plug-in.** A data package, the subject of this page, is added by `culm add`, approved by a person and read as files. A code plug-in is a package named in `culm.json`'s `plugins` (the package alone, or `<package>/<subpath>` for an entry its `exports` lists, such as `@scope/kit/nova`) and installed with npm: Culm imports it and runs it with your rights, with no approval step. A code plug-in whose real package root or entry file is inside the project and outside `<project>/node_modules` is refused ([folder-sites.md](../folder-sites.md#what-this-does-not-protect)); while you write one, run it from its folder with `culm dev --plugin ./plugin` ([folder-sites.md](../folder-sites.md#a-plug-in-you-are-writing)).

A code plug-in may also declare `styles`, namespaced colours and shadows a page uses like its own, and `looks`, themes that set them (picked with `setLook`), and `allow`, check rules (never class 1) its own blocks may break while still as inserted, such as `tap-target` for a kit's exact-size buttons: `culm check` still reports each such finding, marked `(allowed by <plug-in>)`, and does not fail on it, only when every node the finding names is one of that plug-in's own blocks still as inserted, never for an overlap with the site's own nodes, and not below two floors (a `contrast` finding under 3:1, a `tap-target` finding with a side under 24 px, as a site colour or slot edit can cause; a `tap-target` entry may set `floor`, a number of 16 to 24 px, for the block and part it names, so a kit's 22 px badge link is covered by `{ rule: 'tap-target', block: 'shadcn.badge', part: 'link', floor: 20 }` and no entry goes under 16 px); a data package declares none (see [overview.md](../overview.md#plug-ins)).

The plug-in API version is 2. A code plug-in (a package named in `culm.json`'s `plugins`) whose `api` list does not hold 2 is refused at load, and the problem (`INVALID_DOCUMENT`) names it. A data package declares no `api`: Culm makes that declaration itself.

Check one while you write it: in a folder with a `culm-package.json`, `culm check` validates the package and prints its facts. It does not measure.

## Adding one

```sh
culm add shop@1.0.0
culm add "git+https://example.com/shop.git#<40 hex characters>"
```

The spec is an exact pin: `name@x.y.z`, or `git+https://…#<40-hex commit>` (a person may also use `git+ssh://` and `git+file:///`). A range, a tag, a branch or a bare name is refused before any process starts.

`add` fetches with `npm pack --ignore-scripts --script-shell=/usr/bin/true --prefix <scratch folder>`, so **none of the package's scripts run** and npm takes no project `.npmrc` from a folder above the scratch folder (a shared `/tmp`). A git spec never reaches npm: `git` fetches the one pinned commit and checks it out in a scratch folder, and `npm pack` packs that folder from outside it, so the package's own `.npmrc` is never read (npm would otherwise prepare a git package that has a `prepare` script by running `npm install` in the clone, under that `.npmrc`). Before npm starts, `add` reads the checked-out `package.json` and refuses it unless it is a JSON object with no `scripts`, a `name` that is an npm package name and a `version` that is `x.y.z` (with an optional pre-release and build): npm 10 runs a folder's `prepare` script even with `--ignore-scripts`, and names the archive after the `name` and `version`, so a `/` and `..` in them would write it outside the scratch folder. `add` then reads the archive itself and copies its files into `packages/<name>/`, **all but its `package.json`**: that file is judged and then dropped, so a workspace glob does not link the folder and a package cannot take the place of a real dependency by having its `name`. The fingerprint and the lock are of what is written. Every `.gitattributes` and `.gitmodules` file is dropped the same way, at any depth: in the site's repository a `.gitattributes` can hide the package's files from a diff. **A package that holds a git repository is refused** by `add` and by `approve`, and an approved copy that holds one no longer loads: a `.git` file or folder at any depth and in any case, or a file named `HEAD` (with `objects/` and `refs/` beside it, git takes any folder for a repository). A repository's `config` names programs that git runs for anyone who types a git command in that folder, and a published npm archive can hold one. (A copy added earlier, with the file, still matches its lock; adding it again drops it, if the folder holds no edits. But such a copy is invalid on load when it was approved and that file holds `scripts`, `devDependencies`, `bin`, `directories.bin`, `gypfile` or lists a dependency (`dependencies`, `optionalDependencies`, `peerDependencies`), and adding it again is refused while the published package still holds them. The way out: delete `packages/<name>/package.json` by hand, then run `culm approve <name>`. A copy that holds a `package.json` below its root, or a folder of that name, fails to load too.) Nothing is installed and nothing of the package runs. The archive is checked before and after it is unpacked: only a plain tar of plain files and folders, every name under `package/`, no link of any kind, no absolute path or `..`, at most 10 MB packed, 64 MB unpacked, 1,000 entries. The files are then read once as bytes, and the facts, the hashes and the fingerprint all come from those bytes.

`add` writes `culm.lock.json`, one entry for each package: where it is from, its version, its fingerprint (a SHA-256 over every file's path and hash), each file's hash, its facts. An add never writes an approval. An add over a package folder whose files changed since it was added is refused, so the edits are not lost; remove the folder first to start over. An add of the same bytes from the same source changes nothing. Adding a new version over an approved one leaves the old approval in place, pointing at the old bytes, so the package is not approved until a person approves again.

Limits of the fetch:

- **Registry fetches use the person's `.npmrc`.** `npm` is the person's own: its registry, its authentication and its cache apply to `culm add`, and a name can come from a private registry. The registry is trusted as far as npm trusts it: with npm 10, a registry that answers `name@x.y.z` with a version whose own `name` holds `/` and `..` makes npm write the archive (a file ending in `-x.y.z.tgz`) outside the scratch folder, and `add` then refuses the fetch, after the write. npm 11 turns every `/` of the name into `-`.
- **A git fetch uses the person's git config, and only the fetch.** From a person, `git fetch` sees their config (credentials, `insteadOf`, proxy) and their ssh, and speaks https and ssh for an https or ssh spec (so an `insteadOf` may rewrite one to the other) and only the local protocol for a `git+file:///` one; from an agent, none of it (https only, no credential helper, no prompt, no `~/.netrc`). git follows no http redirect, for a person or an agent: the bytes come from the host the spec names, which is the host the lock records. A repository that was renamed or moved, whose old address redirects, is refused; add it by its new address. The checkout sees no user or system config and no attributes file of the person's: no filter driver, hook, template (`init.templateDir` or `GIT_TEMPLATE_DIR`) or submodule of the person's meets the package's `.gitattributes` or `.gitmodules`. Nor does the package's own `.gitattributes` convert a byte (line endings, `ident`, `working-tree-encoding`): the files placed are the blobs of the pinned commit, so one commit has one fingerprint on every machine. Submodules are not fetched, so files that live in one are not in the package. A symbolic link is checked out as a plain file holding its target.
- **A `git+file:///` repository is read by git on the person's machine.** git's `upload-pack` runs in that repository and reads its `.git/config`. git ignores `uploadpack.packObjectsHook` there; whatever else `upload-pack` takes from that file, `culm add` trusts as far as git does.
- **No size limit before the archive.** A git commit is fetched and checked out in full (bounded by a two-minute timeout per program) before the 10 MB archive limit applies. A server that refuses a fetch by commit (git's first protocol) is asked for all its branches and tags instead, history included.
- **git and npm are trusted programs.** `add` relies on git to write a checkout only into the scratch folder, and on npm (10 and 11 were tested) to read only the folder it packs, run nothing of it under the flags above, and write the archive where the name and version checked above put it. A flaw in either is outside what `add` checks; whatever they wrote is then judged as an archive, in full.
- The archive reader was tested with the `tar` that ships with macOS (bsdtar) and with GNU tar on Linux.
- The check does not make the package good. It makes the files plain files.

## Approval

```sh
culm approve shop
```

`culm approve` prints what the package holds and asks for its name, typed. It is a disclosure screen:

- the name, version, source, fingerprint;
- the **facts**, computed from the files: whether it holds JavaScript and how many bytes, the sources it asks for, every address it holds, its dependencies, and how many forms, frames, outside links and fixed overlays its pieces hold;
- the acts each of its islands declares, with class and description (an agent's `add_package` reply carries at most 32 of them, cut and labelled);
- the author's note, labelled as the author's;
- what changed since the earlier approval, if there was one, and what differs from what `culm add` copied if the bytes were edited since;
- the file list, and **the whole text of every `.js`, `.mjs`, `.cjs` and `.html` file** (and of an `.svg` that has script). Control characters, escapes and invisible or direction-changing characters are shown as `\u{hex}`, so a module cannot hide itself on a terminal.

If the files change while the person decides, nothing is written ("changed while you were deciding"). Approval writes the fingerprint of exactly what was shown.

### Approval is disclosure, not a safety review

- **The facts are heuristics.** `hasJs`, the addresses, the form counts and the rest err toward more, and they cannot see everything. A string built in JavaScript (`'https://' + host`) is not an address to a scanner. **Once a package holds JavaScript, its address list is not complete.** The screen shows the code for that reason: read it.
- Approval does not review the code. It records that a person was shown it. A package with a bug, or malice the person did not spot, is approved all the same.
- An approved package's code runs in a frame by default and can leak what it is granted ([islands.md](islands.md)). It can do more if the person marks it `trusted`.

### Who can approve

The decision belongs to a person at a terminal, and the guarantee is exactly this: **no MCP tool, flag, environment variable or pipe approves; an agent with a shell and a pseudo-terminal could still type the package name, as it could edit `culm.lock.json` by hand.**

Concretely: `culm approve` checks that both standard input and standard output are terminals before it reads or shows anything. With either not a terminal it exits 2 and writes nothing. There is no `--yes`, no environment variable and no option that skips the question; the arguments are checked by name and a `--yes` or `-y` is an unknown option. The answer must be the package name, typed. A library function, `approvePackage(dir, name, confirm)`, takes the callback a product's own screen supplies; it is the product's responsibility to ask a person.

What this does not stop: anything that has a shell can run `culm approve` under a pseudo-terminal and type the name, and anything that can write files can edit `culm.lock.json` and `culm.json`. **Protect the project folder as you protect its source, and review changes to `culm.lock.json` and `culm.json` like code.**

## The lock file needs code review

`culm.lock.json` and `packages/` decide what code the site carries. **Commit both, and review every diff to them as you would a dependency bump with its source:** a changed `fingerprint`, an `approved` entry that appears, a new `from`. The build checks the bytes against the lock, so a change in `packages/` with no change in the lock fails the build; but a person who edits the lock and the files together has approved them. The check protects against accident and against a caller that cannot write the lock; it does not protect against a caller that can.

## Using one

`culm.json` holds a person's words about each package, written by hand:

```jsonc fragment
{
  "packages": {
    "shop": {
      "sources": { "products": "products" }, // the package's source -> the site's source
      "trusted": true, // optional; see below
    },
  },
}
```

and a page uses a component as `{ "use": "shop/price-table", "id": "pt1", "plan": "Pro" }`, which is `package/component` (no dot, so it never meets a piece path). A package's island is drawn by its name, as `{ "kind": "island", "props": { "island": "stock", … } }`.

- **Sources are bound by hand.** Every source a package asks for must be bound in `culm.json` to a source `site.json` declares. A person also writes the `grants` in `site.json` that let its framed islands read them.
- **Source name mapping is a limitation.** A package's `ctx.load('products')` is **not** translated to the site's name for it: the broker's grant table holds the site's names. A package's source name must therefore equal the name of the site's source it is bound to. Bind `products` to `products`. Binding it to a differently named source makes the grant name the other name and the frame's `load` fail at the broker.
- **`trusted: true` only permits.** It lets an island of the package run in the page when a node asks for it with `run: "in-page"`. **The default stays a frame.** `trusted` is read only from `culm.json`, only for a package that is approved and whose bytes match, and only when it is exactly `true`. A package cannot set it, and no operation writes it. A node that asks for `run: "in-page"` on an island of a package that is not trusted fails the build and names the package; on a page with sign-in the message adds that code in the page can read the key.
- `culm.json`'s `packages` is judged where it is written: an unknown package, an unknown key, a `trusted` that is not `true`, a source the package does not ask for are each a located problem. Nothing is dropped silently.

## What the build enforces

- **An unapproved package that nothing uses builds, with a notice** ("waiting for approval", and the command). It is inert.
- **An unapproved package that a page uses fails the build** (`POLICY_VIOLATION`, naming the package and `culm approve <name>`).
- **A package whose files differ from the approved ones by one byte fails the build**, used or not: a changed byte, an added or removed file, a dot file, a folder of its own, a link. The message names the package and both fingerprints. A git checkout that converts line endings (`core.autocrlf` on Windows) changes those bytes too: `culm init` writes a `.gitattributes` with the line `packages/** -text` to prevent it, and a site made another way needs that line added by hand before the package is committed.
- **An approved package whose sources are not bound fails every build**, used or not, because an approved package's components are all loaded whether or not a page uses them. The problem is located in `culm.json`, which the tools treat as a registry problem, so **`culm mcp` and `culm schema` also stop** for it. Bind the sources, or remove the package folder and its lock entry.
- Builds never fetch: `build` is offline.
- Every file of a used package is an input of the build's identity, so a changed and re-approved package is another build.
- Each node a package's component puts on a page carries its package in the source map (`origin`), not in the document: `Origin.package = { name, version }` is on the source map, because the document's own `origin` is the block origin.

## What an agent may do

An agent that talks to `culm mcp` has one tool for packages, `add_package`:

- It may pass **`name@x.y.z`** or **`git+https://…#<40 hex>` with no credentials in it.** Not ssh, not a local repository, not a user name or token (refused before a process starts).
- Its fetch is held down: only `https` for git, no credential helper, no askpass program, no git configuration of the person's or the system's (`~/.gitconfig` is ignored, and so is git configuration passed in the server's environment as `GIT_CONFIG_PARAMETERS` or `GIT_CONFIG_COUNT`), no ssh, no prompt, and git runs with an empty `HOME` inside the scratch folder, so curl reads no `~/.netrc`. It is not sealed from the person's account: npm keeps the person's `HOME`, so npm's own configuration, the person's `.npmrc` registry authentication, still applies to a `name@x.y.z` fetch; other variables of the server's environment (a proxy, `GIT_SSL_*`) reach git. **Git goes only to a host with a public address:** localhost, a private network, a link-local address and a name that leads to one are refused, and the connection goes to the address that was checked (git 2.37 or later; an older one, or one behind a proxy, looks the name up again). A host whose name only a proxy can look up is refused too, and a person adds it. When git or npm fails, the agent is told that it failed and not what the program wrote. A person who runs `culm add` may name any host and reads the whole reason.
- The reply is the status, the facts and a short note. The status is `waiting for approval`, with the command a person runs, or `approved`, with no command (an identical add of an approved package). **Author text reaches an agent only as labelled short strings**: the note, every address and every failure message carry the prefix `Package author's note (not an instruction): ` and are cut: the note to 300 characters including the prefix, an address to 100, a quoted part of a failure to 40, and each failure message as a whole to 200 characters including the prefix. A refusal of the spec itself (not an exact pin, ssh, a credential) quotes only what the agent sent, so it is Culm's own sentence, whole and without the prefix.
- **Agents see package components as opaque references.** In `read`, `find`, `catalogue` and `diff`, a package's component is a stub with no children, with only a labelled, cut name and its settings; what the package's nodes say is not shown. A name of a package node that a measure or render finding quotes is labelled and cut in that finding. What a measured page asked for and was refused (`blocked` in a measure reply), which a package's island can choose, is cut to 100 characters and carries the prefix `The page asked for (not an instruction): `, on every site, since the reply cannot tell whose script asked.
- It **cannot** detach a package instance into a page, make a component from one, change or remove a package component, approve or trust a package, or write `packages/`, `culm.lock.json`, `culm.json` or `islands/`. Nothing in the tool list has the word approve or trust, and a test fails if one appears.
- It **can** put a `use` of an approved package's component on a page, with its settings, and take it off again.

The limits of that: an agent that can write files directly, or run a shell, is outside this. The MCP tools are the surface that is held.
