import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { createRequire } from 'node:module'
const require = createRequire(import.meta.url)
const B = require('../server/lib/borders.js'), DATA = require('../server/data/borders.json'), REGION = require('../server/data/countries.json').map(c => c.iso)

const NOW = Date.UTC(2026, 11, 26, 12), H = 3600_000
const leg = (from, to, extra = {}) => ({ from, to, flight: 'XX 1', airline: 'UAE', at: NOW - H, proof: 'airport', state: 'flown', ...extra })
const pairs = [{ a: 'SA', b: 'AE', posts: [{ en: 'Al Batha', at: [51.6, 24.1] }] }, { a: 'SA', b: 'YE', posts: [{ en: 'Tuwal', at: [42.9, 16.5] }] }, { a: 'AZ', b: 'IR', posts: [{ en: 'Astara', at: [48.8, 38.4] }] }, { a: 'BH', b: 'SA', posts: [{ at: [50.3, 26.2] }] }]
const levels = { SA: 3, AE: 3, BH: 3, YE: 4, AZ: 3, IR: 4 }
const uk = (...body) => ({ public_updated_at: '2026-12-15T10:00:00Z', details: { parts: [{ title: 'x', body: body.join('') }] } })
const say = (iso, ...body) => B.noticesOf(iso, iso.toLowerCase(), uk(...body))
const out = (o = {}) => B.waysOut({ from: 'SA', to: ['ICN'], legs: [], now: NOW, levels, pairs, notices: [], ...o })

test('육로로 나간 이웃 나라에서 한국까지 뜬 비행기가 있으면 이어서 보여 준다', () => {
  const [w, ...rest] = out({ legs: [leg('DXB', 'HKG'), leg('HKG', 'ICN')] })
  assert.equal(rest.length, 0); assert.equal(w.to, 'AE'); assert.equal(w.land.posts[0].en, 'Al Batha'); assert.equal(w.air.length, 0); assert.deepEqual(w.onward.map(l => l.to), ['HKG', 'ICN'])
})
test('이웃 나라까지 뜬 비행기도 함께 보여 주고, 내린 공항에서 이어지는 편을 먼저 고른다', () => {
  const [w] = out({ legs: [leg('JED', 'DXB', { at: NOW - 60_000 }), leg('AUH', 'ICN'), leg('DXB', 'ICN')] })
  assert.deepEqual(w.air.map(l => l.to), ['DXB']); assert.equal(w.onward[0].from, 'DXB'); assert.ok(w.land)
})
test('더 위험한 나라, 단계를 모르는 나라, 닫혔다고 안내된 국경으로는 보내지 않는다', () => {
  assert.deepEqual(out({ legs: [leg('ADE', 'ICN')] }), []); assert.deepEqual(out({ legs: [leg('DXB', 'ICN')], levels: { SA: 3 } }), [])
  assert.deepEqual(out({ legs: [leg('DXB', 'ICN')], notices: say('SA', '<p>The land border with the United Arab Emirates is closed.</p>') }), [])
})
test('이웃 나라에서 목적지까지 길이 없으면 있다고 하지 않는다', () => { assert.deepEqual(out({ legs: [leg('JED', 'DXB')] }), []) })

test('국경 안내는 정부 글에 적힌 그대로만 읽는다', () => {
  const state = (from, to, notices) => B.statusOf(from, to, notices, pairs).state
  assert.equal(state('SA', 'AE', []), 'unknown')
  assert.equal(state('SA', 'AE', say('SA', '<p>All land borders are open.</p>')), 'open')
  assert.equal(state('SA', 'AE', say('SA', '<p>The land border with UAE is open.</p><p>The border with Yemen is closed.</p>')), 'open')
  assert.equal(state('SA', 'YE', say('SA', '<p>The land border with UAE is open.</p><p>The border with Yemen is closed.</p>')), 'closed')
  assert.equal(state('SA', 'AE', say('SA', '<p>Check if the border with the UAE is open.</p>')), 'unknown', '조건을 단 말은 열렸다는 말이 아니다')
  assert.equal(state('SA', 'AE', say('AE', '<p>The border with Saudi Arabia is closed.</p>')), 'closed', '이웃 나라 글도 읽는다')
  assert.equal(state('SA', 'AE', [...say('SA', '<p>The Al Batha crossing is open.</p>'), ...say('AE', '<p>The border with Saudi Arabia is closed.</p>')]), 'mixed')
  assert.equal(state('IR', 'AZ', say('AZ', '<h3>Entering Azerbaijan across the land border from Iran</h3><p>Entry into Azerbaijan from Iran remains prohibited.</p>')), 'closed', '제목에 국경이 있으면 그 아래 문장도 국경 이야기다')
  assert.equal(state('SA', 'AE', say('SA', '<p>Embassies in the UAE are closed on Friday.</p>')), 'unknown')
})
test('다른 나라 국경 이야기를 이 국경 이야기로 읽지 않는다', () => {
  const three = [{ a: 'JO', b: 'SA', posts: [{ at: [1, 1] }] }, { a: 'IQ', b: 'JO', posts: [{ at: [1, 1] }] }], n = say('JO', '<p>The following three land border crossings between Jordan with Saudi Arabia are open 24 hours a day.</p>')
  assert.equal(B.statusOf('JO', 'SA', n, three).state, 'open'); assert.equal(B.statusOf('JO', 'IQ', n, three).state, 'unknown')
})
test('원문 문장, 출처, 날짜를 함께 준다', () => {
  const [q] = B.statusOf('SA', 'AE', say('SA', '<p>All land borders are open.</p>'), pairs).quotes
  assert.equal(q.text, 'All land borders are open.'); assert.equal(q.url, 'https://www.gov.uk/foreign-travel-advice/sa'); assert.equal(q.at, Date.UTC(2026, 11, 15, 10))
})
test('이웃 나라 단계는 미국 정부 목록에서 읽는다', () => {
  assert.deepEqual(B.levelsIn('<item><title>Armenia - Level 2: Exercise Increased Caution</title></item><item><title>Nowhere - Level 9: x</title></item>'), { AM: 2 })
})
test('국경 자료는 공개 지도에서 만들었고, 중동 나라마다 있다. 코드에는 나라를 적지 않는다', () => {
  assert.match(DATA.made, /^\d{4}-\d\d-\d\d$/); assert.ok(DATA.pairs.every(p => p.a < p.b && p.posts.length && p.posts.every(x => x.at.length === 2)))
  for (const iso of REGION.filter(i => i !== 'QA' || true)) assert.ok(DATA.pairs.some(p => p.a === iso || p.b === iso), iso)
  for (const f of ['server/lib/borders.js', 'scripts/borders.mjs']) assert.doesNotMatch(fs.readFileSync(f, 'utf8'), /['"`](?:SA|AE|BH|QA|KW|OM|YE|JO|IL|LB|SY|IQ|IR|TR|AM|AZ|GE)['"`]/)
})
test('자료를 못 받으면 예전 안내를 쓰지 않는다', async () => {
  let now = NOW, down = false
  const get = async url => { if (down) throw new Error('down'); return url.includes('rss') ? '<item><title>Armenia - Level 2: x</title></item>' : url.endsWith('foreign-travel-advice') ? { links: { children: [{ details: { country: { name: 'Saudi Arabia', slug: 'saudi-arabia' } } }] } } : uk('<p>All land borders are open.</p>') }
  const b = B.createBorders({ get, clock: () => now }); await b.refresh()
  assert.equal(b.state().levels.AM, 2); assert.ok(b.state().notices.length)
  down = true; now += 48 * H; await b.refresh().catch(() => {}); assert.deepEqual(b.state(), { levels: {}, notices: [] })
})
const { renderWays } = require('../server/lib/routes.js')
const show = (o = {}) => renderWays({ lang: 'ko', siteUrl: 'https://m.test', legs: [leg('JED', 'DXB', { at: NOW - 60_000 }), leg('DXB', 'HKG'), leg('HKG', 'ICN')], checkedAt: NOW, now: NOW, levels: { SA: 3, AE: 3, JO: 3, QA: 3 }, from: 'SA', to: 'KR', notices: B.noticesOf('JO', 'jordan', uk('<p>The land border crossings between Jordan and Saudi Arabia are open 24 hours a day.</p>')), ...o })
test('바로 가는 길이 없으면 이웃 나라로 어떻게 나가는지와 그다음 비행기를 차례로 보여 준다', () => {
  const html = show(), i = s => { const n = html.indexOf(s); assert.ok(n > 0, s); return n }
  assert.ok(i('가는 길</h2>') < i('경유 2회</em><h3>아랍에미리트로 나가기')); assert.match(html, /제다 <small>JED<\/small> → 두바이/); assert.match(html, /육로[\s\S]*Al Ghuwaifat/); assert.match(html, /열렸는지 확인 안 됨/)
  assert.match(html, /href="https:\/\/www\.google\.com\/maps\/dir\/\?api=1&amp;destination=24\.\d+,51\.\d+"/); assert.match(html, /두바이 <small>DXB<\/small> → 홍콩 <small>HKG<\/small> → 인천/)
})
test('이어지는 비행기가 없는 이웃도 국경은 알려 주고, 정부 글 원문과 날짜를 붙인다', () => {
  const html = show(), at = html.indexOf('육로로 넘어가는 국경'), land = html.slice(at)
  assert.ok(at > 0); assert.match(land, /요르단[\s\S]*Al Mudawara[\s\S]*열려 있다고 안내됨[\s\S]*open 24 hours a day[\s\S]*영국 외교부, 12월 15일/); assert.match(land, /차를 가지고 나갈 수 있는지/)
  assert.doesNotMatch(land, /예멘|이라크/, '더 위험한 나라로는 안내하지 않는다')
})
test('직항이나 한 번 갈아타는 길이 있으면 이웃 나라를 거치라고 하지 않는다', () => { const html = show({ legs: [leg('JED', 'ICN')] }); assert.doesNotMatch(html, /로 나가기</); assert.match(html, /직항<\/em>/) })
test('국경 안내 문장은 밖에서 온 글이라 그대로 실행되지 않는다', () => { const n = [{ iso: 'JO', head: '', text: 'The border with Saudi Arabia is open <img src=x onerror=1>', url: 'https://www.gov.uk/x', at: NOW }]; assert.doesNotMatch(show({ notices: n }), /<img src=x/) })
test('오래된 열림 안내는 오래됐다고 하고, 닫힘 안내는 오래돼도 그대로 믿는다', () => {
  const late = NOW + 200 * 24 * H, st = (txt, now) => B.statusOf('SA', 'AE', say('SA', txt), pairs, now).state
  assert.equal(st('<p>All land borders are open.</p>', NOW), 'open'); assert.equal(st('<p>All land borders are open.</p>', late), 'old'); assert.equal(st('<p>The border with UAE is closed.</p>', late), 'closed')
})
test('같은 문장은 한 번만 옮기고, 갈 수 있는 곳은 방법별로 묶는다', () => {
  const n = ['JO', 'SA'].map(iso => ({ iso, head: '', text: 'The border between Jordan and Saudi Arabia is open.', url: `https://www.gov.uk/${iso}`, at: NOW }))
  assert.equal(B.statusOf('SA', 'JO', n, undefined, NOW).quotes.length, 1)
  const html = show({ to: '' }); assert.match(html, /<dt>경유 2회<\/dt><dd class="go"><a href="\/ko\/ways\?from=SA&amp;to=KR">한국<\/a>/)
})
test('길은 경유 횟수로 적고, 육로로 시작하면 육로라고 적는다', () => {
  assert.match(show(), /경유 2회<\/em><h3>아랍에미리트로/); assert.match(show({ legs: [leg('DXB', 'HKG'), leg('HKG', 'ICN')] }), /육로 \+ 경유 1회<\/em><h3>아랍에미리트로/); assert.match(show({ legs: [leg('DXB', 'ICN')] }), /육로 \+ 직항<\/em>/)
  assert.match(show({ legs: [leg('JED', 'AUH'), leg('DXB', 'ICN')] }), /아부다비에서 두바이까지는 따로 이동해야 합니다/, '내린 곳과 다음 비행기가 뜨는 곳이 다르면 알린다')
})
test('아무것도 안 골랐을 때도 이웃 나라를 거쳐 한국에 가는 나라까지 경유 횟수로 보여 준다', () => {
  const html = show({ from: '', to: '' }); assert.match(html, /<dt>경유 1회<\/dt><dd class="go"><a href="\/ko\/ways\?from=AE&amp;to=KR">/); assert.match(html, /<dt>경유 2회<\/dt><dd class="go">(?:<a [^>]*>[^<]*<\/a>)*<a href="\/ko\/ways\?from=SA&amp;to=KR">/)
})
test('뒤로 가면 고르기 전 모습으로 돌려놓는다', () => assert.match(show(), /pageshow[^]*persisted/))
test('기억해 둔 나라가 있으면 이름만 채우지 않고 그 나라 결과로 간다', () => { const js = show({ from: '', to: '' }).match(/<script>\{const \$[^]*?<\/script>/)[0]; assert.match(js, /localStorage\.mesafeMe[^]*location\.replace\(/) })
