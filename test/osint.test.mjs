// 오신트 — 공식, 언론 보도, 루머를 섞지 않는다.
import test from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
const require = createRequire(import.meta.url)
const { labelReports, countriesIn, parseUs, parseUk, forCountry, renderOsint } = require('../server/lib/osint.js')
const NOW = Date.UTC(2026, 11, 26, 12), H = 3600_000
const art = (title, domain, h = 1) => ({ title, domain, url: `https://${domain}/a`, seendate: new Date(NOW - h * H).toISOString().replace(/[-:]/g, '').replace(/\.\d+/, '') })

test('한 곳만 말한 이야기는 루머다', () => {
  const [r] = labelReports([art('Explosion heard near Riyadh airport', 'unknown-blog.net')], NOW)
  assert.equal(r.level, 'rumor')
})
test('알려진 언론이거나 서로 다른 세 곳이 말하면 보도다. 공식은 되지 않는다', () => {
  assert.equal(labelReports([art('Explosion heard near Riyadh airport', 'www.reuters.com')], NOW)[0].level, 'reported')
  const three = labelReports(['a.net', 'b.net', 'c.net'].map(d => art('Explosion heard near Riyadh airport', d)), NOW)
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
