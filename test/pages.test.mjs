// 검색용 나라별 페이지
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { createRequire } from 'node:module'
const { countryOf, renderCountry, renderIndex, summarize, sitemap, COUNTRIES, summaryText, renderInfo, mountPages } = createRequire(import.meta.url)('../server/lib/pages.js')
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
const OS = { official: [{ level: 'official', iso: 'SA', title: 'Saudi Arabia - Level 3: Reconsider Travel', url: 'https://travel.state.gov/x', source: 'US Department of State', at: NOW }], reports: [{ level: 'reported', title: 'Port <closed> in Jeddah', url: 'https://a.net/1', source: 'reuters.com', outlets: 1, at: NOW, isos: ['SA'] }, { level: 'rumor', title: 'Loud bang', url: 'https://b.net/1', source: 'b.net', outlets: 1, at: NOW, isos: ['SA'] }], officialAt: NOW, reportsAt: NOW }
test('단체방에 붙일 요약에는 실제 숫자와 주소가 있고 루머 제목은 넣지 않는다', () => {
  const s = summaryText({ country: SA, lang: 'ko', state: { fires: [], firesCheckedAt: NOW, osint: OS }, now: NOW, siteUrl: SITE })
  assert.match(s, /12\/26 21시/); assert.match(s, /언론 보도 1건, 루머 1건/); assert.match(s, /Port <closed> in Jeddah \(reuters\.com\)/)
  assert.doesNotMatch(s, /Loud bang/); assert.match(s, /공식 경보가 아닙니다/); assert.ok(s.endsWith(`${SITE}/ko/saudi-arabia`))
  const dark = summaryText({ country: SA, lang: 'ko', state: { fires: [], firesCheckedAt: null, osint: { ...OS, officialAt: null, reportsAt: null } }, now: NOW, siteUrl: SITE })
  assert.match(dark, /확인 안 됨/); assert.doesNotMatch(dark, /0건|Port/)
})
test('나눈 링크의 미리보기 제목에는 숫자를 넣지 않고, 요약에만 실제 숫자를 둔다', () => {
  const html = page({ lang: 'ko', osint: OS })
  assert.match(html, /og:title" content="사우디아라비아 현재 안전 상황·공항 안내 \| MESAFE"/)
  assert.doesNotMatch(html, /og:title" content="[^"]*건/)
  assert.match(html, /data-ev="share"/); assert.match(html, /Port &lt;closed&gt;/)
  assert.match(page({ lang: 'en', osint: OS }), /og:title" content="Saudi Arabia safety status &amp; airport routes \| MESAFE"/)
})
test('언어별 미리보기 그림과 로케일, 트위터 카드, 구조화 자료를 넣는다', () => {
  const en = page(), ko = page({ lang: 'ko', osint: OS })
  assert.match(en, /og:image" content="https:\/\/mesafe.ainus.dev\/og-image.jpg"/); assert.doesNotMatch(en, /og-image-ko/)
  assert.match(en, /twitter:image" content="https:\/\/mesafe.ainus.dev\/og-image.jpg"/)
  assert.match(ko, /og:image" content="https:\/\/mesafe.ainus.dev\/og-image-ko.jpg"/)
  assert.match(ko, /twitter:image" content="https:\/\/mesafe.ainus.dev\/og-image-ko.jpg"/)
  for (const h of [en, ko]) { assert.match(h, /og:image" content="[^"]+\.jpg"/); assert.match(h, /og:image:type" content="image\/jpeg"/); assert.doesNotMatch(h, /og-image[^"]*\.png/) }
  assert.match(en, /og:locale" content="en_US"/); assert.match(en, /og:locale:alternate" content="ko_KR"/)
  assert.match(ko, /og:locale" content="ko_KR"/); assert.match(ko, /og:locale:alternate" content="en_US"/)
  for (const h of [en, ko]) for (const re of [/twitter:card" content="summary_large_image"/, /twitter:title" content=/, /twitter:description" content=/]) assert.match(h, re)
  const ldOf = h => JSON.parse(h.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)[1])
  const graph = ldOf(ko)['@graph']
  assert.ok(graph.some(n => n['@type'] === 'BreadcrumbList'))
  assert.ok(graph.some(n => n['@type'] === 'Place' && n.name === '사우디아라비아' && n.address.addressCountry === 'SA'))
  assert.equal(graph.find(n => n['@type'] === 'WebPage').inLanguage, 'ko')
  assert.equal(graph.find(n => n['@type'] === 'WebPage').image, `${SITE}/og-image-ko.jpg`)
  assert.equal(ldOf(en)['@graph'].find(n => n['@type'] === 'WebPage').image, `${SITE}/og-image.jpg`)
  assert.ok(!graph.some(n => n['@type'] === 'GovernmentService'), 'no consular contact is rendered, so none is claimed')
  const home = ldOf(renderIndex({ lang: 'en', siteUrl: SITE }))
  assert.equal(home['@type'], 'WebSite'); assert.equal(home.inLanguage, 'en'); assert.equal(home.url, `${SITE}/en`); assert.equal(home.name, 'MESAFE'); assert.equal(home.image, `${SITE}/og-image.jpg`)
  assert.equal(ldOf(renderIndex({ lang: 'ko', siteUrl: SITE })).image, `${SITE}/og-image-ko.jpg`)
})
test('미리보기 그림은 1200×630 에 100KB 아래인 JPEG 파일이고, 지도 쪽 머리말도 같은 그림을 가리킨다', () => {
  const sizeOf = b => { for (let i = 2; i < b.length;) { const m = b[i + 1], len = b.readUInt16BE(i + 2); if (m === 0xc0 || m === 0xc2) return { w: b.readUInt16BE(i + 7), h: b.readUInt16BE(i + 5), progressive: m === 0xc2 }; i += 2 + len } }
  for (const f of ['og-image.jpg', 'og-image-ko.jpg']) {
    const b = fs.readFileSync(new URL(`../public/${f}`, import.meta.url))
    assert.equal(b[0], 0xff); assert.equal(b[1], 0xd8)
    assert.ok(b.length < 100 * 1024, `${f}: ${b.length}B`)
    const s = sizeOf(b); assert.equal(s.w, 1200); assert.equal(s.h, 630); assert.ok(s.progressive, f)
  }
  const s = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8')
  assert.match(s, /og:image" content="https:\/\/mesafe\.ainus\.dev\/og-image\.jpg"/)
  assert.match(s, /twitter:image" content="https:\/\/mesafe\.ainus\.dev\/og-image\.jpg"/)
  assert.match(s, /og:image:type" content="image\/jpeg"/)
  assert.match(s, /"image": "https:\/\/mesafe\.ainus\.dev\/og-image\.jpg"/)
  assert.doesNotMatch(s, /og-image[^"]*\.png/)
})
test('사이트맵은 두 언어 주소에 hreflang 짝과 마지막 수정일을 담는다', () => {
  const map = sitemap(SITE, '2026-12-26')
  assert.ok(map.includes('xmlns:xhtml="http://www.w3.org/1999/xhtml"'))
  assert.ok(map.includes('<lastmod>2026-12-26</lastmod>'))
  for (const l of ['en', 'ko']) assert.ok(map.includes(`<xhtml:link rel="alternate" hreflang="${l}" href="${SITE}/${l}/saudi-arabia"/>`), l)
  assert.ok(map.includes(`<xhtml:link rel="alternate" hreflang="x-default" href="${SITE}/en/saudi-arabia"/>`))
  for (const l of ['en', 'ko']) assert.ok(map.includes(`<loc>${SITE}/${l}</loc><lastmod>`), l)
  assert.doesNotMatch(map, /undefined/)
})
test('글 페이지에 집계, 후원, 소개, 개인정보 안내가 있다', () => {
  const html = page({ osint: OS })
  for (const re of [/G-671RH29K1V/, /cloudflareinsights/, /buymeacoffee\.com\/ainus/, /href="\/en\/about"/, /href="\/en\/privacy"/, /href="\/map"/]) assert.match(html, re)
  assert.ok(html.indexOf('buymeacoffee') > html.indexOf('Loud bang'), '후원은 맨 아래')
  for (const l of ['en', 'ko']) for (const k of ['about', 'privacy']) assert.match(renderInfo({ lang: l, key: k, siteUrl: SITE }), /<h1>/)
  for (const u of ['/map', '/ko/about', '/en/privacy']) assert.ok(sitemap(SITE).includes(`<loc>${SITE}${u}</loc>`), u)
})
test('첫 주소는 쓰는 말에 맞는 상황판으로 간다', async () => {
  const express = createRequire(new URL('../server/lib/pages.js', import.meta.url))('express'), app = express()
  mountPages(app, () => ({ fires: [], airports: [], firesCheckedAt: null, osint: OS }), { siteUrl: SITE })
  const s = app.listen(0, '127.0.0.1'); await new Promise(r => s.once('listening', r))
  try {
    for (const [al, to] of [['ko-KR,ko;q=0.9,en;q=0.8', '/ko'], ['ar-SA,en;q=0.5', '/en'], ['', '/en']]) {
      const r = await fetch(`http://127.0.0.1:${s.address().port}/`, { redirect: 'manual', headers: { 'accept-language': al } })
      assert.equal(r.status, 302); assert.equal(r.headers.get('location'), to)
    }
  } finally { s.close() }
})
test('같은 화면은 잠깐 다시 쓰고, 새 자료가 오면 바로 새로 그린다', async () => {
  const express = createRequire(new URL('../server/lib/pages.js', import.meta.url))('express'), app = express()
  let drawn = 0, checked = NOW
  mountPages(app, () => ({ get fires() { drawn++; return [] }, airports: [], firesCheckedAt: checked, osint: OS }), { siteUrl: SITE })
  const s = app.listen(0, '127.0.0.1'); await new Promise(r => s.once('listening', r))
  const get = async u => { const r = await fetch(`http://127.0.0.1:${s.address().port}${u}`); assert.equal(r.status, 200); return r.text() }
  try {
    const first = await get('/ko/saudi-arabia'), n = drawn
    assert.ok(n > 0); assert.equal(await get('/ko/saudi-arabia'), first); assert.equal(drawn, n, '두 번째는 다시 그리지 않는다')
    assert.notEqual(await get('/en/saudi-arabia'), first)
    const m = drawn; checked = NOW + 1; await get('/ko/saudi-arabia'); assert.ok(drawn > m, '새 자료가 오면 다시 그린다')
  } finally { s.close() }
})
