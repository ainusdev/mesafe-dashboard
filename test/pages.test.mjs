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
test('나눈 링크의 미리보기에 실제 숫자가 나오고, 모르면 숫자를 쓰지 않는다', () => {
  const html = page({ lang: 'ko', osint: OS })
  assert.match(html, /og:title" content="사우디아라비아: 언론 보도 1건, 루머 1건/); assert.match(html, /data-ev="share"/); assert.match(html, /Port &lt;closed&gt;/)
  assert.doesNotMatch(page({ lang: 'ko', osint: { ...OS, reportsAt: null } }), /og:title" content="[^"]*0건/)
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
  for (const w of ['공격이 보도된 곳', '다마스쿠스', '두바이 앞바다', '리야드, 요격', '정확한 위치는 알 수 없고', '직접 확인한 내용도 아닙니다']) assert.ok(html.includes(w), w)
  assert.ok(html.indexOf('공격이 보도된 곳') < html.indexOf('새로 들어온 보도')); assert.doesNotMatch(html, /<x>/)
  assert.match(html, /흰 원/); assert.doesNotMatch(renderIndex({ ...base, strikes: [hit('Damascus', 'land')] }), /흰 원/); assert.doesNotMatch(html, /별은/)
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

test('바깥 링크 표시는 사파리에서 상자로 보이던 마스크를 쓰지 않는다', () => { const css = readFileSync(new URL('../server/lib/page.css', import.meta.url), 'utf8'); assert.doesNotMatch(css, /mask:/); assert.equal((css.match(/--out:url/g) || []).length, 4, '밝은 화면, 어두운 화면, 사진 위, 노란 커피 버튼') })
test('흐르는 띠에도 어느 언론인지 적고, 시각이 무엇인지 밝힌다', () => {
  const hit = { name: 'Riyadh', kind: 'land', coords: [46.7, 24.7], title: 'x', url: 'https://a.net/1', source: 'arabnews.com', at: NOW - 60_000 }, html = renderIndex({ lang: 'ko', siteUrl: SITE, now: NOW, rows: {}, news: [], strikes: [hit] })
  assert.match(html.match(/<div class="alarm">[\s\S]*?<\/div>/)[0], /1분 전, arabnews\.com/); assert.match(html, /시각은 기사가 뉴스 자료에 들어온 때/)
})
