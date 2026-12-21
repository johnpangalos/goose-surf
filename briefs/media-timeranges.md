# Your task: Add TimeRanges, buffered/played/seekable and defaultPlaybackRate to media elements (media-timeranges)

You are a brute-force-wall worker in run `acid2`, in a cloud session. You work alone. Nobody
will answer questions while you work: decide, and say what you decided in your report. If the
`brute-force-wall:worker` skill is available, follow it. The lead reads only what you push.

## First

This session may have started on another branch. Before anything else, put your work on the
run's integration branch:

    git fetch origin bfw/acid2/main
    git checkout -b bfw/acid2/media-timeranges origin/bfw/acid2/main

## The run

Goal: Make Goose Surf implement the web platform features that are Baseline (web-features 3.51.0) and that it lacks, each checked behaviourally by test/baseline.mjs (every check also passes in Chromium), and keep Acid1-3 (test/acid.mjs) at least as good, without regressing anything else. This run continues run acid1 from its result (bfw/acid1/main):

The run is done when:
- The task's own check holds: `node test/baseline.mjs --pass <name>` (or `node test/acid.mjs --pass acid3:<n>` / `--zero acid2:<region>`).
- test/acid.mjs shows no regression from test/fixtures/acid/baseline.json, and test/baseline.mjs none from test/fixtures/baseline/expected.json.
- Rendered pixels, layout boxes and script results of the pages in tests/acceptance/same-output.mjs are identical to the baseline build.
- Every benchmark workload's own result checks, test/retained.mjs, test-engine-gc.py, test/target-start.mjs and the Playwright checks in tests/acceptance/features.txt pass.
- scripts/check.sh passes.

Out of scope for the whole run:
- Changing test/acid.mjs, test/baseline.mjs, anything under test/fixtures, tests/acceptance, or any other existing test, fixture or reference.
- Special-casing test pages or check values (URLs, ids, class names, text) anywhere in the engine.
- Large features: Web Audio, WebRTC, WebTransport, WebAuthn, media capture and recording, EME, Push, speech synthesis, OPFS, a new layout mode, a new parser.

## Your task

Add TimeRanges, buffered/played/seekable and defaultPlaybackRate to media elements

An acid1 worker already implemented this; its run was restarted before review. Its work is commit 84f8d07fd6620cdcc1b107b4f6d8ffd7858f6a7c (its parent is the commit under the empty bfw-report commit; fetch it with `git fetch origin 84f8d07fd6620cdcc1b107b4f6d8ffd7858f6a7c`, read it with `git show`). Start from it: cherry-pick its feature commit (not the empty report commit), check it against the spec and the brief below, fix what is wrong or missing, then run the done check. It found that the media pipeline is in src/web/3-m-video.js (element members in 3-html.js), so this task now includes those files: record played ranges into the movie state as playback starts, stops, seeks and ends, and add playbackRate where the pipeline needs it so load() resets it to defaultPlaybackRate. Move the code to where it belongs if 8-motion.js was the wrong place. The task as first written: Add the TimeRanges interface (HTML spec: length, start(i), end(i), which throw IndexSizeError for an index out of range; exposed globally, not constructible) and HTMLMediaElement's buffered, played and seekable attributes, each returning a TimeRanges from the media pipeline's state (empty before any media loads; played grows with what has played; seekable is [0, duration] once the duration is known for a resource the engine can seek). Add defaultPlaybackRate (default 1; setting it fires 'ratechange' as a queued media element task, and load() resets playbackRate to it). Media playback lives in src/web/8-motion.js (playbackRate is there): put these with it. This task is part of the run's second goal, set by the user: implement web platform features that are Baseline (web-features 3.51.0) and that Goose Surf lacks. Your check is the named check(s) in test/baseline.mjs (each passes in Chromium): read it first; it is the minimum, not the spec. Implement the feature as its specification says, through the engine's real code paths, the way neighbouring features in the same file are done (interface objects exposed like the others, attributes as prototype accessors, correct property enumerability). A stub that only satisfies the check, or anything keyed to the check's values, fails review. Do not edit test/baseline.mjs or test/fixtures. Edit only the files this task lists. If a new global must also be exposed inside iframes (the interface list in src/web/7-frames.js), leave that out and say so in your report; the lead adds it after the merge.

Change only these files: `src/web/8-motion.js`, `src/web/3-m-video.js`, `src/web/3-html.js`. If the task needs others, report `blocked` (`needs:`) rather
than editing them.

The task is done when this command passes, run from the repo's root:

    sh scripts/check.sh && sh tests/acceptance/check.sh && KITESURF_TEST_DEPS=$PWD/examples KS_HOST=out/ks-serve node test/baseline.mjs --pass media-timeranges

## Working in this repo

From the repo's BRUTE_FORCE_WALL.md:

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

## Rules

- Commit as you go, on `bfw/acid2/media-timeranges` only. Push only that branch, never with `--force`. Never
  merge, rebase, open a pull request or touch another branch; the lead merges your work.
- Don't edit `tests/acceptance/`, `REVIEW.md`, `scripts/check.sh` or `.claude/`. They judge
  your work.
- Keep scratch files out of the repo (use `$TMPDIR`): anything untracked is pushed for you.
- Commit everything, then run the done check and, if the repo has one, `scripts/check.sh`, on
  that commit. That commit is your `verified_sha` (`git rev-parse HEAD`). `scripts/check.sh`
  may fail on other tasks' acceptance tests, which pass once those tasks merge: leave those,
  and say so in your report.
- Stop every process you started before you report.
- If the task is too big to finish and check in one go, stop early and report `blocked` with
  a summary that starts `too big:`, says why, and says how you would split it. Don't push on
  or split it yourself: the lead decides whether to do it itself or give it to a stronger
  worker. Say what, if anything, is committed on your branch.
- If it needs a change to a file outside your list (a shared config, another task's file),
  report `blocked` with a summary that starts `needs:`, naming the file and the change.
- If a check can't run here for a reason outside the code (the sandbox refuses to start
  something), don't report working code as `failed`: report `done`, with that check in
  `checks` as "not run here: <why>". The lead's merge runs the done check again outside.

## Report

Your report is an empty commit on top of your work, then a push. Nothing may come after it:

    git commit --allow-empty -m "bfw-report" -m '```bfw-report
    {"status": "done", "summary": "one or two sentences: what changed and why",
     "verified_sha": "<full sha of the commit the checks passed on: the one under this commit>",
     "checks": ["<command>: passed"], "left_running": []}
    ```'
    git push origin bfw/acid2/media-timeranges

`status` is `done`, `failed` (you tried and it doesn't work; say why) or `blocked` (`too big:`, or `needs:` for
something outside your files; say what). For anything but `done`, still make
the report commit and push it, even with no work under it. End your last message with the same
block.
