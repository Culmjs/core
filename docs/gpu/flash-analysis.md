# Task 7: offline flash-analysis handoff

**The present host, `15362fb904ced523`, passed on macOS with EA IRIS**, and a count at single pixels, in the two limited standing clips and in the 37 limited clips of pages that move, stop, overlap and mix. Two of the 37 pass with a warning. In the two of `scroll`, 0.05% of the window is over the limit of the count, as it is on the same page with no shader. One kind of red does not pass. See [its captures](iris-analysis.md), with the 40 controls. For the earlier host **`c3f76b6df86ca585`** (worker `38d52b3f5cf4e3f7e82c937d1ce2e3be7c1781d71ed7eeadedf7bbe3b6f98348`) and earlier host **`2844a4b873444f70`**, the [achromatic and saturated-red reports](iris-analysis.md#earlier-host-c3f76b6df86ca585) detected both 5 Hz controls. All 360 limited frames passed both checks without warnings, with all four generated uncompressed AVI `clipSha256` digests matching byte for byte. The tested limiter rate is retained. The owner requested proceeding without a Windows VM; there is **no PEAT result**. The older handoff below remains available for an optional cross-check.

| PEAT 1.6 result       | Positive control | Limited      |
| --------------------- | ---------------- | ------------ |
| General flash         | Not measured     | Not measured |
| Red flash             | Not measured     | Not measured |
| Warnings / raw report | Unavailable      | Unavailable  |

## Inputs for a Windows operator

Use the two local **files**, without playing them in a browser. Paths are relative to the worktree. Neither the AVIs nor their numbered PNG sources are distributed.

| Local input                                                     | SHA-256                                                            |
| --------------------------------------------------------------- | ------------------------------------------------------------------ |
| `.superpowers/gpu-flash/host-2844a4b873444f70/control/clip.avi` | `a132dfcbb8b292ab5f550a40a96695f2c5408b03cc3a4e6b3b0af855baf7b699` |
| `.superpowers/gpu-flash/host-2844a4b873444f70/limited/clip.avi` | `f872ca2cba925b72649f58e36a9b3fb2c40919c0f4d45878e742abc26f39f4a7` |

Both inputs were regenerated after restoring the edge-to-visible wakeup. Each AVI is byte-identical to its [size-1](evidence/task-7/size-1/limited-summary.json), [fix-2](evidence/task-7/fix-2/limited-summary.json) and [fix-1](evidence/task-7/fix-1/limited-summary.json) counterpart; the IRIS findings above are from the earlier run on those exact hashes. The original pre-fix-1 limited AVI (`eb32b73410b02a0f49aea61ce645f3baeed557d2446a7d09eea0aa104e36a6c5`) and its [records](evidence/task-7/limited-summary.json) remain separate.

1. Verify both SHA-256 values (on Windows: `Get-FileHash -Algorithm SHA256 .\clip.avi` in each directory).
2. In Trace Center [PEAT 1.6, 2017-02-15 release](https://trace.umd.edu/peat/), use **Open video clip**, then **Analyze**, for each AVI. [Input and analysis instructions](https://trace.umd.edu/photosensitive-epilepsy-analysis-tool-peat-user-guide/).
3. Save the two original reports with the input hashes, tool build, settings and any warnings. Record **both** general-flash and red-flash findings. A meaningful PEAT cross-check requires detection of the 5 Hz control and a below-general-flash result on the limited clip.

**Offline handoff prepared.** This worktree has a local-only `.superpowers/peat-operator/host-2844a4b873444f70-inputs.zip` (833,414 bytes). Both AVI streams were SHA-256 verified after compression. They are named `control-input.avi` and `limited-input.avi` so the reports can be distinguished. The archive also contains a checksum list, a PowerShell verifier and operator instructions. The [official portable PEAT 1.6 ZIP](https://trace.umd.edu/wp-content/uploads/2021/01/peat_2017-02-15.zip) was downloaded separately to `.superpowers/peat-operator/peat_2017-02-15.zip` (SHA-256 `7aaf9d22ae496d18f2917464965df595bdcf0aca751a810daf9d27bcd4ef8d5c`). On Windows use **File → Save HTML Report** for each input. Analyze updates PEAT’s video preview, so use a nonvisible VM display or cover the preview.

No Windows guest is registered in the local Parallels installation, Docker is running Linux, and no Windows runner was supplied. PEAT has not run. FFmpeg is used for lossless encoding, probing and pixel verification only. Even a successful PEAT pair would cover this achromatic fixture, **not saturated-red safety or WCAG certification**. A different enabled artifact, rate or presentation path needs its own verification.

## Reproduce locally

Use the repo's installed dependencies, an installed Chromium (`CULM_CHROME` can select it), `ffmpeg` and `ffprobe`. From the root:

```sh
node --conditions=source --import tsx scripts/gpu-flash-price.ts
node --conditions=source --import tsx scripts/gpu-flash-capture.ts
shasum -a 256 .superpowers/gpu-flash/host-2844a4b873444f70/{control,limited}/clip.avi
```

The second command recreates both sequences `000.png` … `179.png`, both AVIs, `summary.json` and `frames.json` under `.superpowers/gpu-flash/host-<first 16 hex digits of the host SHA-256>/{control,limited}/`. Allow about 1 GB of disk space. The temporary HTML contains no executable scripts. Nothing listens on a network port; no clip is uploaded. Equivalent encoding in each sequence directory:

```sh
ffmpeg -y -framerate 30 -start_number 0 -i %03d.png -frames:v 180 -an -c:v rawvideo -pix_fmt bgr24 clip.avi
ffprobe -v error -count_frames -show_streams clip.avi
```

**Recorded inputs (2026-11-25):** 1024×768, DPR 1, light, forced sRGB, no zoom or scroll, one full-viewport opaque region. Each clip is 424,683,286 bytes, uncompressed BGR24 AVI, 180 unique consecutive PTS at 30/1 fps, six seconds. Chromium `156.0.8078.4`; WebGL2 / OpenGL ES 3.0, ANGLE Vulkan SwiftShader; FFmpeg and ffprobe `9.0.2`. See [control summary](evidence/task-7/host-2844a4b873444f70/control-summary.json), [limited summary](evidence/task-7/host-2844a4b873444f70/limited-summary.json) and the per-frame [control](evidence/task-7/host-2844a4b873444f70/control-frames.csv) / [limited](evidence/task-7/host-2844a4b873444f70/limited-frames.csv) logs (clock, submission, ACK, compositor opportunity, capture, codes and PNG hash).

**Clock and presentation.** A separate offline compiler build uses the candidate's real generated module; it does not change the release or suppress its budget findings. CDP starts the candidate host on compiled content. Geometry, initialization from black, OffscreenCanvas transfer, program compilation, draw acknowledgement, reveal and scale-up use that host. Before capture, 123 completed setup draws at fixed simulation time zero acquire the full-size buffer. The driver then conceals the foreground witness for the required unobstructed field, freezes host scheduling and reuses its last good message, changing **only time** on the same worker/surface. This isolates the 30 Hz rendering test: the normal host deliberately falls back after eight consecutive intervals over 25 ms at minimum scale and cannot provide six seconds of uninterrupted 30 Hz output. No production quality threshold was relaxed.

For frame `n`, time is `n/30` seconds; `floor(n/3) % 2` requests black or white. Both runs wait for that frame's worker ACK and two native compositor opportunities before the full screenshot. Wall time includes software rendering and capture overhead; it is not the AVI presentation time. The driver verifies the embedded worker source and forces the final pass to return the raw opaque target **only in the offline control body**. Each summary separately hashes the generated candidate worker body, the body actually selected for that fixture, and the complete executed Blob (renderer-observation prefix + selected body).

**Pixel evidence, not analyzer output.** Every decoded frame hash matched a uniform 1024×768 raster and its control or quantized oracle code. No dropped/duplicate PTS. Control codes started `0,0,0,255,255,255,0,0,0`; 120 adjacent identical pictures. Limited codes started `0,0,0,1,2,3,2,1,0,1,2,3`; maximum 6, peak `|ΔY|=0.000303527`, 16 adjacent identical pictures. These low-grey values are not a tolerance for bright pixels.

## What counts as a flash

The thresholds are those of [WCAG 2.2](https://www.w3.org/TR/WCAG22/#dfn-general-flash-and-red-flash-thresholds) (W3C, the edition of 12 December 2024), "general flash and red flash thresholds"; they were read on its page [Understanding 2.3.1](https://www.w3.org/WAI/WCAG22/Understanding/three-flashes-or-below-threshold.html). A flash is a pair of opposing changes, and more than three in one second fail.

- **Light**: a change of 0.1 or more of relative luminance, where the darker side is under 0.8.
- **Red**: a change to or from a saturated red, which is a red with `R / (R + G + B) >= 0.8` in linear light. WCAG 2.2 counts such a change when it is more than 0.2 in the CIE 1976 diagram. IRIS, and the count at single pixels here, use an older working definition, `(R - G - B) x 320 > 20`, which current editions of WCAG no longer give. Small changes of a bright red reach it sooner.

IRIS also sets every pixel that is not a saturated red to 0. So for IRIS a step of one code across that line is a full change of red.

**Blends.** The limiter bounds the drawing, not what is mixed with it. A blend such as `color-dodge` can make a full change of light out of a few codes. What it holds may lie over the region while its own box does not: a child, a shadow, a box with no height, or a block of the footer. So since 0.0.1-beta.11 the host asks, at every frame, which blends can reach the region at all. A blend mixes with what is in its own stacking context, so it stops every region unless a block around it, which does not hold the region, has `isolation: isolate`. A backdrop filter other than a blur mixes only inside its own box, so it stops the regions that box covers. The host knows no other layer as one, and then stops a shader that could have gone on. It trusts a layer in Chromium alone, which it knows by two signs that must both hold: the brand "Chromium" in `navigator.userAgentData`, which exists on a secure page only (so plain `http` counts as another browser), and the CSS property `overlay`. Both were seen in desktop Chromium only, not checked in Edge or in Chrome on a phone; where it is missing, no layer is trusted and the shaders stop. An open popover or modal dialog is painted above the page in every browser, out of every layer around it, so its blend reaches all shaders. With `opening` that lasts until it has faded out, which the host reads from its `overlay`. The host does not see a blend that a plug-in's CSS puts on a dialog's `::backdrop` or on a pseudo-element; Culm itself writes only that of `grain`. In WebKit (Playwright's build 2413) a blend left its layer when that layer had no size, was off screen, was hidden with a shown child, or had `grain`: a pixel under it went from 230 to 255. Firefox was not measured. There a blend that is shown stops every shader, whatever is around it. [The captures](iris-analysis.md#pages-that-move-and-single-pixels).

## What the corrected limiter bounds

**Since 0.0.1-beta.11** each region has its own canvas, and the grid below is that of the drawing, not of the window. The bound of one code for each picture holds for a point of the drawing. The region may move, be scaled, clipped, faded or covered; it may not have a filter (other than a blur) on, around or in it, a backdrop filter over it, or a blend that can reach it, which could enlarge a step. What a blend paints has no box that a script can read, so it reaches all of the layer it is in. Of two regions that overlap, only the first draws, since both could take a step in the same picture. A region that scrolls changes the light at a point of the window as a still picture does. A change of size reads what was shown at the same place, mixed from the pixels around it, so at a sharp edge one picture can differ by more than a code. The region itself does that when it changes size. The others do it when all regions together outgrow their pixels: in steps, each with half of the pixels of the last, and never back up. See [the captures](iris-analysis.md).

The candidate keeps the **presentation/history grid fixed** for a stationary viewport, independently of the shader work resolution. The real owner background stays painted below the plane; ordinary in-flow content paints above it. For a solid opaque fallback the first sample is its checked CSS colour. Otherwise the first real shader sample starts at **zero framework coverage** over the original poster. On an earned step the pass can change coverage or move the straight colour toward the live shader, never both. Up to one in four steps can track a changing colour during the dissolve. No poster texture is fetched and no DOM or GL pixels are read by the renderer.

The retained nominal target is **0.25 linear-light units/channel/s**, elapsed capped at **33 ms**. The maximum derivative of sRGB decoding is `L = 2.4 / 1.055`. Each owner earns `255 × 0.25 / L = 28.0234375` encoded codes per capped second. Carrying fractional credit permits progression at 30, 60 and 120 Hz without granting a free rounding step every frame. A coverage step over any stationary background or a colour step at fixed coverage changes the ideal encoded blend by at most one code. Stationary ordinary source-over foregrounds, including partially covered glyph pixels, attenuate that change. The bound concerns the background's contribution to SDR sRGB output with that composition; it does not bound independently changing content, forced teardown, monitor transforms or arbitrary CSS blend/filter effects.

A single frame may spend credit earned earlier: one code at white (`254→255`) is **0.00889790 linear**, about **0.006815 more** than one unquantized 120 Hz allowance. In a stationary interval the step count is at most the earned total plus one carried code. This quantization is material. Chromium tests checked at most **one displayed code per sampled channel per step**, with genuine movement at all three rates, through a half-white foreground and at antialiased text edges. A work downshift over alternating neighbouring colours produced `0,255,0,255 → 0,254,1,255`. Complex or overlapping foregrounds and unsafe placement can remain static.

On the survey SVG fixture in a 392×800 viewport, the first valid seed ACK preceded the marker. Of 40 sampled poster pixels, 12 had changed by the third synthetic 60 Hz opportunity; motion was toward the checked contour in both light and dark schemes. A separate owner's dark/light bands remained distinct during the transition. These are functional screenshot checks, not cold-load, hardware or phone timings.

**Stops.** When something stops a region, its canvas goes at once and the region shows its own background, so what the slow climb gained is lost in one picture. Since 0.0.1-beta.11 no region of the page starts within 500 ms of a stop of any region; those that draw stop with it, in the same picture. So any point of the window sees at most two stops and two starts in a second, four changes at most. Both rules are for the whole page, because regions may overlap and move: with a wait for each region, two that take turns could give one point four stops in a second; and if the others went on, cards that slide over a shader would each stop at the same place on the screen, one after the other. In review, a pinned scene with six cards gave a point eleven changes in a second that way, and three with a trial of the rule. A drawing that was on its way when another region stopped waits as well. A browser test shows that last rule, not a capture: the captures wait for every drawing, so none is late there. A region that leaves the window, or a hidden tab, stops nothing else. The four stops of two regions that take turns are a count, not a capture: in the scene `turns` such a pair stays within the limit with no wait at all. Before, a loop over a region that lay beside another one could stop it more than four times a second, which from a light red gave ten changes of red. [The captures](iris-analysis.md#pages-that-move-and-single-pixels).

Fix-2 separates the seed check before exposure from continuity of an already displayed region. Changing `main` behind an opaque owner no longer restores its poster. The candidate declines authored descendant z-order that it cannot preserve, including a positioned `z:-1` grandchild; authored stacking states take precedence over foreground promotion. A single drawable neighbour is enough to keep tracking the device's frame intervals. A slow flag is written only for a still-eligible effect that participated in every completed draw of the terminal slow window. If there is no such effect, the page still returns to static without persisting a label.

## What the limiter does not do for red

**A limited shader can fail EA IRIS for red.** The limiter bounds the change of each channel, one code at a time. IRIS uses the older working definition of a red flash ([above](#what-counts-as-a-flash)) and sets every pixel to 0 whose `R / (R + G + B)` is under 0.8 in linear light, so it counts any crossing of that line as a change from full red to none. One code is enough to cross it: `#ff6363` is a saturated red and `#ff6464` is not.

- A region of `#ff6060` whose shader asks for red and cyan in turn, 3.15 times a second, fails for red in the captures of `15362fb904ced523`. Its channels move by 10 codes in all. The count at single pixels finds 3 changes there and passes it, so only IRIS shows this, and IRIS can miss it in a small region. [Report](evidence/iris/host-15362fb904ced523/open/summary.json).
- A page with no limiter that changes between `#ff6363` and `#ff6464` five times a second fails as well (318 of 360 pictures). That change is one step of the display, too small to see; the definition counts it.
- So no rate that lets a shader move passes for every red. In a model of the limiter that was calibrated with the first case, the worst case is a colour that sits on the line and goes one code to and fro. IRIS fails it at 4 codes a second and passes it with a warning at 3. The rate is 28. At 3 codes a second, black would take 85 seconds to become white; it takes 9 now.

The rate and the formula are those of 0.0.1-beta.10. A shader that keeps away from strong reds (`R / (R + G + B)` near 0.8) does not meet it.

## Release decision

Before size optimization (`6850661`), raw minified ES2017 UTF-8; the worker is **included** in the host. Same real Stage 3 mixed page, 12,023 joined inline bytes in both cases:

| Build                          | Worker inside host | Complete host / 6,144 | Mixed / 20,000 | Available host / mixed |
| ------------------------------ | -----------------: | --------------------: | -------------: | ---------------------: |
| Release, trusted-only          |              1,343 |                 6,070 |         18,093 |             74 / 1,907 |
| Fix-2 checked-shader candidate |              3,858 |                11,570 |         23,593 |        −5,426 / −3,593 |

At the end of the [optimization and speed work](size-work.md), the default generator and public `hostGpu` boot delivered the trusted-only host (`737ca3bd752c31af3ffd8ff11b76ccb226b9dce5d135411fe134a7b00bd90fe0`). The separately priced checked host (`2844a4b873444f705f173749aa722da0d6a0cb1c9e653a7f38ae58e6d8d8e597`) is the one exercised in the four analyzer reports. See the [current production decision](limits.md).

### Production compatibility

At isolated qualification commit `f78f903`, the production selector, generated host, loader integrity hash, CSP and installed tarballs used the analyzed checked host. The host fit **9,012 / 9,012**; the mixed pages fit **17,484 / 20,000** and **19,997 / 20,000**. The default build rendered a built-in and a genuinely limited, unreviewed effect side by side. Two existing built-in layouts nonetheless lost animation:

| Built-in `contours` case                                   | Existing trusted host                                                         | Checked host `2844a4b873444f70`                            |
| ---------------------------------------------------------- | ----------------------------------------------------------------------------- | ---------------------------------------------------------- |
| A fixed heading returns partly inside its owner            | Starts painting again when its text fragment becomes visible                  | Stays static, including next to a running unreviewed owner |
| Owners with an authored border or shadowed foreground text | Both paint; border and sampled foreground pixels match their static rendering | Both remain static                                         |

Reproduce with `node --conditions=source --import tsx --test packages/tools/__browser__/gpu-host.spec.ts` at `f78f903` in a separate checkout with the repository dependencies and WebGL2 Chromium installed. These are visitor-facing differences, not analyzer failures or missing Windows results. This build was not promoted.

The [follow-up prototype](size-work.md#compatibility-repair) fixes both layouts, including the mixed-page case. Its host hash changed and both size gates do not pass together. The IRIS verdict above belongs to `2844a4b873444f70`; it has not been transferred to the prototype.
