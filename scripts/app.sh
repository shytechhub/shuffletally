#!/usr/bin/env bash
# ShuffleTally — run the app in the background on Replit (keeps your Shell free).
#
#   bash scripts/app.sh start     start in background (auto-pull, migrations, restarts)
#   bash scripts/app.sh stop      stop everything (launcher, web, server)
#   bash scripts/app.sh restart   stop + start
#   bash scripts/app.sh status    is it running? which commit?
#   bash scripts/app.sh logs      follow the log (Ctrl+C stops watching, app keeps running)
#
# Logs go to .replit-state/app.log (kept to the last ~5000 lines on each start).

set -uo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
STATE="$ROOT/.replit-state"
LOG="$STATE/app.log"
PIDFILE="$STATE/launcher.pid"
MODE="${2:-dev}"
mkdir -p "$STATE"
cd "$ROOT" || exit 1

running_pid() {
  [[ -f "$PIDFILE" ]] || return 1
  local pid; pid="$(cat "$PIDFILE")"
  kill -0 "$pid" 2>/dev/null && echo "$pid"
}

stop_all() {
  local pid
  if pid="$(running_pid)"; then
    kill -TERM "$pid" 2>/dev/null
    for _ in {1..10}; do kill -0 "$pid" 2>/dev/null || break; sleep 1; done
  fi
  rm -f "$PIDFILE"
  # Also stop copies started some other way (Run button, Agent, an old shell).
  pkill -f "scripts/replit-start.sh" 2>/dev/null
  pkill -f "$ROOT/node_modules/.bin/vite" 2>/dev/null
  pkill -f "$ROOT/node_modules/.bin/concurrently" 2>/dev/null
  pkill -f "tsx watch src/index.ts" 2>/dev/null
  pkill -f "node .*apps/server/dist/index.cjs" 2>/dev/null
  sleep 1
}

case "${1:-status}" in
  start)
    if pid="$(running_pid)"; then echo "Already running (pid $pid). Use: bash scripts/app.sh restart"; exit 0; fi
    stop_all
    [[ -f "$LOG" ]] && tail -n 5000 "$LOG" > "$LOG.tmp" && mv "$LOG.tmp" "$LOG"
    echo "----- start $(date) -----" >> "$LOG"
    setsid nohup bash scripts/replit-start.sh "$MODE" >> "$LOG" 2>&1 < /dev/null &
    echo $! > "$PIDFILE"
    sleep 1
    echo "Started in background (pid $(cat "$PIDFILE")). Logs: bash scripts/app.sh logs"
    ;;
  stop)
    stop_all
    echo "Stopped."
    ;;
  restart)
    "$0" stop >/dev/null
    "$0" start "$MODE"
    ;;
  status)
    if pid="$(running_pid)"; then echo "Running (pid $pid)"; else echo "Not running"; fi
    echo "Code: $(git log --oneline -1 2>/dev/null)"
    echo "Last log lines:"; tail -n 5 "$LOG" 2>/dev/null | sed 's/^/  /'
    ;;
  logs)
    touch "$LOG"; tail -n 50 -f "$LOG"
    ;;
  *)
    echo "Usage: bash scripts/app.sh {start|stop|restart|status|logs}"; exit 1
    ;;
esac
