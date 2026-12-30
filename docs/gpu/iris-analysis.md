# Independent luminance and red-flash analysis

[EA IRIS](https://github.com/electronicarts/IRIS/tree/d96978ac1107f3463b77f69a9c1b1ec5d45291a0) is the independent analyzer used for this release decision on macOS. PEAT did not run. The original achromatic checks are retained below.

## Production host `54537e379d07ffe8` (after beta.11, a refused canvas context)

The host `54537e379d07ffe8d9483cf3ef00c65223a7ba2faad118f8ba9f79ed074ee73a` leaves a region at its background when the page is refused a `bitmaprenderer` context. Nothing else changed, and the worker is the one of `15362fb904ced523`. All clips were made again, with the same builds of IRIS and FFmpeg and with HeadlessChrome 161.0.8219.4, and all 87 give the verdicts below.

The four standing clips and 75 of the 83 scenes are byte-identical to those of `15362fb904ced523`. The other eight are `tilt` and `turn`, limited and control, in both colours. There the newer Chrome draws a turned region a little differently: made with that Chrome, the grey clips of the earlier host are byte-identical to those of this one. Their verdicts, largest steps and most changes at one pixel are the same, and the part over the limit in the controls of `tilt` differs by 0.03% of the window at most. The `#ff6060` scene that does not pass gives the same clips and result as before.

[summary.json](evidence/iris/host-54537e379d07ffe8/summary.json) · [capture metadata](evidence/task-7/host-54537e379d07ffe8/) · [all 83 scenes](evidence/iris/host-54537e379d07ffe8/scenes/summary.json) · [the scene that does not pass](evidence/iris/host-54537e379d07ffe8/open/summary.json)

## Earlier host `15362fb904ced523` (beta.11, a canvas in each region)

The host `15362fb904ced523cfd25e39eac33b14c42eac701050edaee980b1c8869af892` (worker `d5c84c304810f528abeccee7c7e420cec32394e65fef9475d903a445dfd6823a`) draws each region in a canvas of its own. The limiter counts the pixels of the drawing, not those of the window. Its rate (0.25 linear-light units a second, 33 ms at most) and its formula did not change. Every capture was made with this host, with HeadlessChrome 156.0.8078.4 (SwiftShader) and FFmpeg 9.1. IRIS was built from the commit named above and its unmodified settings, with OpenCV 4.12.0, FFmpeg 7.1.1, spdlog 1.17.0 (its bundled fmt) and nlohmann/json 3.12.0; the executable SHA-256 is `f84820bf69b9d6121239f41e8363c5354814b1e3e10de4cc738f5616313d25c7`.

**The four standing clips** (180 pictures at 30 a second). Both controls fail; both limited clips pass all pictures on both channels. Counted at single pixels, in light, the worst one makes 10 opposing changes in a second in each control and none in each limited clip. [summary.json](evidence/iris/host-15362fb904ced523/summary.json) · [capture metadata](evidence/task-7/host-15362fb904ced523/).

### Pages that move, and single pixels

IRIS weighs the light of the whole picture. Two halves that flash in opposite phase, or a flash in a part of the window, can be lost in that mean. So each clip below is also read pixel by pixel: how many opposing changes the worst single pixel of the window makes in any one second. Three flashes are six changes; more than six fails. The thresholds are in [what counts as a flash](flash-analysis.md#what-counts-as-a-flash). Where the pattern is known in advance, IRIS also reads the clip with one phase alone.

Each clip has 360 pictures at 60 a second, and every picture is one tick of the real host (`scripts/gpu-flash-scenes.ts`, `scripts/gpu-flash/analyze-scenes.py`). Most shaders ask for 5 flashes a second. A control goes without the part of the host that the scene is about: the limiter, the wait after a stop, the rule that all regions stop together, or the rule that a blend stops the regions it can reach. The host's clock is that of the clip, and a picture is taken when two looks at the page are the same, so the load of the computer does not change a clip: a clip of `turn` that was made twice came out byte-identical.

Each cell gives the verdict of IRIS, then the most changes at one pixel, with the part of the window that is over the limit. A grey row gives the changes in light, as no grey clip has one in red. A red row gives those in red and those in light.

The last column is the largest change of a region's pixel between two pictures, in codes of 255. A region that moves or changes size is followed, and each point of it is compared with itself. Of one that is turned, only a circle in the middle of the window is compared, always at the same place: 290 pixels in radius for `tilt` and 215 for `turn`. A region that is out of the window in one of two pictures is not compared there, so a step in that moment is not seen. For each clip `picturesCompared` in the summary says in how many of the 359 pairs each region was compared: `scroll` 351, the six cards of `burst` 77 to 311, the second region of `grow` none, as it never comes into the window, and all others 359. A clip in which no region was compared fails.

| Scene           | What it shows                                                                   | Control                                                                                  | As shipped                                                                                             | Largest step |
| --------------- | ------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ | ------------ |
| `bright`, grey  | Starts at white, or at full red                                                 | FAIL, 319 fail; 10 over 100.0%                                                           | PASS; 0                                                                                                | 1            |
| `bright`, red   | Starts at white, or at full red                                                 | FAIL, 319 fail; red 10 over 100.0%, light 10 over 100.0%                                 | PASS; red 0, light 0                                                                                   | 1            |
| `pair`, grey    | Two regions, one above the other, in opposite phase                             | PASS; 10 over 100.0%                                                                     | PASS; 0                                                                                                | 1            |
| `pair`, red     | Two regions, one above the other, in opposite phase                             | PASS; red 10 over 100.0%, light 10 over 99.9%                                            | PASS; red 0, light 0                                                                                   | 1            |
| `overlap`, grey | A region with no background of its own over another, in opposite phase          | FAIL, 319 fail; 10 over 100.0%                                                           | PASS; 0                                                                                                | 1            |
| `overlap`, red  | A region with no background of its own over another, in opposite phase          | FAIL, 319 fail; red 10 over 100.0%, light 10 over 100.0%                                 | PASS; red 0, light 0                                                                                   | 1            |
| `stripes`, grey | Screen scale 2, one lit and one dark screen pixel in turn                       | PASS (one phase alone: FAIL, 319 fail); 10 over 99.9%                                    | PASS (one phase alone: PASS); 0                                                                        | 1            |
| `stripes`, red  | Screen scale 2, one lit and one dark screen pixel in turn                       | PASS (one phase alone: FAIL, 319 fail); red 10 over 99.9%, light 10 over 99.8%           | PASS (one phase alone: PASS); red 0, light 0                                                           | 1            |
| `quality`, grey | Slow frames halve the size of the drawing, quick ones double it, three times    | FAIL, 320 fail; 12 over 100.0%                                                           | PASS; 1                                                                                                | 1            |
| `quality`, red  | Slow frames halve the size of the drawing, quick ones double it, three times    | FAIL, 320 fail; red 12 over 100.0%, light 12 over 100.0%                                 | PASS; red 1, light 0                                                                                   | 1            |
| `tilt`, grey    | Held turned by 7 degrees at 0.83 of its size                                    | FAIL, 319 fail; 10 over 68.9%                                                            | PASS; 0                                                                                                | 1            |
| `tilt`, red     | Held turned by 7 degrees at 0.83 of its size                                    | FAIL, 319 fail; red 10 over 68.7%, light 10 over 67.9%                                   | PASS; red 0, light 0                                                                                   | 1            |
| `three`, grey   | Three regions side by side, each a third of a period after the last             | FAIL, 347 fail (one phase alone: FAIL, 319 fail); 10 over 99.9%                          | PASS (one phase alone: PASS); 0                                                                        | 1            |
| `three`, red    | Three regions side by side, each a third of a period after the last             | FAIL, 347 fail (one phase alone: FAIL, 319 fail); red 10 over 99.9%, light 10 over 99.9% | PASS (one phase alone: PASS); red 0, light 0                                                           | 1            |
| `grow`, grey    | Another region takes the page past its pixels and back, over and over           | FAIL, 319 fail; 11 over 100.0%                                                           | PASS; 0                                                                                                | 1            |
| `grow`, red     | Another region takes the page past its pixels and back, over and over           | FAIL, 319 fail; red 11 over 100.0%, light 11 over 100.0%                                 | PASS; red 0, light 0                                                                                   | 1            |
| `scroll`, grey  | Up and down past a region with a picture, 900 px a second at most               | FAIL, 179 fail; 20 over 67.8%                                                            | PASS; 12 over 0.05% (no shader: PASS; 12 over 0.05%)                                                   | 1            |
| `scroll`, red   | Up and down past a region with a picture, 900 px a second at most               | FAIL, 167 fail; red 14 over 69.4%, light 20 over 69.8%                                   | PASS; red 0, light 12 over 0.05% (no shader: PASS; red 0, light 12 over 0.05%)                         | 1            |
| `sticky`, grey  | Two regions in opposite phase under a sticky header, still and then scrolling   | PASS (one phase alone: FAIL, 319 fail); 15 over 89.6%                                    | PASS (one phase alone: PASS); 0 (no shader: PASS (one phase alone: PASS); 0)                           | 1            |
| `sticky`, red   | Two regions in opposite phase under a sticky header, still and then scrolling   | PASS (one phase alone: FAIL, 319 fail); red 15 over 89.6%, light 15 over 89.6%           | PASS (one phase alone: PASS); red 0, light 0 (no shader: PASS (one phase alone: PASS); red 0, light 0) | 1            |
| `resize`, grey  | 680 to 1,020 px wide and 360 to 760 px high while it plays                      | FAIL, 319 fail; 12 over 78.7%                                                            | PASS; 4 (no shader: PASS; 4)                                                                           | 1            |
| `resize`, red   | 680 to 1,020 px wide and 360 to 760 px high while it plays                      | FAIL, 319 fail; red 14 over 78.5%, light 12 over 78.7%                                   | PASS; red 0, light 4 (no shader: PASS; red 0, light 4)                                                 | 1            |
| `turn`, grey    | Turns and grows while it plays                                                  | FAIL, 319 fail; 16 over 100.0%                                                           | PASS; 6 (no shader: PASS; 4)                                                                           | 1            |
| `turn`, red     | Turns and grows while it plays                                                  | FAIL, 319 fail; red 15 over 100.0%, light 15 over 100.0%                                 | PASS; red 0, light 6 (no shader: PASS; red 0, light 4)                                                 | 1            |
| `burst`, grey   | Six cards that slide over a panel, 900 px a second; each stops as it gets there | PASS; 27 over 12.4%                                                                      | PASS; 3                                                                                                | 114          |
| `burst`, red    | Six cards that slide over a panel, 900 px a second; each stops as it gets there | PASS; red 26 over 12.4%, light 1                                                         | PASS; red 2, light 1                                                                                   | 114          |
| `stop`, grey    | One light shader, stopped every 14 pictures                                     | PASS; 0                                                                                  | PASS; 0                                                                                                | 6            |
| `stop`, red     | One light shader, stopped every 14 pictures                                     | FAIL, 306 fail; red 10 over 100.0%, light 0                                              | PASS WITH WARNING, 119 warn; red 4, light 0                                                            | 6            |
| `stops`, grey   | The same beside a second region, which stops with it                            | PASS; 0                                                                                  | PASS; 0                                                                                                | 6            |
| `stops`, red    | The same beside a second region, which stops with it                            | FAIL, 306 fail; red 10 over 99.9%, light 0                                               | PASS WITH WARNING, 119 warn; red 4, light 0                                                            | 6            |
| `turns`, grey   | Two regions that overlap, the first one stopped, so that they take turns        | not made                                                                                 | PASS; 0                                                                                                | 5            |
| `turns`, red    | Two regions that overlap, the first one stopped, so that they take turns        | not made                                                                                 | PASS; red 0, light 0                                                                                   | 5            |
| `child`, grey   | A blend whose box has no height, with a child over the region                   | FAIL, 322 fail; 11 over 100.0%                                                           | PASS; 0                                                                                                | 0            |
| `child`, red    | A blend whose box has no height, with a child over the region                   | FAIL, 292 fail; red 11 over 100.0%, light 1                                              | not made                                                                                               |              |
| `shadow`, grey  | A blend below the region, whose shadow lies over it                             | FAIL, 157 fail; 11 over 52.1%                                                            | PASS; 0                                                                                                | 0            |
| `shadow`, red   | A blend below the region, whose shadow lies over it                             | FAIL, 292 fail; red 11 over 52.1%, light 1                                               | not made                                                                                               |              |
| `footer`, grey  | A blend in the footer, over the region                                          | PASS; 11 over 46.8%                                                                      | PASS; 0                                                                                                | 0            |
| `footer`, red   | A blend in the footer, over the region                                          | FAIL, 290 fail; red 11 over 46.8%, light 1                                               | not made                                                                                               |              |
| `layer`, grey   | A blend over the region, held in a `free` block                                 | FAIL, 319 fail; 10 over 100.0%                                                           | PASS; 0                                                                                                | 1            |
| `layer`, red    | A blend over the region, held in a `free` block                                 | FAIL, 319 fail; red 10 over 100.0%, light 10 over 100.0%                                 | PASS; red 0, light 0                                                                                   | 1            |

- **A stop** shows the region's own background again, so `burst`, `stop`, `stops` and `turns` change by more than one code at once: by 5 or 6 where the shader was stopped early, by 114 in `burst`, where it had played for four seconds. The limiter does not bound that step. What the host bounds is how often it comes: no shader starts within half a second of a stop, and all stop together, so there are at most four such changes in a second. IRIS warns from four, and it warns as shipped for `stop` and `stops` in red. It does not fail them.
- **IRIS as a whole passes 11 of the 38 controls**; it fails the other 27. Two of the 11 hold, see the next point. The other nine are caught in another way. `burst` and `pair` in both colours and `footer` in grey fail only by the count at single pixels, and `sticky` and `stripes` in both colours by that count and by one phase alone. In `burst` the panel is a small part of the window: the count of 27 and 26 against 3 and 2 is all that shows what it is for that all regions stop together.
- **Two controls hold**: `stop` and `stops` in grey. Without the wait their changes are still too small. These clips show that what ships passes. They do not show that the wait is needed; red `stop` and `stops` do.
- **Nine clips are not made**, as they add no proof: the controls of `turns` stay within the limit (2 clips), no shader draws in the red limited clips of `child`, `footer` and `shadow`, as in grey (3), and a scene `shadows` showed the same as `shadow` (4) and is gone. Of a control, which is there to fail, only the line in the summary and the SHA-256 are kept.
- **Pages that move** are captured a third time with no shader, because content that moves under the window changes a pixel by itself. What ships must not be over the limit in more of the window than that page. `scroll` is the one limited scene with a pixel over the limit: 12 changes in light on 0.05% of the window, and the page with no shader has the same. `turn` in grey and in red has 6 in light, which is the limit, where the page with no shader has 4.

**One scene does not pass**: a region of `#ff6060` that goes toward red and cyan in turn. IRIS fails 60 of the 360 pictures of its limited clip for red, although no channel changes by more than one code in a picture. **The count at single pixels does not see it**: it finds 3 changes in red, and 6 are allowed. So near the line where a red counts as saturated (0.8) only IRIS warns, and since IRIS weighs the whole picture, it can miss such a region when it is small. See [what the limiter does not do for red](flash-analysis.md#what-the-limiter-does-not-do-for-red). [Its report](evidence/iris/host-15362fb904ced523/open/summary.json).

[All 83 results, with the frame reports](evidence/iris/host-15362fb904ced523/scenes/summary.json). Not captured: a real GPU, a real display, Firefox and Safari.

```sh
node --conditions=@culmjs/source --import tsx scripts/gpu-flash-scenes.ts scroll limited --red
python3 scripts/gpu-flash/analyze-scenes.py --app /path/to/IrisApp --settings /path/to/appsettings.json \
  --captures .superpowers/gpu-flash/host-15362fb904ced523/scenes --output .superpowers/gpu-flash/scenes
```

The second command needs NumPy, and deletes each clip (850 MB) once it is analyzed.

## Earlier host `c3f76b6df86ca585`

The production checked host `c3f76b6df86ca58552cee72159cac104fd83e25c9e7747c516d36695b9c7f06a` (worker `38d52b3f5cf4e3f7e82c937d1ce2e3be7c1781d71ed7eeadedf7bbe3b6f98348`, 9,513 host bytes including WASM `field-v1` support) regenerated all four 180-frame offline captures with byte-identical AVI `clipSha256` hashes to `host-2844a4b873444f70` (`a132dfcbb8b292ab...`, `f872ca2cba925b72...`, `3aa0e7444f3363bc...`, `bd0d25e0770d332f...`). See [summary.json](evidence/iris/host-c3f76b6df86ca585/summary.json) and [Task 7 metadata](evidence/task-7/host-c3f76b6df86ca585/).

## Checked host `2844a4b873444f70`

IRIS analyzed four six-second, 30 fps full-screen captures of the same generated host and worker. The first pair alternates black and white at 5 Hz; the second pair alternates black and saturated red (`#ff0000`) at the same cadence. Within each pair, only the positive control bypasses the limiter, in the offline harness. The red control exercises the red detector; passing the grey clip alone would not demonstrate that.

| Input (180 frames each) | Luminance                 | Red flash                 | Overall |
| ----------------------- | ------------------------- | ------------------------- | ------- |
| Black/white control     | 159 fail, 9 warn, 12 pass | 180 pass                  | FAIL    |
| Black/white limited     | 180 pass                  | 180 pass                  | PASS    |
| Black/red control       | 159 fail, 9 warn, 12 pass | 159 fail, 9 warn, 12 pass | FAIL    |
| Black/red limited       | 180 pass                  | 180 pass                  | PASS    |

**Decision:** retain the tested nominal rate of **0.25 linear-light units/channel/s**, with elapsed time capped at **33 ms**, for this renderer. Neither limited clip had warnings on either channel. This closes the independent flash-analysis check for these fixtures, not a general accessibility certification. See the [presentation and quantization bounds](flash-analysis.md#what-the-corrected-limiter-bounds).

[Input, executable, settings and report hashes](evidence/iris/host-2844a4b873444f70/summary.json) · [Four original frame reports and analyzer logs](evidence/iris/host-2844a4b873444f70/) · [Red capture metadata and frame timing](evidence/task-7/host-2844a4b873444f70/saturated-red/). The two achromatic report hashes also match the independent run on the previous build byte for byte.

## Corrected candidate `e96e87e`

Each corrected input was hashed and analyzed again with the same executable and settings. IRIS flagged the positive control (**159 failure frames**, 9 warning, 12 pass) and **passed all 180 frames** of the corrected limited clip with no luminance warnings. All 180 frames of both clips passed the red-flash check; the source contains no saturated red. The regenerated control and its analysis were byte-identical to the prior control. There is still no PEAT result.

| Variant | Input AVI SHA-256                                                  | Original uncompressed IRIS CSV SHA-256                             | Raw frame report                                            |
| ------- | ------------------------------------------------------------------ | ------------------------------------------------------------------ | ----------------------------------------------------------- |
| Control | `a132dfcbb8b292ab5f550a40a96695f2c5408b03cc3a4e6b3b0af855baf7b699` | `feafba726bc6e75bd5dd108afa3ebb688ed65bcff93a7adaa981229b8bfcdec7` | [control CSV, gzip](evidence/iris/corrected-control.csv.gz) |
| Limited | `f872ca2cba925b72649f58e36a9b3fb2c40919c0f4d45878e742abc26f39f4a7` | `a18ad70422d081fb2d3c2ca0b2fd3519cd3b7990253ad4e75150b523845048f4` | [limited CSV, gzip](evidence/iris/corrected-limited.csv.gz) |

## Original candidate, before the poster correction

| Input at Culm `258ea14`     | Frames | IRIS luminance result                  | IRIS red result | Raw frame report                                           |
| --------------------------- | -----: | -------------------------------------- | --------------- | ---------------------------------------------------------- |
| Unfiltered positive control |    180 | **FAIL**: 159 fail, 9 warning, 12 pass | 180 pass        | [control CSV, gzip](evidence/iris/original-control.csv.gz) |
| Limited                     |    180 | **PASS**: 180 pass, no warnings        | 180 pass        | [limited CSV, gzip](evidence/iris/original-limited.csv.gz) |

The control had up to 10 luminance transitions in a one-second window; the limited clip had zero threshold crossings. Both had zero red transitions. Neither input contains saturated red. The timestamps span 0 to 5.966 s. The CLI exits zero even when it finds a flash failure; the results above are from the frame classifications and overall-result log.

| Variant | Input AVI SHA-256                                                  | Original uncompressed IRIS CSV SHA-256                             |
| ------- | ------------------------------------------------------------------ | ------------------------------------------------------------------ |
| Control | `a132dfcbb8b292ab5f550a40a96695f2c5408b03cc3a4e6b3b0af855baf7b699` | `feafba726bc6e75bd5dd108afa3ebb688ed65bcff93a7adaa981229b8bfcdec7` |
| Limited | `eb32b73410b02a0f49aea61ce645f3baeed557d2446a7d09eea0aa104e36a6c5` | `e5ae77bd833bc7430aa6a051f6798628ac3d24b7fbd341e2f1eedb9e72aec379` |

## Reproduce

The unmodified IRIS example CLI was built from upstream commit `d96978ac1107f3463b77f69a9c1b1ec5d45291a0` on macOS arm64 with Apple Clang (C++17, `-O2`), OpenCV 4.12.0, FFmpeg 7.1.1, spdlog 1.17.0, fmt 12.1.0, and nlohmann/json 3.12.0. The local executable SHA-256 was `8633460d60455f4ecf5139e7d9ee8b84c4796787b41101c86d3200c0d1235226`. Input clips were checked by SHA-256 before analysis.

1. Build `IrisApp` per upstream instructions, or on macOS use `clang++ -std=c++17 -O2 -Iinclude -Iutils/include -Isrc src/*.cpp utils/src/*.cpp example/main.cpp $(pkg-config --cflags --libs opencv4 spdlog libavformat libavcodec libavutil) -o IrisApp` with those libraries available. The local build adds an rpath to the isolated dependency prefix.
2. Give each input its own working directory. Copy the unmodified [`config/appsettings.json`](https://github.com/electronicarts/IRIS/blob/d96978ac1107f3463b77f69a9c1b1ec5d45291a0/config/appsettings.json) into it (SHA-256 `9b9bbaec85c3c0a04a16d12e1c71299fe58797c42f4b24a04f6489d69b541572`). Run `IrisApp -v /absolute/path/to/clip.avi -p false -r false` there. No playback, frame resize or spatial pattern test; default flash area is 25% (196,608 of 786,432 pixels).
3. Save the overall-result log and `Results/<input filename>/framedata.csv`. `LuminanceFrameResult` and `RedFrameResult` use `0=pass`, `1=warning`, `2=extended failure`, `3=flash failure`. The archived CSVs preserve IRIS’s original bytes, including NULs before line endings. For example, `gzip -dc original-control.csv.gz | tr -d '\000'` displays a text copy.

For the four-clip check, use the repo's capture driver and Python 3.11+ wrapper:

```sh
node --conditions=source --import tsx scripts/gpu-flash-capture.ts
node --conditions=source --import tsx scripts/gpu-flash-capture.ts --red
python3 scripts/gpu-flash/analyze-iris.py \
  --app /path/to/IrisApp --settings /path/to/IRIS/config/appsettings.json \
  --captures .superpowers/gpu-flash/host-2844a4b873444f70 \
  --output .superpowers/gpu-flash/iris-2844a4b873444f70
```

The wrapper hashes the captures, checks the control/limited worker selection, then requires the expected overall verdicts and all 180 enumerated frame classifications in each report. There is no video playback.
