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
| #66 | 13, 13, 11 / 18 | The latest selection still misses XMLSerializer, innerhtml-05 and html5lib_url. Compare parsed identity, namespaces and serialization. Run the html5lib comparison and the separate streaming template sample before claiming parsing coverage. Preserve sanitized fragment rules. |
| #67 | 25, 25, 19 / 37 | Six targeted adoption, query, namespace and reaction fixtures pass on both Goose hosts. [IDL misses by interface](dom-window-idl.tsv) remain separate. Verify live collections, text, language and direction after mutations. The title fixture needs manual review. |
| #68 | 8, 9, 7 / 11 | Both Goose hosts time out in incumbent-global-1. Chromium passed at 6b154a0 and was not rerun for this case at 739410b. In relatedTarget, Goose passes 4/6 and Chromium 3/6 with two shared misses. Check registration, callback and dispatch globals independently of legacy document.domain access. Retain the activation, timestamp, pseudo-target, nested dispatch and exception tests. |
| #69 | 20, 21, 16 / 22 | Slotchange passes 17/17, elementFromPoint 41/41 and the disconnected and cross-root slot cases pass on all three. The wheel assertion is a shared miss. Recheck declarative roots, reference targets, focus, editing and selection after removal. Geometry and scroll restoration are separate checks. |
| #70 | 12, 12, 9 / 19 | Required values 78/78, input and change 11/11, radio 12/12 and the two selection variants 183/183 and 79/79 pass on all three. Button type has one shared miss. Preserve validation timing and test disabled state, labels, reset, values and encoded submission separately. [Manual direction, tentative combobox and layout cases](form-controls.tsv) are separate. |
| #78 | 15, 24, 23 / 30 | Structured clone passes 152 page and 137 worker assertions on all three. Both worker channel tests, cross-document ports and broadcast ordering pass. Check ownership, graph identity, shutdown and origin scoping separately from the multi-global, asynchronous wait and without-ports failures. |
