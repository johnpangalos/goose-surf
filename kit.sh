#!/usr/bin/env bash
# bash /tmp/kit/kit.sh cost          what this session has cost so far, in dollars
# bash /tmp/kit/kit.sh build [dir]   build a checkout (default: this one), about 90 s
# bash /tmp/kit/kit.sh beat          report the cost to the user every two minutes; run it in the background
# bash /tmp/kit/kit.sh hand-in       send the commits on top of the original as a patch
# build refuses once the session has cost $LIMIT: then hand in what there is, and stop.
set -uo pipefail
LIMIT=8
cost() { # Opus 5.6 per million tokens: in 4, 5-minute write 5, 1-hour write 8, read 0.2, out 20
  find "${CLAUDE_CONFIG_DIR:-$HOME/.claude}/projects" -name '*.jsonl' -exec cat {} + 2>/dev/null | jq -nr '
    [inputs | select(.type == "assistant" and .message.usage != null) | .message] | group_by(.id) | map(last | .usage |
      (.cache_creation_input_tokens // 0) as $w | (.cache_creation.ephemeral_1h_input_tokens // 0) as $h |
      (.input_tokens * 4 + ($w - $h) * 5 + $h * 8 + (.cache_read_input_tokens // 0) * 0.2 + .output_tokens * 20) / 1e6)
    | (add // 0) * 100 | round / 100'
}
case ${1:-} in
  cost) now=$(cost); echo "\$$now of \$$LIMIT"; ! awk "BEGIN{exit !($now >= $LIMIT)}" || echo 'STOP: commit, hand in, write the report, and stop.' ;;
  build)
    now=$(cost); echo "cost so far: \$$now"
    if awk "BEGIN{exit !($now >= $LIMIT)}"; then echo "STOP: over the limit. Commit, hand in, write the report, and stop."; exit 3; fi
    cd "${2:-.}" && KS_SPLIT_BROWSER=1 bash build.sh --browser ;;
  beat)
    export GIT_AUTHOR_NAME=swarm GIT_AUTHOR_EMAIL=swarm@localhost GIT_COMMITTER_NAME=swarm GIT_COMMITTER_EMAIL=swarm@localhost
    empty=$(git mktree </dev/null)
    while :; do
      git push -q origin "+$(git commit-tree "$empty" -m "cost $(cost)"):refs/heads/swarm/goose-crypto/usage" 2>/dev/null
      sleep 120
    done ;;
  hand-in)
    git diff --quiet HEAD || { echo "FAIL: commit first"; exit 1; }
    export GIT_AUTHOR_NAME=swarm GIT_AUTHOR_EMAIL=swarm@localhost GIT_COMMITTER_NAME=swarm GIT_COMMITTER_EMAIL=swarm@localhost
    git format-patch -q --binary --stdout f34531a612e0b6060e4ebc26674cb29b54255fad..HEAD >/tmp/kit/work.patch || exit 1
    [ -s /tmp/kit/work.patch ] || { echo "FAIL: no commits"; exit 1; }
    tree=$(printf '100644 blob %s\twork.patch\n' "$(git hash-object -w /tmp/kit/work.patch)" | git mktree)
    git push -q origin "+$(git commit-tree "$tree" -m "work at $(git rev-parse HEAD), cost $(cost)"):refs/heads/swarm/goose-crypto/patch" && echo "handed in $(git rev-list --count f34531a612e0b6060e4ebc26674cb29b54255fad..HEAD) commits" ;;
  *) sed -n 2,6p "$0" ;;
esac
