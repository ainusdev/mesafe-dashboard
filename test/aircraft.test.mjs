import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { createRequire } from 'node:module'
const require = createRequire(import.meta.url)
const A = require('../server/lib/aircraft.js'), INFO = require('../server/lib/info.js')
const ac = (hex, more = {}) => ({ hex, flight: 'SVA123 ', lat: 24.7, lon: 46.7, alt_baro: 30000, gs: 450.4, track: 90, r: 'HZ-AK1', t: 'B77W', seen_pos: 3, ...more })

test('겹치는 원에서 온 비행기는 한 번만 세고, 땅에 있거나 오래된 위치는 뺀다', () => {
  const list = A.merge([[ac('a1'), ac('a2', { alt_baro: 'ground' })], [ac('a1'), ac('a3', { seen_pos: 500 }), ac('a4', { lat: undefined }), ac('a5')]])
  assert.deepEqual(list.map(x => x.id), ['a1', 'a5']); assert.equal(list[0].originCountry, 'Saudi Arabia'); assert.equal(list[0].speed, 450)
})
test('남은 횟수로 다음 요청까지 기다릴 시간을 정한다', () => {
  assert.equal(A.nextWait({ remaining: 480, resetSec: 3600, calls: 12 }), A.CONFIG.minWaitMs)
  assert.equal(A.nextWait({ remaining: 24, resetSec: 7200, calls: 12 }), 3600_000)
  assert.equal(A.nextWait({ remaining: 5, resetSec: 7200, calls: 12 }), 7200_000)
  assert.equal(A.nextWait({ remaining: NaN, resetSec: NaN, calls: 12 }), A.CONFIG.minWaitMs)
})
test('한 원이 실패해도 나머지는 쓰고, 모두 실패하면 오류를 낸다', async () => {
  let n = 0
  const ok = await A.fetchAircraft(async () => { if (n++ === 0) throw new Error('x'); return { data: { ac: [ac('b' + n)] }, headers: { 'x-ratelimit-remaining': '400', 'x-ratelimit-reset': '3600' } } })
  assert.equal(ok.aircraft.length, A.CONFIG.points.length - 1); assert.ok(ok.waitMs >= A.CONFIG.minWaitMs)
  await assert.rejects(A.fetchAircraft(async () => { throw new Error('down') }), /down/)
})
test('상업적으로 쓸 수 없는 비행기 자료를 부르지 않고, 출처와 라이선스를 밝힌다', () => {
  for (const f of ['server/lib/aircraft.js', 'server/server.js', 'server/data/aircraft.json']) assert.doesNotMatch(fs.readFileSync(f, 'utf8'), /opensky-network\.org|airplanes\.live|adsb\.fi/i, f)
  for (const l of ['en', 'ko']) { assert.match(INFO.about[l].body, /adsb\.lol/); assert.match(INFO.about[l].body, /opendatacommons\.org\/licenses\/odbl/) }
  // 접히는 단추 안이 아니라 비행기 숫자 바로 밑에 늘 보여야 한다
  const page = fs.readFileSync('index.html', 'utf8'), card = page.slice(page.indexOf('id="count"'), page.indexOf('id="note"'))
  assert.match(card, /https:\/\/www\.adsb\.lol[^]*opendatacommons\.org\/licenses\/odbl/)
})
test('하루 한도를 고르게 나눠 써도 다음 자료가 오기 전에 비행기가 사라지지 않는다', () => {
  const calls = A.CONFIG.points.length
  assert.ok(A.nextWait({ remaining: 500 - calls, resetSec: 86400, calls }) <= A.CONFIG.keepMs)
})
test('군용기는 공개 등록 자료에 있을 때만 군용기라고 한다. 편명으로 짐작하지 않는다', () => {
  const [a, b, c] = A.merge([[ac('c1', { dbFlags: 1 }), ac('c2', { flight: 'DUKE11' }), ac('c3', { dbFlags: 8 })]]); assert.deepEqual([a.military, b.military, c.military], [true, false, false])
})
