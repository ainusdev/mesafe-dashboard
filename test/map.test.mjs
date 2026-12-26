// 첫 화면 지도 — 낮밤 경계, 나라 단계, 위성 사진
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createRequire } from 'node:module'
const require = createRequire(import.meta.url)
const { sun, nightPath, renderMap, HOME, viewOf } = require('../server/lib/map.js'), { mountPhotos } = require('../server/lib/photos.js')
const { COUNTRIES } = require('../server/lib/pages.js'), express = createRequire(new URL('../server/lib/pages.js', import.meta.url))('express')
const NOW = Date.UTC(2026, 11, 26, 12), RAD = Math.PI / 180, RIYADH = [46.6753, 24.7136], CAIRO = [31.24, 30.04], MUSCAT = [58.4, 23.6]
const height = (t, [lo, la]) => { const s = sun(t); return Math.asin(Math.sin(la * RAD) * Math.sin(s.dec) + Math.cos(la * RAD) * Math.cos(s.dec) * Math.cos((lo - s.lon) * RAD)) / RAD }
const inside = (d, [x, y]) => d.split('M').slice(1).some(r => { const p = r.replace('Z', '').split('L').map(q => q.split(' ').map(Number)); let on = false; for (let i = 0, j = p.length - 1; i < p.length; j = i++) if ((p[i][1] > y) !== (p[j][1] > y) && x < (p[j][0] - p[i][0]) * (y - p[i][1]) / (p[j][1] - p[i][1]) + p[i][0]) on = !on; return on })

test('해 지는 시각이 실제와 2분 안으로 맞는다 (리야드 17:14)', () => {
  assert.ok(height(Date.UTC(2026, 11, 26, 14, 11), RIYADH) > -.833); assert.ok(height(Date.UTC(2026, 11, 26, 14, 16), RIYADH) < -.833)
  assert.ok(Math.abs(sun(Date.UTC(2026, 2, 20, 14, 46)).dec / RAD) < .05, '춘분에는 해가 적도 위에 있다')
})
test('밤으로 칠한 곳은 언제나 실제로 해가 진 곳이다', () => {
  for (const m of [0, 5]) for (let h = 0; h < 24; h++) for (const p of [RIYADH, CAIRO, MUSCAT, [35, 39], [69, 34]]) {
    const t = Date.UTC(2026, m, 26, h, 7); if (Math.abs(height(t, p)) < .5) continue
    assert.equal(inside(nightPath(t, 0, HOME), HOME.at(p)), height(t, p) < 0, `${m + 1}월 ${h}시 UTC ${p}`)
  }
})
test('지도는 모든 나라로 이어지고, 단계를 모르면 모른다고 읽어 준다', () => {
  const html = renderMap({ view: HOME, lang: 'ko', now: NOW, levels: { SA: 3 }, strikes: [{ coords: RIYADH, name: 'Riyadh <b>', kind: 'land', url: 'https://a.net/1' }, { coords: [-40, 10], name: 'Far', kind: 'land', url: 'https://a.net/2' }], countries: COUNTRIES, labels: true })
  for (const c of COUNTRIES) assert.ok(html.includes(`href="/ko/${c.slug}"`), c.slug)
  assert.equal((html.match(/class="hit land hit"/g) || []).length, 1, '보도된 공격만 찍고 화면 밖은 뺀다'); assert.match(html, /Riyadh &lt;b&gt;, 공격 보도/); assert.doesNotMatch(html, /class="hot"/); assert.match(html, /class="legend"/, "무엇을 찍었는지 지도 위에 적는다"); assert.doesNotMatch(html, /<path d="M0 0C/, "정확한 지점처럼 보이는 핀은 쓰지 않는다"); assert.doesNotMatch(html, /class="l[0-4]"/, "공격 표시와 헷갈리는 색 점은 두지 않는다")
  assert.match(html, /사우디아라비아, 3단계/); assert.match(html, /이란, 확인 안 됨/); assert.match(html, /NASA/); assert.ok(html.length < 40_000, `${html.length}`)
})
test('나라 화면은 그 나라가 다 보이게 확대한다', () => {
  for (const c of COUNTRIES) { const v = viewOf(c), p = c.polys.flat(2).map(v.at); assert.ok(p.every(([x, y]) => x > v.w / 2 - 312 && x < v.w / 2 + 312 && y > 40 && y < v.h), c.slug) }
})
test('위성 사진은 한 번만 받아 두고 다시 쓰며, 못 받아도 서버는 멈추지 않는다', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'photo-')), app = express(), jpg = Buffer.concat([Buffer.from([255, 216, 255]), Buffer.alloc(20_000)])
  let calls = 0, answer = async () => { throw new Error('down') }
  mountPhotos(app, { dir, get: u => { calls++; return answer(u) } })
  const s = app.listen(0, '127.0.0.1'); await new Promise(r => s.once('listening', r)); const get = u => fetch(`http://127.0.0.1:${s.address().port}${u}`)
  try {
    assert.equal((await get('/photo/home-day.jpg')).status, 503)
    answer = async () => Buffer.from('<error>'); assert.equal((await get('/photo/home-day.jpg')).status, 503); assert.equal(fs.readdirSync(dir).length, 0)
    answer = async () => jpg; calls = 0
    const two = await Promise.all([get('/photo/home-day.jpg'), get('/photo/home-day.jpg')]); for (const r of two) { assert.equal(r.status, 200); assert.match(r.headers.get('content-type'), /image\/jpeg/); assert.match(r.headers.get('cache-control'), /max-age=\d{6}/); await r.arrayBuffer() }
    await (await get('/photo/home-day.jpg')).arrayBuffer(); assert.equal(calls, 1)
    for (const u of ['/photo/home-x.jpg', '/photo/zz-day.jpg', '/photo/..%2f.env']) assert.equal((await get(u)).status, 404, u)
    assert.equal(calls, 1)
  } finally { s.close(); fs.rmSync(dir, { recursive: true }) }
})
test('공격이 보도된 도시 이름을 적되, 다른 글자와 겹치면 표시만 둔다', () => {
  const draw = strikes => renderMap({ view: HOME, lang: 'ko', now: NOW, countries: COUNTRIES, labels: true, strikes }), at = (name, coords) => ({ name, coords, kind: 'land', url: 'https://a.net/1' })
  const one = draw([at('Damascus', [36.3, 33.5]), at('Sanaa', [44.2, 15.4]), at('Gaza', [34.3, 31.4])]); for (const n of ['다마스쿠스', '사나', '가자']) assert.match(one, new RegExp(`<text[^>]*>${n}</text>`), n)
  const same = draw(Array.from({ length: 6 }, (_, i) => at('Damascus', [36.3 + i / 50, 33.5]))); assert.equal((same.match(/class="hit land hit"/g) || []).length, 6); assert.ok((same.match(/>다마스쿠스<\/text>/g) || []).length < 3)
})

test('나라 화면 지도에는 그 나라 도시와 공항이 있다', () => {
  const html = renderMap({ view: viewOf(COUNTRIES.find(c => c.iso === 'SA')), lang: 'ko', now: NOW, countries: COUNTRIES, cities: [{ name: '리야드', at: RIYADH, airport: true }, { name: '아브하', at: [42.5, 18.2] }] })
  assert.match(html, />리야드<\/text>/); assert.match(html, />아브하<\/text>/); assert.equal((html.match(/✈️/g) || []).length, 1)
})

test('지도 점은 5단계 상태 색으로 그리고, 범례에 다섯 단계를 한국어와 영어로 적는다', () => {
  const at = (name, kind, status, coords) => ({ name, kind, status, coords, url: 'https://a.net/1' })
  const strikes = [at('Riyadh', 'stopped', 'intercepted_damage', RIYADH), at('Dubai', 'stopped', 'intercepted', [55.3, 25.3]), at('Doha', 'land', 'alert', [51.5, 25.3]), at('Gaza', 'land', 'hit', [34.3, 31.4])]
  const ko = renderMap({ view: HOME, lang: 'ko', now: NOW, countries: COUNTRIES, labels: true, strikes }), en = renderMap({ view: HOME, lang: 'en', now: NOW, countries: COUNTRIES, labels: true, strikes })
  for (const c of ['class="hit stopped intercepted_damage"', 'class="hit stopped intercepted"', 'class="hit land alert"', 'class="hit land hit"']) assert.ok(ko.includes(c), c)
  for (const state of ['none', 'intercepted', 'alert', 'intercepted_damage', 'hit']) assert.ok(ko.includes(`class="d d-${state}"`), state)
  assert.equal((ko.match(/<li><i class="d /g) || []).length, 5, '범례는 다섯 단계')
  for (const w of ['공격 보도 없음', '요격·방어 성공 (피해 보도 없음)', '공격 경보', '요격 + 파편·피해 보도', '피격 (공격 당함)']) assert.ok(ko.includes(w), w)
  for (const w of ['No attack reported', 'Intercepted / defended (no damage reported)', 'Attack alert', 'Intercepted + damage reported', 'Struck / hit reported']) assert.ok(en.includes(w), w)
  assert.ok(renderMap({ view: HOME, lang: 'ko', now: NOW, countries: COUNTRIES, labels: true, strikes: [{ name: 'Riyadh', kind: 'stopped', coords: RIYADH, url: 'https://a.net/1' }] }).includes('class="hit stopped intercepted"'), '상태가 없는 옛 자료도 kind 로 색을 정한다')
  assert.ok(renderMap({ view: HOME, lang: 'ko', now: NOW, countries: COUNTRIES, labels: true }).includes('class="d d-none"'), '보도가 없어도 범례의 흰색(공격 보도 없음)은 남는다')
  assert.match(renderMap({ view: viewOf(COUNTRIES.find(c => c.iso === 'SA')), lang: 'ko', now: NOW, countries: COUNTRIES, cities: [{ name: '리야드', at: RIYADH, airport: true }, { name: '아브하', at: [42.5, 18.2] }] }), /<circle class="quiet" r="4"\/>/, '보도가 없는 도시는 흰 점')
})
