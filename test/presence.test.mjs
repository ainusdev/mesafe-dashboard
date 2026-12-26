// 지금 사이트에 누가 어느 화면에 있는지 익명으로 센다 — 쿠키·IP·오래 남는 표식은 쓰지 않는다.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
const require = createRequire(import.meta.url), { createPresence, mountPresence, withLive, normPath, normCountry, TTL_MS, MAX_ENTRIES } = require('../server/lib/presence.js')
const { renderIndex } = require('../server/lib/pages.js')

test('탭 번호 하나를 한 번만 세고, 같은 탭이 다시 보내면 늘리지 않는다', () => {
  let now = 1000; const p = createPresence({ now: () => now })
  assert.equal(p.touch('tab-aaaaaaaa', '/ko?x=1#h', 'kr'), true)
  assert.equal(p.touch('tab-aaaaaaaa', '/ko', 'KR'), true)
  assert.equal(p.touch('tab-bbbbbbbb', '/en/ways'), true)
  assert.equal(p.touch('short', '/ko'), false, '너무 짧거나 이상한 번호는 세지 않는다')
  assert.equal(p.touch(undefined, '/ko'), false)
  assert.deepEqual(p.snapshot(), { total: 2, byPage: { '/en/ways': 1, '/ko': 1 }, byCountry: { KR: 1, XX: 1 } })
  assert.equal(p.touch('tab-aaaaaaaa', '/map', 'SA'), true)
  assert.deepEqual(p.snapshot(), { total: 2, byPage: { '/en/ways': 1, '/map': 1 }, byCountry: { SA: 1, XX: 1 } }) // 같은 탭은 옮겨 갈 뿐 두 번 세지 않는다
})

test('90초가 지난 탭은 지우고, 자리는 5천 개까지만 받으며, 떠나면 바로 뺀다', () => {
  let now = 0; const p = createPresence({ now: () => now })
  assert.equal(TTL_MS, 90_000); assert.equal(MAX_ENTRIES, 5000)
  p.touch('tab-aaaaaaaa', '/ko', 'KR'); p.touch('tab-bbbbbbbb', '/ko', 'KR')
  now = 60_000; p.touch('tab-bbbbbbbb', '/ko', 'KR')
  now = 90_000; assert.equal(p.snapshot().total, 1)
  now = 150_000; assert.deepEqual(p.snapshot(), { total: 0, byPage: {}, byCountry: {} })
  const small = createPresence({ max: 2 })
  assert.equal(small.touch('tab-aaaaaaaa', '/ko'), true); assert.equal(small.touch('tab-bbbbbbbb', '/ko'), true)
  assert.equal(small.touch('tab-cccccccc', '/ko'), false, '자리가 차면 더 받지 않는다')
  assert.equal(small.snapshot().total, 2)
  small.leave('tab-aaaaaaaa'); assert.equal(small.snapshot().total, 1); assert.equal(small.touch('tab-cccccccc', '/ko'), true)
  small.leave('tab-cccccccc'); small.leave('tab-bbbbbbbb'); assert.equal(small.snapshot().total, 0)
})

test('주소는 경로만 남기고 비밀 주소는 묶고, 글자와 길이를 줄인다', () => {
  assert.equal(normPath('/ko/saudi-arabia?from=x#h'), '/ko/saudi-arabia')
  assert.equal(normPath('/ko/tell/abcdefghij0123456789'), '/ko/tell')
  assert.equal(normPath('/en/tell/secret/value'), '/en/tell')
  assert.equal(normPath('/EN/Ways/'), '/en/ways')
  assert.equal(normPath('https://mesafe.ainus.dev/ko/ways?x=1'), '/ko/ways')
  assert.equal(normPath(`/${'a'.repeat(200)}`).length, 60)
  assert.equal(normPath('<script>alert(1)</script>'), '/scriptalert1/script')
  assert.doesNotMatch(normPath('/ko/"><img src=x onerror=1>?a=<b>'), /[<>"'\s?&]/)
  for (const v of ['', null, undefined, '/']) assert.equal(normPath(v), '/')
})

test('나라 코드는 Cloudflare 의 CF-IPCountry 두 글자만 쓰고 없으면 XX 다', () => {
  assert.equal(normCountry('sa'), 'SA'); assert.equal(normCountry(' KR '), 'KR')
  for (const h of [undefined, null, '', 'KOR', 'K1', '12', '<b>', 'USA']) assert.equal(normCountry(h), 'XX')
})

test('/api/ping 으로 받은 신호는 /health 의 live 합계로만 보이고, 기존 항목은 그대로다', async () => {
  const express = createRequire(new URL('../server/lib/pages.js', import.meta.url))('express'), app = express(); app.use(express.json())
  const presence = createPresence(), base = { status: 'ok', uptime: 12, connections: 3, counts: { aircraft: 1, fires: 2, airspaceTracked: 0 } }
  mountPresence(app, presence)
  app.get('/health', (_req, res) => res.json(withLive(base, presence)))
  const s = app.listen(0, '127.0.0.1'); await new Promise(r => s.once('listening', r))
  const url = `http://127.0.0.1:${s.address().port}`, health = async () => (await fetch(`${url}/health`)).json()
  const ping = (b, h = {}) => fetch(`${url}/api/ping`, { method: 'POST', headers: { 'content-type': 'application/json', ...h }, body: JSON.stringify(b) })
  try {
    assert.equal((await ping({ id: 'tab-aaaaaaaa', path: '/ko?x=1#y' }, { 'cf-ipcountry': 'KR' })).status, 204)
    assert.equal((await ping({ id: 'tab-bbbbbbbb', path: '/ko/tell/secretid1234567890' }, { 'cf-ipcountry': 'SA' })).status, 204)
    assert.equal((await ping({ id: 'tab-cccccccc', path: '/map' })).status, 204)
    assert.equal((await ping({ id: 'tab-aaaaaaaa', path: '/ko' }, { 'cf-ipcountry': 'KR' })).status, 204)
    const j = await health()
    assert.deepEqual(Object.keys(j).sort(), ['connections', 'counts', 'live', 'status', 'uptime'])
    assert.equal(j.status, 'ok'); assert.equal(j.uptime, 12); assert.equal(j.connections, 3); assert.deepEqual(j.counts, base.counts)
    assert.deepEqual(j.live, { total: 3, byPage: { '/ko': 1, '/ko/tell': 1, '/map': 1 }, byCountry: { KR: 1, SA: 1, XX: 1 } })
    assert.doesNotMatch(JSON.stringify(j), /tab-|secretid|127\.0\.0\.1/)
    assert.equal((await ping({ id: 'tab-aaaaaaaa', leave: true })).status, 204)
    assert.equal((await health()).live.total, 2)
  } finally { s.close() }
})

test('화면은 불러올 때와 30초마다 /api/ping 을 보내고, 떠날 때 leave 를 보내며, /map 은 소켓으로만 센다', () => {
  const html = renderIndex({ lang: 'ko', siteUrl: 'https://mesafe.ainus.dev', rows: {}, now: 1, news: [], strikes: [] })
  assert.match(html, /fetch\(u,\{method:'POST'/); assert.match(html, /setInterval\(ping,30000\)/); assert.match(html, /if\(document\.hidden\)return/)
  assert.match(html, /navigator\.sendBeacon/); assert.match(html, /addEventListener\('pagehide'/); assert.match(html, /leave:!!leave/)
  assert.doesNotMatch(html, /document\.cookie/)
  const spa = readFileSync(new URL('../index.html', import.meta.url), 'utf8')
  assert.doesNotMatch(spa, /api\/ping/, '/map 은 소켓 연결로 세므로 겹쳐 세지 않는다')
})
