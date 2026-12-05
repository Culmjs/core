# Stage 10b exit record

Part 10b (hosted MCP recipe) is on the branch `stage-10b-hosted-mcp`, from `main` at `cfa98ef`. Tasks 7 and 8 are commits `5dab60e` (`folderMcpOptions` exported, remote by default, `{ local: true }` for the CLI) and `9fe368b` (the exit test). The recipe is [hosting-mcp.md](hosting-mcp.md).

## The exit line

Roadmap 10b: "a test connects `createMcpServer`, with the combined guard, to a non-local transport, and a remote caller is refused each person-only change that exists when this part ships. Once Stage 7a exists, that includes turning tools on even when the project setting allows local agents to; if this part ships first, Stage 7a's exit adds that case to this test. The test imports only what `@culmjs/tools` exports, and also checks that a remote `find` returns a package piece's text redacted."

Established by `packages/tools/__tests__/mcp/hosted.spec.ts`:

| Part of the exit line                                                   | Test                                                                                                                                                                                                                                        |
| ----------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A non-local transport, with the product's own sign-in; no `listenLocal` | `a request without the bearer gets 401 and nothing is applied`; the other tests connect over the product's HTTP server                                                                                                                      |
| A remote caller is refused each person-only change, each with its rule  | `a remote caller is refused every person-only change, each with its rule` (rules `agents`, `backends`, `grants`, `package`, `protected`, `secret`, `textRange`; the test fails if a new rule is added to `protect.ts` and not to its table) |
| Turning tools on, even with `mayTurnToolsOn` set to true in `culm.json` | The same test: `setAgents` and `restore` to a revision with tools on are refused with rule `agents`                                                                                                                                         |
| An allowed change still applies                                         | `an allowed change still applies`                                                                                                                                                                                                           |
| A package piece's text is redacted                                      | `a remote caller sees the shop piece as a reference, with none of its own text`                                                                                                                                                             |

**Stage 7a exists, so turning tools on is in the test.**

**Deviation from the roadmap wording.** The roadmap says "a remote `find` returns a package piece's text redacted". That is not testable as written: `find` never walks components (`packages/tools/src/jsx/find.ts:28-32`), so it finds none of a piece's words because it does not look there, not because they are redacted. The redaction is shown by `read` with `what: 'page'` and `tree: { component: <id> }`, which goes through `opaquePackages` and returns the piece's name and settings only. The test asserts both: `find` finds nothing (scoping), and `read` returns the reference (redaction). This record and the recipe say `read`.

## Security row 10b

Roadmap revision 5, line 780: "A remote MCP caller making a person's change | The recipe's combined guard; every remote caller is an agent; the setting that lets agents turn tools on is off for remote callers | 10b". Established by the rule-by-rule test above. Ruling 21 is applied: [mcp.md](mcp.md) now says remote access is supported by the recipe only.

## Gate

Run on `stage-10b-hosted-mcp` after Task 9. A docs task and one test comment, so `npm test` was not run in full; the hosted spec was.

| Command                                                                                            | Result          |
| -------------------------------------------------------------------------------------------------- | --------------- |
| `node --conditions=@culmjs/source --import tsx --test packages/tools/__tests__/mcp/hosted.spec.ts` | 4 tests, 4 pass |
| `npm run format-check`, `typecheck`, `lint`, `check:layers`, `check:terms`                         | exit 0 each     |

Browser tests were not run (Chrome does not start in this environment).

## Open question 5: what a remote caller may still reach

Open. Through `folderMcpOptions` a remote agent keeps `add_package` (it copies a package into the folder but cannot approve it), network `fetch` of fonts, icons and images, `build`, `measure` and `render`. Ruling 21 covers only the tools setting. Nothing was turned off; the recipe lists them under "Not in Culm".

## Follow-up

`packages/tools/src/mcp/protect.ts:175`: the refusal for turning tools on tells the caller to set `"agents": { "mayTurnToolsOn": true }` in `culm.json`. A remote caller cannot do that, and the setting is never honoured for it, so the advice cannot help. A remote caller should be told that a person turns tools on. Not changed here (code); to be done separately.
