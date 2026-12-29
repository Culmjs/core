"""Analyze the clips of gpu-flash-scenes.ts in three ways: EA IRIS, the largest change of any region pixel between two
pictures, and the most opposing changes that any single pixel of the window makes in one second.

IRIS weighs the light of the whole picture, so halves that flash in opposite phase, or a flash in a part of it, are lost in
the mean. Scenes with a pattern known in advance are read a second time with one phase alone (PHASE). The count at single
pixels has no such mean. It uses the thresholds of WCAG 2.2 (W3C, October 2023, "general flash and red flash thresholds"): a
change of 0.1 or more of relative luminance whose darker side is under 0.8; and for red a change to or from a saturated red,
R / (R + G + B) >= 0.8, by the measure that IRIS uses, (R - G - B) x 320 > 20, which is stricter than the 0.2 of the CIE
1976 diagram that WCAG names. Three flashes are six opposing changes.

No playback or upload. Every result is written as it is; the exit code says whether all of them meet what is expected: a
control fails by IRIS or by the count, and a limited clip passes both (IRIS may warn where a region is stopped, see WARNS)
and changes no pixel of a region by more than a code (but a stop, see JUMPS). One whose page moves is no worse than the same page with no
shader. A clip in which no region was compared with itself fails.
"""

import argparse
import csv
import gzip
import hashlib
import io
import json
import shutil
import subprocess
import tempfile
from collections import Counter
from pathlib import Path

import numpy as np

SETTINGS = "9b9bbaec85c3c0a04a16d12e1c71299fe58797c42f4b24a04f6489d69b541572"
SIZE = 1024 * 768 * 3
# the left region; every second column; the first of three
PHASE = {"sticky": np.s_[:, :512], "stripes": np.s_[:, ::2], "three": np.s_[:, :341]}
# a region that turns: the pixels of the screen that stay in it, by their distance from the middle
ROUND = {"tilt": 290, "turn": 215}
# three flashes in a second
MOST = 6
# a stop shows the background again: these may change by more than one code
JUMPS = {"stop", "stops", "turns", "burst"}
# IRIS warns from four changes in a second, and a wait of half a second after each stop leaves up to four
WARNS = {"stop", "stops", "turns", "burst"}
# grey: from white, a change of 0.1 in light takes about 12 codes, or 0.43 s, so a loop makes under five changes a second even without the wait: these controls hold and prove nothing about it, the red ones do
# the controls of `turns` would hold too (4 red changes at most), so they are not made
HOLDS = {"stop-grey-control", "stops-grey-control"}


def digest(path):
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def iris(app, settings, clip, frames):
    with tempfile.TemporaryDirectory(prefix="culm-iris-") as tmp:
        cwd = Path(tmp)
        (cwd / "clip.avi").symlink_to(clip.resolve())
        shutil.copyfile(settings, cwd / "appsettings.json")
        proc = subprocess.run(
            [str(app), "-v", "clip.avi", "-p", "false", "-r", "false"],
            cwd=cwd,
            capture_output=True,
            timeout=900,
            check=True,
        )
        raw = (cwd / "Results" / "clip.avi" / "framedata.csv").read_bytes()
    rows = list(csv.DictReader(io.StringIO(raw.decode().replace("\0", ""))))
    assert [int(r["Frame"]) for r in rows] == list(range(1, frames + 1))
    counts = {
        axis: Counter(int(r[axis + "FrameResult"]) for r in rows)
        for axis in ["Luminance", "Red"]
    }
    overall = [
        line.split(b"Video Overall Result: ", 1)[1].strip().decode()
        for line in (proc.stdout + proc.stderr).splitlines()
        if b"Video Overall Result: " in line
    ]
    return raw, counts, overall


LINEAR = np.array(
    [v / 12.92 if v <= 0.04045 else ((v + 0.055) / 1.055) ** 2.4 for v in np.arange(256) / 255],
    np.float32,
)


class Changes:
    """Opposing changes of one value at each pixel, and the most of them that end within any second."""

    def __init__(self, threshold, counts):
        self.threshold, self.counts = threshold, counts
        self.recent, self.sum, self.most, self.area = [], 0, 0, 0.0

    def add(self, value, mark):
        """`mark` is what `counts` needs to know of the two ends of a change."""
        if not self.recent:
            self.high, self.low = value.copy(), value.copy()
            self.high_mark, self.low_mark = mark.copy(), mark.copy()
            self.way = np.zeros(value.shape, np.int8)
        for end, end_mark, beyond in [
            (self.high, self.high_mark, value > self.high),
            (self.low, self.low_mark, value < self.low),
        ]:
            end[beyond], end_mark[beyond] = value[beyond], mark[beyond]
        falls = (self.way >= 0) & (self.high - value >= self.threshold) & self.counts(mark, self.high_mark)
        rises = (self.way <= 0) & (value - self.low >= self.threshold) & self.counts(self.low_mark, mark)
        self.way[falls], self.way[rises] = -1, 1
        self.low[falls], self.low_mark[falls] = value[falls], mark[falls]
        self.high[rises], self.high_mark[rises] = value[rises], mark[rises]
        self.pass_on(falls | rises)

    def pass_on(self, changes=None):
        """One picture further; `None` for one that is like the last."""
        old = self.recent.pop(0) if len(self.recent) == 60 else None
        if old is not None:
            self.sum -= old
        if changes is not None and not changes.any():
            changes = None
        self.recent.append(changes)
        if changes is not None:
            self.sum = self.sum + changes.astype(np.int16)
            self.most = max(self.most, int(self.sum.max()))
            self.area = max(self.area, float((self.sum > MOST).mean()))


def single_pixels(clip):
    """The most changes in a second at one pixel, and the largest part of the window that is over the limit at once."""
    video = subprocess.Popen(
        ["ffmpeg", "-v", "error", "-i", str(clip), "-f", "rawvideo"]
        + ["-pix_fmt", "bgr24", "-"],
        stdout=subprocess.PIPE,
    )
    light = Changes(0.1, lambda dark, bright: dark < 0.8)
    red = Changes(20.0, lambda a, b: a | b)
    last = None
    while picture := video.stdout.read(SIZE):
        if picture == last:
            light.pass_on()
            red.pass_on()
            continue
        last = picture
        b, g, r = np.moveaxis(LINEAR[np.frombuffer(picture, np.uint8).reshape(768, 1024, 3)], 2, 0)
        bright = 0.2126 * r + 0.7152 * g + 0.0722 * b
        light.add(bright, bright)
        red.add(np.maximum(0, (r - g - b) * 320), (r > 0) & (r >= 0.8 * (r + g + b)))
    return {
        axis: {"most": c.most, "partOverTheLimit": round(c.area, 4)}
        for axis, c in [("Luminance", light), ("Red", red)]
    }


def one_phase(clip, part, to):
    """The same clip with only the pixels of one phase."""
    raw = ["-f", "rawvideo", "-pix_fmt", "bgr24"]
    ffmpeg = ["ffmpeg", "-y", "-v", "error"]
    read = subprocess.Popen(
        [*ffmpeg, "-i", str(clip), *raw, "-"], stdout=subprocess.PIPE
    )
    write = subprocess.Popen(
        [*ffmpeg, *raw, "-s", f"{np.empty((768, 1024))[part].shape[1]}x768", "-r", "60", "-i", "-"]
        + ["-c:v", "rawvideo", str(to)],
        stdin=subprocess.PIPE,
    )
    while picture := read.stdout.read(SIZE):
        frame = np.frombuffer(picture, np.uint8).reshape(768, 1024, 3)
        write.stdin.write(frame[part].tobytes())
    write.stdin.close()
    assert write.wait() == 0


def boxes(summary, n, region):
    """What picture n and the one before both show of a region, as two parts of the window; `None` when there is nothing."""
    scene, scale = summary["scene"], summary["scale"]
    (x0, y0, w0, h0), (x1, y1, w1, h1) = (
        [round(v * scale) for v in f[2 + 4 * region :][:4]] for f in summary["frames"][n - 1 : n + 1]
    )
    if r := ROUND.get(scene):
        # the box around a turned region holds the circle, or the region does not
        holds = all(
            x <= 512 - r and x + w >= 512 + r and y <= 384 - r and y + h >= 384 + r
            for x, y, w, h in [(x0, y0, w0, h0), (x1, y1, w1, h1)]
        )
        y, x = np.ogrid[-384:384, -512:512]
        inner = x * x + y * y < r**2
        return (inner, inner) if holds else None
    header = 80 if scene == "sticky" else 0
    left, right = max(0, -min(x0, x1)), min(w0, w1, 1024 - max(x0, x1))
    top = max(0, header - min(y0, y1), -min(y0, y1))
    end = min(h0, h1, 768 - max(y0, y1))
    if end <= top or right <= left:
        return None
    return tuple(np.s_[y + top : y + end, x + left : x + right] for x, y in [(x0, y0), (x1, y1)])


def compared(summary):
    """For each region, how many pictures are compared with the one before."""
    frames = summary["frames"]
    regions = min(len(f) - 2 for f in frames) // 4
    return [sum(boxes(summary, n, i) is not None for n in range(1, len(frames))) for i in range(regions)]


def largest_step(clip, summary):
    """Follow each region as it moves, so the same point of its drawing is compared with itself. Of one that turns only a circle in the middle is compared, at the same place of the window."""
    video = subprocess.Popen(
        ["ffmpeg", "-v", "error", "-i", str(clip), "-f", "rawvideo"]
        + ["-pix_fmt", "bgr24", "-"],
        stdout=subprocess.PIPE,
    )
    worst, changed, leaps, before = 0, 0, 0, None
    for n, at in enumerate(summary["frames"]):
        now = np.frombuffer(video.stdout.read(SIZE), np.uint8).reshape(768, 1024, 3)
        for region in range((len(at) - 2) // 4) if n else []:
            if both := boxes(summary, n, region):
                a, b = before[both[0]].astype(np.int16), now[both[1]].astype(np.int16)
                step = int(np.abs(a - b).max())
                worst, changed, leaps = max(worst, step), changed + (step > 0), leaps + (step > 1)
        before = now
    assert not video.stdout.read(1)
    return worst, changed, leaps


def count(view, axis, result):
    """How many pictures have this result; the keys are text once they were read from the file."""
    results = view["frameResults"][axis]
    return results.get(result, 0) + results.get(str(result), 0)


def main(app, settings, captures, out):
    assert digest(settings) == SETTINGS, "Use the unmodified IRIS settings"
    out.mkdir(parents=True, exist_ok=True)
    file = out / "summary.json"
    report = json.loads(file.read_text()) if file.exists() else {"runs": []}
    report |= {"binarySha256": digest(app), "settingsSha256": SETTINGS}
    runs = {r["clip"]: r for r in report["runs"]}
    for src in sorted(captures.iterdir()):
        clip = src / "clip.avi"
        if not clip.exists():
            continue
        summary = json.loads((src / "summary.json").read_text())
        assert digest(clip) == summary["clipSha256"]
        assert report.setdefault("hostSha256", summary["host"]) == summary["host"]
        raw, counts, overall = iris(app, settings, clip, len(summary["frames"]))
        worst, changed, leaps = largest_step(clip, summary)
        # of a control, which is there to fail, the line in the summary and its hashes are enough
        whole = summary["role"] != "control"
        if whole:
            (out / f"{src.name}.csv.gz").write_bytes(gzip.compress(raw, mtime=0))
            shutil.copyfile(src / "summary.json", out / f"{src.name}.json")
        runs[src.name] = {
            "clip": src.name,
            "clipSha256": summary["clipSha256"],
            "fixtureHost": summary["fixtureHost"],
            "fixtureWorkerBodySha256": summary["fixtureWorkerBodySha256"],
            "reportSha256": hashlib.sha256(raw).hexdigest(),
            "frameResults": counts,
            "overall": overall,
            "largestStepInARegion": worst,
            "picturesThatChange": changed,
            "picturesOverOneCode": leaps,
            "picturesCompared": compared(summary),
            "changesAtOnePixel": single_pixels(clip),
        }
        print(src.name, dict(counts), overall, worst, changed, leaps, runs[src.name]["changesAtOnePixel"], flush=True)
        if summary["scene"] in PHASE:
            alone = src / "phase.avi"
            one_phase(clip, PHASE[summary["scene"]], alone)
            raw, counts, overall = iris(app, settings, alone, len(summary["frames"]))
            alone.unlink()
            if whole:
                (out / f"{src.name}-phase.csv.gz").write_bytes(gzip.compress(raw, mtime=0))
            runs[src.name]["onePhase"] = {
                "reportSha256": hashlib.sha256(raw).hexdigest(),
                "frameResults": counts,
                "overall": overall,
            }
            print("  one phase alone", dict(counts), overall, flush=True)
        save(file, report, runs)
        clip.unlink()  # 850 MB each; the hash and the script make it again
    save(file, report, runs)
    raise SystemExit(not report["passed"])


def save(file, report, runs):
    """After each clip, before it is deleted: what comes later may fail. A full disk leaves the last file as it was."""
    for clip, r in runs.items():
        scene, colour, role = clip.split("-")
        still = runs.get(f"{scene}-{colour}-still")
        views = [r, *([r["onePhase"]] if "onePhase" in r else [])]
        one = {axis: r["changesAtOnePixel"][axis] for axis in ["Luminance", "Red"]}
        rest = {axis: still["changesAtOnePixel"][axis] if still else {"most": 0, "partOverTheLimit": 0} for axis in one}
        if role == "control":
            axis = "Red" if colour == "red" else "Luminance"
            # moving content alone may change a few pixels often, so the control must be over the limit in more of the window
            fails = any(
                v["overall"] == ["FAIL"] and count(v, axis, 3) for v in views
            ) or (one[axis]["most"] > MOST and one[axis]["partOverTheLimit"] > rest[axis]["partOverTheLimit"])
            r["asExpected"] = bool(fails) != (clip in HOLDS)
        elif role == "limited":
            r["asExpected"] = (scene in JUMPS or r["picturesOverOneCode"] == 0) and all(
                one[axis]["most"] <= max(MOST, rest[axis]["most"])
                and one[axis]["partOverTheLimit"] <= rest[axis]["partOverTheLimit"]
                for axis in one
            ) and all(
                count(v, axis, k) <= (count(still, axis, k) if still else 0)
                for v in views
                for axis in ["Luminance", "Red"]
                for k in ([2, 3] if scene in WARNS else [1, 2, 3])
            )
        else:
            r["asExpected"] = True
        # the largest step says nothing of a clip in which no region was compared with itself
        r["asExpected"] = r["asExpected"] and any(r.get("picturesCompared", []))
    report["runs"] = [runs[k] for k in sorted(runs)]
    report["passed"] = all(r["asExpected"] for r in report["runs"])
    part = file.with_suffix(".part")
    part.write_text(json.dumps(report, indent=2) + "\n")
    part.replace(file)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    for arg in ["app", "settings", "captures", "output"]:
        parser.add_argument("--" + arg, required=True, type=Path)
    a = parser.parse_args()
    main(a.app.resolve(), a.settings, a.captures, a.output)
