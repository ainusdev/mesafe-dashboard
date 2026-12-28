# mesafe 복구 매뉴얼

운영 환경(실측 기준, 2026-12-28):
- 실행 계정: `ainus`
- launchd 라벨: `dev.ainus.mesafe`
  - system daemon: `/Library/LaunchDaemons/dev.ainus.mesafe.plist`
  - user agent: `/Users/ainus/Library/LaunchAgents/dev.ainus.mesafe.plist` (load 됐지만 실행 중 아님)
- 프로그램: `/opt/homebrew/bin/node server.js`
- 작업 디렉터리: `/Users/ainus/team-ainus/mesafe-live/server`
- 정적 파일: `/Users/ainus/team-ainus/mesafe-live/dist`
- 로컬 포트: `127.0.0.1:3001`
- 외부 주소: `https://mesafe.ainus.dev`
- Cloudflare tunnel launchd: `com.cloudflare.cloudflared`
  - `/Library/LaunchDaemons/com.cloudflare.cloudflared.plist`
  - 로그: `/Library/Logs/com.cloudflare.cloudflared.out.log`, `.err.log`
- mesafe 로그: `/Users/ainus/Library/Logs/mesafe.log`
- watchdog 로그: `/Users/ainus/Library/Logs/mesafe-watchdog.log`

## 정상 확인 기준

```bash
curl -fs http://127.0.0.1:3001/health  # JSON: status=ok, uptime, counts.*, live
curl -fs https://mesafe.ainus.dev/health # 위와 동일, 외부 기준
curl -fs -o /dev/null -w '%{http_code}' https://mesafe.ainus.dev/ko  # 200
```

## 장애 유형별 1줄 복구

### 1. HTTP 530 / Cloudflare error code 1033 (터널 단절)

원인: `cloudflared` tunnel 이 끊김. `support`도 같이 끊기는 경우가 많음.

```bash
sudo launchctl kickstart -k system/com.cloudflare.cloudflared
```

확인:
```bash
tail -20 /Library/Logs/com.cloudflare.cloudflared.err.log
curl -fs https://mesafe.ainus.dev/health
```

### 2. HTTP 502 Bad Gateway (mesafe 프로세스/연결 미기동)

원인: 로컬 `127.0.0.1:3001` 응답 없음. tunnel 은 살아 있음.

```bash
sudo launchctl stop system/dev.ainus.mesafe && sleep 3 && sudo launchctl start system/dev.ainus.mesafe
```

확인:
```bash
curl -fs http://127.0.0.1:3001/health
curl -fs https://mesafe.ainus.dev/ko
```

### 3. 전원 복구 직후 (여러 서비스가 동시에 뜨지 않음)

1. 먼저 tunnel 이 살아 있는지 확인:
   ```bash
   launchctl print system/com.cloudflare.cloudflared | grep -E 'state|running'
   ```
2. tunnel 이 없으면:
   ```bash
   sudo launchctl kickstart -k system/com.cloudflare.cloudflared
   ```
3. mesafe 가 뜨지 않았으면:
   ```bash
   sudo launchctl kickstart -k system/dev.ainus.mesafe
   ```

전원 복구 시 자동 기동은 `RunAtLoad<true/>` 로 되어 있어야 함. 끄지 않은 이상 추가 설정 없이 떠야 한다.

### 4. 로컬 DB/캐시 손상 (재시작해도 3001 응답 없거나 500)

주요 캐시/상태 경로:
- `/Users/ainus/team-ainus/mesafe-live/server/state/`
- `/Users/ainus/team-ainus/mesafe-live/server/cache/`
- mesafe 로그에서 `Error: listen EADDRINUSE` 가 반복되면 이전 프로세스가 포트를 점유하고 있음.

1. 포트 점유 프로세스 종료:
   ```bash
   lsof -tiTCP:3001 -sTCP:LISTEN | xargs kill -9
   ```
2. 캐시/상태 백업 후 초기화:
   ```bash
   cd /Users/ainus/team-ainus/mesafe-live/server
   mv state state.bak-$(date +%Y%m%d-%H%M%S)
   mv cache cache.bak-$(date +%Y%m%d-%H%M%S)
   mkdir -p state cache
   ```
3. 재시작:
   ```bash
   sudo launchctl kickstart -k system/dev.ainus.mesafe
   ```

## 자동 복구 (watchdog)

`scripts/mesafe_watchdog.sh` 를 1분마다 실행하면 연속 실패 시 자동으로 재기동한다. 기본은 `DRY_RUN=1` 이므로 실제 동작 전에 한 번 실행해 로그를 확인한다.

```bash
DRY_RUN=1 /Users/ainus/team-ainus/mesafe-live/scripts/mesafe_watchdog.sh
cat /Users/ainus/Library/Logs/mesafe-watchdog.log
```

운영 적용(1줄):
```bash
cp scripts/dev.ainus.mesafe.watchdog.plist.example /Library/LaunchDaemons/dev.ainus.mesafe.watchdog.plist && sudo launchctl load -w /Library/LaunchDaemons/dev.ainus.mesafe.watchdog.plist
```

알림은 환경변수로 연결:
- `ALERT_HOOK`: 임의 POST URL
- `NTFY_TOPIC`: ntfy.sh 토픽명

## 주의

- `dev.ainus.mesafe` 라벨이 system daemon 과 user agent 에 둘 다 load 되어 있어 충돌할 수 있다. 재기동은 반드시 `system/dev.ainus.mesafe` 를 대상으로 한다.
- `sudo launchctl load` 는 이 문서의 명령 예시로만 제공한다. PR 파일 자체에는 실제 load/unload 가 없다.
- 비밀값은 어떤 파일에도 하드코딩하지 않는다. Cloudflare token 파일 경로만 기술한다.
