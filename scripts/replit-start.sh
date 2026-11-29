#!/usr/bin/env bash
# ShuffleTally — Replit launcher
#
# Runs on every Replit "Run" and after every Replit restart (set it as the
# run command in .replit). It:
#   1. pulls the latest code from GitHub (fast-forward only, never overwrites local edits)
#   2. installs dependencies when package-lock.json changed
#   3. runs database migrations
#   4. starts the app and keeps it running (restarts it if it crashes)
#   5. checks GitHub every AUTO_PULL_INTERVAL seconds and restarts on new commits
#   6. restarts on demand:  touch .restart   (from the Replit shell)
#
# Usage:   bash scripts/replit-start.sh [dev|start]     (default: dev)
#
# Optional env vars (Replit Secrets):
#   DEPLOY_BRANCH       branch to follow                     (default: main)
#   AUTO_PULL_INTERVAL  seconds between GitHub checks, 0=off (default: 60)
#   GITHUB_TOKEN        only needed if the repo is private (fine-grained, read-only)

set -uo pipefail

MODE="${1:-dev}"
BRANCH="${DEPLOY_BRANCH:-main}"
INTERVAL="${AUTO_PULL_INTERVAL:-60}"
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
STATE_DIR="$ROOT/.replit-state"
RESTART_FLAG="$ROOT/.restart"
APP_PID=""

cd "$ROOT" || exit 1
mkdir -p "$STATE_DIR"

# Only one launcher at a time (Run button, Shell and scripts/app.sh can't double-start the app).
exec 9>"$STATE_DIR/launcher.lock"
if ! flock -n 9; then
  echo "[shuffletally] already running — use: bash scripts/app.sh status | restart | logs"
  exit 0
fi

log() { printf '[shuffletally %s] %s\n' "$(date '+%H:%M:%S')" "$*"; }

git_auth() {
  if [[ -n "${GITHUB_TOKEN:-}" ]]; then
    local basic
    basic="$(printf 'x-access-token:%s' "$GITHUB_TOKEN" | base64 | tr -d '\n')"
    git -c "http.https://github.com/.extraheader=Authorization: Basic $basic" "$@"
  else
    git "$@"
  fi
}

# Returns 0 if new commits were pulled, 1 otherwise.
pull_latest() {
  [[ -d .git ]] || { log "not a git repo, skipping pull"; return 1; }
  if ! git_auth fetch --quiet origin "$BRANCH" 2>/dev/null; then
    log "git fetch failed (offline or no access) — keeping current code"
    return 1
  fi
  local local_sha remote_sha
  local_sha="$(git rev-parse HEAD 2>/dev/null || echo none)"
  remote_sha="$(git rev-parse FETCH_HEAD 2>/dev/null)" || { log "could not read fetched commit"; return 1; }
  [[ "$local_sha" == "$remote_sha" ]] && return 1

  # Replit rewrites .replit by itself (ports, workflows). Don't let that block updates:
  # set it aside, update, then put Replit's version back.
  local changed others replit_stashed=0
  changed="$(git status --porcelain --untracked-files=no | awk '{print $2}')"
  others="$(grep -vx '.replit' <<<"$changed" || true)"
  if [[ -n "$others" ]]; then
    log "local edits present — NOT pulling. Commit/push or discard them first:"
    log "$(tr '\n' ' ' <<<"$others")"
    return 1
  fi
  if grep -qx '.replit' <<<"$changed"; then
    git stash push --quiet -- .replit && replit_stashed=1
  fi

  local updated=1
  if git merge --ff-only --quiet FETCH_HEAD 2>/dev/null; then
    log "updated ${local_sha:0:7} -> ${remote_sha:0:7}"
    updated=0
  else
    # Diverged. Replit's "Published your App" commits only touch .replit (or nothing):
    # replay them on top of the new code and send them back to GitHub. Anything else: leave it.
    local local_files
    local_files="$(git diff --name-only FETCH_HEAD...HEAD)"
    if [[ -z "$local_files" || "$local_files" == ".replit" ]]; then
      if git -c user.name="Replit" -c user.email="replit@localhost" rebase --quiet FETCH_HEAD >/dev/null 2>&1; then
        log "updated to ${remote_sha:0:7} (kept Replit's own commits on top)"
        updated=0
        git_auth push --quiet origin "HEAD:$BRANCH" >/dev/null 2>&1 \
          && log "sent Replit's commits back to GitHub" \
          || log "could not push Replit's commits (fine — will retry next time)"
      else
        git rebase --abort >/dev/null 2>&1
        log "could not combine with Replit's .replit commit — keeping current code. Run: git pull --rebase origin $BRANCH"
      fi
    else
      log "local commits change other files ($(tr '\n' ' ' <<<"$local_files")) — NOT updating."
      log "Push them first or ask Claude. (git log origin/$BRANCH..HEAD)"
    fi
  fi

  if (( replit_stashed )); then
    if ! git stash pop --quiet 2>/dev/null; then
      git checkout -- .replit && git stash drop --quiet
      log ".replit changed on GitHub and in Replit — kept the GitHub version"
    fi
  fi
  return $updated
}

install_deps() {
  [[ -f package.json ]] || return 0
  local lock_hash=""
  [[ -f package-lock.json ]] && lock_hash="$(sha1sum package-lock.json | cut -d' ' -f1)"
  if [[ ! -d node_modules || "$lock_hash" != "$(cat "$STATE_DIR/lock.sha" 2>/dev/null)" ]]; then
    log "installing dependencies"
    if [[ -f package-lock.json ]]; then npm ci --no-audit --no-fund || npm install --no-audit --no-fund
    else npm install --no-audit --no-fund; fi
    echo "$lock_hash" > "$STATE_DIR/lock.sha"
  fi
}

run_migrations() {
  if [[ -f package.json ]] && grep -q '"db:migrate"' package.json; then
    log "running migrations"
    npm run --silent db:migrate || log "migrations failed — check DATABASE_URL"
  fi
}

start_app() {
  if [[ ! -f package.json ]]; then
    log "no package.json yet — nothing to start (waiting for scaffold)"
    return
  fi
  if [[ "$MODE" == "start" ]] && grep -q '"build"' package.json; then
    log "building"
    npm run --silent build || log "build failed"
  fi
  log "starting: npm run $MODE"
  setsid npm run "$MODE" &
  APP_PID=$!
}

stop_app() {
  if [[ -n "$APP_PID" ]] && kill -0 "$APP_PID" 2>/dev/null; then
    log "stopping app"
    kill -TERM -- "-$APP_PID" 2>/dev/null || kill -TERM "$APP_PID" 2>/dev/null
    for _ in {1..10}; do kill -0 "$APP_PID" 2>/dev/null || break; sleep 1; done
    kill -KILL -- "-$APP_PID" 2>/dev/null || true
  fi
  APP_PID=""
}

restart_app() { stop_app; install_deps; run_migrations; start_app; }

trap 'stop_app; exit 0' INT TERM

# --- boot ---------------------------------------------------------------
log "branch=$BRANCH mode=$MODE auto-pull=${INTERVAL}s"
pull_latest || true
install_deps
run_migrations
start_app

# --- watch loop -----------------------------------------------------------
last_check=$(date +%s)
backoff=2
while true; do
  sleep 2

  if [[ -f "$RESTART_FLAG" ]]; then
    rm -f "$RESTART_FLAG"
    log "manual restart requested"
    pull_latest || true
    restart_app
    continue
  fi

  if [[ -n "$APP_PID" ]] && ! kill -0 "$APP_PID" 2>/dev/null; then
    log "app exited — restarting in ${backoff}s"
    sleep "$backoff"
    backoff=$(( backoff < 60 ? backoff * 2 : 60 ))
    restart_app
    continue
  fi
  [[ -n "$APP_PID" ]] && backoff=2

  now=$(date +%s)
  if (( INTERVAL > 0 && now - last_check >= INTERVAL )); then
    last_check=$now
    if pull_latest; then restart_app; fi
    # scaffold arrived after boot
    [[ -z "$APP_PID" && -f package.json ]] && restart_app
  fi
done
