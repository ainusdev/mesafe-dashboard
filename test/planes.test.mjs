// 비행기 지도 화면 — 순수 함수와 화면에 꼭 있어야 하는 것
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { createRequire } from 'node:module'
import { T, received, countText, facts, toPoints, sunHeight, darkness, boundsOf } from '../src/planes.js'
const { sun } = createRequire(import.meta.url)('../server/lib/map.js'), NOW = Date.UTC(2026, 11, 26, 12), RAD = Math.PI / 180
const plane = (o = {}) => ({ id: 'a1', callsign: 'SVA123', lat: 24.7, lon: 46.7, heading: 90, altitude: 35000, speed: 450, actype: 'B77W', originCountry: 'Saudi Arabia', military: false, ...o })

test('받은 때를 적고, 못 받았으면 0대가 아니라 확인 안 됨이라고 한다', () => {
  assert.equal(received(NOW - 30_000, NOW, 'ko'), '방금 받은 위치'); assert.equal(received(NOW - 8 * 60_000, NOW, 'ko'), '8분 전 위치'); assert.equal(received(NOW - 8 * 60_000, NOW, 'en'), 'Positions from 8 min ago')
  assert.equal(countText(306, NOW, 'ko'), '비행기 306대'); assert.equal(countText(0, 0, 'ko'), '비행기 위치: 확인 안 됨'); assert.equal(countText(1, NOW, 'en'), '1 aircraft')
})
test('누른 비행기는 아는 것만 적는다', () => {
  assert.deepEqual(facts(plane(), 'ko'), [['기종', 'B77W'], ['고도', '10,670m'], ['속도', '시속 830km'], ['등록 나라', 'Saudi Arabia']])
  assert.deepEqual(facts(plane({ actype: 'UNKNOWN', altitude: 0, speed: 0, originCountry: '', military: true }), 'ko'), [['종류', '군용기로 등록됨']])
})
test('받은 위치에 그대로 놓고, 방향을 모르면 비행기를 돌리지 않고 점으로 그린다', () => {
  const [a, b, c] = toPoints([plane(), plane({ heading: null }), plane({ military: true })]).features
  assert.deepEqual(a.geometry.coordinates, [46.7, 24.7]); assert.deepEqual([a.properties.icon, b.properties.icon, c.properties.icon], ['plane', 'dot', 'military']); assert.equal(a.properties.heading, 90)
  assert.doesNotMatch(fs.readFileSync('src/main.js', 'utf8'), /requestAnimationFrame/)
})
test('밤낮은 첫 화면과 같은 해 높이를 쓰고, 경계 없이 이어진다', () => {
  for (const m of [0, 5]) for (let h = 0; h < 24; h += 3) for (const [lon, lat] of [[46.7, 24.7], [31.2, 30], [58.4, 23.6]]) {
    const t = Date.UTC(2026, m, 26, h), s = sun(t), want = Math.asin(Math.sin(lat * RAD) * Math.sin(s.dec) + Math.cos(lat * RAD) * Math.cos(s.dec) * Math.cos((lon - s.lon) * RAD)) / RAD
    assert.ok(Math.abs(sunHeight(lon, lat, t) - want) < .01)
  }
  let last = 0; for (let a = 5; a >= -20; a -= .25) { const d = darkness(a); assert.ok(d >= last && d - last < .05); last = d } assert.equal(darkness(5), 0); assert.equal(last, 1)
})
test('유전 열점, 군 기지, 모의 자료, 정해 둔 나라가 없다', () => {
  const all = ['index.html', 'src/main.js', 'src/planes.js', 'src/index.css'].map(f => fs.readFileSync(f, 'utf8')).join('\n')
  assert.doesNotMatch(all, /fires:update|FIRMS|MILITARY_BASES|hotspot|heat spot|mock|geolocation|resolvedOptions|localStorage\.clear/i)
  assert.match(all, /mesafeMe/); assert.doesNotMatch(all, /<option[^>]* selected/)
})
test('안 보인다고 하늘길이 막힌 것이 아니라고 적고, 공식 번호만 싣는다', () => {
  assert.match(T.ko.note, /수신기/); assert.match(T.ko.note, /막혔다는 뜻은 아닙니다/); assert.match(T.en.note, /does not mean/)
  const src = ['index.html', 'src/planes.js', 'server/lib/pages.js'].map(f => fs.readFileSync(f, 'utf8')).join(''); assert.match(src, /3210-0404/); assert.doesNotMatch(src, /2100-7999/)
})
test('나라를 고르면 그 나라가 다 들어오게 옮긴다', () => {
  const [[w, s], [e, n]] = boundsOf([[[50, 24], [51.7, 24.5], [51.2, 26.2]]]); assert.deepEqual([w, s, e, n], [50, 24, 51.7, 26.2])
})
