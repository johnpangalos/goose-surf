# Try to break a change

Someone else made this change, and it passes every check it was given. Your job is to find out
what those checks don't see. You change none of its code. You hand in tests that fail because of
the change, or say that it held.

1. **Read the diff first, then the code around it as it was before.** For every line that was
   removed or got a new condition, write down what it did for its users. Each of those things
   still has to work, unless the criteria say that it ends.
2. **Read the closest sibling**: the part of the repo that already does something like this.
   Where the change does it another way, find the input for which that matters.
3. **List the states and the ways out.** For each state the change adds or keeps longer (open,
   held, waiting, pending, moving), list every way in, and every way it should end: finished,
   cancelled, focus lost, pointer gone, the thing closed or removed, another one started. Then
   try them, in both orders. A test of the change's own usually covers one path.
4. **Give it what a user of the code may give it**: another element, an own id, a handler that
   stops the event, no value, two of them on one page.
5. **Read the change's own tests.** Does each do what its name says? One that never reaches the
   state it names hides a hole: go there.
6. If there is a list of checks beside this file, run every item whose trigger matches the diff.

What counts is a failure that you have seen happen, through the surface a user has: something
that worked before the change and doesn't now, or a criterion that doesn't hold. What doesn't:
style, a missing feature nobody asked for, and anything you only believe from reading. If you
believe it, write the test. If the test passes, it isn't so.

One failure is one test file with one test, as small as it can be, in the repo's own style. It
starts with two comment lines: `// Breaks: ` what goes wrong, for whom, after which steps; and
`// Rule: ` the criterion it breaks, or `worked before`. Look for all of them; don't stop at the
first.
