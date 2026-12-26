// 오신트 제목 한국어 번역 — 뒤에서 옮겨 저장해 두고, 화면은 기다리지 않는다.
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createRequire } from 'node:module'
const require = createRequire(import.meta.url)
const { createTranslator, setTranslator, eligible, hasHangul, parseResult, urlFor } = require('../server/lib/translate.js')
const { newsList, queueTranslations } = require('../server/lib/osint.js')
const { renderIndex, renderCountry, COUNTRIES } = require('../server/lib/pages.js')

const NOW = Date.UTC(2026, 11, 26, 12), H = 3600_000, SITE = 'https://mesafe.ainus.dev'
const HEAD = 'Coalition: Air defenses down Houthi cruise missile targeting Riyadh'
const KO = '연합군, 리야드를 겨냥한 후티 순항미사일을 방공망으로 격추'
const google = text => ({ ok: true, json: async () => [[[text, 'source', null, null, 10]], null, 'en'] })
const fakeFetch = (map, calls = []) => async url => {
  const q = new URL(url).searchParams.get('q'); calls.push(q)
  const out = typeof map === 'function' ? map(q) : map[q]
  if (out instanceof Error) throw out
  return typeof out === 'string' ? google(out) : out
}
const report = (title, extra = {}) => ({ level: 'reported', title, url: 'https://a.net/1', source: 'reuters.com', outlets: 1, at: NOW - H, isos: ['SA'], ...extra })

test('짧은 영어 제목만 옮기고, 번역 결과는 조각을 이어 붙여 읽는다', () => {
  assert.equal(hasHangul('리야드'), true); assert.equal(hasHangul('Riyadh'), false)
  assert.equal(eligible(HEAD), true)
  assert.equal(eligible('이미 한국어인 제목'), false)
  assert.equal(eligible('a'.repeat(301)), false)
  assert.equal(eligible(''), false); assert.equal(eligible(' '), false); assert.equal(eligible('12345'), false)
  assert.match(urlFor('A b&c'), /client=gtx&sl=en&tl=ko&dt=t&q=A%20b%26c$/)
  assert.equal(parseResult([[['첫 조각 ', 'a', null, null, 10], ['둘째 조각', 'b', null, null, 9]], null, 'en']), '첫 조각 둘째 조각')
  assert.equal(parseResult([[['', 'a', null, null, 10]]]), null); assert.equal(parseResult(null), null)
})

test('영어 제목을 옮겨 저장하고, 두 번째는 다시 부르지 않는다', async () => {
  const calls = [], t = createTranslator({ fetchImpl: fakeFetch({ [HEAD]: KO }, calls), cacheFile: null, minGapMs: 0 })
  assert.equal(t.getKo(HEAD), null)
  assert.equal(t.queueTitles([HEAD]), 1)
  assert.equal(t.getKo(HEAD), null, '옮기기 전에는 화면이 기다리지 않고 빈 값을 돌려준다')
  await t.flush()
  assert.equal(t.getKo(HEAD), KO)
  assert.equal(t.queueTitles([HEAD]), 0)
  await t.flush()
  assert.equal(calls.length, 1)
  assert.deepEqual(calls, [HEAD])
})

test('이미 한국어인 제목과 긴 제목은 옮기지 않는다', async () => {
  const calls = [], t = createTranslator({ fetchImpl: fakeFetch(() => '번역', calls), cacheFile: null, minGapMs: 0 })
  assert.equal(t.queueTitles(['리야드 공격 보도', 'a'.repeat(301), '', '   ', 'Loud bang in Riyadh']), 1)
  await t.flush()
  assert.deepEqual(calls, ['Loud bang in Riyadh'])
  assert.equal(t.getKo('리야드 공격 보도'), null)
  assert.equal(t.getKo('Loud bang in Riyadh'), '번역')
})

test('연결이 거절되거나 응답이 깨져도 던지지 않고, 실패한 제목은 잠시 다시 시도하지 않는다', async () => {
  const logs = []; let now = 1000, n = 0
  const flaky = async () => { n++; return n === 1 ? { ok: false, status: 503 } : google('번역') }
  const t = createTranslator({ fetchImpl: flaky, cacheFile: null, minGapMs: 0, now: () => now, log: m => logs.push(m) })
  t.queueTitles([HEAD]); await t.flush()
  assert.equal(t.getKo(HEAD), null); assert.equal(n, 1); assert.match(logs[0], /HTTP 503/)
  assert.equal(t.queueTitles([HEAD]), 0, '실패한 제목은 바로 다시 부르지 않는다'); await t.flush(); assert.equal(n, 1)
  now += 15 * 60_000 + 1
  assert.equal(t.queueTitles([HEAD]), 1); await t.flush()
  assert.equal(n, 2); assert.equal(t.getKo(HEAD), '번역')
})

test('응답이 늦으면 정한 시간에 끊고 다음 일을 막지 않는다', async () => {
  const slow = (url, { signal }) => new Promise((_, reject) => signal.addEventListener('abort', () => reject(signal.reason)))
  const logs = [], t = createTranslator({ fetchImpl: slow, cacheFile: null, timeoutMs: 30, minGapMs: 0, log: m => logs.push(m) })
  const keep = setInterval(() => {}, 5) // AbortSignal.timeout 의 타이머는 이벤트 고리를 붙들지 않는다
  try { t.queueTitles([HEAD]); await t.flush() } finally { clearInterval(keep) }
  assert.equal(t.getKo(HEAD), null); assert.match(logs[0], /TimeoutError|timeout|aborted/i)
})

test('지금 옮기는 제목과 이미 줄 선 제목은 두 번 넣지 않는다', async () => {
  const calls = []; let release
  const gate = new Promise(r => { release = r })
  const fetchImpl = async url => { calls.push(url); if (calls.length === 1) await gate; return google(`번역 ${calls.length}`) }
  const t = createTranslator({ fetchImpl, cacheFile: null, minGapMs: 0 })
  t.queueTitles(['First headline', 'Second headline'])
  await new Promise(r => setTimeout(r, 10))
  assert.equal(calls.length, 1, '앞의 하나가 끝날 때까지 다음은 기다린다')
  assert.equal(t.queueTitles(['First headline', 'Second headline']), 0)
  release(); await t.flush()
  assert.equal(calls.length, 2)
  assert.equal(t.getKo('First headline'), '번역 1'); assert.equal(t.getKo('Second headline'), '번역 2')
})

test('한 차례에 정한 수만큼만 옮기고 나머지는 다음 차례로 미룬다', async () => {
  const calls = [], titles = ['Headline one', 'Headline two', 'Headline three', 'Headline four', 'Headline five']
  const t = createTranslator({ fetchImpl: fakeFetch(() => '번역', calls), cacheFile: null, maxPerBatch: 2, minGapMs: 0 })
  assert.equal(t.queueTitles(titles), 5); await t.flush()
  assert.equal(calls.length, 2)
  t.queueTitles(titles); await t.flush()
  assert.equal(calls.length, 4)
  t.queueTitles(titles); await t.flush()
  assert.deepEqual(calls.slice().sort(), titles.slice().sort()); assert.equal(calls.length, 5)
  assert.equal(t.queueTitles(titles), 0); await t.flush(); assert.equal(calls.length, 5)
})

test('옮긴 제목은 파일에 남아 다시 켜도 다시 받지 않고, 파일을 못 써도 화면은 그대로 돈다', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ko-titles-')), cacheFile = path.join(dir, 'cache', 'ko-titles.json')
  const calls = [], t1 = createTranslator({ fetchImpl: fakeFetch({ [HEAD]: KO }, calls), cacheFile, minGapMs: 0 })
  t1.queueTitles([HEAD]); await t1.flush()
  assert.equal(t1.getKo(HEAD), KO); assert.equal(calls.length, 1)
  assert.equal(JSON.parse(fs.readFileSync(cacheFile, 'utf8'))[HEAD], KO)
  const t2 = createTranslator({ fetchImpl: async () => { throw new Error('다시 받으면 안 된다') }, cacheFile, minGapMs: 0 })
  assert.equal(t2.getKo(HEAD), KO); assert.equal(t2.queueTitles([HEAD]), 0); await t2.flush()

  const blocker = path.join(dir, 'not-a-folder'); fs.writeFileSync(blocker, 'x')
  const logs = [], t3 = createTranslator({ fetchImpl: fakeFetch(() => '번역'), cacheFile: path.join(blocker, 'ko-titles.json'), minGapMs: 0, log: m => logs.push(m) })
  t3.queueTitles([HEAD]); await t3.flush()
  assert.equal(t3.getKo(HEAD), '번역'); assert.equal(logs.filter(m => /cache write skipped/.test(m)).length, 1)
})

test('번역을 끄면 아무것도 부르지 않는다', async () => {
  const t = createTranslator({ disabled: true, fetchImpl: async () => { throw new Error('부르면 안 된다') }, cacheFile: null })
  assert.equal(t.queueTitles([HEAD]), 0); await t.flush(); assert.equal(t.getKo(HEAD), null)
})

test('/ko 목록에는 한국어 제목을 크게, 원문 영어를 작게 아래에 두고 /en 은 영어만 보여 준다', () => {
  const items = [report(HEAD)], lookup = title => (title === HEAD ? KO : null)
  const ko = newsList(items, { lang: 'ko', now: NOW, countries: true, getKo: lookup })
  assert.ok(ko.includes(`<q>${KO}</q><span class="orig" lang="en">${HEAD}</span>`))
  const en = newsList(items, { lang: 'en', now: NOW, countries: true, getKo: lookup })
  assert.ok(en.includes(`<q>${HEAD}</q>`)); assert.ok(!en.includes('class="orig"')); assert.ok(!en.includes(KO))
})

test('번역이 아직 없으면 원문 그대로 깨끗하게 보여 주고, 제목에 붙은 번역도 같은 규칙을 따른다', () => {
  const none = newsList([report(HEAD)], { lang: 'ko', now: NOW, countries: true, getKo: () => null })
  assert.ok(none.includes(`<q>${HEAD}</q>`)); assert.ok(!none.includes('class="orig"')); assert.ok(!none.includes('<q></q>'))
  const tagged = newsList([report(HEAD, { titleKo: KO })], { lang: 'ko', now: NOW, getKo: () => null })
  assert.ok(tagged.includes(`<q>${KO}</q><span class="orig" lang="en">${HEAD}</span>`))
  const risky = newsList([report(HEAD)], { lang: 'ko', now: NOW, getKo: () => '<script>x</script>' })
  assert.ok(risky.includes('<q>&lt;script&gt;x&lt;/script&gt;</q>')); assert.ok(!risky.includes('<script>'))
})

test('/ko 첫 화면과 나라 화면에서도 번역이 붙고, 번역 전에는 원문으로 그대로 보인다', () => {
  const news = [report(HEAD)]
  const rows = Object.fromEntries(COUNTRIES.map(c => [c.iso, { advice: null, reported: c.iso === 'SA' ? 1 : 0, rumor: 0, spots: 0 }]))
  setTranslator({ getKo: title => (title === HEAD ? KO : null) })
  try {
    const ko = renderIndex({ lang: 'ko', siteUrl: SITE, rows, now: NOW, news, strikes: [] })
    assert.ok(ko.includes(`<q>${KO}</q><span class="orig" lang="en">${HEAD}</span>`))
    assert.match(ko, /\.news \.orig\{display:block;font-size:13px/)
    const en = renderIndex({ lang: 'en', siteUrl: SITE, rows, now: NOW, news, strikes: [] })
    assert.ok(en.includes(`<q>${HEAD}</q>`)); assert.ok(!en.includes('class="orig"'))
    const country = COUNTRIES.find(c => c.iso === 'SA'), osint = { official: [], reports: news, officialAt: NOW, reportsAt: NOW, strikes: [] }
    const page = renderCountry({ country, lang: 'ko', fires: [], airports: [], checkedAt: NOW, now: NOW, siteUrl: SITE, osint })
    assert.ok(page.includes(`<q>${KO}</q><span class="orig" lang="en">${HEAD}</span>`))
    setTranslator({ getKo: () => null })
    const plain = renderCountry({ country, lang: 'ko', fires: [], airports: [], checkedAt: NOW, now: NOW, siteUrl: SITE, osint })
    assert.ok(plain.includes(`<q>${HEAD}</q>`)); assert.ok(!plain.includes('class="orig"'))
  } finally { setTranslator(null) }
})

test('소식을 옮길 때는 언론 보도를 먼저, 루머는 나중에 옮긴다', async () => {
  const calls = [], t = createTranslator({ fetchImpl: fakeFetch(() => '번역', calls), cacheFile: null, minGapMs: 0 })
  setTranslator(t)
  try {
    queueTranslations([
      { level: 'rumor', title: 'Newer rumor headline', at: NOW },
      { level: 'reported', title: 'Older reported headline', at: NOW - 2 * H },
      { level: 'rumor', title: 'Older rumor headline', at: NOW - H },
    ])
    await t.flush()
  } finally { setTranslator(null) }
  assert.deepEqual(calls, ['Older reported headline', 'Newer rumor headline', 'Older rumor headline'])
})
