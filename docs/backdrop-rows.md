# Backdrop row reuse experiment (#91)

**Keep the existing renderer.** Reusing horizontal blur rows reduced direct
effects paint time in 19 of 20 pairs. The native median regressed in one
of four effects rounds, and on the second runner both mask p90s increased.
The controls do not establish a cause for that change. The mixed capture
results and extra memory make the optimization hard to justify.

[First run](https://github.com/mewhhaha/goose-surf/actions/runs/50675583813/attempts/1) and [independent repeat](https://github.com/mewhhaha/goose-surf/actions/runs/50675583813/attempts/2)
each built the same [base](https://github.com/mewhhaha/goose-surf/commit/46a4482526174afeaf45aa19ba489dcb5365e8e0)
and [prototype](https://github.com/mewhhaha/goose-surf/commit/84c17b22777d7e28643ac5198b73c92d02746f21)
on one runner. All tables show base → prototype. Compare within a run.

## Direct engine stages

[The original trace](https://github.com/mewhhaha/goose-surf/actions/runs/50673784114) found 3.30 ms of
effects paint. Removing blur from both active panels saved about 1 ms,
including the change in damaged area. The prototype retained full opaque
source RGB rows and horizontal f32 results for the first blur. It required
an exact byte match, unchanged geometry and resolved sigma, and always
recomputed the vertical pass. A first version invalidated the rows on
every motion seek. [The hit test](https://github.com/mewhhaha/goose-surf/actions/runs/50674893236)
caught that before timing comparisons were accepted.

The direct replay used the original 1280 × 800 paused scenes. Each entry
is the median of ten trial medians in ms, with two warmup frames and
twelve measured frames per trial. Delivery includes command dispatch,
base64 and JSON handling. Socket drain is the observed interval between
the first and last response chunks and is included in delivery.

| Run | Scene | Seek | Paint | Encode | Delivery | Socket drain |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| 1 | effects | 0.507 → 0.536 | 4.075 → 3.950 | 0.500 → 0.500 | 1.717 → 1.707 | 0.889 → 0.892 |
| 1 | backdrop | 0.492 → 0.515 | 1.200 → 1.200 | 0.300 → 0.300 | 1.286 → 1.329 | 0.608 → 0.637 |
| 1 | masks | 0.530 → 0.486 | 1.300 → 1.300 | 0.300 → 0.300 | 1.124 → 1.059 | 0.428 → 0.406 |
| 1 | children | 0.343 → 0.332 | 1.300 → 1.300 | 0.300 → 0.300 | 1.050 → 1.056 | 0.398 → 0.391 |
| 2 | effects | 0.440 → 0.429 | 3.000 → 2.900 | 0.400 → 0.400 | 1.270 → 1.251 | 0.661 → 0.644 |
| 2 | backdrop | 0.443 → 0.407 | 0.900 → 0.875 | 0.300 → 0.300 | 0.990 → 0.955 | 0.469 → 0.470 |
| 2 | masks | 0.415 → 0.400 | 0.900 → 0.900 | 0.275 → 0.300 | 0.814 → 0.802 | 0.320 → 0.320 |
| 2 | children | 0.282 → 0.274 | 0.900 → 0.900 | 0.300 → 0.300 | 0.785 → 0.792 | 0.314 → 0.322 |

Across each run's 120 measured effects frames, 5,040 of 12,720 complete
rows matched with identical damage bounds to the base. Comparing trial
mean paint times gave 10/10 and 9/10 wins. Live row payload was 271,890
bytes for effects and zero for the other three scenes. Two 8192-pixel
panels reached the 311,296-byte limit. Renderer disposal returned the
live reading to zero and reconstruction repopulated the payload. These
counts exclude metadata and allocator overhead.

## Native seek through PNG

Each round rotated the two builds across 11 paired trials. The second
round ran the scenes in reverse order. Times are medians of the existing
benchmark's per-trial median and p90, in ms. Peak PSS is the highest
sampled process-tree reading, including a separate sampling pass.

| Run / round | Scene | Median | p90 | Peak PSS (KiB) |
| --- | --- | ---: | ---: | ---: |
| 1 / 1 | effects | 10.292 → 10.111 | 16.127 → 15.764 | 40,062 → 41,102 |
| 1 / 1 | backdrop | 6.946 → 6.879 | 12.180 → 12.183 | 38,833 → 38,570 |
| 1 / 1 | masks | 6.468 → 6.544 | 11.867 → 11.763 | 38,711 → 39,057 |
| 1 / 1 | children | 6.461 → 6.487 | 11.363 → 11.441 | 39,584 → 39,116 |
| 1 / 2 | effects | 10.191 → 9.837 | 16.043 → 15.654 | 40,420 → 40,627 |
| 1 / 2 | backdrop | 6.550 → 6.357 | 11.502 → 11.949 | 38,580 → 39,251 |
| 1 / 2 | masks | 6.498 → 6.629 | 11.364 → 11.733 | 38,836 → 39,199 |
| 1 / 2 | children | 6.494 → 6.439 | 7.183 → 11.607 | 39,191 → 38,998 |
| 2 / 1 | effects | 7.410 → 7.584 | 12.512 → 8.427 | 40,161 → 40,793 |
| 2 / 1 | backdrop | 5.021 → 4.733 | 9.197 → 6.069 | 39,071 → 39,085 |
| 2 / 1 | masks | 4.923 → 4.898 | 5.910 → 9.870 | 38,970 → 38,470 |
| 2 / 1 | children | 4.741 → 4.585 | 9.650 → 5.718 | 39,573 → 39,603 |
| 2 / 2 | effects | 7.574 → 7.388 | 13.060 → 9.194 | 40,754 → 40,511 |
| 2 / 2 | backdrop | 4.676 → 4.682 | 9.831 → 6.885 | 38,887 → 38,867 |
| 2 / 2 | masks | 4.767 → 4.824 | 5.800 → 10.338 | 38,957 → 38,869 |
| 2 / 2 | children | 4.749 → 4.664 | 9.902 → 6.290 | 39,404 → 39,243 |

Effects median capture improved in 27/44 paired trials and CPU per trial
improved in 32/44. The median paired PSS increase was 528 KiB for effects.
Mask capture improved in 20/44 pairs. Mask paint medians were unchanged
and no mask rows were cached, so attributing the p90 shifts to the row
cache would require more evidence.

## Pixel checks and reproduction

Both builds passed the 618 original checks on both runners. Each runner
also checked 560 paused-card frames, 33 overlap frames at three scales
and 39 narrow-strip frames against the predecessor and full redraws.
An attempted raw document replacement returned the prior image on
both builds despite clearing the counter. It is excluded from those counts.

[The navigation replay](https://github.com/mewhhaha/goose-surf/actions/runs/50677538955)
uses the host commit queue to replace the process. It verifies the new
document ID, a teal pixel, a clean row counter and the full image against
a forced redraw. The renderer is identical to the paired experiment.
The 33 overlap, 39 strip and one host replacement check are now in
[the regular retained comparison](../test/retained.mjs). They exercise
motion under a translucent multiply group, changing backgrounds, effect
removal and reversal, overlapping blur bounds, clipping, alpha, scale
changes in both directions, renderer disposal and document replacement.

Run `PROFILE_COMPOSITED_REPAINT=1 node test/retained.mjs` after building
the browser. The [paired workflow](https://github.com/mewhhaha/goose-surf/blob/84c17b22777d7e28643ac5198b73c92d02746f21/.github/workflows/blur-91.yml)
and [row counters and assertions](https://github.com/mewhhaha/goose-surf/blob/449a4bc4917b0cabf57770c48893a9a1dccdf878/test/paint-91.mjs)
are preserved on the experimental revision for reproduction.
