# Integration note

The optional protected inline formatting and undo change (`a3f5bbf`) and its two dedicated fixtures were not integrated; the worker's hosted branch results below include that experiment. The consolidated PR retains the standalone form, receiver and parsing changes and must recheck the combined build.

# DOM and editing acceptance

The [earlier full selection](issue-wpt-6b154a0.tsv) supplies the file counts
below, in order of native Goose, Node-hosted Goose and Chromium 159.
The last column records narrower checks at [739410b](https://github.com/mewhhaha/goose-surf/actions/runs/50610882069)
or names a different source. An unrun HTTPS case is not a failure. A shared
failure means the same named assertions failed, which need not imply the
same cause. Keep unsupported prerequisites and missing coverage visible.

| Issue | Historical passes / files | Evidence and remaining acceptance work |
| --- | --- | --- |
| #22 | 2, 2, 1 / 10 | [The target range comparison](input-event-checks.tsv) found no Goose-only misses in eight deletion fixtures. Recheck shadow typing, focus across frames, line breaks, cancellation, composition, history and selection separately from keyboard-driven range checks. |
| #63 | 29, 29, 24 / 38 | Both preserved-line caret references and the text control selectionchange test passed on all three. The backspace fixture missed both assertions on all three. Separate the two null-mode shadow fixtures from a valid open or closed root and inspect live selection versus static snapshots. Direction requires manual input. |
| #64 | 32, 32, 8 / 53 | Table cell list insertion passed 110/112 on all three. The event file passed 172/180 on Goose and 173/180 on Chromium. Three Goose-only differences concern rejected command arguments. Keep [command validation and history checks](issue-review.md#legacy-command-argument-compatibility-64-65). Check retained attributes, inserted text and caret endpoints after each edit. |
| #65 | 9, 9, 0 / 49 | The last two mixed slices passed 977/1000 and 1078/1092 on Goose, 959 and 1044 on Chromium. [Earlier assertion counts](editing-checks.tsv) include the other slices. Distinguish equivalent styling from changed text, state, selection or undo. |
| #66 | 13, 13, 11 / 18 | The review base misses XMLSerializer, innerhtml-05 and html5lib_url. Compare parsed identity, namespaces and serialization. Run the html5lib comparison and the separate streaming template sample before claiming parsing coverage. Preserve sanitized fragment rules. |
| #67 | 25, 25, 19 / 37 | Six targeted adoption, query, namespace and reaction fixtures pass on both Goose hosts. [IDL misses by interface](dom-window-idl.tsv) remain separate. Verify live collections, text, language and direction after mutations. The title fixture needs manual review. |
| #68 | 8, 9, 7 / 11 | Both Goose hosts time out in incumbent-global-1. Chromium passed at 6b154a0 and was not rerun for this case at 739410b. In relatedTarget, Goose passes 4/6 and Chromium 3/6 with two shared misses. Check registration, callback and dispatch globals independently of legacy document.domain access. Retain the activation, timestamp, pseudo-target, nested dispatch and exception tests. |
| #69 | 20, 21, 16 / 22 | Slotchange passes 17/17, elementFromPoint 41/41 and the disconnected and cross-root slot cases pass on all three. The wheel assertion is a shared miss. Recheck declarative roots, reference targets, focus, editing and selection after removal. Geometry and scroll restoration are separate checks. |
| #70 | 12, 12, 9 / 19 | Required values 78/78, input and change 11/11, radio 12/12 and the two selection variants 183/183 and 79/79 pass on all three. Button type has one shared miss. Preserve validation timing and test disabled state, labels, reset, values and encoded submission separately. [Manual direction, tentative combobox and layout cases](form-controls.tsv) are separate. |
| #78 | 15, 24, 23 / 30 | Structured clone passes 152 page and 137 worker assertions on all three. Both worker channel tests, cross-document ports and broadcast ordering pass. Check ownership, graph identity, shutdown and origin scoping separately from the multi-global, asynchronous wait and without-ports failures. |

## Hosted comparisons

The [baseline probe](https://github.com/mewhhaha/goose-surf/actions/runs/50613688024/job/156175556502)
uses the same runtime sources as `739410b`. Three new probes exposed
mismatches on both Goose hosts. Chromium 159.0.8154.6 passed
the same controls. The [first fixes](https://github.com/mewhhaha/goose-surf/actions/runs/50615712671/job/156181920186)
passed all eight focused checks on both Goose hosts, but failed the frame
memory guard. That run skipped runner setup, so it supplies no WPT comparison.

* **#68** A bound `postMessage` reported the child as its source when the
  parent registered the listener and child script dispatched the event.
  The listener boundary now supplies the registration global when no page
  callback is running. Ordinary parent and child callbacks retain their own
  globals. The checks cover both places that can create the bound function
  and a child message sent immediately after dispatch.
* **#67** Nine borrowed getters or methods failed to reject incompatible
  receivers. Six also converted an argument before rejection. Valid live
  collections still reflect adoption during index conversion, and static
  lists keep the adopted node. A borrowed `HTMLCollection.namedItem`
  returns the first element of a group of like-named controls.
* **#70** Replacing a span with text containing carriage returns and
  line feeds left those characters in both the input and `FormData`.
  Sanitization now applies to the whole value, including newly exposed
  URL edge spaces. Conversion can change the selection or input type, so
  the edit reads both after conversion. The tests cover five types, three
  selection modes, reset, required state and hidden user feedback.

### Pinned results before the empty-context and undo follow-up

[Run 50616255247](https://github.com/mewhhaha/goose-surf/actions/runs/50616255247/job/156183658569)
at `995209fb1210b55c50699fe0a5db6e81a5e11562` passed all ten focused probes
on native Goose, Node-hosted Goose and Chromium. The much broader WPT run
records differences even when the workflow passes. It used WPT
`ed5a113c628a2fe255aad1861b2b6e6c230b1817`, Kitesurf
`7c050cb21480ae52cc9a811806bcdf9bc76f69be` and the pinned Chrome for
Testing 159.0.8154.6 shell. Each host verified the manifest and coverage
on its first attempt, with zero retries.

The [file ledger](dom-acceptance.tsv) records the three results for each
URL. The first three columns of counts below are files passed / attempted.
The next column counts files where Node and Chromium both completed the
same nonzero number of assertions. The last three columns count *failed
assertions* in those files, paired by name and status with duplicates
preserved. A dash in the ledger indicates no comparison or no assertion
score. Nine HTTPS cases were unrun on the native host.

| Issue | Native | Node | Chromium | Comparable files | Shared | Node only | Chromium only |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| #22 | 2/10 | 2/10 | 1/10 | 10 | 160 | 0 | 444 |
| #63 | 34/40 | 34/40 | 28/40 | 38 | 13 | 0 | 15 |
| #64 | 31/53 | 31/53 | 8/53 | 50 | 452 | 8 | 860 |
| #65 | 9/49 | 9/49 | 0/49 | 49 | 326 | 15 | 3,518 |
| #66 | 13/18 | 13/18 | 11/18 | 18 | 5 | 5 | 19 |
| #67 | 37/40 | 37/44 | 29/44 | 40 | 215 | 1,123 | 263 |
| #68 | 8/11 | 9/12 | 8/12 | 10 | 2 | 0 | 19 |
| #69 | 19/22 | 21/22 | 16/22 | 17 | 1 | 0 | 6 |
| #70 | 14/18 | 14/18 | 11/18 | 18 | 36 | 0 | 134 |
| #78 | 20/27 | 27/31 | 26/31 | 27 | 0 | 3 | 1 |
| Separate template sample | 26/76 | 26/76 | 71/76 | 76 | 36 | 493 | 0 |

The runner maps frame helpers to parent tests and expands URL variants.
It substitutes worker globals where required, skips manual input and
reports these choices. The 297 issue URLs and 76 template URLs overlap
at `reflect-html-for.html`. In the combined 372 URLs, native Goose passed
212/363 with eight timeouts and one error, Node passed 222/372 with two
timeouts, and Chromium passed 208/372 with six timeouts. The [earlier
release selection](issue-wpt-6b154a0.tsv) has different coverage.

* **#22, #63 and #69** The keyboard probe sets explicit DOM offsets on the
  left of an italic word boundary, then tests collapsed and backward
  selections. All hosts sent one `beforeinput` with the deletion range,
  one `input` with no target range, and collapsed the caret at the start
  of the deletion. Both Goose hosts passed 13/13 typing and 9/9 text
  input assertions. The separate `editableAndUndo` control covers focus
  leaving an iframe, line breaks, repeated typing, undo, redo, existing
  shadow text and a handled edit. Both hosts passed `composition`.
  Clicking the italic glyph in the original selection test still gives
  two shared misses. Both valid open and closed shadow
  variants fail four assertions each on all three hosts. The separate
  probe verifies the old static range, a hidden root and the live caret
  after removal. Both line-start caret references pass on all hosts.
  The same holds for slotchange 17/17, elementFromPoint 41/41, caret
  positioning 14/14, offsetParent 22/22 and scroll restoration 1/1.
  Both native reference-target variants timed out, and only Chromium
  timed out on the access-key test. Manual direction remains unchecked.
* **#64 and #65** Both Goose hosts passed 27,979/28,451 assertions in
  #64, unchanged from the baseline probe. In #65 both passed 42,619/42,960,
  down one. Of 102 editing URLs, 100 retained their previous results.
  Only two slices of bold changed. The [first slice](https://github.com/web-platform-tests/wpt/blob/ed5a113c628a2fe255aad1861b2b6e6c230b1817/editing/data/bold.js#L123-L127)
  expects the command to fail when a selection ends inside a protected
  span. Its score went from 999 to 996 out of 1,000, adding three shared
  failures for the return value, markup and state. The [last slice](https://github.com/web-platform-tests/wpt/blob/ed5a113c628a2fe255aad1861b2b6e6c230b1817/editing/data/bold.js#L1086-L1091)
  expects the editable prefix to be formatted. Its score rose from 58 to
  60 out of 64, recovering two Goose-only failures for the return value
  and markup. Chromium formats the editable prefix in both cases. The
  new behavior preserves the protected node and excludes its text from
  the edit. The number of Goose-only misses fell from 17 to 15.
* **#66** The complete and chunked template control checks adoption and
  replacement. The separate sample still has 493 Goose-only misses,
  including 396 in `template-for-multiple-cases.html`. Four other misses
  in the release sample involve sanitized table fragments with
  `replaceWithChildrenElements`. Preserve the sanitizer rules. The
  remaining Goose-only case concerns the empty HTML root context,
  fixed in the [follow-up](#follow-up-on-editing-and-parsing).
* **#67** The original DOM window IDL run missed 162 assertions. The
  `?include=Node` and `?exclude=Node` variants together missed 134 on each host,
  including 31 shared with Chromium (30 XSLTProcessor, one
  ProcessingInstruction). The [interface ledger](dom-window-idl.tsv)
  matches both hosts at the baseline probe. Four counts decreased,
  Document from 39 to 16, DOMImplementation from three to one,
  NodeList from two to zero and HTMLCollection from one to zero. All
  other counts were unchanged. No new failures appeared. The variants
  run two more harness assertions in total. The larger #67 row also
  includes HTML and worker interfaces.
* **#68** Both Goose hosts passed single activation 132/132, click
  33/33, listener objects 5/5, throwing across globals 2/2, reporting
  an exception 1/1, global event properties 6/6, global handlers 375/375
  and pseudo-targets 2/2. The HTTPS timestamp test passed on Node.
  The two `relatedTarget` misses are shared with Chromium. Both incumbent
  tests timed out on Goose and passed on Chromium. See the two-site
  trace below before attributing a timeout to event dispatch.
* **#70** The form checks retain selection tests on both URL variants
  and check reset, required state, value and submission after range
  replacement. Both Goose hosts passed 256/256 disabled propagation,
  20/20 label, 8/8 form action, 78/78 required, 12/12 radio, 1/1 email,
  2/2 form data and 11/11 event assertions. The 36 shared misses cover
  listbox defaults (33), resets, button type and the tentative combobox.
  The manual direction fixture remains unrun.
* **#78** The required-success fixture declares dedicated and shared
  workers only. Both variants passed on both Goose hosts. Structured
  clone and MessageChannel each passed 152 page and 137 worker tests.
  Ordering, posting after close and opaque origin tests also passed.
  The local wait timeout settled, but cross-worker notification reports
  a clone error. Chromium timed out on the worker variant. The two
  multi-global cases encountered a cross-origin access exception.

### Isolating the synchronous frame memory regression

[The follow-up job](https://github.com/mewhhaha/goose-surf/actions/runs/50618124034/job/156189421513)
used `76d742cb732496ce8fa1bcece282f3065c9a31bd`. Its
[diagnostic step](https://github.com/mewhhaha/goose-surf/blob/76d742cb732496ce8fa1bcece282f3065c9a31bd/.github/workflows/browser-regressions.yml#L1036-L1099)
rebuilt the review base and the separate form and formatting changes
from source. It replayed the original probe with the original engine.
For the five subsequent intermediate revisions it held the follow-up
engine fixed, recreated the web and editing scripts from each revision
and recorded startup slots in a private copy of the assets. Each measurement
ran `python3 test-engine-gc.py` without arguments. The
[existing assertion](../test-engine-gc.py#L175-L187) requires a peak
below 98,304 KiB after creating 72 documents synchronously.

| Runtime revision | Build | Peak RSS in KiB |
| --- | --- | ---: |
| `739410b` original | Full build | 36,064 |
| `984d475` baseline probe | Original engine | 35,940 |
| `0206022` listener | Follow-up engine | 49,756 |
| `8cdcb6a` text control | Follow-up engine | 49,652 |
| `e8081c6` direct parent references | Follow-up engine | 677,220 |
| `f462905` before memory fix | Follow-up engine | 677,116 |
| `b5b1d72` shared tree state | Follow-up engine | 49,624 |
| `808a8fe` only form and formatting | Full build | 35,848 |
| `76d742c` follow-up | Full build | 36,240 |

The two direct-reference revisions alone failed the guard. The earlier
full build at `f462905` reached 675,064 KiB. The frame initializer can
reuse a snapshot when its references to the parent are among the
[known links](../src/ks_realm.goose#L15-L38). New direct links to two
parent WeakMaps prevented reuse. Accessing those maps through the
existing `treeState` link restored it. The link list, collection rules,
process isolation and threshold are unchanged.

### Follow-up on editing and parsing

All 12 focused probes passed on both Goose hosts and Chromium. In the
standalone build of `808a8fe`, the seven form and editing controls also
passed on all three. Both standalone Goose hosts passed the six existing
history, mixed editing, undo, composition, radio and textarea checks.
The new history control verifies the protected node identity, a title
change made after formatting, and the effective selection on undo and
redo. The standalone build tested the form and formatting changes together.

The same job reran the 120 URLs in #64, #65 and #66 with manifest
verification, complete coverage and zero retries on all three hosts.
Comparing named failures and scores against the 372-file ledger above
shows **one changed URL** on each Goose host. All Chromium scores and
failed names stayed the same. In the [html5lib fragment fixture](https://github.com/web-platform-tests/wpt/blob/ed5a113c628a2fe255aad1861b2b6e6c230b1817/html/syntax/parsing/html5lib_url.html?file=tests_innerHTML_1)
both Goose hosts went from 80/81 to 81/81. Empty text in an HTML
`html` element now creates the implied head and body. Empty non-root
HTML and XML contexts still clear their children. #66 now passes
14/18 files and 1,179/1,188 assertions on both Goose hosts. Four
Goose-only failures remain in sanitized table fragments. The wider
html5lib comparison improved from 1,920 matches and 11 misses to
1,921 matches and 10 misses, with 42 skipped in both runs.

The full 372-file snapshot predates the empty-context and undo changes.
The separate template sample has no new measurement in this follow-up.

### Reading the remaining differences

* **#64** In the [ordered-list data](https://github.com/web-platform-tests/wpt/blob/ed5a113c628a2fe255aad1861b2b6e6c230b1817/editing/data/insertorderedlist.js#L343-L352),
  the selection from the outer item into its nested item is expected to
  have ordered state before editing. [Another case](https://github.com/web-platform-tests/wpt/blob/ed5a113c628a2fe255aad1861b2b6e6c230b1817/editing/data/insertorderedlist.js#L478-L482)
  expects false after converting an unordered list to this same markup.
  The same conflict occurs for unordered lists. Compare both the edited
  and reparsed tree. Keep the state stable for identical selections.
* **#68 and #78** The two incumbent-global WPT cases ask two different
  origins to relax `document.domain` and then read the child document.
  In the separate two-site trace both Goose pages report the same assigned
  domain and exchange a ping, but the parent gets a null `contentDocument`
  before it can register a listener. With the same origin the registration
  and callback both run. The two BroadcastChannel multi-global tests also
  require cross-origin document sharing. Keep separate engines for separate
  origins. The native WPT host additionally lacks the subdomain routing of
  the Node test server.
* **#78** Worker blocking, a local asynchronous notification and its
  settlement have a separate control in `workerAtomics`. Cross-worker
  notification needs shared storage. The wire serializer rejects a
  SharedArrayBuffer. Copying the bytes would break shared storage semantics.
  A timeout that settles locally does not establish cross-worker delivery.

## Structured clone and messaging checks for #78

The [shared workflow](../.github/workflows/browser-regressions.yml) keeps
all 30 archived Goose URLs. For the three-host comparison,
[the selector](../tools/dom-wpt.py) runs the two `without-ports` parent
pages in place of their helper documents and the declared shared worker in
place of the undeclared window variant of `requires-success`. The dedicated
worker was already selected. Adding the dedicated worker variant of
`atomics-wait-async` gives 31 comparisons, including four HTTPS cases that
the native fixture server cannot run.

| Acceptance check | Reusable evidence |
| --- | --- |
| Data and ownership | [`messageOwnership`](../test/messaging-contracts.mjs) transfers a buffer locally, through a port and to a dedicated worker and back. It checks sender detachment, view offsets, a shared map key and error cause, cycles, skipped accessor properties and message event defaults. `structuredCloneErrorGraph` checks aliases and the non-enumerable cause. |
| Order, close and navigation | `channelDelivery` checks ordered broadcasts, independent buffer contents for each recipient, a closed receiver and a sender closing after posting. `messageNavigation` checks target origin, source, FIFO delivery, a message queued during pagehide, listener retirement and a separate loopback origin with its own positive control. `postedMessages`, `transferredPortRealms` and `detachedMessages` cover task checkpoints, port moves and frame removal. |
| Worker waits | `workerAtomics` checks that a window cannot block, a worker can block and both local notification and timeout settle. A notification after timeout must find zero waiters. Dedicated and shared workers also run the pinned blocking WPT. |

The [comparison ledger](dom-acceptance.tsv) records the passing assertions
for each host. Cross-worker notification needs a shared backing store.
Goose rejects that transfer with `DataCloneError`. The timeout check
settles independently. The cross-origin document sharing and native
subdomain prerequisites described above still apply. The pinned Chromium
shell keeps an unpaired surrogate in a synthetic event origin where Goose
uses the replacement character. The existing Goose `messageEventPorts` check
continues to require replacement. Neither origin nor isolation policy changes.

With the pinned setup below, run the focused checks and generate the WPT list.

```bash
checks=(messageOwnership channelDelivery messageNavigation structuredCloneErrorGraph
        transferredPortRealms postedMessages detachedMessages workerAtomics)
KS_HOST= node test/playwright-features.mjs "${checks[@]}"
KS_HOST=out/ks-serve node test/playwright-features.mjs "${checks[@]}"
KS_HOST= node test/playwright-features.mjs --chromium "${checks[@]}"
python3 tools/dom-wpt.py --issue 78 --tests out/message-tests.json
```

## Text updates before capture (#184)

The [HTML marker algorithm](https://github.com/whatwg/html/blob/0162cee0c42a82267354d38fbc6a2503ee295b77/source#L70514-L70630)
matches a named point or a range. Goose supports a subset for the final
state of an active HTML document. A template directly inside the body with only a
nonempty `for` attribute can replace text between `<?start name="item"?>`
and `<?end?>` (or the end of the parent), or insert text before
`<?marker name="item"?>`. Targets are HTML `div`, `span` and `p` elements.
Use a single literal name on each start or point instruction. Text can
supply another marker for a later update.

The parser checks the contents at the explicit closing template tag.
This gives up incremental visibility while the template is still open.
It does not implement the standard's open-tag removal timing or mutation
record sequence. Nested ranges, general element and stylesheet updates,
script streaming APIs and shadow scopes remain outside this subset. Ordinary
templates and fragment parsing keep their existing behavior.

The [baseline](https://github.com/mewhhaha/goose-surf/actions/runs/50775498284)
failed the new image check on both Goose hosts. After complete and split
writes each still showed a red 100px card with loading text. Chromium
showed a green 160px card with the final text. The
[control](../test/dom-acceptance.mjs) uses preloaded CSS and sets the
ready class only when the expected text is present. It compares the DOM,
computed background and width, a solid pixel and all RGB pixels against
each browser's static page. A second use of a consumed marker must leave
an ordinary inert template. This tests the first capture after the
application check. It measures no navigation or capture speedup.

The [focused comparison](https://github.com/mewhhaha/goose-surf/actions/runs/50776314215)
on `bc98aaa` used the parser and test from `8f560e0`. All three browsers
matched their static images exactly in both delivery modes. On each
Goose host the 55 partial-update files went from 6 to 12 passes and
48 to 74 of 543 assertions. The broader 76 template files went from
26 to 32 passes and 744 to 770 of 1,243 assertions. No named failures
were added. Chromium 159 remained at 51/55 and 71/76.

The recovered `template-for-` cases are `prepend-text`, `gradual-append`,
`replace-children-with-text`, `case-sensitive`, `case-sensitive-dom-inserted`
and `empty`. The `multiple-cases` file gains 20 assertions and still fails.
The original `style` case inserts a stylesheet and remains unsupported.

### Labels styled by the existing page

For a point or text range in an HTML `div`, the update can also contain
one bare HTML `span` with one text child, optionally preceded by plain
text. A second supported shape consists of exactly two such spans with
no other nodes before, between or after them. Each label may itself
contain whitespace, as in the pinned
[`append-element` case](https://github.com/web-platform-tests/wpt/blob/ed5a113c628a2fe255aad1861b2b6e6c230b1817/html/semantics/scripting-1/the-template-element/template-for/template-for-append-element.html).

The [HTML insertion rule](https://github.com/whatwg/html/blob/0162cee0c42a82267354d38fbc6a2503ee295b77/source#L147707-L147727)
places content before the end marker or at the end of the target. Surf
validates the whole update at the closing tag before editing the range.
It creates fresh spans with the already parsed text in document order.
It never moves nodes from the template or parses that text again.
Attributes on either span, nested markup, an empty span or a third span
leave the whole update inert.

The `templateChunkAdoption` control samples after `document.close()`.
An existing `#card > span` rule supplies the green background. The test
checks text and child types, ownership, template removal, computed color,
the 160 × 40 box and a solid pixel. It compares every RGB pixel to a
static label in the same renderer for complete and split writes. This
checks the first finished image without measuring capture latency.

The [baseline](https://github.com/mewhhaha/goose-surf/actions/runs/50800347747)
kept the red placeholder on both Surf hosts. In the
[focused comparison](https://github.com/mewhhaha/goose-surf/actions/runs/50800496352)
both hosts and Chromium 159 matched their static images. Both hosts
recovered `template-for-append-text-and-element.html` and
`template-for-prepend-element.html`. The two-span case still failed in
that comparison.

The pair control compares two 160 × 24 labels with distinct text and
backgrounds against a static page. It splits an entity, the second
opening tag and the closing template tag across writes. Invalid updates
must preserve the loading text, both range markers and the template
contents. The [pair comparison](https://github.com/mewhhaha/goose-surf/actions/runs/50812574574)
recovered `template-for-append-element.html` on both Surf hosts. The
complete and split deliveries matched each renderer's static image
exactly, including on Chromium 159. The unchanged
[HTTP navigation control](navigation.md#http-card-after-a-template-update-184)
still checks the single label.

## Reproduction

Use the [pinned runners](../ROADMAP.md#animation-checks), build with
`bash build.sh --browser`, and set `WPT_SRC`, `KITESURF_SRC` and `CHROMIUM`
to the checked-out fixtures, runner and pinned shell. The two-site probe
uses the loopback WPT DNS helper on the Node host.

```bash
export KITESURF_TEST_DEPS="$PWD/examples" PLAYWRIGHT_SRC="$PWD/examples"
controls=(listenerIncumbent collectionReceivers emptyHtmlContext templateChunkAdoption
  shadowSelectionSnapshot replacementValidation editingBoundarySelection textRangeArguments
  nestedListState formattingEdge formattingHistory singleLineReplacement)
KS_HOST= node test/playwright-features.mjs "${controls[@]}"
KS_HOST=out/ks-serve node test/playwright-features.mjs "${controls[@]}"
KS_HOST= node test/playwright-features.mjs --chromium "${controls[@]}"
for host in '' out/ks-serve; do
  KS_HOST="$host" node test/playwright-features.mjs workerAtomics transferredPortRealms \
    collectionCallbacks frameConstructors frameNodeAdoption frameCallbacks forms \
    contenteditable editableAndUndo composition sharedRanges postedMessages \
    detachedMessages frameListenerLifetime documentDomains receiverConversionOrder shadow
done
timeout 25s node test/dom-frame-listener.mjs
timeout 25s node test/dom-frame-listener.mjs --chromium
python3 test-engine-gc.py
node test/html-parser.mjs
```

The parser comparison exits with status 1 if cases differ.

Run the release selection with the actual parent tests and declared URL
variants. The separate template sample uses all 76 testharness HTML files
in the pinned template directory. Its reflection case also belongs to #66,
so the union runs that file once. Use the same options for selection and
reporting. For the narrower run, set
`scope=(--issue 64 --issue 65 --issue 66)`.

```bash
export TESTS="$PWD/out/dom/tests.json" ONCE=1 TIMEOUT=31000 VERIFY_MANIFEST=1
scope=(--templates "$WPT_SRC")
python3 tools/dom-wpt.py "${scope[@]}" --tests "$TESTS"
run_dom_selection() {
  local name="$1" rc=0
  shift
  RESULTS="$PWD/out/dom/$name.json" SUMMARY="$PWD/out/dom/$name-summary.json" \
    node test/wpt-suite.mjs --list "$@" || rc=$?
  test "$rc" -le 1
}
KS_HOST= WPT_LOOPBACK_SITES=0 WORKERS=5 run_dom_selection node
KS_HOST=out/ks-serve WPT_LOOPBACK_SITES=1 WORKERS=5 run_dom_selection native
KS_HOST= WPT_LOOPBACK_SITES=0 WORKERS=3 run_dom_selection chromium --chromium
python3 tools/dom-wpt.py "${scope[@]}" --results out/dom --ledger out/dom/scores.tsv
```

The WPT runner can exit with status 1 after recording assertion misses.
The comparison checks coverage, manifest verification and first attempts
on each host. It pairs failed names and statuses only for completed files
with equal, nonzero assertion counts. It cannot prove that the lists of
passing assertions were identical. Compare timeouts, errors, reftests and
different assertion totals separately.
