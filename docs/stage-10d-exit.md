# Stage 10d exit record

Stage 10d (standing evaluation) is on the branch `stage-10d-standing-eval`. It sits on the 10a branch (`stage-10a-markdown-twins`), because it records 10a's question harness. **Merge order: 10a, then 10d.**

| What                                            | Where                                                                                                                                |
| ----------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| The script, its spec and the seeded results     | `scripts/standing-eval.ts`, `scripts/__tests__/standing-eval.spec.ts`, `docs/evaluation/results.json` (Task 14, `03be347` and fixes) |
| The first report                                | `docs/evaluation/2026-12-05.md`                                                                                                      |
| The release checklist, with the withdrawal rule | `docs/release-checklist.md`                                                                                                          |

## Exit line

Roadmap 10d: "the script has produced one report in which each of the three measurements is either run or recorded as not run with its cause, and the withdrawal rule is written on the release checklist."

- The report is `docs/evaluation/2026-12-05.md`. It was produced without `--paid`. Build: not run, the harness is recorded on the removed starter. Render and read: not run, no owner leave.
- The checklist line is in `docs/release-checklist.md`: "A claim is removed from the website when its measurement's latest run is unfavourable, or when its latest favourable run is more than two minor releases old."

## Nothing is withdrawn

No comparative claim is published today, so the rule has nothing to remove. Against the roadmap's "Positioning and the website" and `docs/stage-10a-exit.md`:

- **Build:** not met. The first run's token cost was higher, and the rerun cannot be made. The site may state the measured figures with no statement that they favour Culm.
- **Render:** the Stage 9 comparison does not show an advantage (`docs/comparison/stage-9-v2.md`: "the Advantage is not shown"). Only the capability row applies, "a product can stream a Culm surface", with no comparison. That is a statement of capability, outside the rule.
- **Read:** held back. The questions were not run and the 10a protocol is a draft (`docs/stage-10a-exit.md`).

The report shows "withdraw? yes" for all three because none has a favourable latest run. That is the rule's answer, and it matters only once a comparative claim is published. The report's "Positioning rows that apply" is "none apply".

## No paid run was authorised

No harness was run with `--paid`, and no key was used. Running one is the owner's call, from the main session with written leave and after the 10a protocol is frozen:

```
node --conditions=@culmjs/source --import tsx scripts/standing-eval.ts --paid
```

Then add each Result by hand (see the checklist) and commit the new report and `results.json`.

## Flags

1. **The build harness cannot run.** It is recorded on the removed starter, so the build comparison cannot be rerun. Ruling 24's rerun is not possible until a new harness exists.
2. **Versions are `0.0.0`.** The two-release rule counts minor releases, so it cannot bite until versions leave `0.0.0`. Until then only an unfavourable or missing result withdraws a claim.
3. **There was no release checklist before this.** `docs/release-checklist.md` is new.

## Deviation

A clean paid run does not append a Result. Each harness's analysis is a separate step with its own output folder, so the script reports "run: no result recorded yet" and the owner adds the Result to `results.json` by hand.

## Open for the owner

Plan, Open question 8.

1. **Build seeded as "not judged".** Done: the 2026-11-27 run is in `results.json` as unfavourable with the note "not judged: ruling 24 was written after this run". Confirm, or say to seed it differently.
2. **A new build harness on the fixture site?** The old one cannot rerun. Is one wanted?
3. **Where should the release checklist live?** It is in `docs/release-checklist.md`. Say if it belongs elsewhere.
