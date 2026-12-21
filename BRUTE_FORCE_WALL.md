# brute-force-wall: goose-surf

<!-- Written by brute-force-wall:setup. Holds what is true of this repo for every run. Edit it like a
CLAUDE.md; a run that learns something new adds a line. -->

## Kind

A small headless browser for Linux x86-64, written in Goose (`src/*.goose`), compiled to C and
then by clang to a native page engine (`out/ks-engine`) and a native CDP host (`out/ks-serve`).
Playwright and Puppeteer drive it over the Chrome DevTools Protocol. Tests and benchmarks are
Node (`.mjs`) and Python scripts that start the built browser.

## Checks

- Every turn (`scripts/check.sh`, ~3 s): `goosew --check` type-checks the three browser programs
  (`ks_engine`, `ks_host`, `scene_host`), then the deterministic JavaScript regressions CI runs
  before it builds. It does not build the browser.
- Full, a task's done check and the run's gate: `sh tests/acceptance/check.sh`, which each run's
  lead writes on its integration branch (on an idle
  machine ~1.5 min to build with `KS_SPLIT_BROWSER=1`, ~2 min of checks; 3 builds at once on
  4 CPUs take ~4 min). It builds, then checks identical pixels, layout and script results against
  the baseline (`tests/acceptance/same-output.mjs`), retained paint against full redraws, the
  collector, every benchmark workload's own result checks, and 497 native-host Playwright checks.
  CI (`.github/workflows/browser-regressions.yml`) adds WPT and pinned-Chromium comparisons that
  need checkouts this repo doesn't hold.
- Run it: the `verify` skill (`.claude/skills/verify/SKILL.md`).

## Working here

What a worker needs to know to work in this repo, one line each: the language, package manager
and frameworks; how to run one test; the settings and config that trip agents up; what a check
needs to run inside Claude Code's sandbox; and what earlier runs learned. The driver puts this
section into every worker's brief, so keep it short and true of every task.

- A cloud session has none of the system packages the build needs (`build.sh` stops with "ks-serve needs Python 3, pkg-config, libsoup-3.0, …"). Install them once per machine from the repo's parent folder: `sh goose-surf/scripts/cloud-setup.sh` (apt packages, then `npm ci --prefix examples`).
- Chromium is installed in cloud sessions at `/opt/pw-browsers/chromium`. When it isn't clear what a page should do, run it there (`chromium.launch({ executablePath: '/opt/pw-browsers/chromium' })` with the `playwright-core` from `examples/`) and compare with `out/ks-serve`.
- Linux x86-64 only. Goose is its own language: read `toolchain/goose-to-wasm-v2026.6-1-linux-x64/bin/goosew guide rules` (and `guide types`, `guide refs`, `guide --cheatsheet`) before writing Goose. Copy the patterns of the file you are editing.
- Build: `KS_SPLIT_BROWSER=1 bash build.sh --browser`. Always pass `--browser`; without it build.sh also downloads wtime and builds the wasm targets. `KS_SPLIT_BROWSER=1` splits the C into 12 units compiled 4 at a time (~80 s idle); without it one clang process takes ~5 min.
- Fast feedback while editing: `toolchain/goose-to-wasm-v2026.6-1-linux-x64/bin/goosew src/ks_engine.goose --check` (2 s) catches Goose type errors without building; `ks_host.goose` is the CDP host, `scene_host.goose` the scene player.
- The toolchain is fetched into `toolchain/` by build.sh; in a run's worktree `toolchain/goose.tar.gz` is copied in, so nothing is downloaded. `npm ci --prefix examples` installs playwright-core, which every browser test imports through `KITESURF_TEST_DEPS=$PWD/examples`.
- Run tests against the native host: `export KITESURF_TEST_DEPS=$PWD/examples KS_HOST=out/ks-serve`. Without `KS_HOST` they use the slower Node host in `host/`.
- One Playwright check: `node test/playwright-features.mjs <checkName>` (names are the keys printed as `ok <name>`). One benchmark workload with its own result checks: `RUNS=1 node tools/bench-browser.mjs goose <workload>`.
- `out/ks-engine out/assets` reads JSON lines on stdin (`{"t":"commit",...}`, `{"t":"cdp",...}`) and is the fastest way to render a page; see `tests/acceptance/same-output.mjs` and `test/retained.mjs`.
- Generated C names functions `g_fn<id>` (unsplit) or `g_fn_<hash>` (split); there is no source map. For a profile, build unsplit with `-g` and map ids with `goosew <file> --target wasm-direct --wasm-stats stats.json` (its `function_names[].id` equals the `<id>`); `perf` is in `linux-tools-generic`.
- Timing: benchmarks are noisy here (±12 % between two runs of the same build at 12 trials). Never judge a speedup from one run; the lead measures paired A/B runs, not workers.
- Measure a change at the engine, not through Playwright: pipe one `.jsonl` page into `out/ks-engine out/assets` 40-60 times, alternating the two builds, and compare median child CPU; this resolves ±2 % where Playwright runs resolve ±12 %. Fail the timing if the output holds `exceptionThrown`: a page whose script throws times nothing.
- Rendered CSS filters are cached between frames: a filter timing must change the filter value every frame, or it measures one filter pass.
- What run perf1 measured (engine CPU): `-march=x86-64-v3` helped (JSON page −14 %, rows −5 %); per-pixel filter LUTs in `ks_draw.goose` helped (−15 % on a filter page); `-O3` slowed static page loads, so the engine stays at `-O2`; bulk-copying runs in JSON string escaping (+4 to +10 %) and block-reading stdin (±1 %) did not help and were reverted.
- Where engine time goes (perf, run perf1): JS VM `run_loop` ~13 % (mostly Playwright's injected script), atom interning ~7 %, layer compositing (`project_solid`, `project_rgba`) 18-25 % of screenshot workloads, PNG deflate/CRC/adler ~10 %, GC ~25 % of `dom`. Code already tuned there (SWAR adler, slicing-by-8 CRC) rarely gives more.
- Acid tests: `KITESURF_TEST_DEPS=$PWD/examples node test/acid.mjs` (after a build) prints the Acid1/Acid2 pixel differences and the Acid3 score with each failing subtest's message; `ACID_SHOTS=<dir>` saves the screenshots; `--pass acid3:N` / `--zero acid2:rowK` check one target. The pages are in `test/fixtures/acid` (Acid3's subtests are the functions in `acid3/test.html`, numbered by `// test N` comments): read them, never edit them. To try a page fragment fast, pipe it into `out/ks-engine out/assets` (see the engine line above).
- Baseline features: `KITESURF_TEST_DEPS=$PWD/examples node test/baseline.mjs` (after a build) runs one behavioural check per feature and prints why each failing one fails; `--pass <name>` checks one. The checks are the spec of the task: read yours in test/baseline.mjs and never edit that file or test/fixtures/baseline. Implement the feature the way the HTML, DOM, CSSOM or ECMAScript spec says, in the engine's real code paths (src/web/*.js for Web APIs, src/es_*.goose for ECMAScript built-ins); a stub that only satisfies the check fails review.
- In a cloud session, set up before anything else, from the repo root: `sh scripts/cloud-setup.sh && npm ci --prefix examples --no-audit --no-fund` (apt packages for the build, then playwright-core); the first `bash build.sh --browser` downloads the Goose toolchain from github.com.
- Test files outside `tests/acceptance/` (`test/`, `test-*.mjs`, `test-*.py`) may be added to, never changed or deleted.
- Some `test/playwright-features.mjs` checks fail in any checkout without a WPT tree, Chromium or newer ICU (`shadowReflectionPages`, `canvasMetrics`, `durationFields`, `intlLocale`, `decorationLines`, `displayReferences`, `fontLoadingIdl`, `rubyMetrics`, `pinnedSelectionDecoration`, `emphasisMarks`, `pinnedEmphasisRuby`, `pinnedLatoFirstLine`); `tests/acceptance/features.txt` lists the ones that pass.

## Routing

- Needs this machine (secrets in `.env`, a simulator, a local database, a browser): nothing needs
  secrets; every check needs the native build, which needs Linux x86-64 and the system packages
  in `README.md` (Build from source).
- Fine in the cloud (repo only, setup script `scripts/cloud-setup.sh`): everything, on a Linux
  x86-64 cloud environment with that setup script.

## Rebuildable

Cleanup removes a finished worktree only if every git-ignored file in it is rebuildable or was
copied in by the run, and keeps it otherwise. `node_modules`, `dist`, `build`, `target`,
`.venv`, `.next`, `coverage` and other common caches are already counted. Add this repo's own
as list items that start with the name in backticks (- `generated/`: why); a name matches an
ignored folder or file of that name at any depth. Names elsewhere in this section don't count.

- `toolchain/`: the Goose compiler and wtime, downloaded and unpacked by `build.sh`.
- `upstream/`: the pinned upstream checkouts test tools fetch.
- `utf8_chunks`: build output of the non-browser `build.sh` target.
- `utf8_chunks.wasm`: build output of the non-browser `build.sh` target.

## Copy into worktrees

A worktree holds only what git tracks. The driver copies these git-ignored files from this
checkout into every task's worktree when it starts (list items that start with the path in
backticks, relative to the repo root: - `.env`: the API keys). Cleanup deletes the copies with
the worktree. Anything listed that is tracked, missing, a folder or outside the repo is skipped,
and the driver says so.

- `toolchain/goose.tar.gz`: the pinned Goose compiler archive `build.sh` checks by SHA-256, so a worktree's build doesn't download it again.

## Protected

Claude's Edit and Write tools are denied on these (`.claude/settings.json`); people edit them:
`tests/acceptance/`, `REVIEW.md`, `scripts/check.sh`, `.claude/hooks/`, `.claude/settings.json`.

## Standing criteria

- The browser's output does not change: the same pixels, layout boxes, script results and CDP
  replies (`tests/acceptance/same-output.mjs`), unless the task says otherwise.
- No existing test, fixture, reference or benchmark file changes; `tools/bench-browser.mjs` and
  `tools/reference-png.mjs` measure the result and are never edited.
- `build.sh` flags change only in a task that says so.
- Work only in the files the task lists.
