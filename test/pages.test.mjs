import { readFileSync } from 'node:fs'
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
  assert.match(html, /3단계 여행 재검토/); assert.match(html, /확인 안 됨/)
  assert.match(renderIndex({ lang: 'en', siteUrl: SITE, rows: { SA: row, IQ: dark } }), /Level 3: Reconsider Travel/)
})
test('봇이 켜져 있을 때만 텔레그램 알림을 보여 주고, 첫 화면에는 위쪽 알림 버튼 없이 떠 있는 원만 둔다', () => {
  assert.match(page({ botName: 'mesafe_bot' }), /<a data-ev="open_telegram" href="https:\/\/t\.me\/mesafe_bot\?start=SA"/)
  assert.doesNotMatch(page(), /t\.me/)
  assert.match(page({ botName: 'mesafe_bot' }).match(/<p class="go">[\s\S]*?<\/p>/)[0], /t\.me\/mesafe_bot\?start=SA/, '나라 화면 위쪽 버튼 줄에는 그대로 둔다')
  for (const lang of ['ko', 'en']) {
    const home = renderIndex({ lang, siteUrl: SITE, botName: 'mesafe_bot', rows: {}, now: NOW, news: [], strikes: [] })
    assert.match(home, /<a class="fab fab-tg" data-ev="open_telegram" href="https:\/\/t\.me\/mesafe_bot"/)
    assert.doesNotMatch(home.match(/<p class="go">[\s\S]*?<\/p>/)[0], /open_telegram|t\.me/, '첫 화면 위쪽 버튼 줄에는 인라인 텔레그램 알림이 없다')
    assert.equal((home.match(/data-ev="open_telegram"/g) || []).length, 1, '떠 있는 텔레그램 원 하나만 남는다')
  }
  assert.doesNotMatch(renderIndex({ lang: 'ko', siteUrl: SITE, rows: {}, now: NOW, news: [], strikes: [] }), /t\.me/, '봇이 없으면 떠 있는 원도 없다')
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
  assert.ok(map.includes(`<loc>${SITE}/ko/ways</loc><lastmod>`)); assert.ok(map.includes(`<loc>${SITE}/en/board</loc><lastmod>`))
  assert.doesNotMatch(map, /undefined/)
})
test('글 페이지에 집계, 후원, 소개, 개인정보 안내가 있다', () => {
  const html = page({ osint: OS })
  for (const re of [/G-671RH29K1V/, /cloudflareinsights/, /buymeacoffee\.com\/ainus/, /href="\/en\/about"/, /href="\/en\/privacy"/, /href="\/(ko|en)\/ways/]) assert.match(html, re)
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
test('첫 화면은 지도와 새 보도가 먼저 보이고, 버튼은 짧게 쓴다', () => {
  const rows = Object.fromEntries(COUNTRIES.map(c => [c.iso, summarize(c, { fires: [], firesCheckedAt: NOW, osint: c.iso === 'SA' ? OS : { ...OS, official: [], reports: [] } }, NOW)]))
  const html = renderIndex({ lang: 'ko', siteUrl: SITE, rows, now: NOW, news: OS.reports, botName: 'mesafe_bot' })
  assert.ok(html.indexOf('<svg') < html.indexOf('새로 들어온 보도') && html.indexOf('새로 들어온 보도') < html.indexOf('>나라별<'))
  assert.match(html, /<button[^>]*data-ev="share"[^>]*>공유하기<\/button>/); assert.doesNotMatch(html, /단체방/); assert.doesNotMatch(html, /\p{Extended_Pictographic}/u)
  assert.doesNotMatch(html, /Loud bang/, '첫 화면 보도에는 루머를 넣지 않는다'); assert.match(html, /한국 외교부 경보와 다를 수 있/); assert.match(html, /공식 경보가 아닙니다/)
  const old = renderIndex({ lang: 'ko', siteUrl: SITE, rows, now: NOW, news: null }); assert.match(old, /새 보도: 확인 안 됨/)
})
test('나라 화면에서 루머는 접혀 있고 루머라고 적혀 있다', () => {
  const html = page({ lang: 'ko', osint: OS }), at = html.indexOf('Loud bang'), open = html.lastIndexOf('<details', at)
  assert.ok(open > 0 && html.indexOf('</details>', open) > at); assert.match(html.slice(open, at), /루머/); assert.match(html, /사우디아라비아<\/h1>/)
  assert.doesNotMatch(html, /색 점은/, '나라 화면 지도에는 색 점이 없다'); assert.match(html, /미국 국무부 기준/)
})
test('공격 보도 위치를 목록으로도 적고, 못 찾은 것을 없었다고 하지 않는다', () => {
  const base = { lang: 'ko', siteUrl: SITE, rows: {}, now: NOW, news: [] }, hit = (name, kind) => ({ name, kind, coords: [36.3, 33.5], title: 'Blast <x>', url: 'https://a.net/1', source: 'a.net', at: NOW - H, count: 1 })
  const html = renderIndex({ ...base, strikes: [hit('Damascus', 'land'), hit('Dubai', 'sea'), hit('Riyadh', 'stopped')] })
  for (const w of ['공격이 보도된 곳', '다마스쿠스', '두바이 앞바다', '리야드, 요격', '언론 보도에 나온 도시 기준 · 위치 미검증']) assert.ok(html.includes(w), w)
  assert.ok(renderIndex({ ...base, lang: 'en', strikes: [hit('Damascus', 'land')] }).includes('City named in news reports · location unverified'))
  assert.ok(html.indexOf('공격이 보도된 곳') < html.indexOf('새로 들어온 보도')); assert.doesNotMatch(html, /<x>/)
  assert.match(html, /원 색: 빨강 피격 · 주황 요격\+파편·피해 · 노랑 공격 경보 · 초록 요격·방어\(피해 보도 없음\) · 흰색 공격 보도 없음/); assert.doesNotMatch(renderIndex({ ...base, strikes: [hit('Damascus', 'land')] }), /원 색:/); assert.doesNotMatch(html, /별은/)
  assert.match(renderIndex({ ...base, strikes: [] }), /공격이 없었다는 뜻은 아닙니다/); assert.match(renderIndex({ ...base, news: null, strikes: null }), /공격 보도: 확인 안 됨/)
})
test('시각은 한 도시로 정해 두지 않고, 보는 사람이 고른 나라로 보여 준다', () => {
  const zones = createRequire(import.meta.url)('../server/data/timezones.json'); for (const c of COUNTRIES) assert.doesNotThrow(() => new Intl.DateTimeFormat('ko', { timeZone: zones[c.iso] }), c.iso)
  const html = renderIndex({ lang: 'ko', siteUrl: SITE, now: NOW }), en = renderIndex({ lang: 'en', siteUrl: SITE, now: NOW })
  for (const h of [html, en]) { assert.doesNotMatch(h, /리야드 (오전|오후)|Riyadh \d/); assert.equal((h.match(/<option value="[A-Z]{2}"/g) || []).length, COUNTRIES.length) }
  assert.match(html, /<option value="">내가 있는 나라 고르기<\/option>/); assert.match(html, /<option value="IR" data-tz="Asia\/Tehran">이란<\/option>/); assert.match(html, /aria-label="내가 있는 나라"/); assert.doesNotMatch(html.split('<main')[0].split('class="over"')[1], /(오전|오후) \d|UTC/, '고르기 전에는 어느 곳의 시각도 보여 주지 않는다')
  const order = [...html.matchAll(/<option value="[A-Z]{2}"[^>]*>([^<]+)/g)].map(m => m[1]); assert.deepEqual(order, [...order].sort((a, b) => a.localeCompare(b, 'ko')), '가나다순이라 어느 나라도 앞세우지 않는다'); assert.doesNotMatch(html, /<option[^>]* selected/)
  for (const c of COUNTRIES) assert.match(html, new RegExp(`data-iso="${c.iso}"`))
  assert.doesNotMatch(html, /geolocation|resolvedOptions/); assert.match(renderInfo({ lang: 'ko', key: 'privacy', siteUrl: SITE }), /위치를 추적하지 않습니다/)
})

test('나라 화면은 그 나라 공항에서 언제 비행기가 떴는지 보여 주고, 다른 나라 공격은 찍지 않는다', () => {
  const at = NOW - 60_000, legs = [{ from: 'RUH', to: 'DXB', at, state: 'flown', airline: 'SVA', flight: 'SV 1', proof: 'seen' }, { from: 'RUH', to: 'CAI', at, state: 'flown', airline: 'MSR', flight: 'MS 1', proof: 'seen' }]
  const osint = { ...OS, reportsAt: NOW, strikes: [{ name: 'Damascus', coords: [36.3, 33.5], kind: 'land', url: 'https://a.net/1', title: 'x', source: 'a.net', at }] }
  const html = page({ lang: 'ko', legs, legsAt: NOW, osint })
  assert.match(html, /리야드.*RUH.*1분 전.*2곳/s); assert.match(html, /제다.*확인하지 못했습니다/s); assert.doesNotMatch(html, /class="hit /); assert.match(html, /공격이 없었다는 뜻은 아닙니다/)
  assert.match(page({ lang: 'ko', legs: [], legsAt: null, osint }), /항공 자료를 최근에 받지 못했습니다/)
})
test('공격 보도는 맨 위 빨간 띠로 흐르고, 어디와 언제를 적고, 보도가 없거나 오래되면 띠를 두지 않는다', () => {
  const base = { lang: 'ko', siteUrl: SITE, rows: {}, now: NOW, news: [] }, hit = { name: 'Gaza', kind: 'land', coords: [34.4, 31.5], title: 'Strikes <x> hit', url: 'https://a.net/1', source: 'a.net', at: NOW - 60_000, count: 1 }
  const html = renderIndex({ ...base, strikes: [hit] }), bar = html.slice(html.indexOf('class="alarm"'), html.indexOf('<header'))
  assert.ok(html.indexOf('class="alarm"') > 0 && html.indexOf('class="alarm"') < html.indexOf('<header')); assert.match(bar, /공격 보도/); assert.match(bar, /가자/); assert.match(bar, /1분 전/); assert.match(bar, /Strikes &lt;x&gt; hit/)
  assert.equal((bar.match(/aria-hidden="true"/g) || []).length, 1, '이어 흐르게 한 번 더 적은 것은 읽어 주지 않는다'); assert.match(html, /prefers-reduced-motion/); assert.match(html, /id="hits"/)
  for (const strikes of [[], null]) assert.doesNotMatch(renderIndex({ ...base, strikes }), /class="alarm"/)
})
test('나라 화면의 빨간 띠에는 그 나라 공격 보도만 흐른다', () => {
  const hit = (name, coords) => ({ name, coords, kind: 'land', url: 'https://a.net/1', title: 'x', source: 'a.net', at: NOW - 60_000 }), osint = strikes => ({ ...OS, reportsAt: NOW, strikes })
  assert.match(page({ lang: 'ko', osint: osint([hit('Riyadh', [46.7, 24.7])]) }), /class="alarm"[\s\S]*리야드/); assert.doesNotMatch(page({ lang: 'ko', osint: osint([hit('Damascus', [36.3, 33.5])]) }), /class="alarm"/)
})

test('글자 링크는 늘 밑줄이 있고, 밖으로 나가는 링크에는 표시가 붙는다', () => {
  const css = page({}).match(/<style>([\s\S]*?)<\/style>/)[1]
  for (const s of [/\.news q\{text-decoration:underline/, /\.rows strong\{text-decoration:underline/, /a\[href\^="http"\]::after\{[^}]*background:var\(--out\)/, /\.news a\[href\^="http"\] q::after\{[^}]*background:var\(--out\)/]) assert.match(css, s)
  assert.doesNotMatch(css, /\.go a\{[^}]*text-decoration:none/)
})
test('흐르는 띠는 누구나 멈출 수 있고, 영사콜센터 전화는 손가락으로 누를 만큼 크다', () => {
  const hit = { name: 'Riyadh', kind: 'land', coords: [46.7, 24.7], title: 'x', url: 'https://a.net/1', source: 'a.net', at: NOW - 60_000 }, html = page({ lang: 'ko', osint: { ...OS, reportsAt: NOW, strikes: [hit] } })
  assert.match(html, /<input type="checkbox" id="hold" aria-label="흐름 멈추기">/); assert.match(html, /#hold:checked[^{]*\{[^}]*animation-play-state:paused/); assert.match(html, /class="call" href="tel:/)
})

test('바깥 링크 표시는 사파리에서 상자로 보이던 마스크를 쓰지 않는다', () => { const css = readFileSync(new URL('../server/lib/page.css', import.meta.url), 'utf8'); assert.doesNotMatch(css, /mask:/); assert.equal((css.match(/--out:url/g) || []).length, 3, '밝은 화면, 어두운 화면, 사진 위') })
test('흐르는 띠에도 어느 언론인지 적고, 시각이 무엇인지 밝힌다', () => {
  const hit = { name: 'Riyadh', kind: 'land', coords: [46.7, 24.7], title: 'x', url: 'https://a.net/1', source: 'arabnews.com', at: NOW - 60_000 }, html = renderIndex({ lang: 'ko', siteUrl: SITE, now: NOW, rows: {}, news: [], strikes: [hit] })
  assert.match(html.match(/<div class="alarm">[\s\S]*?<\/div>/)[0], /<time[^>]*>1분 전<\/time>, arabnews\.com/); assert.match(html, /시각은 기사가 뉴스 자료에 들어온 때/)
})

test('검색 제목과 미리보기 제목에는 건수를 넣지 않고, 두 언어 모두 사이트 이름으로 끝낸다', () => {
  const { renderWays } = createRequire(import.meta.url)('../server/lib/routes.js'), { renderBoard } = createRequire(import.meta.url)('../server/lib/board.js')
  const osint = { ...OS, strikes: [{ name: 'Riyadh', kind: 'land', coords: [46.7, 24.7], title: 'x', url: 'https://a.net/1', source: 'a.net', at: NOW - 60_000 }] }
  const pages = [
    renderIndex({ lang: 'ko', siteUrl: SITE, now: NOW, rows: { SA: { advice: 'Level 3: Reconsider Travel', reported: 3, rumor: 2 } }, news: OS.reports, strikes: osint.strikes }),
    renderIndex({ lang: 'en', siteUrl: SITE, now: NOW, rows: { SA: { advice: 'Level 3: Reconsider Travel', reported: 3, rumor: 2 } }, news: OS.reports, strikes: osint.strikes }),
    page({ lang: 'ko', osint }), page({ lang: 'en', osint }),
    renderWays({ lang: 'ko', siteUrl: SITE, legs: [], checkedAt: NOW, now: NOW }), renderWays({ lang: 'en', siteUrl: SITE, legs: [], checkedAt: NOW, now: NOW }),
    renderBoard({ lang: 'ko', siteUrl: SITE, now: NOW }), renderBoard({ lang: 'en', siteUrl: SITE, now: NOW }),
    renderInfo({ lang: 'ko', key: 'privacy', siteUrl: SITE }), renderInfo({ lang: 'en', key: 'privacy', siteUrl: SITE }),
  ]
  for (const html of pages) {
    const title = html.match(/<title>([^<]+)<\/title>/)[1], og = html.match(/property="og:title" content="([^"]*)"/)?.[1]
    for (const s of [title, og].filter(Boolean)) {
      assert.ok(s.endsWith('| MESAFE'), s)
      assert.doesNotMatch(s, /\d+\s*(건|rumor|rumors|보도|reports)/i, `건수를 넣지 않는다: ${s}`)
      assert.doesNotMatch(s, /\b(루머|rumors?)\b/i, `루머를 제목에 넣지 않는다: ${s}`)
    }
  }
  const spa = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8')
  assert.match(spa, /<title>[^<]+\| MESAFE<\/title>/); assert.match(spa, /og:title" content="[^"]+\| MESAFE"/)
  assert.doesNotMatch(spa.match(/<title>([^<]+)<\/title>/)[1], /\d+\s*(건|rumor)/i)
})

test('휴대폰에서는 길 찾기 버튼이 한 줄을 다 쓰고, 위쪽 버튼이 화면 밖으로 나가야 길 찾기 원이 나타나며 텔레그램과 커피 원은 늘 보인다', () => {
  const ko = renderIndex({ lang: 'ko', siteUrl: SITE, botName: 'mesafe_bot', rows: {}, now: NOW, news: [], strikes: [] })
  const en = renderIndex({ lang: 'en', siteUrl: SITE, botName: 'mesafe_bot', rows: {}, now: NOW, news: [], strikes: [] })
  const css = ko.match(/<style>([\s\S]*?)<\/style>/)[1]
  assert.match(css, /@media\(max-width:640px\)\{\.go \.main\{width:100%/)
  assert.match(css, /\.fabs\{position:fixed;right:16px;bottom:calc\(16px \+ env\(safe-area-inset-bottom\)\);z-index:40;display:flex;flex-direction:column;align-items:flex-end;gap:10px\}/)
  assert.match(css, /\.fab\{[^}]*width:48px;height:48px;border-radius:50%/)
  assert.match(css, /\.fab-way:not\(\.on\)\{[^}]*opacity:0[^}]*visibility:hidden/) // 위쪽 길 찾기 버튼이 보이는 동안에는 길 찾기 원만 숨는다
  assert.doesNotMatch(css, /\.fab-tg[^{]*\{[^}]*visibility:hidden/) // 텔레그램 원은 커피 원처럼 늘 보인다
  assert.doesNotMatch(css, /\.fab-tg:not\(\.on\)/)
  assert.match(css, /\.fab-tg\{background:#26a5e4;color:#fff\}/); assert.match(css, /\.fab-tell\{background:#334e68;color:#fff\}/); assert.match(css, /\.fab-coffee\{background:#ffdd00;color:#14213a\}/)
  assert.match(css, /\.fab::after\{content:none!important\}/)
  assert.doesNotMatch(css, /\.fab-tell[^{]*\{[^}]*visibility:hidden/, '제보 원도 늘 보인다')
  const order = ['fab-way', 'fab-tg', 'fab-tell', 'fab-coffee'].map(c => ko.indexOf(`class="fab ${c}`)); assert.ok(order[0] > 0 && order[0] < order[1] && order[1] < order[2] && order[2] < order[3])
  for (const [h, lang, way, tg, tell, coffee] of [[ko, 'ko', '갈 수 있는 길 찾기', '텔레그램 알림 구독', '제보 · 제안하기', '커피 한 잔 보내기'], [en, 'en', 'Find a way out', 'Subscribe on Telegram', 'Tips & ideas', 'Buy me a coffee']]) {
    assert.match(h, new RegExp(`<a class="fab fab-way" data-ev="open_ways" href="/${lang}/ways" aria-label="${way}" title="${way}"`))
    assert.match(h, new RegExp(`<a class="fab fab-tg" data-ev="open_telegram" href="https://t\\.me/mesafe_bot" rel="noopener" aria-label="${tg}" title="${tg}"`))
    const attr = s => s.replace(/&/g, '&amp;')
    assert.match(h, new RegExp(`<a class="fab fab-tell" data-ev="open_tell" href="/${lang}/tell\\?p=/${lang}" aria-label="${attr(tell)}" title="${attr(tell)}"`))
    assert.match(h, new RegExp(`<a class="fab fab-coffee" data-ev="donate" href="https://buymeacoffee\\.com/ainus" rel="noopener" aria-label="${coffee}" title="${coffee}"`))
  }
  assert.match(ko, /w\('\.go \.main','\.fab-way'\)\}<\/script>/); assert.doesNotMatch(ko, /w\('\.go a\[data-ev="open_telegram"\]'/); assert.match(ko, /classList\.toggle\('on',!c\[0\]\.isIntersecting\)\)\.observe\(b\)/)
  assert.match(ko, /<a class="fab fab-tg" data-ev="open_telegram"/); assert.doesNotMatch(ko, /fab-tg on/) // 텔레그램 원은 on 없이도 늘 보인다
  const c = page({ botName: 'mesafe_bot' })
  assert.match(c, /<a class="fab fab-way" data-ev="open_ways" href="\/en\/ways\?from=SA"/); assert.match(c, /<a class="fab fab-tg" data-ev="open_telegram" href="https:\/\/t\.me\/mesafe_bot\?start=SA"/)
  assert.match(c, /<a class="fab fab-tell" data-ev="open_tell" href="\/en\/tell\?p=\/en\/saudi-arabia" aria-label="Tips &amp; ideas"/)
  assert.doesNotMatch(renderIndex({ lang: 'ko', siteUrl: SITE, rows: {}, now: NOW, news: [], strikes: [] }), /<a class="fab fab-tg"/)
  const info = renderInfo({ lang: 'ko', key: 'about', siteUrl: SITE, botName: 'mesafe_bot' })
  assert.match(info, /<a class="fab fab-way on"/); assert.match(info, /<a class="fab fab-tg" data-ev="open_telegram"/); assert.doesNotMatch(info, /fab-tg on/)
  assert.match(info, /<a class="fab fab-tell" data-ev="open_tell" href="\/ko\/tell\?p=\/ko\/about"/)
  const { renderWays } = createRequire(import.meta.url)('../server/lib/routes.js'), ways = renderWays({ lang: 'ko', siteUrl: SITE, legs: [], checkedAt: NOW, now: NOW, botName: 'mesafe_bot' })
  assert.doesNotMatch(ways, /<a class="fab fab-way"/); assert.match(ways, /<a class="fab fab-tg" data-ev="open_telegram"/); assert.match(ways, /<a class="fab fab-coffee"/)
  assert.match(ways, /<a class="fab fab-tell" data-ev="open_tell" href="\/ko\/tell\?p=\/ko\/ways"/)
  // /map SPA: 같은 순서(길 찾기·텔레그램·제보·커피)와 같은 모양의 원 네 개
  const spa = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8'), spaCss = fs.readFileSync(new URL('../src/index.css', import.meta.url), 'utf8')
  const mapOrder = ['fab fab-way', 'fab fab-tg', 'fab fab-tell', 'fab fab-coffee'].map(c => spa.indexOf(`class="${c}`)); assert.ok(mapOrder[0] > 0 && mapOrder[0] < mapOrder[1] && mapOrder[1] < mapOrder[2] && mapOrder[2] < mapOrder[3])
  assert.match(spa, /<a class="fab fab-tg" id="fab-tg" data-ev="open_telegram" href="https:\/\/t\.me\/mesafe_bot" rel="noopener" aria-label="텔레그램 알림 구독" title="텔레그램 알림 구독">/)
  assert.match(spa, /<a class="fab fab-tell" id="fab-tell" data-ev="open_tell" href="\/ko\/tell\?p=\/map" aria-label="제보 · 제안하기" title="제보 · 제안하기">/)
  assert.match(spa, /<a class="fab fab-coffee" id="fab-coffee"/)
  assert.match(spaCss, /\.fab-tg\{background:#26a5e4;color:#fff\}/); assert.match(spaCss, /\.fab-tell\{background:#334e68;color:#fff\}/); assert.match(spaCss, /\.fab-coffee\{background:#ffdd00;color:#14213a\}/)
  assert.match(fs.readFileSync(new URL('../src/planes.js', import.meta.url), 'utf8'), /fabTg: '텔레그램 알림 구독'[\s\S]*fabTell: '제보 · 제안하기'[\s\S]*fabTg: 'Subscribe on Telegram'[\s\S]*fabTell: 'Tips & ideas'/)
  assert.match(fs.readFileSync(new URL('../src/main.js', import.meta.url), 'utf8'), /\[fabTg, t\.fabTg\], \[fabTell, t\.fabTell\]/)
  assert.match(fs.readFileSync(new URL('../src/main.js', import.meta.url), 'utf8'), /fabTell\.href = `\/\$\{lang\}\/tell\?p=\/map`/)
  const dist = new URL('../dist/index.html', import.meta.url)
  if (fs.existsSync(dist)) { const d = fs.readFileSync(dist, 'utf8'); assert.match(d, /class="fab fab-tg"[^>]*data-ev="open_telegram"/); assert.match(d, /class="fab fab-tell"[^>]*data-ev="open_tell"/); assert.match(d, /class="fab fab-coffee"/) }
})

test('제보 · 제안하기 원과 바닥 글 링크가 모든 화면에 있고, 소개와 개인정보 안내도 같은 이름을 쓴다', () => {
  const views = [renderIndex({ lang: 'ko', siteUrl: SITE, rows: {}, now: NOW, news: [], strikes: [] }), page({ lang: 'ko', osint: OS }), renderInfo({ lang: 'ko', key: 'about', siteUrl: SITE }), renderInfo({ lang: 'ko', key: 'privacy', siteUrl: SITE })]
  for (const html of views) assert.equal((html.match(/class="fab fab-tell"/g) || []).length, 1, '모든 글 화면에 제보 원은 하나')
  const ko = page({ lang: 'ko', osint: OS }), en = page({ lang: 'en', osint: OS })
  assert.match(ko, /<a href="\/ko\/tell\?p=\/ko\/saudi-arabia">제보 · 제안하기<\/a>/)
  assert.match(en, /<a href="\/en\/tell\?p=\/en\/saudi-arabia">Tips &amp; ideas<\/a>/)
  assert.match(views[0], /<a href="\/ko\/tell\?p=\/ko">제보 · 제안하기<\/a>/)
  assert.doesNotMatch(ko, /틀린 내용 알리기/); assert.doesNotMatch(en, /Report a mistake/)
  for (const lang of ['ko', 'en']) {
    const about = renderInfo({ lang, key: 'about', siteUrl: SITE }), privacy = renderInfo({ lang, key: 'privacy', siteUrl: SITE })
    assert.match(about, new RegExp(`href="/${lang}/tell">${lang === 'ko' ? '제보 · 제안하기' : 'Tips &amp; ideas'}<\\/a>`))
    assert.ok(privacy.includes('GitHub'), '공개 이슈로 올라간다는 안내는 그대로 둔다')
  }
  assert.match(renderInfo({ lang: 'ko', key: 'privacy', siteUrl: SITE }), /<h2>제보 · 제안하기<\/h2>/)
  assert.match(renderInfo({ lang: 'en', key: 'privacy', siteUrl: SITE }), /<h2>Tips and ideas<\/h2>/)
  const css = ko.match(/<style>([\s\S]*?)<\/style>/)[1]
  assert.match(css, /footer\{padding-bottom:calc\(260px \+ env\(safe-area-inset-bottom\)\)\}/)
  assert.match(css, /\.save button\{[^}]*min-height:48px\}/); assert.match(css, /\.save button\[hidden\]\{display:none\}/)
  assert.match(css, /\.tell button:disabled\{opacity:\.65\}/)
})

test('나라 화면의 공항 목록은 최근 7일 자료라고 적고, 7일이 넘은 비행기는 넣지 않는다', () => {
  const leg = at => ({ from: 'RUH', to: 'DXB', at, state: 'flown', airline: 'SVA', flight: 'SV 1', proof: 'seen' })
  const ko = page({ lang: 'ko', legs: [leg(NOW - 60_000)], legsAt: NOW }), en = page({ lang: 'en', legs: [leg(NOW - 60_000)], legsAt: NOW })
  assert.match(ko, /리야드.*RUH.*1분 전.*1곳/s); assert.match(ko, /최근 7일 자료입니다/); assert.match(en, /From the last 7 days/); assert.doesNotMatch(ko, /48시간|720시간/)
  const old = page({ lang: 'ko', legs: [leg(NOW - 8 * 24 * H)], legsAt: NOW })
  assert.match(old, /리야드[\s\S]*?확인하지 못했습니다/); assert.doesNotMatch(old, /비행 확인/)
})

test('공격 보도 목록과 지도 점은 요격+피해·요격·경보·피격을 상태로 구분해 적는다', () => {
  const base = { lang: 'ko', siteUrl: SITE, rows: {}, now: NOW, news: [] }
  const at = (name, kind, status, title) => ({ name, kind, status, coords: [46.7, 24.7], title, url: 'https://a.net/1', source: 'a.net', at: NOW - H, count: 1 })
  const ko = renderIndex({ ...base, strikes: [at('Riyadh', 'stopped', 'intercepted_damage', 'Two women killed by falling shrapnel from intercepted Houthi missile in Riyadh: Civil Defense'), at('Doha', 'land', 'alert', 'Drone attack alert in Doha')] })
  assert.ok(ko.includes('리야드, 요격 · 피해')); assert.ok(ko.includes('도하, 공격 경보')); assert.ok(ko.includes('class="hit stopped intercepted_damage"')); assert.ok(ko.includes('class="hit land alert"'))
  const en = renderIndex({ ...base, lang: 'en', strikes: [at('Riyadh', 'stopped', 'intercepted_damage', 'x')] })
  assert.ok(en.includes('Riyadh, intercepted · damage')); assert.ok(en.includes('Circle colours: red struck · orange intercepted with shrapnel or damage · yellow attack alert · green intercepted, no damage reported · white no attack reported.'))
  assert.doesNotMatch(renderIndex({ ...base, strikes: [at('Gaza', 'land', 'hit', 'x')] }), /원 색:/, '피격만 있으면 색 설명을 덧붙이지 않는다')
})
