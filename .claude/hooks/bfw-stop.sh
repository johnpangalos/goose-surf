#!/bin/sh
# brute-force-wall's Stop hook, installed by brute-force-wall:setup as .claude/hooks/bfw-stop.sh.
# When Claude tries to end its turn it runs scripts/check.sh, or in a run's worker the task's
# done check:
#   passes        → exit 0, Claude may stop.
#   fails         → exit 2 with the check's last 40 lines on stderr; Claude reads them and keeps
#                   working.
#   fails 3 times → the 4th exits 0 with a note, so a check Claude can't fix doesn't loop
#                   forever. Failing code can get through this way: CI re-runs the checks.
# A worker (BFW_TASK set, or on a task branch bfw/<run>/<task>) gets its done check, which the
# driver passes in as BFW_DONE_CHECK: check.sh would run every task's acceptance tests, and the
# other tasks' pass only once those tasks merge. The lead's merge runs the done check again and
# its gate runs check.sh. A worker with nothing passed in (a cloud one) isn't held here.
# The try count is per session and task (workers can arrive with the lead's session id) and lives
# in $TMPDIR, outside the repo, so the hook never adds an untracked file (a cloud session's own
# Stop hook would push it). No check.sh → exit 0.
dir=${CLAUDE_PROJECT_DIR:-$(pwd)}
check="$dir/scripts/check.sh"
worker=
if [ -n "$BFW_TASK" ]; then
  worker=1
else
  case $(git -C "$dir" symbolic-ref --short -q HEAD 2>/dev/null) in
    bfw/*/main) ;;
    bfw/*/*) worker=1 ;;
  esac
fi
if [ -n "$worker" ]; then
  if [ -z "$(printf '%s' "$BFW_DONE_CHECK" | tr -d '[:space:]')" ]; then
    echo "bfw: a worker, and no done check was passed in, so nothing was checked here; the lead's merge runs the done check" >&2
    echo ok
    exit 0
  fi
  name="the done check"
else
  name="scripts/check.sh"
fi
session=$(cat | sed -n 's/.*"session_id"[[:space:]]*:[[:space:]]*"\([^"]*\)".*/\1/p' | head -n 1 | tr -c 'A-Za-z0-9_-' '_' | cut -c 1-100)
[ -n "$session" ] || session=unknown
task=$(printf '%s' "$BFW_TASK" | tr -c 'A-Za-z0-9_-' '_' | cut -c 1-64)
counter="${TMPDIR:-/tmp}/bfw-stop-$session${task:+-$task}"
if [ -z "$worker" ] && [ ! -f "$check" ]; then
  echo "bfw: no scripts/check.sh in $dir, so nothing was checked" >&2
  echo ok
  exit 0
fi
log="$counter.log"
[ -d "${TMPDIR:-/tmp}" ] || log=/dev/null
if [ -n "$worker" ]; then cmd=$BFW_DONE_CHECK
elif [ -x "$check" ]; then cmd='exec "$BFW_CHECK"'
else cmd='exec sh "$BFW_CHECK"'
fi
export BFW_CHECK="$check"
# The check runs in its own process group, stopped when it ends (or when Claude stops this hook):
# servers it started, such as a browser test's web server, don't outlive it. setsid where there is
# one (Linux): there dash's set -m, with no terminal, turns job control off and makes no group.
# (the trap's output first goes nowhere: the pipes may be closed, and a job notice would kill it
# by SIGPIPE)
trap 'exec >/dev/null 2>&1; kill -TERM -$pid; sleep 1; kill -KILL -$pid; exit 0' TERM INT
if command -v setsid >/dev/null 2>&1; then
  (cd "$dir" && exec setsid sh -c "$cmd") > "$log" 2>&1 &
else
  set -m
  (cd "$dir" && exec sh -c "$cmd") > "$log" 2>&1 &
fi
pid=$!
wait $pid
result=$?
if kill -0 -$pid 2>/dev/null; then kill -TERM -$pid 2>/dev/null; sleep 1; kill -KILL -$pid 2>/dev/null; fi
set +m
if [ "$result" -eq 0 ]; then
  rm -f "$counter" "$log"
  echo ok
  exit 0
fi
tries=$(( $(cat "$counter" 2>/dev/null || echo 0) + 1 ))
if [ "$tries" -gt 3 ]; then
  rm -f "$counter" "$log"
  echo "bfw: $name still fails after 3 tries; giving up so the turn can end. CI re-runs the checks before merge." >&2
  echo ok
  exit 0
fi
if ! echo "$tries" 2>/dev/null > "$counter"; then
  # Without a count the hook could send Claude back forever. Let it stop instead.
  echo "bfw: $name failed, but the hook can't keep count in ${TMPDIR:-/tmp}, so it lets the turn end. CI re-runs the checks." >&2
  echo ok
  exit 0
fi
echo "bfw: $name failed (try $tries of 3). Fix what it reports, then finish:" >&2
tail -n 40 "$log" >&2
echo failed
exit 2
