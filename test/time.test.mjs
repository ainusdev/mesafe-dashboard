// 보는 동안에도 바뀌는 상대 시각 — 서버가 한 번 적고, 화면의 작은 스크립트가 30초마다 다시 적는다.
import test from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
const require = createRequire(import.meta.url)
const { WORDS, relative, relTag, LIVE } = require('../server/lib/time.js')
const { renderCountry, renderIndex, COUNTRIES } = require('../server/lib/pages.js')
const { renderWays } = require('../server/lib/routes.js')
const NOW = Date.UTC(2026, 11, 26, 12), M = 60_000, H = 3600_000, SITE = 'https://m.test'
const SA = COUNTRIES.find(c => c.iso === 'SA')
const OS = { official: [], reports: [{ level: 'reported', title: 'Report', url: 'https://a.net/1', source: 'reuters.com', outlets: 1, at: NOW - 5 * M, isos: ['SA'] }], officialAt: NOW, reportsAt: NOW }
const hit = { name: 'Riyadh', kind: 'land', coords: [46.7, 24.7], title: 'x', url: 'https://a.net/1', source: 'a.net', at: NOW - 5 * M, count: 1 }
const leg = (from, to, extra = {}) => ({ from, to, flight: 'XX 1', airline: 'UAE', at: NOW - H, proof: 'airport', state: 'flown', ...extra })
const TIMES = /<time datetime="([^"]+)" data-rel>([^<]*)<\/time>/g
const script = LIVE.match(/^<script>([\s\S]*)<\/script>$/)[1]

// 화면에 깔린 스크립트를 가짜 문서와 가짜 시계에서 돌린다.
function run(html, lang, now) {
  const els = [...html.matchAll(TIMES)].map(m => ({ datetime: m[1], textContent: m[2], getAttribute: n => (n === 'datetime' ? m[1] : null) }))
  const clock = { now }, RealDate = Date
  function FakeDate(...a) { return a.length ? new RealDate(...a) : new RealDate(clock.now) }
  FakeDate.now = () => clock.now; FakeDate.parse = RealDate.parse
  let interval = null, listeners = {}
  const document = { documentElement: { lang }, hidden: false, querySelectorAll: sel => (sel === 'time[data-rel]' ? els : []) }
  new Function('document', 'setInterval', 'addEventListener', 'Date', script)(document, (fn, ms) => { interval = { fn, ms } }, (t, fn) => { listeners[t] = fn }, FakeDate)
  return { els, clock, interval, listeners }
}

test('상대 시각은 방금 전에서 멈추고, 앞선 시각도 방금 전이며, 하루가 지나면 UTC 날짜다', () => {
  const { ko, en } = WORDS
  assert.equal(relative(NOW, NOW, ko), '방금 전')
  assert.equal(relative(NOW - 29_000, NOW, ko), '방금 전')
  assert.equal(relative(NOW + 5 * M, NOW, ko), '방금 전', '시계가 어긋나 앞선 시각')
  assert.equal(relative(NOW - 30_000, NOW, ko), '1분 전')
  assert.equal(relative(NOW - 59 * M, NOW, ko), '59분 전')
  assert.equal(relative(NOW - H, NOW, ko), '1시간 전'); assert.equal(relative(NOW - 23 * H, NOW, ko), '23시간 전')
  assert.equal(relative(NOW - 24 * H, NOW, ko), '2026-12-25')
  assert.equal(relative(NOW + M, NOW, en), 'just now'); assert.equal(relative(NOW - 5 * M, NOW, en), '5 min ago'); assert.equal(relative(NOW - 3 * H, NOW, en), '3 h ago')
  assert.equal(relTag(NOW - 3 * M, NOW, ko), `<time datetime="2026-12-26T11:57:00.000Z" data-rel>3분 전</time>`)
})

test('글 페이지의 시각은 <time datetime>으로 나오고, 30초마다 다시 적는 스크립트가 함께 실린다', () => {
  const country = renderCountry({ country: SA, lang: 'ko', fires: [], airports: [], checkedAt: NOW - 10 * M, now: NOW, siteUrl: SITE, osint: { ...OS, strikes: [hit] } })
  assert.match(country, new RegExp(`<time datetime="${new Date(NOW - 5 * M).toISOString()}" data-rel>5분 전</time>`))
  assert.match(country, new RegExp(`<time datetime="${new Date(NOW - 10 * M).toISOString()}" data-rel>10분 전</time> 확인 \\(NASA FIRMS\\)`))
  assert.match(country, /querySelectorAll\('time\[data-rel\]'\)/); assert.match(country, /setInterval\(t,30000\)/)
  const index = renderIndex({ lang: 'en', siteUrl: SITE, rows: {}, now: NOW, news: OS.reports, strikes: [hit] })
  assert.match(index, new RegExp(`<time datetime="${new Date(NOW - 5 * M).toISOString()}" data-rel>5 min ago</time>`))
  const ways = renderWays({ lang: 'ko', siteUrl: SITE, legs: [leg('DXB', 'HKG', { flight: 'EK 382' }), leg('HKG', 'ICN', { airline: 'KAL', flight: 'KE 2012' })], checkedAt: NOW, now: NOW, levels: { AE: 3, KR: 0 }, from: 'AE', to: 'KR' })
  assert.match(ways, new RegExp(`<time datetime="${new Date(NOW - H).toISOString()}" data-rel>1시간 전</time>`))
  const en = renderCountry({ country: SA, lang: 'en', fires: [], airports: [], checkedAt: NOW - 10 * M, now: NOW, siteUrl: SITE, osint: { ...OS, strikes: [hit] } })
  assert.match(en, /<time[^>]*>5 min ago<\/time>/); assert.match(en, /Checked <time[^>]*>10 min ago<\/time> \(NASA FIRMS\)/)
})

test('화면을 보는 동안 스크립트가 글자를 다시 적고, 언어와 앞선 시각, 날짜를 지킨다', () => {
  const html = renderCountry({ country: SA, lang: 'ko', fires: [], airports: [], checkedAt: NOW - 10 * M, now: NOW, siteUrl: SITE, osint: { ...OS, strikes: [hit] } })
  const { els, clock, interval } = run(html, 'ko', NOW)
  assert.ok(els.length >= 4); assert.equal(interval.ms, 30000)
  const text = iso => els.find(e => e.datetime === iso).textContent
  assert.equal(text(new Date(NOW - 5 * M).toISOString()), '5분 전')
  clock.now = NOW + 10 * M; interval.fn()
  assert.equal(text(new Date(NOW - 5 * M).toISOString()), '15분 전'); assert.equal(text(new Date(NOW - 10 * M).toISOString()), '20분 전')
  clock.now = NOW + 2 * H; interval.fn()
  assert.equal(text(new Date(NOW - 5 * M).toISOString()), '2시간 전')
  clock.now = NOW + 30 * H; interval.fn()
  assert.equal(text(new Date(NOW - 5 * M).toISOString()), '2026-12-26')
  // 시계가 어긋나 시각이 앞서면 방금 전에서 멈춘다
  const ahead = run(`<time datetime="${new Date(NOW + 5 * M).toISOString()}" data-rel>x</time>`, 'ko', NOW)
  assert.equal(ahead.els[0].textContent, '방금 전')
  // 영어 화면은 <html lang>을 따라 영어로 적는다
  const en = run(html.replace('lang="ko"', 'lang="en"'), 'en', NOW + 10 * M)
  assert.equal(en.els.find(e => e.datetime === new Date(NOW - 5 * M).toISOString()).textContent, '15 min ago')
  // 화면이 다시 보일 때도 바로 맞춘다
  const back = run(html, 'ko', NOW + 20 * M)
  back.clock.now = NOW + 30 * M; back.listeners.visibilitychange()
  assert.equal(back.els.find(e => e.datetime === new Date(NOW - 5 * M).toISOString()).textContent, '35분 전')
})
