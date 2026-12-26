import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
const require = createRequire(import.meta.url)
const { hongKongLegs, seenLegs, addLegs, findWays, departures, DEFAULT_HOURS } = require('../server/lib/legs.js'), { renderWays, mountWays } = require('../server/lib/routes.js'), { resolve, suggest } = require('../server/lib/places.js'), CONFIG = require('../server/data/routes.json')

const NOW = Date.UTC(2026, 11, 26, 12), H = 3600_000
const hk = (list, date = '2026-12-26') => [{ date, list }]
const row = (no, airline, ends, status, time = '14:45') => ({ time, flight: [{ no, airline }], ...ends, status })
const leg = (from, to, extra = {}) => ({ from, to, flight: 'XX 1', airline: 'UAE', at: NOW - H, proof: 'airport', state: 'flown', ...extra })

test('홍콩공항에 도착한 편은 실제로 뜬 길로 센다', () => {
  const [l] = hongKongLegs(hk([row('EK 382', 'UAE', { origin: ['DXB'] }, 'At gate 15:01')]), true)
  assert.deepEqual(l, { from: 'DXB', to: 'HKG', flight: 'EK 382', airline: 'UAE', at: Date.UTC(2026, 11, 26, 7, 1), proof: 'airport', state: 'flown', late: 16 })
})
test('들렀다 오는 편은 구간마다 나눈다', () => {
  assert.deepEqual(hongKongLegs(hk([row('EK 384', 'UAE', { origin: ['DXB', 'BKK'] }, 'At gate 18:40', '17:40')]), true).map(l => [l.from, l.to]), [['DXB', 'BKK'], ['BKK', 'HKG']])
})
test('자정을 넘긴 시각은 적힌 날짜를 쓴다', () => {
  const [l] = hongKongLegs(hk([row('ZE 862', 'ESR', { destination: ['ICN'] }, 'Dep 23:59 (25/12/2026)', '00:05')]), false)
  assert.equal(l.at, Date.UTC(2026, 11, 25, 15, 59)); assert.equal(l.late, 0)
})
test('아직 안 뜬 편은 길로 세지 않고, 결항은 결항이라고 적는다', () => {
  const legs = hongKongLegs(hk([row('EK 1', 'UAE', { origin: ['DXB'] }, ''), row('EK 2', 'UAE', { origin: ['DXB'] }, 'Est at 21:53'), row('EK 3', 'UAE', { origin: ['DXB'] }, 'Cancelled')]), true)
  assert.deepEqual(legs.map(l => [l.flight, l.state]), [['EK 3', 'cancelled']])
})

const table = { KAL952: ['OMDB', 'RKSI'], UAE384: ['OMDB', 'VTBS', 'VHHH'] }
const plane = (flight, lat, lon, track, extra = {}) => ({ flight, lat, lon, track, alt_baro: 35000, seen_pos: 3, t: 'B77W', ...extra })
test('노선표에 있고, 그 길 위에서 그쪽으로 가는 비행기만 센다', () => {
  const at = list => seenLegs(list, table, NOW).map(l => `${l.from}-${l.to}`)
  assert.deepEqual(at([plane('KAL952 ', 37.5, 124.5, 90)]), ['DXB-ICN'])
  assert.deepEqual(at([plane('KAL952', 30, 80, 250)]), [], '반대로 가는 비행기')
  assert.deepEqual(at([plane('KAL952', 5, 100, 60)]), [], '길에서 먼 비행기')
  assert.deepEqual(at([plane('KAL999', 37.5, 124.5, 90)]), [], '노선을 모르는 비행기')
  assert.deepEqual(at([plane('KAL952', 25.2, 55.4, 90, { alt_baro: 'ground' })]), [], '땅에 있는 비행기')
  assert.deepEqual(at([plane('KAL952', 37.5, 124.5, 90, { seen_pos: 900 })]), [], '오래된 위치')
  assert.deepEqual(at([plane('UAE384', 19, 107, 60)]), ['BKK-HKG'])
})

test('직항이 있으면 직항을, 갈아타는 길은 두 구간이 모두 확인될 때만 보여 준다', () => {
  const legs = [leg('DXB', 'HKG'), leg('HKG', 'ICN'), leg('DOH', 'HKG'), leg('DXB', 'ICN', { proof: 'seen' }), leg('DXB', 'BKK')]
  const w = findWays({ from: 'AE', to: 'KR', legs, now: NOW })
  assert.deepEqual(w.direct.map(x => x.map(l => `${l.from}-${l.to}`)), [['DXB-ICN']])
  assert.deepEqual(w.stops.map(x => x.map(l => `${l.from}-${l.to}`)), [['DXB-HKG', 'HKG-ICN']])
})
test('결항된 편과 기간 밖의 편은 길의 근거로 쓰지 않는다', () => {
  const w = findWays({ from: 'AE', to: 'KR', legs: [leg('DXB', 'ICN', { state: 'cancelled' }), leg('AUH', 'ICN', { at: NOW - 169 * H })], now: NOW })
  assert.equal(w.direct.length, 0); assert.equal(w.cancelled.length, 1)
})
test('여행 금지인 나라를 거치는 길은 권하지 않는다', () => {
  assert.equal(findWays({ from: 'AE', to: 'KR', legs: [leg('DXB', 'IKA'), leg('IKA', 'ICN')], now: NOW, levels: { IR: 4 } }).stops.length, 0)
})
test('이웃 나라로 나가는 길은 덜 위험한 나라부터 보여 준다', () => {
  const w = findWays({ from: 'AE', to: 'near', legs: [leg('DXB', 'BGW'), leg('DXB', 'MCT'), leg('DXB', 'AUH'), leg('DXB', 'HKG')], now: NOW, levels: { IQ: 4, OM: 2 } })
  assert.deepEqual(w.near.map(l => l.to), ['MCT'])
})
test('같은 길은 가장 최근 것 하나만 남기고, 30일을 넘은 것은 버린다', () => {
  const kept = addLegs([leg('DXB', 'HKG', { at: NOW - 5 * H }), leg('AUH', 'HKG', { at: NOW - 721 * H }), leg('DOH', 'HKG', { at: NOW - 60 * H })], [leg('DXB', 'HKG', { at: NOW - H })], NOW)
  assert.deepEqual(kept.map(l => [l.from, l.at]), [['DOH', NOW - 60 * H], ['DXB', NOW - H]])
})

const draw = (over = {}) => renderWays({ lang: 'ko', siteUrl: 'https://x.test', legs: [], checkedAt: NOW - H, now: NOW, levels: {}, ...over })
test('아무 나라도 미리 고르지 않는다', () => assert.doesNotMatch(draw(), /<option value="[A-Za-z]+"[^>]* selected/))
test('못 찾았을 때 비행기가 없다고 하지 않는다', () => {
  const html = draw({ from: 'AE', to: 'KR' })
  assert.match(html, /비행기가 없다는 뜻은 아닙니다/); assert.match(html, /tel:\+82-2-3210-0404/)
})
test('자료를 오래 못 받았으면 길이 없다고 하지 않고 확인 안 됨이라고 한다', () => assert.match(draw({ from: 'AE', to: 'KR', checkedAt: NOW - 5 * H }), /확인 안 됨/))
test('길마다 근거와 언제 확인했는지를 적는다', () => {
  const html = draw({ from: 'AE', to: 'KR', legs: [leg('DXB', 'HKG', { flight: 'EK 382', late: 45 }), leg('HKG', 'ICN', { airline: 'KAL', flight: 'KE 2012' })] })
  assert.match(html, /두바이.*홍콩.*인천/s); assert.match(html, /EK 382/); assert.match(html, /1시간 전/); assert.match(html, /45분 늦/); assert.match(html, /홍콩공항/); assert.match(html, /좌석/)
})
test('수신기가 적은 나라는 그렇다고 밝힌다', () => { assert.match(draw({ from: 'IR', to: 'KR' }), /이란에는 비행기 신호를 받는 곳이 적어/); assert.doesNotMatch(draw({ from: 'AE', to: 'KR' }), /신호를 받는 곳이 적어/) })
test('주소에 이상한 값을 넣어도 화면에 나오지 않는다', () => assert.doesNotMatch(draw({ from: '<script>x', to: '"><i>x' }), /<script>x|"><i>x/))
test('사람이 탈 수 없는 화물기, 군용기, 모르는 항공사는 길의 근거로 쓰지 않는다', () => {
  const t = { KAL9314: ['VHHH', 'RKSI'], KAL607: ['VHHH', 'RKSI'], CPA3280: ['VHHH', 'RKSI'], BOX715: ['VHHH', 'RKSI'] }
  const n = (flight, extra) => seenLegs([plane(flight, 30, 121, 20, { t: 'B77W', ...extra })], t, NOW).length
  assert.equal(n('KAL607'), 1)
  assert.equal(n('KAL9314'), 0, '화물편 번호'); assert.equal(n('CPA3280'), 0, '화물편 번호'); assert.equal(n('BOX715'), 0, '화물 항공사')
  assert.equal(n('KAL607', { t: 'B77L' }), 0, '화물기로 많이 쓰는 기종'); assert.equal(n('KAL607', { t: undefined }), 0, '기종을 모르는 비행기'); assert.equal(n('KAL607', { dbFlags: 1 }), 0, '군용기')
})
test('지금 있는 나라보다 위험한 이웃 나라로는 보내지 않는다', () => {
  const near = levels => findWays({ from: 'TR', to: 'near', legs: [leg('IST', 'AMM'), leg('IST', 'GYD')], now: NOW, levels }).near.map(l => l.to)
  assert.deepEqual(near({ TR: 2, JO: 3 }), ['GYD']); assert.deepEqual(near({ TR: 3, JO: 3 }), ['AMM', 'GYD'])
})

test('가려는 곳은 공항 코드, 도시, 나라 어느 것으로 적어도 된다', () => {
  const at = (s, lang = 'ko') => { const r = resolve(s, lang); return [r.kind, ...(r.airports || []).slice(0, 2)] }
  assert.deepEqual(at('cdg'), ['airport', 'CDG']); assert.deepEqual(at(' JFK '), ['airport', 'JFK'])
  assert.deepEqual(at('카트만두'), ['city', 'KTM']); assert.deepEqual(at('Kathmandu', 'en'), ['city', 'KTM']); assert.deepEqual(at('서울'), ['city', 'ICN', 'GMP']); assert.deepEqual(at('도쿄'), ['city', 'NRT', 'HND']); assert.equal(at('시드니')[1], 'SYD')
  for (const s of ['한국', '대한민국', 'KR', 'South Korea']) assert.deepEqual(at(s), ['country', 'ICN', 'GMP'], s)
  for (const s of ['미국', 'USA', 'united states']) assert.equal(at(s)[0], 'country', s)
  assert.equal(at('독일')[0], 'country'); assert.equal(at('이웃 나라')[0], 'near'); assert.equal(at('')[0], 'none')
  const no = resolve('가나다라', 'ko'); assert.equal(no.kind, 'unknown')
  assert.ok(resolve('카트만', 'ko').hints.includes('카트만두'), '비슷한 이름을 알려 준다')
})
test('한국이 아닌 곳도 길을 찾고, 못 알아들은 곳은 그렇다고 말한다', () => {
  assert.match(draw({ from: 'AE', to: '런던', legs: [leg('DXB', 'LHR')] }), /두바이.*런던/s)
  assert.match(draw({ from: 'AE', to: 'JFK', legs: [leg('DXB', 'IST'), leg('IST', 'JFK')] }), /두바이.*이스탄불.*뉴욕/s)
  assert.match(draw({ from: 'AE', to: '가나다라' }), /찾지 못했습니다/)
})

test('이름이 같은 도시가 여러 나라에 있으면 큰 쪽만 고르고, 찾기에는 나라를 같이 적는다', () => {
  assert.ok(!resolve('시드니', 'ko').airports.includes('YQY')); assert.ok(!resolve('런던', 'ko').airports.includes('YXU')); assert.ok(resolve('런던', 'ko').airports.includes('LGW'))
  const found = suggest('시드니', 'ko'); assert.match(found[0].sub, /오스트레일리아|호주/); assert.ok(found.some(f => /캐나다/.test(f.sub) && f.value === 'YQY'))
})
test('적는 도중에도 찾는다: 자음 하나, 받침이 덜 끝난 글자, 영어, 코드', () => {
  const first = (s, lang = 'ko') => suggest(s, lang).map(f => f.label)
  assert.ok(first('바').includes('방콕') || first('방').includes('방콕')); assert.ok(first('방ㅋ').includes('방콕')); assert.ok(first('박다').length === 0 || !first('박다').includes('방콕')); assert.ok(first('박').some(l => l.startsWith('바그') || l.startsWith('박')), '바그다드를 적는 중')
  assert.equal(first('icn')[0], '인천'); assert.ok(first('나리').some(l => l.includes('나리타'))); assert.equal(first('일본')[0], '일본'); assert.equal(first('bang', 'en').includes('Bangkok'), true)
  assert.ok(suggest('a', 'en').length <= 8); assert.deepEqual(suggest('', 'ko'), []); assert.deepEqual(suggest('<b>zz</b>', 'ko'), [])
  for (const s of ['도쿄', '런던', '방콕', '시드니', '산호세', 'ist']) for (const f of suggest(s, 'ko')) assert.notEqual(resolve(f.value, 'ko').kind, 'unknown', `${s} → ${f.value}`)
})
test('가려는 곳은 누르면 열리고, 맨 위에 찾는 칸, 그 아래에 추천 목록이 있다', () => {
  const html = draw({}), box = html.slice(html.indexOf('id="pick-to"'), html.lastIndexOf('</details>'))
  assert.ok(box.indexOf('type="search"') > 0 && box.indexOf('type="search"') < box.indexOf('value="KR"')); assert.ok(box.indexOf('value="KR"') < box.indexOf('value="near"')); assert.match(box, /한국.*인천 ICN/s)
  assert.match(html, /<input type="hidden" id="to" name="to" value="">/, '미리 골라 둔 곳이 없다'); assert.doesNotMatch(box, /autofocus/)
  assert.match(draw({ from: 'AE', to: 'KTM', legs: [] }), /id="to-shown">카트만두 KTM</)
  assert.doesNotMatch(html, /<select|길 찾기<\/button>/, '고르면 바로 결과로 간다'); assert.match(html, /아시아<\/li>/)
})

test('있는 나라만 골라도 갈 수 있는 곳이 나오고, 확인된 곳은 순서를 바꾸지 않고 표시만 한다', () => {
  const html = draw({ from: 'AE', to: '', legs: [leg('DXB', 'BKK'), leg('DXB', 'HKG'), leg('HKG', 'ICN')] })
  assert.match(html, /아랍에미리트에서 길이 확인된 곳/); assert.match(html, /<dt>직항<\/dt><dd class="go"><a [^>]*to=TH">태국</); assert.match(html, /<dt>경유 1회<\/dt><dd class="go"><a [^>]*to=KR">한국</)
  const at = v => html.indexOf(`<button name="to" value="${v}"`); assert.ok(at('KR') < at('JP') && at('JP') < at('TH')); assert.doesNotMatch(html, /일본<\/b><em>/)
})

test('사람들이 다르게 적는 도시 이름도 찾는다', () => { for (const [s, k] of [['압하', 'AHB'], ['젯다', 'JED'], ['아브하', 'AHB']]) assert.equal(resolve(s, 'ko').airports?.[0], k, s) })
const four = () => renderWays({ lang: 'ko', siteUrl: 'https://m.test', legs: [leg('JED', 'AUH'), leg('JED', 'BAH'), leg('JED', 'DXB'), leg('DMM', 'AMM')], checkedAt: NOW, now: NOW, levels: { SA: 3, AE: 3, BH: 3, JO: 3 }, from: 'SA', to: 'near' })
test('지도에는 목록에 있는 길이 모두 있고, 번호가 목록과 같고, 고른 길 하나만 진하다', () => {
  const html = four(), svg = html.match(/<figure class="way"[\s\S]*?<\/figure>/)[0], list = html.slice(html.indexOf('</figure>'))
  assert.deepEqual([...svg.matchAll(/<g class="r[^"]*" data-w="(\d)"/g)].map(m => m[1]).sort(), ['1', '2', '3', '4']); assert.equal((svg.match(/class="r on"/g) || []).length, 1)
  assert.deepEqual([...list.matchAll(/<li data-w="(\d)"/g)].map(m => m[1]), ['1', '2', '3', '4']); assert.match(list, /<button class="num" aria-pressed="true" aria-label="1번 길을 지도에서 보기">1<\/button>/); assert.equal((list.match(/aria-pressed="false"/g) || []).length, 3)
  for (const [n, city] of [[1, '아부다비'], [2, '마나마'], [3, '두바이'], [4, '암만']]) { const g = svg.match(new RegExp(`data-w="${n}"[\\s\\S]*?</g>`))[0], li = list.match(new RegExp(`<li data-w="${n}"[\\s\\S]*?</li>`))[0]; const own = ['아부다비', '마나마', '두바이', '암만'].filter(c => li.includes(c)); assert.equal(own.length, 1); assert.ok(g.includes(own[0]), `${n} ${city}`) }
})
test('번호표는 서로 겹치지 않는다', () => {
  const at = [...four().matchAll(/<g class="tag" transform="translate\(([\d.]+) ([\d.]+)\)" data-r="([\d.]+)"/g)].map(m => m.slice(1).map(Number)); assert.equal(at.length, 4)
  at.forEach(([x, y, r], i) => at.slice(i + 1).forEach(([a, b]) => assert.ok(Math.hypot(x - a, y - b) >= 2 * r)))
})
test('길이 하나뿐이면 번호를 붙이지 않는다', () => { const html = renderWays({ lang: 'ko', siteUrl: 'https://m.test', legs: [leg('JED', 'DXB')], checkedAt: NOW, now: NOW, levels: { SA: 3, AE: 3 }, from: 'SA', to: 'near' }); assert.doesNotMatch(html, /class="num"|class="tag"/) })
test('번호표는 도시 이름과 비행기를 가리지 않고, 이름은 지도 밖으로 잘리지 않는다', () => {
  const svg = four().match(/<svg viewBox="([\d. -]+)"[\s\S]*?<\/svg>/), [x, y, w, h] = svg[1].split(' ').map(Number)
  const tags = [...svg[0].matchAll(/<g class="tag" transform="translate\(([\d.]+) ([\d.]+)\)" data-r="([\d.]+)"/g)].map(m => m.slice(1).map(Number))
  const names = [...svg[0].matchAll(/<text x="([\d.]+)" y="([\d.]+)" font-size="([\d.]+)"[^>]*>([^<]+)</g)].map(m => ({ x: +m[1], y: +m[2], f: +m[3], half: [...m[4]].length * m[3] / 2 })), jets = [...svg[0].matchAll(/class="jet" transform="translate\(([\d.]+) ([\d.]+)\)[^>]*font-size="([\d.]+)"/g)].map(m => m.slice(1).map(Number))
  assert.equal(tags.length, 4); assert.ok(names.length >= 6 && jets.length)
  for (const n of names) assert.ok(n.y + n.f * .3 <= y + h && n.x - n.half >= x - 1 && n.x + n.half <= x + w + 1, '이름이 잘린다')
  for (const [a, b, r] of tags) {
    assert.ok(a - r >= x && a + r <= x + w && b - r >= y && b + r <= y + h, '번호표가 잘린다')
    for (const n of names) assert.ok(Math.hypot(Math.max(0, Math.abs(a - n.x) - n.half), Math.max(0, n.y - n.f * .85 - b, b - n.y - n.f * .2)) >= r, '번호표가 이름을 가린다')
    for (const [p, q, f] of jets) assert.ok(Math.hypot(a - p, b - q) >= r + f * .4, '번호표가 비행기를 가린다')
  }
})

// ─── 2·7·30일 기간 세그먼트 ────────────────────────────────────────────────────
const D = 24 * H
const segLinks = html => [...html.match(/<nav class="seg"[\s\S]*?<\/nav>/)[0].matchAll(/<a href="([^"]+)"([^>]*)>([^<]+)<\/a>/g)].map(m => ({ href: m[1], cur: /aria-current="page"/.test(m[2]), label: m[3] }))

test('보관은 30일까지, 기본은 7일, 선택지는 2·7·30일이고 상한이 있다', () => {
  assert.equal(CONFIG.windowHours, 720); assert.equal(CONFIG.defaultDays, 7); assert.deepEqual(CONFIG.dayOptions, [2, 7, 30]); assert.equal(DEFAULT_HOURS, 168); assert.ok(CONFIG.maxLegs > 0)
})
test('기본은 7일이고, 세그먼트는 2·7·30일 세 가지이며 7일에만 표시가 있다', () => {
  const html = draw({ from: 'AE', to: 'KR', legs: [leg('DXB', 'HKG'), leg('HKG', 'ICN')] }), links = segLinks(html)
  assert.match(html, /최근 7일 동안 실제로 뜬 비행기만 보여 드립니다/); assert.match(html, /최근 7일 자료에서 직항은 찾지 못했습니다/)
  assert.deepEqual(links.map(l => l.label), ['2일', '7일', '30일']); assert.deepEqual(links.map(l => l.cur), [false, true, false])
  assert.deepEqual(links.map(l => l.href), ['/ko/ways?from=AE&amp;to=KR&amp;days=2', '/ko/ways?from=AE&amp;to=KR&amp;days=7', '/ko/ways?from=AE&amp;to=KR&amp;days=30'])
  assert.match(html, /<nav class="seg" aria-label="확인 기간">/)
})
test('영어 화면은 2d·7d·30d 로 적는다', () => {
  const html = draw({ lang: 'en', from: 'AE', to: 'KR', legs: [leg('DXB', 'HKG'), leg('HKG', 'ICN')] })
  assert.deepEqual(segLinks(html).map(l => l.label), ['2d', '7d', '30d'])
  assert.match(html, /Only flights that actually flew in the last 7 days/); assert.match(html, /in the last 7 days of data/)
})
test('2일·7일·30일을 고르면 그 기간의 비행기만 쓴다', () => {
  const legs = [leg('DXB', 'ICN', { at: NOW - 30 * H, airline: 'UAE', flight: 'EK 1' }), leg('DXB', 'ICN', { at: NOW - 5 * D, airline: 'KAL', flight: 'KE 1' }), leg('DXB', 'ICN', { at: NOW - 20 * D, airline: 'QTR', flight: 'QR 1' })]
  const at = days => draw({ from: 'AE', to: 'KR', legs, days }), t2 = at(2), t7 = at(7), t30 = at(30)
  assert.match(t2, /최근 2일 동안/); assert.match(t2, /에미레이트항공 EK 1/); assert.doesNotMatch(t2, /KE 1|QR 1/)
  assert.match(t7, /최근 7일 동안/); assert.match(t7, /EK 1/); assert.match(t7, /대한항공 KE 1/); assert.doesNotMatch(t7, /QR 1/)
  assert.match(t30, /최근 30일 동안/); assert.match(t30, /QR 1/); assert.match(t30, /EK 1/)
  assert.deepEqual(segLinks(t2).map(l => l.cur), [true, false, false]); assert.deepEqual(segLinks(t30).map(l => l.cur), [false, false, true])
  assert.match(t2, /<input type="hidden" name="days" value="2">/); assert.doesNotMatch(t7, /name="days"/)
  assert.deepEqual(segLinks(t2).map(l => l.href), ['/ko/ways?from=AE&amp;to=KR&amp;days=2', '/ko/ways?from=AE&amp;to=KR&amp;days=7', '/ko/ways?from=AE&amp;to=KR&amp;days=30'], '기간을 바꿔도 고른 나라와 목적지는 남는다')
})
test('주소의 기간이 2·7·30이 아니면 7일로 돌아온다', () => {
  for (const days of ['', 'abc', '5', '0', '-2', '15', null, undefined, '7일', ['2', '9']]) {
    const html = draw({ from: 'AE', to: 'KR', days })
    assert.match(html, /최근 7일 동안/, String(days)); assert.deepEqual(segLinks(html).map(l => l.cur), [false, true, false], String(days))
  }
  assert.match(draw({ from: 'AE', to: 'KR', days: '2' }), /최근 2일 동안/, '문자열 2도 받는다')
})
test('findWays·departures 는 hours 로 기간을 고르고, 보관은 30일까지다', () => {
  const old = leg('DXB', 'ICN', { at: NOW - 20 * D }), fresh = leg('AUH', 'ICN', { at: NOW - 30 * H })
  assert.equal(findWays({ from: 'AE', to: 'KR', legs: [old, fresh], now: NOW, hours: 48 }).direct.length, 1)
  assert.equal(findWays({ from: 'AE', to: 'KR', legs: [old, fresh], now: NOW, hours: 168 }).direct.length, 1)
  assert.equal(findWays({ from: 'AE', to: 'KR', legs: [old, fresh], now: NOW, hours: 720 }).direct.length, 2)
  assert.equal(findWays({ from: 'AE', to: 'KR', legs: [old], now: NOW }).direct.length, 0, '기본은 7일')
  assert.equal(addLegs([leg('DXB', 'ICN', { at: NOW - 29 * D })], [], NOW).length, 1, '30일 안이면 남긴다')
  assert.equal(addLegs([leg('DXB', 'ICN', { at: NOW - 31 * D })], [], NOW).length, 0, '30일을 넘으면 버린다')
  assert.equal(departures('DXB', [leg('DXB', 'ICN', { at: NOW - 20 * D })], NOW).at, null, '공항 목록 기본은 7일')
  assert.equal(departures('DXB', [leg('DXB', 'ICN', { at: NOW - 20 * D })], NOW, 720).at, NOW - 20 * D)
})
test('기간이 좁으면 30일 기록으로 넓혀 보기 링크를 보여 주고, 30일이면 링크가 없다', () => {
  const legs = [leg('DXB', 'HKG'), leg('HKG', 'ICN')]
  const d2 = draw({ from: 'AE', to: 'KR', legs, days: 2 }), d7 = draw({ from: 'AE', to: 'KR', legs }), d30 = draw({ from: 'AE', to: 'KR', legs, days: 30 })
  assert.match(d2, /최근 2일 자료에서 직항은 찾지 못했습니다\. <a href="\/ko\/ways\?from=AE&amp;to=KR&amp;days=30">30일 기록으로 넓혀 보기<\/a>/)
  assert.match(d7, /최근 7일 자료에서 직항은 찾지 못했습니다\. <a href="\/ko\/ways\?from=AE&amp;to=KR&amp;days=30">30일 기록으로 넓혀 보기<\/a>/)
  assert.doesNotMatch(d30, /넓혀 보기/); assert.match(d30, /최근 30일 자료에서 직항은 찾지 못했습니다\./)
  const none = draw({ from: 'AE', to: 'KR', legs: [], days: 7 })
  assert.match(none, /지금 확인된 길이 없습니다/); assert.match(none, /<p class="go"><a href="\/ko\/ways\?from=AE&amp;to=KR&amp;days=30">30일 기록으로 넓혀 보기<\/a><\/p>/)
  assert.doesNotMatch(draw({ from: 'AE', to: 'KR', legs: [], days: 30 }), /넓혀 보기/)
  assert.match(draw({ days: 2 }), /<p class="go"><a href="\/ko\/ways\?days=30">30일 기록으로 넓혀 보기<\/a><\/p>/, '나라를 고르지 않았을 때도 막다른 길이 아니다')
  assert.doesNotMatch(draw({ days: 30 }), /넓혀 보기/)
  assert.match(draw({ lang: 'en', from: 'AE', to: 'KR', legs, days: 2 }), /Widen to 30 days of records/)
})
test('편마다 얼마나 오래된 자료인지 적어 최근 편과 오래된 편을 가른다', () => {
  const legs = [leg('DXB', 'HKG', { at: NOW - 5 * D, flight: 'EK 382' }), leg('HKG', 'ICN', { at: NOW - 3 * H, airline: 'KAL', flight: 'KE 2012' })]
  const ko = draw({ from: 'AE', to: 'KR', days: 30, legs })
  assert.match(ko, /EK 382,[\s\S]*?<em class="age old">5일 전 마지막<\/em>/); assert.match(ko, /KE 2012,[\s\S]*?<em class="age">최근 2일 내<\/em>/)
  const en = draw({ lang: 'en', from: 'AE', to: 'KR', days: 30, legs })
  assert.match(en, /last flown 5 days ago/); assert.match(en, /within 2 days/)
  assert.match(draw({ from: 'AE', to: 'KR', legs: [leg('DXB', 'ICN', { at: NOW - 47 * H })], days: 7 }), /최근 2일 내/)
  assert.match(draw({ from: 'AE', to: 'KR', legs: [leg('DXB', 'ICN', { at: NOW - 49 * H })], days: 7 }), /<em class="age old">2일 전 마지막<\/em>/)
})
test('세그먼트는 손가락으로 누를 만큼 크고, 현재 기간과 오래된 편은 색으로 구분한다', () => {
  const css = readFileSync(new URL('../server/lib/page.css', import.meta.url), 'utf8')
  assert.match(css, /\.seg a\{[^}]*min-height:44px/); assert.match(css, /\.seg a\[aria-current\]\{[^}]*background:var\(--act\)/); assert.match(css, /\.ways em\.age\.old\{color:var\(--t3\)\}/)
})
test('주소의 ?days 를 읽고, 잘못된 값이면 7일로 그린다', async () => {
  const express = createRequire(new URL('../server/lib/routes.js', import.meta.url))('express'), app = express()
  mountWays(app, () => ({ legs: [], checkedAt: Date.now(), levels: {}, notices: [] }), { siteUrl: 'https://m.test' })
  const s = app.listen(0, '127.0.0.1'); await new Promise(r => s.once('listening', r))
  try {
    const at = async q => { const r = await fetch(`http://127.0.0.1:${s.address().port}/ko/ways?${q}`); assert.equal(r.status, 200); return r.text() }
    const h2 = await at('from=AE&to=KR&days=2'); assert.match(h2, /최근 2일 동안/); assert.match(h2, /days=30">/)
    const h30 = await at('from=AE&to=KR&days=30'); assert.match(h30, /최근 30일 동안/); assert.match(h30, /from=AE&amp;to=KR&amp;days=30" aria-current="page"/)
    const bad = await at('from=AE&to=KR&days=99'); assert.match(bad, /최근 7일 동안/); assert.match(bad, /from=AE&amp;to=KR&amp;days=7"/)
  } finally { s.close() }
})
