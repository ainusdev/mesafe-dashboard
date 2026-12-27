// 오신트 — 공식, 언론 보도, 루머를 섞지 않는다.
import test from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
const require = createRequire(import.meta.url)
const { labelReports, countriesIn, parseUs, parseUk, forCountry, renderOsint, parseGkg, unzipFirst, fileTimes, stampPublished } = require('../server/lib/osint.js')
const NOW = Date.UTC(2026, 11, 26, 12), H = 3600_000
const art = (title, domain, h = 1) => ({ title, domain, url: `https://${domain}/a`, seendate: new Date(NOW - h * H).toISOString().replace(/[-:]/g, '').replace(/\.\d+/, '') })

test('원문의 datePublished 를 읽어 GDELT 시각 대신 쓴다', async () => {
  const sreq = createRequire(new URL('../server/lib/osint.js', import.meta.url))
  const axios = sreq('axios')
  const orig = axios.get
  axios.get = async () => ({ data: '<meta property="article:published_time" content="2026-12-26T10:20:19.454Z">' })
  try {
    const reports = [{ level: 'reported', url: 'https://example.test/pub-time', at: NOW - H }]
    await stampPublished(reports, NOW)
    assert.equal(reports[0].at, Date.parse('2026-12-26T10:20:19.454Z'))
  } finally { axios.get = orig }
})
test('한 곳만 말한 이야기는 루머다', () => {
  const [r] = labelReports([art('Explosion heard near Riyadh airport', 'unknown-blog.net')], NOW)
  assert.equal(r.level, 'rumor')
})
test('알려진 언론이거나 서로 다른 세 곳이 말하면 보도다. 공식은 되지 않는다', () => {
  assert.equal(labelReports([art('Explosion heard near Riyadh airport', 'www.reuters.com')], NOW)[0].level, 'reported')
  const three = labelReports([['a.net', 'Explosion heard near Riyadh airport'], ['b.net', 'Explosion near Riyadh airport heard overnight'], ['c.net', 'Loud explosion heard near Riyadh airport']].map(([d, t]) => art(t, d)), NOW)
  assert.equal(three.length, 1); assert.equal(three[0].level, 'reported'); assert.equal(three[0].outlets, 3)
  const same = labelReports([1, 2, 3].map(() => art('Explosion heard near Riyadh airport', 'a.net')), NOW)
  assert.equal(same[0].level, 'rumor')
})
test('유명 언론을 흉내 낸 주소에 속지 않는다', () => {
  for (const d of ['fakereuters.com', 'reuters.com.evil.net']) assert.equal(labelReports([art('Riyadh hit', d)], NOW)[0].level, 'rumor', d)
})
test('하루가 지난 이야기와 위험한 링크는 뺀다', () => {
  assert.equal(labelReports([art('Riyadh hit', 'a.net', 30)], NOW).length, 0)
  assert.equal(labelReports([{ ...art('Riyadh hit', 'a.net'), url: 'javascript:alert(1)' }], NOW).length, 0)
})
test('나라 이름은 낱말로만 찾는다', () => {
  assert.deepEqual(countriesIn('Drones over Riyadh and Doha'), ['SA', 'QA'])
  assert.deepEqual(countriesIn('A woman in Romania'), [])
})
test('정부 안내는 공식으로 읽는다', () => {
  const us = parseUs('<item><title>Saudi Arabia - Level 3: Reconsider Travel</title><pubDate>Fri, 23 Oct 2026</pubDate><link>https://travel.state.gov/x.html</link></item>')
  assert.equal(us[0].iso, 'SA'); assert.equal(us[0].level, 'official'); assert.match(us[0].title, /Level 3/)
  const uk = parseUk('SA', 'saudi-arabia', { public_updated_at: '2026-12-15T12:36:19+00:00', details: { alert_status: ['avoid_all_travel_to_parts'], change_description: 'Updated' } })
  assert.equal(uk.level, 'official'); assert.match(uk.url, /^https:\/\/www\.gov\.uk\//)
})
test('화면에 루머라고 크게 적고 남의 글자는 안전하게 넣는다', () => {
  const items = labelReports([art('Riyadh <script>x</script> hit', 'a.net')], NOW)
  const html = renderOsint({ lang: 'en', official: [], reports: forCountry(items, 'SA'), officialAt: NOW, reportsAt: NOW, now: NOW })
  assert.match(html, /RUMOR/); assert.doesNotMatch(html, /<script>/)
  assert.match(renderOsint({ lang: 'ko', official: [], reports: items, officialAt: NOW, reportsAt: NOW, now: NOW }), /루머/)
})
test('못 받은 자료는 없다고 하지 않고 확인 안 됨이라고 한다', () => {
  const html = renderOsint({ lang: 'ko', official: [], reports: [], officialAt: null, reportsAt: null, now: NOW })
  assert.equal(html.match(/확인 안 됨/g).length, 2)
})
test('날짜만 있는 공지는 컴퓨터 시간대와 상관없이 그 날짜 그대로 보여 준다', () => {
  const [us] = parseUs('<item><title>Iraq - Level 4: Do Not Travel</title><pubDate>Fri, 23 Oct 2026</pubDate><link>https://travel.state.gov/x.html</link></item>')
  const html = renderOsint({ lang: 'en', official: [us], reports: [], officialAt: NOW, reportsAt: NOW, now: NOW })
  assert.match(html, /2026-10-23/); assert.doesNotMatch(html, /2026-10-2[24]|2026-10-23 \d/)
})
test('같은 글을 퍼 나른 사이트가 많아도 확인된 것으로 세지 않는다', () => {
  const [r] = labelReports(['a.net', 'b.net', 'c.net', 'd.net'].map(d => art('Explosion heard near Riyadh airport', d)), NOW)
  assert.equal(r.level, 'rumor'); assert.equal(r.outlets, 1)
})
test('국영 매체는 따로 밝힌다', () => {
  const [r] = labelReports([art('Air raids hit Yemen', 'presstv.co.uk')], NOW)
  assert.equal(r.state, true); assert.equal(r.level, 'rumor')
  assert.match(renderOsint({ lang: 'ko', official: [], reports: [r], officialAt: NOW, reportsAt: NOW, now: NOW }), /국영 매체/)
})
const gkg = (title, url = 'https://a.net/1', date = '20261226104500') => { const c = Array(27).fill(''); c[1] = date; c[3] = 'a.net'; c[4] = url; c[26] = `<PAGE_TITLE>${title}</PAGE_TITLE>`; return c.join('\t') }
test('뉴스 파일에서 중동 나라와 안전 낱말이 제목에 함께 있는 글만 고른다', () => {
  const out = parseGkg([gkg('Drones hit Saudi port &#x2019;overnight&#x2019;'), gkg('Saudi football final tonight'), gkg('Missile test in Korea'), 'broken\trow', ''].join('\n'))
  assert.equal(out.length, 1)
  assert.deepEqual(out[0], { title: 'Drones hit Saudi port \u2019overnight\u2019', url: 'https://a.net/1', domain: 'a.net', seendate: '20261226T104500Z', places: [] })
  assert.equal(labelReports(out, NOW).length, 1)
})
test('압축 파일 하나를 푼다. 깨진 파일은 오류로 알린다', () => {
  const zip = Buffer.from('UEsDBBQAAAAIAAAAIVoAAAAABwAAAAUAAAABAAAAYctIzcnJBwBQSwECFAAUAAAACAAAACFaAAAAAAcAAAAFAAAAAQAAAAAAAAAAAAAAAAAAAAAAYVBLBQYAAAAAAQABAC8AAAAmAAAAAAA=', 'base64')
  assert.equal(unzipFirst(zip), 'hello')
  assert.throws(() => unzipFirst(Buffer.from('<html>404</html>')))
})
test('받을 파일 시각은 15분 간격으로 하루치다', () => {
  const t = fileTimes('20261226001500', 1)
  assert.deepEqual(t, ['20261226001500', '20261226000000', '20261225234500', '20261225233000'])
})
test('신문 이름에 든 나라 이름을 소식의 나라로 착각하지 않는다', () => {
  const row = (title, domain) => gkg(title, `https://${domain}/1`).split('\t').map((v, i) => (i === 3 ? domain : v)).join('\t')
  const out = parseGkg([
    row('Death toll from floods in Paraguay rises to 28 | The Peninsula Qatar', 'thepeninsulaqatar.com'),
    row('Missile hits school in Sudan - Read Qatar Tribune on the go for news', 'qatar-tribune.com'),
    row('Arab News | Drone attacks on Kuwait condemned', 'arabnews.com'),
    row('Doha airport reopens after drone alert | The Peninsula Qatar', 'thepeninsulaqatar.com'),
    row('Iran war live | US-Israel war on Iran News', 'aljazeera.com'),
  ].join('\n'))
  assert.deepEqual(out.map(a => a.title), ['Drone attacks on Kuwait condemned', 'Doha airport reopens after drone alert', 'Iran war live | US-Israel war on Iran News'])
})
test('정식 언론은 루머로 표시하지 않는다', () => {
  for (const d of ['middleeasteye.net', 'gulfnews.com', 'aawsat.com']) assert.equal(labelReports([art('Drone attack on Kuwait', d)], NOW)[0].level, 'reported', d)
})
test('언론 보도를 루머보다 먼저 보여 준다', () => {
  const r = (level, title, at) => ({ level, title, url: 'https://a.net/1', source: 'a.net', outlets: 1, at, isos: ['KW'] })
  const many = Array.from({ length: 20 }, (_, i) => r('rumor', `newer rumor ${i}`, NOW - i))
  const html = renderOsint({ lang: 'en', official: [], reports: [...many, r('reported', 'older report', NOW - 9 * H)], officialAt: NOW, reportsAt: NOW, now: NOW })
  assert.ok(html.includes('older report')); assert.ok(html.indexOf('older report') < html.indexOf('newer rumor 0'))
})

test('이름이 비슷한 다른 나라 단체를 그 나라 소식으로 세지 않는다', () => {
  const { countriesIn } = createRequire(import.meta.url)('../server/lib/osint.js')
  for (const n of ["Kata'ib Hezbollah", 'Kataib Hezbollah', 'Kataeb Hezbollah']) assert.deepEqual(countriesIn(`${n} claims attack on US base in Kuwait`).sort(), ['IQ', 'KW'], n)
  assert.deepEqual(countriesIn('Hezbollah fires rockets'), ['LB'])
  assert.deepEqual(countriesIn("Hezbollah and Kata'ib Hezbollah issue statement on strikes").sort(), ['IQ', 'LB'])
  assert.deepEqual(countriesIn('Houthis claim drone attack'), ['YE'])
})
test('뉴스 묶음이 미리 나와도 시각을 미래로 두지 않는다', () => {
  const { notFuture } = require('../server/lib/osint.js'), now = Date.UTC(2026, 11, 26, 12, 36, 10)
  const [a, b] = notFuture([{ url: 'a', seendate: '20261226T124500Z' }, { url: 'b', seendate: '20261226T121500Z' }], now); assert.equal(a.seendate, '20261226T123610Z'); assert.equal(b.seendate, '20261226T121500Z')
})

test('GDELT 가 원문에서 뽑은 발행 시각이 있으면 그것을, 없으면 본 시각을 쓴다', () => {
  const withPub = { ...art('Explosion heard near Riyadh airport', 'www.reuters.com', 1), pub: '20261226T060000Z' }
  const [r] = labelReports([withPub], NOW)
  assert.equal(r.at, Date.UTC(2026, 11, 26, 6)); assert.equal(r.atSource, 'gdelt')
  const [s] = labelReports([art('Explosion heard near Riyadh airport', 'www.reuters.com', 1)], NOW)
  assert.equal(s.at, NOW - H); assert.equal(s.atSource, 'seen')
})
test('묶음 시각은 가장 늦은 기사가 아니라 대표 기사의 시각이다', () => {
  const lead = art('Explosion heard near Riyadh airport', 'www.reuters.com', 3)
  const other = art('Explosion near Riyadh airport heard overnight', 'blog.net', 1)
  const [r] = labelReports([lead, other], NOW)
  assert.equal(r.source, 'reuters.com'); assert.equal(r.at, NOW - 3 * H)
})
test('시간대 없는 datePublished 는 시각으로 쓰지 않는다', async () => {
  const sreq = createRequire(new URL('../server/lib/osint.js', import.meta.url))
  const axios = sreq('axios'), orig = axios.get
  axios.get = async () => ({ data: '<meta property="article:published_time" content="2026-12-26T10:20:19">' })
  try {
    const reports = [{ level: 'reported', url: 'https://example.test/no-tz', at: NOW - H, atSource: 'seen' }]
    await stampPublished(reports, NOW)
    assert.equal(reports[0].at, NOW - H); assert.equal(reports[0].atSource, 'seen')
  } finally { axios.get = orig }
})
