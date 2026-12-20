# Review rules

The reviewer reads this file from the base branch, never from the change under review, so a
change can't loosen the rules that judge it.

## What counts as a failure

- A change in what the browser renders or returns: different pixels, layout geometry, DOM or
  script results, CDP replies or PNG/PDF contents (decoded pixels; compressed bytes may differ
  only in a change that is about compression). Performance work must keep output identical.
- A speedup that holds only for the benchmark page: special-casing a benchmark's markup, sizes,
  workload names, row counts or timing, or caching keyed to them.
- A cache or reused result that can go stale: it must be invalidated on every change that can
  affect it (DOM mutation, style change, resize, scroll, font load, device scale), or the change
  must show why none can.
- Dropped work that has an observable effect: a skipped repaint, event, layout read, timer,
  promise job, resource load or error check.
- Memory that grows without bound, a buffer kept past its use, or a leak across navigations.
- A changed or deleted test, fixture, benchmark, reference image or expected value. Tests may
  only be added. `tools/bench-browser.mjs` and `tools/reference-png.mjs` must not change.
- Unsafe native code: an out-of-bounds read or write, unchecked arithmetic on a size, a removed
  bounds or overflow check, or a new `extern`/C function without a reason in the task.
- Files outside the task's `files` list, or a build-setting change (flags in `build.sh`) the task
  didn't ask for.

## Evidence

Each finding names the file and line and gives the input that shows it. A finding nobody can
reproduce is a question, not a failure.

## Patterns that recur here

- Goose is not C or Rust: integer types do not convert implicitly, slices carry their length,
  `as!` is a checked cast. A rewritten loop often changes an inclusive or exclusive bound; check
  the first and last iteration.
- Paint has two paths, a full redraw and a retained/incremental one (`ks_damage.goose`, layer
  caches). A change to one must keep both producing the same pixels (`test/retained.mjs`).
- Layout results are cached across restyles; a fast path that skips layout must still run when
  any input it reads changed.
- The engine runs in a sandbox (`src/native/sandbox.c`); new system calls or file access fail there.

## Already checked elsewhere

CI and `scripts/check.sh` run: the Goose type checks of the three browser programs and the
deterministic JavaScript regressions. Each task's done check builds the browser and runs the
acceptance suite in `tests/acceptance/` (identical rendered pixels against the baseline, every
benchmark workload's own result checks, the native-host Playwright feature checks, retained
paint against full redraws). Don't report what they already catch.

## Nits

At most 5, after every failure. A nit never blocks a merge.
