#!/usr/bin/env python3
"""Measure Goose Surf and update the README charts, tables and source data."""

import argparse
from contextlib import contextmanager, nullcontext
from datetime import datetime, timezone
from hashlib import sha256
from http.client import HTTPConnection, HTTPException
import json
import math
import os
from pathlib import Path
import platform
import re
from statistics import median
import subprocess
import sys
import tempfile
import time

ROOT = Path(__file__).resolve().parents[1]
SAMPLES = Path("docs/local-workloads.json")
SIZES = Path("docs/runtime-size.json")
BROWSERS = ("goose", "chromium", "kitesurf")
LABELS = ("Goose Surf", "Chromium", "Kitesurf")
COLORS = ("#12CDA3", "#569DFF", "#FF9954")
WORK = """script static resize dom app compute collation array collections
typedArrays typedInputs wasmValidation wasmDecode""".split()
CAPTURE = "paint mixed layers effects cards sparse separated masks children backdrop canvas".split()
TASKS = WORK + CAPTURE
EXTRA = ["startup", "motion", "stream"]
RUNS = 12
STREAM_RUNS = 5


def output(*args, env=None):
    return subprocess.check_output(args, text=True, env=env).strip()


def fingerprint():
    digest = sha256()
    for name in ("bench-browser.mjs", "reference-png.mjs", "footprint.py"):
        digest.update((Path("tools") / name).read_bytes())
    return digest.hexdigest()


def machine():
    cpu = Path("/proc/cpuinfo").read_text().split("model name", 1)[-1].splitlines()[0]
    cpu = re.sub(r" \d+-Core Processor$", "", cpu.partition(":")[2].strip())
    arch = platform.machine().replace("x86_64", "x86-64")
    return f"{platform.system()} {arch}, {cpu}, {os.cpu_count()} logical CPUs"


def require(condition, message):
    if not condition:
        raise SystemExit(message)


@contextmanager
def references(env, image):
    """Use one local Kitesurf instance, including its whole process tree."""
    require(env.get("CHROMIUM"), "Set CHROMIUM to the unpacked chrome-headless-shell executable.")
    env["CHROMIUM"] = str(Path(env["CHROMIUM"]).resolve(strict=True))
    version = output(env["CHROMIUM"], "--version")
    cid = output("podman", "run", "--pull=never", "-d", "--rm", "-p", "127.0.0.1::8787", image)
    try:
        addr = output("podman", "port", cid, "8787/tcp")
        env["KITESURF_WS"] = f"ws://{addr}/devtools/browser"
        env["KITESURF_PID"] = output("podman", "inspect", "-f", "{{.State.Pid}}", cid)
        # Podman may accept TCP connections before the server starts.
        deadline = time.monotonic() + 30
        while time.monotonic() < deadline:
            conn = HTTPConnection(addr, timeout=1)
            try:
                conn.request("GET", "/json/version")
                if conn.getresponse().status == 200:
                    break
            except (OSError, HTTPException):
                pass
            finally:
                conn.close()
            time.sleep(0.1)
        else:
            raise SystemExit("Local Kitesurf did not start within 30 seconds.")
        # Use the same image for the installed size, even if a tag moves.
        yield version, output("podman", "inspect", "-f", "{{.Image}}", cid)
    finally:
        subprocess.run(["podman", "stop", "-t", "1", cid], check=True, stdout=subprocess.DEVNULL)


def verify_record(task, kind, record):
    rows = record["data"]
    where = f"{kind} / {task}"
    count = STREAM_RUNS if task == "stream" else RUNS
    require(len(rows) == record["runs"] == count, f"Unexpected trial count for {where}")
    require(all(row.keys() == record["median"].keys() for row in rows), f"Inconsistent fields for {where}")
    for key, value in record["median"].items():
        values = [row[key] for row in rows]
        if value is None and all(x is None for x in values):
            continue
        require(all(isinstance(x, (int, float)) and math.isfinite(x) for x in values)
                and median(values) == value, f"Invalid {key} median for {where}")
    metric = time_key(task)
    require(all(row["pss"] > 0 and row[metric] > 0 for row in rows), f"Missing measurements for {where}")
    if task == "stream":
        require(all(row["callbacks"] == 180 and 0 < row["distinct"] <= 180 and row["cpuMs"] > 0 for row in rows),
                f"Incomplete live capture for {where}")


def time_key(task):
    if task in CAPTURE:
        return "medianCaptureMs"
    return {"motion": "medianIntervalMs", "stream": "deliveredFps"}.get(task, "total")


def validate(samples, sizes):
    for name in ("revision", "measured", "system", "references", "chromium", "kitesurfImage"):
        require(samples[name] == sizes[name], f"Metadata differs between the two data files for {name}")
    require(samples["references"]["benchmarkSha256"] == fingerprint(),
            "The measurement code changed. Recheck all three browsers with --refresh-references.")
    if samples["sameRun"]:
        require(all(samples["references"][k] == samples[k] for k in ("revision", "system", "measured")),
                "The joint run has inconsistent reference metadata.")
    require(samples["kitesurfImage"].removeprefix("sha256:") == sizes["runtimes"]["kitesurf"]["imageId"],
            "The timing and size measurements use different Kitesurf images.")
    for name in BROWSERS:
        size = sizes["runtimes"][name]
        require(0 < size["installedBytes"] <= size["withLinkedLibrariesBytes"] <= size["withAllLibrariesBytes"],
                f"Inconsistent installed size for {name}")
    for task in TASKS + EXTRA:
        group = samples["workloads"][task]
        loads = (group.get("loadAverage1mBefore"), group.get("referenceLoadAverage1mBefore"))
        require(all(isinstance(x, (int, float)) and math.isfinite(x) and x >= 0 for x in loads),
                f"Missing or invalid load averages for {task}")
        require(not samples["sameRun"] or loads[0] == loads[1],
                f"Mismatched load averages for a joint run of {task}")
        records = group["browsers"]
        expected = BROWSERS[:2] if task == "startup" else BROWSERS
        require(set(records) == set(expected), f"Unexpected browsers for {task}")
        for kind in expected:
            verify_record(task, kind, records[kind])


def measure(samples, sizes, args):
    env = dict(os.environ, CPU_TIME="1", CAST_FRAMES="180", KS_COMPACT_HOST="1", KS_BROTLI="1", KS_WEBGL2="1")
    env.pop("BASE_ENGINE", None)
    if (ROOT / "examples/node_modules/playwright-core").exists():
        env.setdefault("KITESURF_TEST_DEPS", str(ROOT / "examples"))
    if not args.refresh_references:
        validate(samples, sizes)
        print("Keeping the recorded Chromium and Kitesurf trials from", samples["references"]["revision"])
    revision = output("git", "rev-parse", "--short", "HEAD")
    if output("git", "status", "--porcelain", "--", "build.sh", "src", "host", "fonts", "tools/pack-assets.py"):
        revision += "+local"
    if not args.use_build:
        subprocess.run(["bash", "build.sh", "--browser"], env=env, check=True)
    metadata = dict(revision=revision, measured=datetime.now(timezone.utc).date().isoformat(), system=machine())
    with tempfile.TemporaryDirectory(prefix="goose-report-") as tmp:
        runtime = Path(tmp) / "runtime"
        subprocess.run([sys.executable, "tools/pack-assets.py", "--runtime", "out", runtime], check=True)
        env.update(KS_HOST=str(runtime / "ks-serve"), KS_ENGINE=str(runtime / "ks-engine"),
                   KS_ASSETS=str(runtime / "assets"))
        with references(env, args.kitesurf_image) if args.refresh_references else nullcontext() as refs:
            command = [sys.executable, "tools/footprint.py", runtime]
            if refs:
                version, image = refs
                command.extend(["--chromium", env["CHROMIUM"], "--kitesurf-image", image])
            sizes["runtimes"].update(json.loads(output(*command)))
            if refs:
                metadata.update(references={**metadata, "benchmarkSha256": fingerprint()},
                                chromium=version, kitesurfImage="sha256:" + sizes["runtimes"]["kitesurf"]["imageId"])
            for data in samples, sizes:
                data.update(metadata)
            for task in TASKS + EXTRA:
                group = samples["workloads"][task]
                env["RUNS"] = str(STREAM_RUNS if task == "stream" else RUNS)
                load = os.getloadavg()[0]
                print(f"{task} ({env['RUNS']} trials)", flush=True)
                lines = output("node", "tools/bench-browser.mjs", "compare" if refs else "goose", task, env=env)
                expected = BROWSERS[:2] if task == "startup" else BROWSERS
                pending = set(expected if refs else ["goose"])
                for line in lines.splitlines():
                    row = json.loads(line)
                    kind = row.pop("kind")
                    require(kind in pending and row.pop("workload") == task, f"Unexpected result for {task}")
                    pending.remove(kind)
                    verify_record(task, kind, row)
                    group["browsers"][kind] = row
                require(not pending, f"Missing results for {task}")
                group["loadAverage1mBefore"] = round(load, 2)
                if refs:
                    group["referenceLoadAverage1mBefore"] = round(load, 2)
    # A separate, rotating script comparison belongs only to its original run.
    samples.pop("scriptComparison", None)
    samples["sameRun"] = args.refresh_references
    samples["method"] = (
        f"tools/bench-browser.mjs with CPU_TIME=1 and one discarded warmup. {RUNS} trials per workload, "
        f"{STREAM_RUNS} for stream with 180 frames. Startup covers fresh processes. Other workloads use fresh pages. "
        + ("Browser order rotates within each workload." if args.refresh_references else
           "Goose Surf ran separately. The stored Chromium and Kitesurf samples come from a rotating comparison.")
    )
    validate(samples, sizes)


def chart(title, values, unit):
    # The longest bar leaves room for its value at the right edge.
    lines = [
        '<svg xmlns="http://www.w3.org/2000/svg" width="720" height="132" viewBox="0 0 720 132" role="img">',
        f'  <title>{title}</title>',
        '  <style>',
        '    text { font: 600 18px system-ui, sans-serif; fill: #263445; font-variant-numeric: tabular-nums }',
        '    @media (prefers-color-scheme: dark) { text { fill: #EBF2FF } }',
        '  </style>',
    ]
    for row, (label, color, value) in enumerate(zip(LABELS, COLORS, values)):
        y = 28 + row * 44
        width = 456 * value / max(values)
        lines.extend([
            f'  <text x="0" y="{y}">{label}</text>',
            f'  <rect x="134" y="{y-19}" width="{width:.2f}" height="26" rx="6" fill="{color}"/>',
            f'  <text x="{147+width:.2f}" y="{y}">{value:.2f} {unit}</text>',
        ])
    return "\n".join(lines + ["</svg>", ""])


def difference(value, other, unit):
    percent = round(100 * (value / other - 1))
    if not percent:
        return f"about as much {unit} as"
    return f"{abs(percent)}% {'less' if percent < 0 else 'more'} {unit} than"


def replace_block(text, key, body):
    start = f"<!-- benchmarks:{key} -->"
    end = f"<!-- /benchmarks:{key} -->"
    require(text.count(start) == text.count(end) == 1, f"Missing or duplicated markers for {key}")
    before, _, rest = text.partition(start)
    require(end in rest, f"Reversed markers for {key}")
    return before + start + "\n\n" + body.strip() + "\n\n" + end + rest.split(end, 1)[1]


def render(samples, sizes):
    data = samples["workloads"]
    files = {}

    def series(task, field=None):
        field = field or time_key(task)
        divisor = 1024 if field == "pss" else 1
        return [data[task]["browsers"][k]["median"][field] / divisor
                for k in BROWSERS if k in data[task]["browsers"]]

    def runtime(field):
        return [sizes["runtimes"][k][field] / 2**20 for k in BROWSERS]

    def figure(name, title, values, unit):
        path = Path(f"docs/charts/{name}.svg")
        files[path] = chart(title, values, unit)
        numbers = ", ".join(f"{label} {v:.2f}" for label, v in zip(LABELS, values))
        return f"![{title}. {numbers}.]({path})"

    revision = samples["revision"]
    refs = samples["references"]
    version = re.search(r"\d+(?=\.)", samples["chromium"])
    chrome = f"Chromium {version[0]}" if version else "Chromium"
    page = series("script")
    pss = series("script", "pss")
    startup = series("startup")
    resize = series("resize", "updates")
    paint, canvas, cards = (series(task) for task in ("paint", "canvas", "sparse"))
    installed, linked, full = map(runtime, ("installedBytes", "withLinkedLibrariesBytes", "withAllLibrariesBytes"))
    leads = sum(series(task)[0] < min(series(task)[1:]) for task in TASKS)
    low_ram = sum(series(task, "pss")[0] < min(series(task, "pss")[1:]) for task in TASKS)
    count = len(TASKS)
    ram_count = f"all {count}" if low_ram == count else f"{low_ram} of {count}"
    verdict = (f"Goose Surf was fastest on **{leads} of {count} tasks** and used the least\n"
               f"memory on **{ram_count}**.")
    # Distinguish the record filter from the separate row replacement test.
    # Only name outright winners, and keep the summary short.
    names = {
        "script": "the scripted page", "static": "the HTML page", "resize": "resizing",
        "dom": "row replacement", "app": "the record filter",
        "compute": "the JavaScript computation", "collation": "German collation",
        "array": "sparse arrays", "collections": "keyed collections",
        "typedArrays": "typed array callbacks", "typedInputs": "typed array construction",
        "wasmValidation": "WebAssembly validation", "wasmDecode": "WebAssembly decoding",
        "paint": "moving boxes", "mixed": "mixed shapes", "layers": "nested layers",
        "effects": "blending and filters", "cards": "moving labels",
        "sparse": "neighboring cards", "separated": "distant cards", "masks": "masks",
        "children": "cards with changing children", "backdrop": "backdrop filters", "canvas": "canvas updates",
    }
    if 0 < count - leads <= 4:
        for i in (1, 2):
            wins = []
            for task in TASKS:
                times = series(task)
                if times[i] == min(times) and times.count(times[i]) == 1:
                    wins.append(names[task])
            if wins:
                listing = " and ".join(wins) if len(wins) <= 2 else ", ".join(wins[:-1]) + ", and " + wins[-1]
                verdict += f" {LABELS[i]} was fastest on {listing}."
    note = (f"Goose Surf `{revision}` was measured on {samples['measured']}.\n"
            f"Chromium and Kitesurf use saved results from {refs['measured']} (`{refs['revision']}`).")
    if samples["system"] != refs["system"]:
        note += " The reference machine differs from the current one."
    if samples.get("sameRun", True):
        note = f"All three browsers were measured together on {samples['measured']} with Goose Surf `{revision}`."
    else:
        load = median(data[t]["loadAverage1mBefore"] for t in TASKS)
        reference = median(data[t]["referenceLoadAverage1mBefore"] for t in TASKS)
        note += (f"\nThe median one-minute system load before each task was {load:.1f} for Goose Surf "
                 f"and {reference:.1f} for the saved trials. Differences in load can affect timing.")

    comparison = ""
    if extra := samples.get("scriptComparison"):
        require(extra["revision"].startswith(revision) and extra["workload"] == "script"
                and extra["chromium"] == samples["chromium"]
                and extra["kitesurfImage"] == samples["kitesurfImage"].removeprefix("sha256:"),
                "The additional script comparison belongs to another build.")
        times = []
        for kind in BROWSERS:
            row = extra["browsers"][kind]
            verify_record("script", kind, row)
            times.append(row["median"]["total"])
        comparison = (f"\n\nThe chart uses saved reference trials. In a separate [rotating comparison]"
                      f"(docs/local-workloads.json) of the same task, Goose Surf took **{times[0]:.2f} ms**, "
                      f"Chromium {times[1]:.2f} ms and Kitesurf {times[2]:.2f} ms. "
                      "All three ran on the same busy machine, with 12 trials each.")

    readme = f"""
### From JavaScript to a PNG in {page[0]:.2f} ms

We built 500 rows in JavaScript, changed the first row’s height 20 times,
read layout after each change and captured a 1280 × 800 PNG. Goose Surf
took **{difference(page[0], page[1], "time")} Chromium** on this task.

{figure("page-time", "Page load, updates and PNG capture in milliseconds", page, "ms")}{comparison}

For short-lived jobs, [starting a fresh browser](docs/benchmarks.md#starting-a-fresh-browser)
and completing the same task took **{startup[0]:.2f} ms** in Goose Surf and
{startup[1]:.2f} ms in Chromium. The Kitesurf endpoint was already running.

### {pss[0]:.2f} MiB across the browser’s processes

On the same page, Goose Surf used **{difference(pss[0], pss[1], "memory")} Chromium**.
We measured proportional set size (PSS) after the screenshot, counting
each process’s share of shared memory.

{figure("page-memory", "Browser process tree memory in MiB", pss, "MiB")}

The [installed runtime](ROADMAP.md#distribution-size) takes **{installed[0]:.2f} MiB**
on disk. Chromium’s headless shell takes {installed[1]:.2f} MiB and Kitesurf with
`workerd` takes {installed[2]:.2f} MiB. Counting linked libraries as well gives
{full[0]:.2f}, {full[1]:.2f} and {full[2]:.2f} MiB respectively.

### Resize 500 rows 20 times in {resize[0]:.2f} ms

We alternated the list width between 744 and 720 pixels and checked the
last row’s width and the list’s height after each change. Chromium took
{resize[1]:.2f} ms and Kitesurf took {resize[2]:.2f} ms for those updates. Including page load
and a screenshot, Goose Surf finished in **{series("resize")[0]:.2f} ms**.

### Update a chart and capture the page in {canvas[0]:.2f} ms

We moved one bar on a 1000 × 640 canvas and took a full 1280 × 800
screenshot. Goose Surf reuses parts of the PNG where nothing changed.
Redrawing the whole chart leaves less to reuse.

{figure("canvas", "Draw a bar on a canvas and capture the page in milliseconds", canvas, "ms")}

### Seek and capture an animation in {paint[0]:.2f} ms

We paused 48 moving boxes and set their playheads before each screenshot.
The timer runs from the seek through Playwright receiving the PNG.
[Live playback](ROADMAP.md#live-capture-during-animation) also depends on
frame scheduling and how quickly the client acknowledges each image.

{figure("animation", "Animation seek and PNG capture in milliseconds", paint, "ms")}

With two of 48 labeled cards moving, Goose Surf took
**{cards[0]:.2f} ms per PNG**, Chromium {cards[1]:.2f} ms and Kitesurf {cards[2]:.2f} ms.

{verdict}

The charts show medians of {RUNS} trials on Linux. Lower is better.
Chart timings exclude browser startup and page creation.

{note}
"""
    files[Path("README.md")] = replace_block(Path("README.md").read_text(), "highlights", readme)

    doc = Path("docs/benchmarks.md")
    text = doc.read_text()
    summary = f"""
{verdict}
The selection includes several related capture scenes,
so the count depends on the mix of tests.

{note}
"""
    summary += f"\nGoose Surf ran on {samples['system']}. "
    if samples["system"] == refs["system"]:
        summary += "The reference runs used the same hardware configuration."
    else:
        summary += f"The references ran on {refs['system']}."

    def load_range(key):
        readings = [data[task][key] for task in TASKS + EXTRA]
        return f"{min(readings):.1f} to {max(readings):.1f}"

    summary += ("\n\nThe one-minute system load average before each task ranged from "
                + load_range("loadAverage1mBefore"))
    if samples["sameRun"]:
        summary += ". Browser order rotated between trials."
    else:
        summary += (" for Goose Surf and from " + load_range("referenceLoadAverage1mBefore")
                    + " for the cached references. Different loads can affect elapsed time. "
                    "Use `--bust-cache` to compare all three in one run.")
    text = replace_block(text, "summary", summary)
    for section, tasks in [("pages", WORK), ("capture", CAPTURE)]:
        table = [f"| Task | Goose Surf | {chrome} | Kitesurf |", "| --- | ---: | ---: | ---: |"]
        for task in tasks:
            # Keep task descriptions editable alongside the tables.
            labels = re.findall(rf"^\| ([^|\n]+\(`{task}`\)) \|", text, re.M)
            require(len(labels) == 1, f"Missing or duplicated benchmark row for {task}")
            times = series(task)
            cells = [labels[0]]
            for value, ram in zip(times, series(task, "pss")):
                elapsed = f"**{value:.2f}**" if value == min(times) else f"{value:.2f}"
                cells.append(f"{elapsed} / {ram:.1f}")
            table.append("| " + " | ".join(cells) + " |")
        text = replace_block(text, section, "\n".join(table))
    files[doc] = text

    road = Path("ROADMAP.md")
    text = replace_block(road.read_text(), "measured", f"""
At `{revision}` the scripted 500-row page took **{page[0]:.2f} ms** and
**{pss[0]:.2f} MiB** of browser-tree PSS. {verdict} See the [complete table](docs/benchmarks.md#chart-data)
and [individual samples](docs/local-workloads.json).
""")
    live = [f"""The [live comparison](docs/local-workloads.json) used {STREAM_RUNS} runs of 180 animation
callbacks. Each changed the page while 48 cards moved. The client
acknowledged each PNG and checked the frame counter and progress bar.
CPU per image is the median of each trial’s CPU time divided by the
number of distinct images in that trial.

{note}

| Browser | Distinct images | Images/s | 95th percentile gap | CPU per image | PSS |
| --- | ---: | ---: | ---: | ---: | ---: |"""]
    for name, kind in zip(("Goose Surf", chrome, "Kitesurf"), BROWSERS):
        trial = data["stream"]["browsers"][kind]
        cpu = median(row["cpuMs"] / row["distinct"] for row in trial["data"])
        m = trial["median"]
        live.append(f"| {name} | {m['distinct']} | {m['deliveredFps']:.2f} | {m['p95GapMs']:.2f} ms "
                    f"| {cpu:.2f} ms | {m['pss']/1024:.2f} MiB |")
    text = replace_block(text, "live", "\n".join(live))
    kite = sizes["runtimes"]["kitesurf"]
    text = replace_block(text, "size", f"""
The [runtime measurements](docs/runtime-size.json) count the files needed
for each browser. Goose Surf `{revision}` includes the engine, native host,
packed assets and optional service modules. Kitesurf includes
{kite["applicationBytes"]/2**20:.2f} MiB in `/opt/kitesurf` and {kite["workerdBytes"]/2**20:.2f} MiB for `workerd`.
Chromium includes the full unpacked headless shell directory.

| Installed files in MiB | Goose Surf | {chrome} | Kitesurf |
| --- | ---: | ---: | ---: |
| Browser runtime | {installed[0]:.2f} | {installed[1]:.2f} | {installed[2]:.2f} |
| With libraries linked to the executables | {linked[0]:.2f} | {linked[1]:.2f} | {linked[2]:.2f} |
| With service libraries too | {full[0]:.2f} | {full[1]:.2f} | {full[2]:.2f} |
""")
    files[road] = text
    return files


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--check", action="store_true", help="check the report against stored samples without writing")
    mode.add_argument("--render", action="store_true", help="redraw from recorded data without running browsers")
    mode.add_argument("--refresh-references", "--bust-cache", action="store_true",
                      help="also measure CHROMIUM and a local Kitesurf Podman image")
    parser.add_argument("--kitesurf-image", default="ghcr.io/cloudflare/kitesurf:latest")
    parser.add_argument("--use-build", action="store_true", help="reuse the current compact build in out/")
    args = parser.parse_args()
    os.chdir(ROOT)
    samples = json.loads(SAMPLES.read_text())
    sizes = json.loads(SIZES.read_text())
    files = {}
    if args.check or args.render:
        validate(samples, sizes)
    else:
        measure(samples, sizes, args)
        text = json.dumps(samples, indent=2, ensure_ascii=False)
        # Keep each trial on one line so changes are readable in Git.
        files[SAMPLES] = re.sub(r"\{[^{}\[\]]*\}", lambda m: json.dumps(json.loads(m[0])), text) + "\n"
        files[SIZES] = json.dumps(sizes, indent=2, ensure_ascii=False) + "\n"
    files.update(render(samples, sizes))
    changed = [path for path, content in files.items() if not path.exists() or path.read_text() != content]
    if args.check:
        require(not changed, "Out of date. Run with --render to update " + ", ".join(map(str, changed)))
    for path in changed:
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(files[path])
        print("Updated", path)
    print("Report matches the recorded measurements for Goose Surf", samples["revision"])


if __name__ == "__main__":
    main()
