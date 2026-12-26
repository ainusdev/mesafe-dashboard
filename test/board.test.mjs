// 현황판 — 사무실 큰 화면에 하루 종일 띄운다. 누르지 않아도 스스로 새로 고친다.
import test from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
const require = createRequire(import.meta.url), { renderBoard } = require('../server/lib/board.js'), COUNTRIES = require('../server/data/countries.json'), { BOARD, renderMap } = require('../server/lib/map.js')
const NOW = Date.UTC(2026, 11, 26, 12), M = 60_000, hit = { name: 'Riyadh', kind: 'land', coords: [46.7, 24.7], title: 'Missile hits Riyadh <b>', url: 'https://a.net/1', source: 'a.net', at: NOW - 5 * M }
const rows = Object.fromEntries(COUNTRIES.map(c => [c.iso, { advice: 'Level 3: Reconsider Travel', reported: 4, rumor: 1 }]))
const board = (o = {}) => renderBoard({ lang: 'ko', siteUrl: 'https://m.test', now: NOW, rows, strikes: [hit], ways: { SA: '육로 + 경유 1회' }, waysKnown: true, ...o })
test('한 화면에 지도, 공격 보도, 14개 나라 단계와 한국까지 가는 길, 영사콜센터가 다 있다', () => {
  const html = board(); for (const c of COUNTRIES) assert.ok(html.includes(`>${c.name.ko}<`), c.name.ko)
  assert.match(html, /<svg/); assert.match(html, /리야드/); assert.match(html, /3단계 여행 재검토/); assert.match(html, /육로 \+ 경유 1회/); assert.match(html, /\+82-2-3210-0404/); assert.match(html, /공식 경보가 아닙니다/); assert.doesNotMatch(html, /<b> /, '제목을 그대로 넣지 않는다')
})
test('길 자료가 오래됐으면 길이 없다고 하지 않고 확인 안 됨이라고 한다', () => {
  assert.match(board({ waysKnown: false }), /data-iso="YE"[\s\S]*?확인 안 됨/); assert.match(board(), /data-iso="YE"[\s\S]*?찾지 못함/); assert.doesNotMatch(board({ waysKnown: false }), /찾지 못함/)
})
test('공격 보도가 없거나 뉴스를 못 받았으면 그렇다고 적는다', () => { assert.match(board({ strikes: [] }), /공격이 없었다는 뜻은 아닙니다/); assert.match(board({ strikes: null }), /공격 보도: 확인 안 됨/) })
test('글자 크기는 화면 크기를 따라가고, 고정 크기를 쓰지 않는다', () => {
  const css = board().match(/<style>([\s\S]*?)<\/style>/)[1]; assert.match(css, /--u:min\(1vw,1\.78vh\)/); assert.doesNotMatch(css.replace(/\.(?:map|hit) text\{[^}]*\}/g, ''), /font-size:\s*[\d.]+px/, '지도 안 글자만 지도와 같이 커지는 단위를 쓴다'); assert.match(css, /overflow:hidden/)
})
test('스스로 새로 고치고, 못 받으면 얼마나 오래된 화면인지 알린다', () => { const html = board(); assert.match(html, /fetch\(location\.href/); assert.match(html, new RegExp(`data-at="${NOW}"`)); assert.match(html, /분 전 자료입니다/); assert.match(html, /wakeLock/) })
test('화면이 아무리 길쭉해도 14개 나라가 지도에서 잘리지 않는다', () => {
  const [x, y, w, h] = BOARD.core; for (const c of COUNTRIES) for (const p of c.polys.flat(2)) { const [a, b] = BOARD.at(p); assert.ok(a >= x && a <= x + w && b >= y && b <= y + h, c.iso) }
  assert.match(renderMap({ view: BOARD, lang: 'ko', now: NOW, countries: COUNTRIES, labels: true }), new RegExp(`viewBox="${BOARD.core.join(' ')}" preserveAspectRatio="xMidYMid meet"`))
  for (const aspect of [.6, 1.2, 1.78, 3]) { const W = Math.max(w, h * aspect), H = Math.max(h, w / aspect); assert.ok(x + w / 2 - W / 2 >= 0 && x + w / 2 + W / 2 <= BOARD.w, `옆이 비는 모양 ${aspect}`); assert.ok(y + h / 2 - H / 2 >= 0 && y + h / 2 + H / 2 <= BOARD.h, `위아래가 비는 모양 ${aspect}`) }
})
test('실제 서버처럼 붙여도 열린다', async () => {
  const express = createRequire(new URL('../server/lib/pages.js', import.meta.url))('express'), { mountBoard } = require('../server/lib/board.js'), app = express()
  mountBoard(app, () => ({ fires: [], firesCheckedAt: 0, osint: { official: [], reports: [], reportsAt: Date.now(), strikes: [] } }), () => ({ legs: [], checkedAt: Date.now(), levels: {}, notices: [] }), { siteUrl: 'https://m.test' })
  const s = app.listen(0, '127.0.0.1'); await new Promise(r => s.once('listening', r))
  try { for (const l of ['ko', 'en']) { const r = await fetch(`http://127.0.0.1:${s.address().port}/${l}/board`); assert.equal(r.status, 200); assert.equal((await r.text()).includes('찾지 못함'), l === 'ko') } } finally { s.close() }
})
test('PC 에서는 첫 화면이 지도와 상황판으로 나란히 서고, 아주 큰 화면에서는 통째로 커진다', () => {
  const { renderIndex, renderCountry } = require('../server/lib/pages.js'), html = renderIndex({ lang: 'ko', siteUrl: 'https://m.test' }), css = html.match(/<style>([\s\S]*?)<\/style>/)[1]
  assert.match(html, /href="\/ko\/board">큰 화면 현황판</); assert.match(css, /@media\(min-width:1100px\)\{[^@]*grid-template-columns/); assert.match(css, /@media\(min-width:3400px\)\{:root\{--z:/); assert.doesNotMatch(css.replace(/--vh:[^;}]*/g, ''), /\d(?:vh)\b/, '확대해도 맞게 --vh 만 쓴다')
  assert.match(renderCountry({ country: COUNTRIES[0], lang: 'ko', fires: [], airports: [], checkedAt: 0, now: NOW, siteUrl: 'https://m.test', osint: { official: [], reports: [] } }), /<div class="cols"><section>/)
})
test('현황판 길 안내는 기본 기간(7일)을 적고, 48시간을 말하지 않는다', () => {
  const html = board(); assert.match(html, /최근 7일 동안 뜬 비행기와 국경 자료 기준/); assert.doesNotMatch(html, /48시간/)
})
