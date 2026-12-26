// 검색용 나라별 페이지
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { createRequire } from 'node:module'
const { countryOf, renderCountry, renderIndex, summarize, sitemap, COUNTRIES } = createRequire(import.meta.url)('../server/lib/pages.js')
const NOW = Date.UTC(2026, 11, 26, 12), H = 3600_000, SITE = 'https://mesafe.ainus.dev'
const SA = COUNTRIES.find(c => c.iso === 'SA')
const fire = (lon, lat, h = 1, frp = 50) => ({ coords: [lon, lat], frp, acqTimestamp: NOW - h * H })
const riyadh = { name: 'King Khalid <Airport>', iata: 'RUH', type: 'large_airport', country: 'SA', municipality: 'Riyadh', coords: [46.7, 24.96] }
const page = (o = {}) => renderCountry({ country: SA, lang: 'en', fires: [], airports: [riyadh], checkedAt: NOW, now: NOW, siteUrl: SITE, ...o })

test('좌표로 나라를 가른다', () => {
  assert.equal(countryOf([46.7, 24.7])?.iso, 'SA')
  assert.equal(countryOf([51.4, 35.7])?.iso, 'IR')
  assert.equal(countryOf([51.5, 25.3])?.iso, 'QA')
  assert.equal(countryOf([0, 0]), null)
})
test('그 나라의 최근 24시간 열점만 세고 가까운 공항을 적는다', () => {
  const html = page({ fires: [fire(46.8, 24.9), fire(46.8, 24.9, 30), fire(51.4, 35.7)] })
  assert.match(html, /<strong>1<\/strong>/)
  assert.match(html, /km from RUH/)
})
test('자료를 못 받았으면 0건이 아니라 확인 안 됨이다', () => {
  for (const checkedAt of [null, NOW - 4 * H]) {
    const html = page({ checkedAt })
    assert.match(html, /Not confirmed/)
    assert.doesNotMatch(html, /<strong>0<\/strong>/)
  }
  assert.match(page(), /<strong>0<\/strong>/)
})
test('공식 경보가 아니고 가스 불꽃이 섞인다고 밝힌다', () => {
  assert.match(page(), /not an official warning/i)
  assert.match(page(), /gas flares/i)
  assert.match(page({ lang: 'ko' }), /공식 경보가 아닙니다/)
})
test('검색에 필요한 표시가 있고 남의 글자는 그대로 넣지 않는다', () => {
  const html = page()
  assert.match(html, /<html lang="en">/)
  assert.match(html, /<h1>[^<]*Saudi Arabia/)
  assert.match(html, new RegExp(`rel="canonical" href="${SITE}/en/saudi-arabia"`))
  assert.match(html, new RegExp(`hreflang="ko" href="${SITE}/ko/saudi-arabia"`))
  assert.doesNotMatch(html, /<Airport>/)
})
test('목록과 사이트맵이 모든 나라를 가리킨다', () => {
  const idx = renderIndex({ lang: 'ko', siteUrl: SITE }), map = sitemap(SITE)
  for (const c of COUNTRIES) {
    assert.ok(idx.includes(`/ko/${c.slug}"`), c.slug)
    for (const l of ['en', 'ko']) assert.ok(map.includes(`<loc>${SITE}/${l}/${c.slug}</loc>`), c.slug)
  }
})
test('사이트가 옛 주소를 진짜 주소라고 알리지 않는다', () => {
  for (const f of ['index.html', 'public/robots.txt']) {
    const s = fs.readFileSync(new URL(`../${f}`, import.meta.url), 'utf8')
    assert.doesNotMatch(s, /conflict-safety-dashboard\.web\.app|api\.mesafe/, f)
    assert.ok(s.includes(SITE), f)
  }
})
test('목록은 한눈에 보는 상황판이고, 모르는 것은 모른다고 적는다', () => {
  const osint = { official: [{ level: 'official', iso: 'SA', title: 'Saudi Arabia - Level 3: Reconsider Travel', source: 'US Department of State', at: NOW }], reports: [{ level: 'reported' }, { level: 'rumor' }, { level: 'rumor' }], officialAt: NOW, reportsAt: NOW }
  const row = summarize(SA, { fires: [fire(46.8, 24.9)], firesCheckedAt: NOW, osint }, NOW)
  assert.deepEqual(row, { advice: 'Level 3: Reconsider Travel', reported: 1, rumor: 2, spots: 1 })
  const dark = summarize(SA, { fires: [], firesCheckedAt: null, osint: { ...osint, officialAt: null, reportsAt: null } }, NOW)
  assert.deepEqual(dark, { advice: null, reported: null, rumor: null, spots: null })
  const html = renderIndex({ lang: 'ko', siteUrl: SITE, rows: { SA: row, IQ: dark } })
  assert.match(html, /Level 3: Reconsider Travel/); assert.match(html, /확인 안 됨/)
})
test('봇이 켜져 있을 때만 텔레그램 알림 버튼을 보여 준다', () => {
  assert.match(page({ botName: 'mesafe_bot' }), /https:\/\/t\.me\/mesafe_bot\?start=SA"/)
  assert.doesNotMatch(page(), /t\.me/)
  assert.match(renderIndex({ lang: 'ko', siteUrl: SITE, botName: 'mesafe_bot' }), /https:\/\/t\.me\/mesafe_bot"/)
})
