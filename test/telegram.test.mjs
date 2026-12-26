// 텔레그램 봇 — 고른 나라와 고른 등급만 받는다.
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createRequire } from 'node:module'
const { handle, pickNew, alertsFor, createBot, setCommands, EMPTY_SENT } = createRequire(import.meta.url)('../server/lib/telegram.js')
const { setTranslator } = createRequire(import.meta.url)('../server/lib/translate.js')
const NOW = Date.UTC(2026, 11, 26, 12), H = 3600_000
const rep = (level, title, isos = ['SA']) => ({ level, title, url: 'https://a.net/1', source: 'a.net', outlets: 1, at: NOW - H, isos })
const off = (iso = 'SA', at = NOW) => ({ level: 'official', iso, title: `${iso} - Level 3`, url: 'https://travel.state.gov/x', source: 'US', at })
const snap = (o = {}) => ({ official: [], reports: [], officialAt: NOW, reportsAt: NOW, ...o })
const ctx = { osint: snap(), now: NOW, siteUrl: 'https://mesafe.ainus.dev' }
const msg = (text, extra = {}) => ({ update_id: 1, message: { chat: { id: 7, type: 'private' }, from: { language_code: 'ko' }, text, ...extra } })
const tap = data => ({ update_id: 2, callback_query: { id: 'q', data, from: { language_code: 'ko' }, message: { message_id: 5, chat: { id: 7, type: 'private' } } } })
const ready = { ...EMPTY_SENT, officialReady: true, reportsReady: true }

test('처음에는 공식과 보도만 켜져 있고 루머는 꺼져 있다', () => {
  const r = handle(msg('/start'), {}, ctx)
  assert.deepEqual(r.subs[7], { lang: 'ko', levels: ['official', 'reported'], countries: [] })
  const labels = r.calls[0].params.reply_markup.inline_keyboard.flat().map(b => b.text)
  assert.ok(labels.some(t => t.startsWith('⬜') && t.includes('루머')))
  assert.ok(labels.some(t => t.startsWith('✅') && t.includes('공식')))
})
test('버튼으로 등급과 나라를 켜고 끈다. 없는 값은 무시한다', () => {
  let { subs } = handle(msg('/start'), {}, ctx)
  subs = handle(tap('l:rumor'), subs, ctx).subs
  subs = handle(tap('l:official'), subs, ctx).subs
  subs = handle(tap('c:SA'), subs, ctx).subs
  subs = handle(tap('c:XX'), subs, ctx).subs
  subs = handle(tap('l:__proto__'), subs, ctx).subs
  assert.deepEqual(subs[7], { lang: 'ko', levels: ['reported', 'rumor'], countries: ['SA'] })
})
test('/stop 은 저장한 것을 지우고, 단체방에서는 움직이지 않는다', () => {
  const { subs } = handle(msg('/start'), {}, ctx)
  assert.deepEqual(handle(msg('/stop'), subs, ctx).subs, {})
  const g = handle(msg('/start', { chat: { id: -9, type: 'group' } }), {}, ctx)
  assert.deepEqual(g, { subs: {}, calls: [] })
})
test('고른 등급과 나라만 간다', () => {
  const items = [off(), rep('reported', 'Port closed in Jeddah'), rep('rumor', 'Loud bang in Riyadh'), rep('reported', 'Doha airport delays', ['QA'])]
  const sub = (levels, countries = ['SA']) => ({ lang: 'en', levels, countries })
  const out = alertsFor({ 1: sub(['official']), 2: sub(['rumor']), 3: sub(['reported']), 4: sub(['official', 'reported', 'rumor'], []) }, items, ctx.siteUrl)
  assert.deepEqual(out.map(m => m.chat_id), ['1', '2', '3'])
  assert.match(out[0].text, /\[OFFICIAL\/Saudi Arabia\]/); assert.doesNotMatch(out[0].text, /RUMOR|NEWS|Jeddah|bang/)
  assert.match(out[1].text, /\[RUMOR\/Saudi Arabia\]/); assert.equal(out[1].disable_notification, true)
  assert.match(out[2].text, /Jeddah/); assert.doesNotMatch(out[2].text, /Doha/); assert.equal(out[2].disable_notification, false)
})
test('켜자마자 옛 소식을 쏟아내지 않고, 그 뒤 새 소식만 고른다', () => {
  const first = pickNew(snap({ official: [off()], reports: [rep('rumor', 'Loud bang in Riyadh')] }), EMPTY_SENT, NOW)
  assert.equal(first.fresh.length, 0)
  const again = pickNew(snap({ official: [off(), off('SA', NOW + H)], reports: [rep('rumor', 'Loud bang in Riyadh')] }), first.sent, NOW + H)
  assert.deepEqual(again.fresh.map(i => i.level), ['official'])
})
test('루머가 보도로 올라가면 한 번 더 알리고, 되돌아가면 알리지 않는다', () => {
  const a = pickNew(snap({ reports: [rep('rumor', 'Loud bang heard in Riyadh')] }), ready, NOW)
  const b = pickNew(snap({ reports: [rep('reported', 'Loud bang heard in Riyadh')] }), a.sent, NOW + H)
  const c = pickNew(snap({ reports: [rep('rumor', 'Loud bang heard in Riyadh')] }), b.sent, NOW + 2 * H)
  assert.deepEqual([a, b, c].map(x => x.fresh.length), [1, 1, 0])
})
test('자료를 못 받은 상태를 첫 기준으로 삼지 않는다', () => {
  const a = pickNew(snap({ reportsAt: null }), EMPTY_SENT, NOW)
  assert.equal(a.sent.reportsReady, false)
  assert.equal(pickNew(snap({ reports: [rep('reported', 'Port closed')] }), a.sent, NOW).fresh.length, 0)
})
test('남의 글자는 안전하게 넣고, 못 받은 자료는 확인 안 됨이라고 한다', () => {
  const [m] = alertsFor({ 1: { lang: 'en', levels: ['rumor'], countries: ['SA'] } }, [rep('rumor', '<b>Riyadh</b> & "x"')], ctx.siteUrl)
  assert.match(m.text, /&lt;b&gt;Riyadh&lt;\/b&gt; &amp;/)
  const r = handle(msg('/now'), { 7: { lang: 'ko', levels: ['official', 'rumor'], countries: ['SA'] } }, { ...ctx, osint: snap({ officialAt: null, reportsAt: null }) })
  assert.equal(r.calls[0].params.text.match(/확인 안 됨/g).length, 2)
})
test('봇은 답하고 저장하며, 차단한 사람은 지우고, 같은 알림을 두 번 보내지 않는다', async () => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'tg-')), 's', 'telegram.json'), sent = []
  let osint = snap(), updates = [msg('/start'), tap('c:SA')], blocked = false
  const call = async (method, params) => {
    if (method === 'getUpdates') return updates.splice(0)
    if (method === 'sendMessage' && blocked) throw Object.assign(new Error('403'), { response: { status: 403 } })
    sent.push([method, params]); return true
  }
  const bot = createBot({ call, file, siteUrl: ctx.siteUrl, getOsint: () => osint, log: () => {}, gapMs: 0 })
  await bot.step(); await bot.notify()
  assert.equal(fs.statSync(file).mode & 0o777, 0o600)
  sent.length = 0
  osint = snap({ reports: [{ ...rep('reported', 'Port closed in Jeddah'), at: Date.now() }] })
  await Promise.all([bot.notify(), bot.notify()])
  assert.equal(sent.length, 1); assert.match(sent[0][1].text, /Jeddah/)
  blocked = true; osint = snap({ reports: [rep('reported', 'Runway shut at Dammam airport today')] })
  await bot.notify()
  assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')).subs, {})
})
test('사이트의 버튼으로 들어오면 그 나라가 골라져 있고, 원래 고른 것은 그대로다', () => {
  const a = handle(msg('/start SA'), {}, ctx).subs[7]
  assert.deepEqual(a.countries, ['SA'])
  const b = handle(msg('/start QA'), { 7: { lang: 'en', levels: ['official'], countries: ['SA'] } }, ctx).subs[7]
  assert.deepEqual(b, { lang: 'en', levels: ['official'], countries: ['SA', 'QA'] })
  assert.deepEqual(handle(msg('/start <x>'), {}, ctx).subs[7].countries, [])
})
test('알림에는 고른 나라의 사이트 페이지로 가는 길이 있다', () => {
  const [m] = alertsFor({ 1: { lang: 'ko', levels: ['reported'], countries: ['SA'] } }, [rep('reported', 'Port closed in Jeddah', ['SA', 'YE'])], ctx.siteUrl)
  assert.match(m.text, /https:\/\/mesafe\.ainus\.dev\/ko\/saudi-arabia/); assert.doesNotMatch(m.text, /ko\/yemen/)
  assert.match(m.text, /<a href="https:\/\/mesafe\.ainus\.dev\/ko\/saudi-arabia">사우디 소식 전체 보기<\/a>$/)
})

test('이유가 비어 있는 연결 오류도 기록에 이유가 남는다', () => {
  const { why } = createRequire(import.meta.url)('../server/lib/telegram.js')
  assert.equal(why(new Error('timeout')), 'timeout')
  assert.equal(why(Object.assign(new AggregateError([]), { code: 'ETIMEDOUT' })), 'ETIMEDOUT')
  assert.equal(why(new AggregateError([Object.assign(new Error(''), { code: 'ENETUNREACH' })])), 'ENETUNREACH')
})

test('메시지 맨 위에 어느 나라 소식인지 먼저 적고, 항목 배지는 등급과 짧은 나라 이름으로 적는다', () => {
  const items = [rep('reported', 'Port closed in Jeddah', ['SA']), rep('reported', 'Doha airport delays', ['QA'])]
  const [m] = alertsFor({ 1: { lang: 'ko', levels: ['reported'], countries: ['SA', 'QA'] } }, items, ctx.siteUrl)
  assert.match(m.text, /^<b>📍 사우디아라비아, 카타르 · 새 소식 2건<\/b>/)
  assert.match(m.text, /^\[언론\/사우디\] <b>Port closed in Jeddah<\/b>$/m)
  assert.match(m.text, /^\[언론\/카타르\] <b>Doha airport delays<\/b>$/m)
  const [one] = alertsFor({ 1: { lang: 'ko', levels: ['reported'], countries: ['SA'] } }, [items[0]], ctx.siteUrl)
  assert.match(one.text, /^<b>📍 사우디아라비아 · 새 소식<\/b>/)
  assert.doesNotMatch(one.text, /새 소식 1건/, '한 건이면 머리말에 건수를 적지 않는다')
  const [e] = alertsFor({ 1: { lang: 'en', levels: ['reported'], countries: ['SA', 'QA'] } }, items, ctx.siteUrl)
  assert.match(e.text, /^<b>📍 Saudi Arabia, Qatar · 2 new<\/b>/)
  assert.match(e.text, /^\[NEWS\/Saudi Arabia\] <b>Port closed in Jeddah<\/b>$/m)
  assert.match(e.text, /^\[NEWS\/Qatar\] <b>Doha airport delays<\/b>$/m)
  const [e1] = alertsFor({ 1: { lang: 'en', levels: ['reported'], countries: ['SA'] } }, [items[0]], ctx.siteUrl)
  assert.match(e1.text, /^<b>📍 Saudi Arabia · New<\/b>/)
  const [o] = alertsFor({ 1: { lang: 'ko', levels: ['official'], countries: ['SA'] } }, [off()], ctx.siteUrl)
  assert.match(o.text, /^\[공식\/사우디\] <b>SA - Level 3<\/b>$/m)
  const [r] = alertsFor({ 1: { lang: 'ko', levels: ['rumor'], countries: ['IR'] } }, [rep('rumor', 'Loud bang in Tehran', ['IR'])], ctx.siteUrl)
  assert.match(r.text, /^\[루머\/이란\] <b>Loud bang in Tehran<\/b>$/m)
  const many = ['SA', 'QA', 'KW', 'AE'].map(iso => rep('reported', `Headline in ${iso}`, [iso]))
  const [wide] = alertsFor({ 1: { lang: 'ko', levels: ['reported'], countries: ['SA', 'QA', 'KW', 'AE'] } }, many, ctx.siteUrl)
  assert.match(wide.text, /^<b>📍 사우디아라비아, 카타르 외 2곳 · 새 소식 4건<\/b>/)
  // 항목 사이는 빈 줄 하나로 떼고, 구분선 ──── 는 쓰지 않는다
  assert.ok(wide.text.includes('</b>\n\n[언론/')); assert.doesNotMatch(wide.text, /────/)
})

test('등급 순서는 공식·언론·루머, 같은 등급 안에서는 새 소식이 먼저다', () => {
  const mk = (level, title, at) => ({ ...rep(level, title), at })
  const items = [mk('rumor', 'Rumor one', NOW - 1), mk('reported', 'Report older', NOW - 3 * H), mk('reported', 'Report newer', NOW - H), mk('official', 'Official one', NOW - 5 * H)]
  const [m] = alertsFor({ 1: { lang: 'en', levels: ['official', 'reported', 'rumor'], countries: ['SA'] } }, items, ctx.siteUrl)
  assert.match(m.text, /^<b>📍 Saudi Arabia · 4 new<\/b>/)
  const order = ['[OFFICIAL/Saudi Arabia] <b>Official one', '[NEWS/Saudi Arabia] <b>Report newer', '[NEWS/Saudi Arabia] <b>Report older', '[RUMOR/Saudi Arabia] <b>Rumor one'].map(s => m.text.indexOf(s))
  assert.ok(order.every((v, i) => v >= 0 && (i === 0 || v > order[i - 1])), order.join(','))
})

test('/ko 알림에는 번역한 제목만 굵게 쓰고, 원문은 한 줄 이탤릭으로 짧게 붙인다', () => {
  const KO = '제다 항구 폐쇄'
  setTranslator({ getKo: title => (title === 'Port closed in Jeddah' ? KO : null) })
  try {
    const [ko] = alertsFor({ 1: { lang: 'ko', levels: ['reported'], countries: ['SA'] } }, [rep('reported', 'Port closed in Jeddah')], ctx.siteUrl)
    assert.match(ko.text, /^\[언론\/사우디\] <b>제다 항구 폐쇄<\/b>\n<i>Port closed in Jeddah<\/i>\n<a href="https:\/\/a\.net\/1">a\.net<\/a> · 12\/26 14:00 현지 \(한국 20:00\)$/m)
    assert.match(ko.text, /제목은 자동 번역 · <a href="https:\/\/mesafe\.ainus\.dev\/ko\/saudi-arabia">사우디 소식 전체 보기<\/a>$/)
    assert.equal((ko.text.match(/<b>/g) || []).length, 2, '굵게 쓰는 것은 머리말과 번역 제목뿐이다')
    const [en] = alertsFor({ 1: { lang: 'en', levels: ['reported'], countries: ['SA'] } }, [rep('reported', 'Port closed in Jeddah')], ctx.siteUrl)
    assert.match(en.text, /^\[NEWS\/Saudi Arabia\] <b>Port closed in Jeddah<\/b>\n<a href="https:\/\/a\.net\/1">a\.net<\/a> · 12\/26 14:00 local$/m)
    assert.doesNotMatch(en.text, /<i>/); assert.doesNotMatch(en.text, /제목은 자동 번역/); assert.doesNotMatch(en.text, /UTC/)
    const [fallback] = alertsFor({ 1: { lang: 'ko', levels: ['reported'], countries: ['SA'] } }, [rep('reported', 'Runway shut at Dammam airport')], ctx.siteUrl)
    assert.match(fallback.text, /^\[언론\/사우디\] <b>Runway shut at Dammam airport<\/b>\n<a href="https:\/\/a\.net\/1">a\.net<\/a>/m)
    assert.doesNotMatch(fallback.text, /<i>/); assert.doesNotMatch(fallback.text, /제목은 자동 번역/, '번역이 없으면 자동 번역 안내를 붙이지 않는다')
    const r = handle(msg('/now'), { 7: { lang: 'ko', levels: ['reported'], countries: ['SA'] } }, { ...ctx, osint: snap({ reports: [rep('reported', 'Port closed in Jeddah')] }) })
    assert.match(r.calls[0].params.text, /^<b>📍 사우디아라비아 · 지금 소식<\/b>/)
    assert.match(r.calls[0].params.text, /^\[언론\/사우디\] <b>제다 항구 폐쇄<\/b>\n<i>Port closed in Jeddah<\/i>/m)
  } finally { setTranslator(null) }
})

test('원문 이탤릭은 80자에서 줄이고, 출처는 도메인 링크로, 시각은 현지와 한국 시각을 적는다', () => {
  const long = 'Two women killed by falling shrapnel from intercepted Houthi missile near the airport in Riyadh on Saturday morning'
  setTranslator({ getKo: t => (t === long ? '리야드 공항 부근에서 요격된 후티 미사일 파편으로 여성 두 명 숨져' : null) })
  try {
    const item = { ...rep('reported', long), source: 'arabnews.com', url: 'https://www.arabnews.com/node/123', state: true, at: Date.UTC(2026, 11, 26, 17, 59) }
    const [m] = alertsFor({ 1: { lang: 'ko', levels: ['reported'], countries: ['SA'] } }, [item], ctx.siteUrl)
    const ital = m.text.match(/<i>([^<]+)<\/i>/)[1]
    assert.equal(Array.from(ital).length, 80); assert.ok(ital.endsWith('…'))
    assert.match(m.text, /<a href="https:\/\/www\.arabnews\.com\/node\/123">arabnews\.com<\/a> · 국영 매체 · 12\/26 20:59 현지 \(한국 12\/27 02:59\)/)
    assert.doesNotMatch(m.text.replace(/<a href="[^"]*">/g, ''), /arabnews\.com\/node/, '주소는 링크에만 두고 본문에 그대로 쓰지 않는다')
    const [short] = alertsFor({ 1: { lang: 'en', levels: ['reported'], countries: ['SA'] } }, [{ ...rep('reported', 'Short headline'), at: Date.UTC(2026, 11, 26, 17, 59) }], ctx.siteUrl)
    assert.match(short.text, /12\/26 20:59 local/)
    const [od] = alertsFor({ 1: { lang: 'ko', levels: ['official'], countries: ['SA'] } }, [{ ...off(), at: Date.UTC(2026, 11, 26), dateOnly: true }], ctx.siteUrl)
    assert.match(od.text, /· 12\/26$/m); assert.doesNotMatch(od.text, /현지|한국/)
  } finally { setTranslator(null) }
})

test('단추를 누르면 answerCallbackQuery 와 editMessageText 를 함께 보낸다', async () => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'tg-')), 'telegram.json')
  const seen = []; let live = 0, peak = 0, releaseAnswer
  const gate = new Promise(r => { releaseAnswer = r })
  const call = async method => {
    if (method === 'getUpdates') return [tap('c:SA')]
    live++; peak = Math.max(peak, live); seen.push(method)
    if (method === 'answerCallbackQuery') await gate
    live--
    return true
  }
  const bot = createBot({ call, file, siteUrl: ctx.siteUrl, getOsint: () => snap(), log: () => {}, gapMs: 0 })
  const step = bot.step()
  for (let i = 0; i < 100 && !seen.includes('editMessageText'); i++) await new Promise(r => setTimeout(r, 5))
  assert.ok(seen.includes('editMessageText'), 'editMessageText 가 answerCallbackQuery 의 답을 기다리지 않는다')
  assert.equal(peak, 2)
  releaseAnswer(); await step
  assert.deepEqual(seen.sort(), ['answerCallbackQuery', 'editMessageText'])
})

test('한 호출이 거절돼도 다른 호출은 나가고 단추 처리 전체가 멈추지 않는다', async () => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'tg-')), 'telegram.json'), logs = [], seen = []
  const call = async method => {
    if (method === 'getUpdates') return [tap('l:rumor')]
    seen.push(method)
    if (method === 'editMessageText') throw new Error('Bad Request: message is not modified')
    return true
  }
  const bot = createBot({ call, file, siteUrl: ctx.siteUrl, getOsint: () => snap(), log: m => logs.push(m), gapMs: 0 })
  await bot.step()
  assert.deepEqual(seen.sort(), ['answerCallbackQuery', 'editMessageText'])
  assert.ok(logs.some(l => /editMessageText: Bad Request/.test(l)))
})

test('봇을 켤 때 메뉴 명령을 한 번 올리고, 텔레그램이 거절해도 봇은 그대로 뜬다', async () => {
  const calls = [], call = async (method, params) => { calls.push([method, params]); return true }
  await setCommands(call, () => {})
  const en = calls.find(([, p]) => !p.language_code), ko = calls.find(([, p]) => p.language_code === 'ko')
  assert.deepEqual(en[1].commands, [{ command: 'now', description: 'Current reports' }, { command: 'settings', description: 'Alert settings' }, { command: 'stop', description: 'Stop alerts' }])
  assert.deepEqual(ko[1].commands, [{ command: 'now', description: '지금 소식 보기' }, { command: 'settings', description: '알림 설정' }, { command: 'stop', description: '알림 끄기' }])
  const logs = [], bad = async () => { throw new Error('Unauthorized') }
  await assert.doesNotReject(setCommands(bad, m => logs.push(m)))
  assert.equal(logs.filter(l => /setMyCommands/.test(l)).length, 2)
})
