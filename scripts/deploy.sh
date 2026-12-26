#!/bin/bash
# 운영용 사본을 정한 커밋으로 바꾸고 다시 켠다. 켜지지 않으면 앞의 커밋으로 되돌린다.
# 쓰는 법: scripts/deploy.sh [커밋]   (안 적으면 지금 커밋)
set -uo pipefail
SRC=$(cd "$(dirname "$0")/.." && pwd)
LIVE="${MESAFE_LIVE:-$SRC-live}"
LABEL=dev.ainus.mesafe
REV=$(git -C "$SRC" rev-parse --verify "${1:-HEAD}^{commit}") || exit 1
OLD=$(git -C "$LIVE" rev-parse HEAD) || exit 1

up() {
  local before; before=$(git -C "$LIVE" rev-parse HEAD)
  git -C "$LIVE" checkout -q --detach "$1" || return 1
  if ! git -C "$LIVE" diff --quiet "$before" "$1" -- package-lock.json server/package-lock.json; then
    (cd "$LIVE" && npm ci --silent) && (cd "$LIVE/server" && npm ci --silent) || return 1
  fi
  # 새 화면을 다 만든 뒤에 바꿔 끼운다
  (cd "$LIVE" && npx vite build --outDir dist.next --emptyOutDir >/dev/null) || return 1
  rm -rf "$LIVE/dist.old"; mv "$LIVE/dist" "$LIVE/dist.old" && mv "$LIVE/dist.next" "$LIVE/dist" || return 1
  launchctl kickstart -k "gui/$(id -u)/$LABEL" || return 1
  for _ in $(seq 1 15); do sleep 2; curl -fs -m 3 http://127.0.0.1:3001/health >/dev/null && return 0; done
  return 1
}

if up "$REV"; then echo "켜짐: ${REV:0:7}"; else echo "실패해서 ${OLD:0:7} 로 되돌림" >&2; up "$OLD"; exit 1; fi
