// 지금 사이트에 누가 어느 화면에 있는지 익명으로 센다. DB·쿠키·IP 저장 없이 서버 메모리에만 두고 90초가 지나면 지운다.
// 남는 것은 화면별·나라별 합계뿐이고, 탭 번호는 응답에도 로그에도 남기지 않는다.
const TTL_MS = 90_000
const MAX_ENTRIES = 5000
const MAX_PATH = 60
const UNKNOWN = 'XX'

// 화면 주소는 경로만 남기고, 비밀 주소(/ko/tell/<id>)는 묶고, 길이와 글자를 줄인다.
function normPath(raw) {
  let p = String(raw ?? '').trim()
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(p)) { try { p = new URL(p).pathname } catch { return '/' } }
  p = p.split(/[?#]/)[0]
  if (!p.startsWith('/')) p = `/${p}`
  p = p.replace(/\/{2,}/g, '/').toLowerCase().replace(/[^a-z0-9/_-]/g, '')
  p = p.replace(/^\/([a-z]{2}\/tell)\/[^/]+.*$/, '/$1').replace(/^\/tell\/[^/]+.*$/, '/tell')
  p = p.replace(/\/+$/, '') || '/'
  return p.slice(0, MAX_PATH).replace(/\/+$/, '') || '/'
}

// 나라 코드는 Cloudflare 가 넘겨주는 CF-IPCountry 머리글의 두 글자만 쓴다. IP 는 보지도 저장하지도 않는다.
function normCountry(h) {
  const s = typeof h === 'string' ? h.trim().toUpperCase() : ''
  return /^[A-Z]{2}$/.test(s) ? s : UNKNOWN
}

function createPresence({ ttlMs = TTL_MS, max = MAX_ENTRIES, now = Date.now } = {}) {
  const tabs = new Map() // 탭 번호 → { path, country, at }. 탭 번호는 잠깐 동안 같은 탭을 한 번만 세려고만 쓴다.
  const keyOf = id => (typeof id === 'string' && /^[A-Za-z0-9_-]{8,64}$/.test(id) ? id : '')
  const prune = () => { const t = now(); for (const [k, e] of tabs) if (t - e.at >= ttlMs) tabs.delete(k) }
  function touch(id, path, country) {
    const k = keyOf(id); if (!k) return false
    prune()
    if (!tabs.has(k) && tabs.size >= max) return false
    tabs.set(k, { path: normPath(path), country: normCountry(country), at: now() })
    return true
  }
  function leave(id) { const k = keyOf(id); if (k) tabs.delete(k) }
  function snapshot() {
    prune()
    const byPage = {}, byCountry = {}
    for (const e of tabs.values()) {
      byPage[e.path] = (byPage[e.path] || 0) + 1
      byCountry[e.country] = (byCountry[e.country] || 0) + 1
    }
    const sorted = o => Object.fromEntries(Object.entries(o).sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0)))
    return { total: tabs.size, byPage: sorted(byPage), byCountry: sorted(byCountry) }
  }
  return { touch, leave, snapshot, size: () => { prune(); return tabs.size } }
}

// 화면을 보는 동안 30초마다 보내는 익명 신호. 쿠키는 쓰지 않고, 탭을 닫으면 사라지는 임시 번호만 쓴다.
// 화면이 보이지 않을 때(document.hidden)는 보내지 않고, 페이지를 떠날 때 leave 로 바로 뺀다.
const LIVE_PING = `<script>(()=>{const k='mesafeLive',u='/api/ping';let id='';try{id=sessionStorage.getItem(k)||''}catch{}if(!/^[\\w-]{16,64}$/.test(id)){const a=new Uint8Array(12);crypto.getRandomValues(a);id=Array.from(a,b=>b.toString(16).padStart(2,'0')).join('');try{sessionStorage.setItem(k,id)}catch{}}const body=leave=>JSON.stringify({id,path:location.pathname,leave:!!leave}),ping=()=>{if(document.hidden)return;fetch(u,{method:'POST',headers:{'content-type':'application/json'},body:body(false),keepalive:true}).catch(()=>{})};ping();setInterval(ping,30000);addEventListener('visibilitychange',()=>{if(!document.hidden)ping()});addEventListener('pagehide',()=>{try{navigator.sendBeacon(u,new Blob([body(true)],{type:'application/json'}))}catch{}})})()</script>`

// POST /api/ping: 본문의 탭 번호는 같은 탭을 한 번만 세려고만 쓰고, 응답에도 로그에도 남기지 않는다.
function mountPresence(app, presence) {
  app.post('/api/ping', (req, res) => {
    const { id, path, leave } = req.body || {}
    if (leave) presence.leave(id); else presence.touch(id, path, req.get('cf-ipcountry'))
    res.status(204).end()
  })
}

// /health 의 기존 항목은 그대로 두고 live 만 더한다.
const withLive = (base, presence) => ({ ...base, live: presence.snapshot() })

module.exports = { createPresence, mountPresence, withLive, normPath, normCountry, LIVE_PING, TTL_MS, MAX_ENTRIES }
