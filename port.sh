#!/usr/bin/env bash
# bash /tmp/port/port.sh cost          what this session has cost so far, in dollars
# bash /tmp/port/port.sh build [dir]   build a checkout (default: this one), about 90 s
# bash /tmp/port/port.sh beat          report the cost to the user every two minutes; run it in the background
# bash /tmp/port/port.sh hand-in       send the commits on top of the original as a patch
# build refuses once the session has cost $LIMIT: then hand in what there is, and stop.
set -uo pipefail
LIMIT=21
cost() { # Opus 5.6 per million tokens: in 4, 5-minute write 5, 1-hour write 8, read 0.2, out 20
  find "${CLAUDE_CONFIG_DIR:-$HOME/.claude}/projects" -name '*.jsonl' -exec cat {} + 2>/dev/null | jq -nr '
    [inputs | select(.type == "assistant" and .message.usage != null) | .message] | group_by(.id) | map(last | .usage |
      (.cache_creation_input_tokens // 0) as $w | (.cache_creation.ephemeral_1h_input_tokens // 0) as $h |
      (.input_tokens * 4 + ($w - $h) * 5 + $h * 8 + (.cache_read_input_tokens // 0) * 0.2 + .output_tokens * 20) / 1e6)
    | (add // 0) * 100 | round / 100'
}
case ${1:-} in
  cost) cost ;;
  build)
    now=$(cost); echo "cost so far: \$$now"
    if awk "BEGIN{exit !($now >= $LIMIT)}"; then echo "STOP: over the limit. Commit, hand in, write the report, and stop."; exit 3; fi
    cd "${2:-.}" && KS_SPLIT_BROWSER=1 bash build.sh --browser ;;
  beat)
    export GIT_AUTHOR_NAME=swarm GIT_AUTHOR_EMAIL=swarm@localhost GIT_COMMITTER_NAME=swarm GIT_COMMITTER_EMAIL=swarm@localhost
    empty=$(git mktree </dev/null)
    while :; do
      git push -q origin "+$(git commit-tree "$empty" -m "cost $(cost)"):refs/heads/swarm/goose-port/usage" 2>/dev/null
      sleep 120
    done ;;
  hand-in)
    git diff --quiet HEAD || { echo "FAIL: commit first"; exit 1; }
    export GIT_AUTHOR_NAME=swarm GIT_AUTHOR_EMAIL=swarm@localhost GIT_COMMITTER_NAME=swarm GIT_COMMITTER_EMAIL=swarm@localhost
    git format-patch -q --binary --stdout 96bbd7debd12bccd5376c43481770118c39eaf35..HEAD >/tmp/port/port.patch || exit 1
    [ -s /tmp/port/port.patch ] || { echo "FAIL: no commits"; exit 1; }
    tree=$(printf '100644 blob %s\tport.patch\n' "$(git hash-object -w /tmp/port/port.patch)" | git mktree)
    git push -q origin "+$(git commit-tree "$tree" -m "port of $(git rev-parse HEAD), cost $(cost)"):refs/heads/swarm/goose-port/patch" && echo "handed in $(git rev-list --count 96bbd7debd12bccd5376c43481770118c39eaf35..HEAD) commits" ;;
  *) sed -n 2,6p "$0" ;;
esac
