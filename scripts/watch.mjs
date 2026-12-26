// 바깥에서 사이트가 열리는지 보고, 멈추면 주인에게 텔레그램으로 한 번 알린다. 살아나도 한 번 알린다.
// 쓰는 법: node scripts/watch.mjs   (launchd 가 5분마다 켠다)
// 받는 사람은 server/state/owner.json 의 chatId. 이 맥이 꺼지거나 인터넷이 끊기면 알림도 못 간다.
import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'

const FAILS_BEFORE_ALERT = 2

// 지난 상태와 이번 결과 → 새 상태와 할 말('down'·'up'·null)
export function decide(state = { fails: 0, told: false }, ok) {
  if (ok) return { state: { fails: 0, told: false }, say: state.told ? 'up' : null }
  const fails = state.fails + 1, say = fails >= FAILS_BEFORE_ALERT && !state.told ? 'down' : null
  return { state: { fails, told: state.told || say === 'down' }, say }
}

async function main() {
  const server = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'server'), file = path.join(server, 'state', process.env.WATCH_STATE || 'watch.json')
  createRequire(path.join(server, 'server.js'))('dotenv').config({ path: path.join(server, '.env'), quiet: true })
  const read = f => { try { return JSON.parse(fs.readFileSync(f, 'utf8')) } catch (e) { if (e.code === 'ENOENT') return undefined; throw e } }
  const url = `${process.env.SITE_URL}/health`, was = read(file)
  const seen = await fetch(url, { signal: AbortSignal.timeout(15000) }).then(r => `HTTP ${r.status}`, e => e.cause?.code || e.name)
  const { state, say } = decide(was, seen === 'HTTP 200')
  const chat_id = read(path.join(server, 'state', 'owner.json'))?.chatId, token = process.env.TELEGRAM_BOT_TOKEN
  let sent = !say
  if (say && chat_id && token) {
    const text = say === 'down' ? `🔴 mesafe 사이트가 안 열려 (${seen})\n${process.env.SITE_URL}` : `🟢 mesafe 사이트가 다시 열려\n${process.env.SITE_URL}`
    sent = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ chat_id, text }), signal: AbortSignal.timeout(15000) }).then(r => r.ok, () => false)
  }
  // 못 보낸 알림은 다음에 다시 보낸다
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 })
  fs.writeFileSync(file, JSON.stringify(sent ? state : { ...state, told: was?.told ?? false }), { mode: 0o600 })
  if (say || seen !== 'HTTP 200') console.log(new Date().toISOString(), seen, say || '', sent ? '' : chat_id ? '알림 실패' : '받는 사람 없음')
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main()
