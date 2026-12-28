#!/bin/bash
# mesafe watchdog: 로컬 health 를 1분마다 점검하고 연속 실패 시 launchd 로 재기동한다.
# 토큰/비밀값은 없으며, 경로와 알림 주소는 모두 환경변수로 받는다.
# 쓰는 법:
#   DRY_RUN=0 bash scripts/mesafe_watchdog.sh
#   launchd 는 scripts/dev.ainus.mesafe.watchdog.plist.example 참고
set -uo pipefail

MESAFE_PORT="${MESAFE_PORT:-3001}"
MESAFE_HOST="${MESAFE_HOST:-127.0.0.1}"
HEALTH_PATH="${HEALTH_PATH:-/health}"
LOCAL_URL="http://${MESAFE_HOST}:${MESAFE_PORT}${HEALTH_PATH}"
EXTERNAL_URL="${EXTERNAL_URL:-https://mesafe.ainus.dev/health}"
EXTERNAL_KO_URL="${EXTERNAL_KO_URL:-https://mesafe.ainus.dev/ko}"

MESAFE_DOMAIN="${MESAFE_DOMAIN:-system}"
MESAFE_LABEL="${MESAFE_LABEL:-dev.ainus.mesafe}"
MESAFE_SERVICE="${MESAFE_DOMAIN}/${MESAFE_LABEL}"

LOCK_DIR="${LOCK_DIR:-/tmp/mesafe-watchdog.lockdir}"
STATE_DIR="${STATE_DIR:-/tmp/mesafe-watchdog-state}"
LOG_FILE="${LOG_FILE:-/Users/ainus/Library/Logs/mesafe-watchdog.log}"

CONSECUTIVE_FAIL_THRESHOLD="${CONSECUTIVE_FAIL_THRESHOLD:-3}"
MAX_RETRIES_PER_HOUR="${MAX_RETRIES_PER_HOUR:-6}"
BACKOFF_BASE="${BACKOFF_BASE:-10}"
DRY_RUN="${DRY_RUN:-1}"

ALERT_HOOK="${ALERT_HOOK:-}"
NTFY_SERVER="${NTFY_SERVER:-https://ntfy.sh}"
NTFY_TOPIC="${NTFY_TOPIC:-}"
NTFY_PRIORITY="${NTFY_PRIORITY:-4}"

mkdir -p "$STATE_DIR"
# 로그는 누적 append
exec 2>>"$LOG_FILE"

log() { printf '%s %s\n' "$(date '+%Y-%m-%d %H:%M:%S %z')" "$*" >>"$LOG_FILE"; }

# 다른 인스턴스가 있으면 종료 (mkdir 원자 락, macOS 는 flock 이 없음)
if ! mkdir "$LOCK_DIR" 2>/dev/null; then
  log "WARN another watchdog is running; exiting"
  exit 0
fi
trap 'rmdir "$LOCK_DIR" 2>/dev/null || true' EXIT

state_file() { printf '%s/%s\n' "$STATE_DIR" "$1"; }
read_state() { cat "$1" 2>/dev/null || true; }
write_state() { printf '%s\n' "$2" >"$1"; }

fail_count_file=$(state_file "fail_count")
hourly_start_file=$(state_file "hourly_start")
hourly_count_file=$(state_file "hourly_count")
last_alert_file=$(state_file "last_alert")

fail_count=$(read_state "$fail_count_file"); fail_count=${fail_count:-0}
hourly_start=$(read_state "$hourly_start_file"); hourly_start=${hourly_start:-0}
hourly_count=$(read_state "$hourly_count_file"); hourly_count=${hourly_count:-0}
last_alert=$(read_state "$last_alert_file"); last_alert=${last_alert:-none}

now=$(date +%s)
this_hour=$(( now / 3600 * 3600 ))
if [[ "$hourly_start" != "$this_hour" ]]; then
  hourly_start=$this_hour
  hourly_count=0
  write_state "$hourly_start_file" "$hourly_start"
  write_state "$hourly_count_file" "$hourly_count"
fi

send_alert() {
  local msg="$1" tag="$2"
  local sent=0
  if [[ -n "$ALERT_HOOK" ]]; then
    if curl -fs -m 15 -X POST "$ALERT_HOOK" -H 'Content-Type: text/plain' --data-binary "$msg" >/dev/null 2>&1; then
      sent=1
    else
      log "WARN alert hook failed: $ALERT_HOOK"
    fi
  fi
  if [[ -n "$NTFY_TOPIC" ]]; then
    local url="${NTFY_SERVER}/${NTFY_TOPIC}"
    if curl -fs -m 15 -X POST "$url" -H "Priority: $NTFY_PRIORITY" -H 'Content-Type: text/plain' --data-binary "$msg" >/dev/null 2>&1; then
      sent=1
    else
      log "WARN ntfy failed: $url"
    fi
  fi
  if [[ "$sent" -eq 1 ]]; then
    write_state "$last_alert_file" "$tag"
  fi
}

maybe_alert() {
  local new_state="$1"
  if [[ "$new_state" != "$last_alert" ]]; then
    case "$new_state" in
      down) send_alert "🔴 mesafe down (연속 실패 ${fail_count}회)" "down" ;;
      up)   send_alert "🟢 mesafe recovered" "up" ;;
    esac
  fi
}

restart_mesafe() {
  log "INFO restart requested for $MESAFE_SERVICE (hourly_count=$hourly_count, fail_count=$fail_count)"
  if [[ "$DRY_RUN" == "1" ]]; then
    log "DRY_RUN would run: launchctl stop $MESAFE_SERVICE && launchctl start $MESAFE_SERVICE"
    return 0
  fi
  local rc=0
  launchctl stop "$MESAFE_SERVICE" >/dev/null 2>&1 || rc=$?
  sleep 2
  launchctl start "$MESAFE_SERVICE" >/dev/null 2>&1 || rc=$?
  if [[ "$rc" -ne 0 ]]; then
    log "ERROR launchctl restart failed (rc=$rc)"
    return 1
  fi
  log "INFO $MESAFE_SERVICE restarted"
  return 0
}

local_status=$(curl -s -m 5 -o /dev/null -w '%{http_code}' "$LOCAL_URL" 2>&1) || local_status="ERR:${local_status:-curl_failed}"

if [[ "$local_status" != "200" ]]; then
  fail_count=$(( fail_count + 1 ))
  write_state "$fail_count_file" "$fail_count"
  log "WARN local health failed: $local_status (fail_count=$fail_count)"

  if [[ "$fail_count" -ge "$CONSECUTIVE_FAIL_THRESHOLD" ]]; then
    maybe_alert "down"
    if [[ "$hourly_count" -lt "$MAX_RETRIES_PER_HOUR" ]]; then
      if restart_mesafe; then
        hourly_count=$(( hourly_count + 1 ))
        write_state "$hourly_count_file" "$hourly_count"
        back=$(( BACKOFF_BASE * 2 ** (hourly_count - 1) ))
        [[ "$back" -gt 300 ]] && back=300
        log "INFO backoff ${back}s before next check"
        sleep "$back"
      fi
    else
      log "ERROR hourly retry limit reached ($MAX_RETRIES_PER_HOUR); skipping restart"
    fi
  fi
  exit 0
fi

# 로컬 OK: 상태 복구
if [[ "$fail_count" -gt 0 ]]; then
  fail_count=0
  write_state "$fail_count_file" "$fail_count"
  maybe_alert "up"
fi

# 외부 health 점검: 로컬 OK 인데 외부가 502/530 이면 터널/Cloudflare 구분
external_status=$(curl -s -m 15 -o /dev/null -w '%{http_code}' "$EXTERNAL_URL" 2>&1) || external_status="ERR:${external_status:-curl_failed}"
cloudflare_ray=$(curl -sI -m 15 "$EXTERNAL_URL" 2>&1 | awk 'tolower($1)=="cf-ray:"{print $2; exit}')
ko_status=$(curl -s -m 15 -o /dev/null -w '%{http_code}' "$EXTERNAL_KO_URL" 2>&1) || ko_status="ERR"

case "$external_status" in
  200)
    log "INFO local=200 external=200 /ko=$ko_status"
    ;;
  502)
    log "WARN external 502 (local OK) — mesafe 서버/프록시 문제, /ko=$ko_status"
    ;;
  530)
    log "WARN external 530 (local OK) — Cloudflare 터널 단절 (code 1033 등), cf-ray=${cloudflare_ray:-unknown}"
    ;;
  *)
    log "WARN external $external_status (local OK) — cf-ray=${cloudflare_ray:-unknown}, /ko=$ko_status"
    ;;
esac
