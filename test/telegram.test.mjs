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
  assert.match(out[0].text, /OFFICIAL/); assert.doesNotMatch(out[0].text, /RUMOR|REPORTED|Jeddah|bang/)
  assert.match(out[1].text, /RUMOR · UNCONFIRMED/); assert.equal(out[1].disable_notification, true)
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
})

test('이유가 비어 있는 연결 오류도 기록에 이유가 남는다', () => {
  const { why } = createRequire(import.meta.url)('../server/lib/telegram.js')
  assert.equal(why(new Error('timeout')), 'timeout')
  assert.equal(why(Object.assign(new AggregateError([]), { code: 'ETIMEDOUT' })), 'ETIMEDOUT')
  assert.equal(why(new AggregateError([Object.assign(new Error(''), { code: 'ENETUNREACH' })])), 'ENETUNREACH')
})

test('메시지 맨 위에 어느 나라 소식인지 먼저 적고, 항목 배지에도 나라와 도시를 붙인다', () => {
  const items = [rep('reported', 'Port closed in Jeddah', ['SA']), rep('reported', 'Doha airport delays', ['QA'])]
  const [m] = alertsFor({ 1: { lang: 'ko', levels: ['reported'], countries: ['SA', 'QA'] } }, items, ctx.siteUrl)
  assert.match(m.text, /^<b>📍 사우디아라비아, 카타르 · 새 소식<\/b>/)
  assert.match(m.text, /<b>\[사우디아라비아 · 언론 보도\]<\/b>/)
  const [one] = alertsFor({ 1: { lang: 'ko', levels: ['reported'], countries: ['SA'] } }, [items[0]], ctx.siteUrl)
  assert.match(one.text, /^<b>📍 사우디아라비아 · 새 소식<\/b>/)
  const withPlace = { ...rep('reported', 'Blast near Riyadh airport', ['SA']), places: [{ name: 'Riyadh', coords: [46.7, 24.7] }] }
  const [p] = alertsFor({ 1: { lang: 'ko', levels: ['reported'], countries: ['SA'] } }, [withPlace], ctx.siteUrl)
  assert.match(p.text, /<b>\[사우디아라비아 · 리야드 · 언론 보도\]<\/b>/)
  const [e] = alertsFor({ 1: { lang: 'en', levels: ['reported'], countries: ['SA'] } }, [withPlace], ctx.siteUrl)
  assert.match(e.text, /^<b>📍 Saudi Arabia · New<\/b>/)
  assert.match(e.text, /<b>\[Saudi Arabia · Riyadh · REPORTED\]<\/b>/)
  const many = ['SA', 'QA', 'KW', 'AE'].map(iso => rep('reported', `Headline in ${iso}`, [iso]))
  const [wide] = alertsFor({ 1: { lang: 'ko', levels: ['reported'], countries: ['SA', 'QA', 'KW', 'AE'] } }, many, ctx.siteUrl)
  assert.match(wide.text, /^<b>📍 사우디아라비아, 카타르 외 2곳 · 새 소식<\/b>/)
})

test('/ko 알림에는 저장된 한국어 제목을 링크로 쓰고 원문 영어를 아래에 작게 붙인다', () => {
  const KO = '제다 항구 폐쇄'
  setTranslator({ getKo: title => (title === 'Port closed in Jeddah' ? KO : null) })
  try {
    const [ko] = alertsFor({ 1: { lang: 'ko', levels: ['reported'], countries: ['SA'] } }, [rep('reported', 'Port closed in Jeddah')], ctx.siteUrl)
    assert.match(ko.text, /<a href="https:\/\/a\.net\/1">제다 항구 폐쇄<\/a>\n<i>Port closed in Jeddah<\/i>/)
    const [en] = alertsFor({ 1: { lang: 'en', levels: ['reported'], countries: ['SA'] } }, [rep('reported', 'Port closed in Jeddah')], ctx.siteUrl)
    assert.match(en.text, /<a href="https:\/\/a\.net\/1">Port closed in Jeddah<\/a>/); assert.doesNotMatch(en.text, /<i>/)
    const [fallback] = alertsFor({ 1: { lang: 'ko', levels: ['reported'], countries: ['SA'] } }, [rep('reported', 'Runway shut at Dammam airport')], ctx.siteUrl)
    assert.match(fallback.text, /<a href="https:\/\/a\.net\/1">Runway shut at Dammam airport<\/a>/); assert.doesNotMatch(fallback.text, /<i>/)
    const r = handle(msg('/now'), { 7: { lang: 'ko', levels: ['reported'], countries: ['SA'] } }, { ...ctx, osint: snap({ reports: [rep('reported', 'Port closed in Jeddah')] }) })
    assert.match(r.calls[0].params.text, /^<b>📍 사우디아라비아 · 지금 소식<\/b>/)
    assert.match(r.calls[0].params.text, /<a href="https:\/\/a\.net\/1">제다 항구 폐쇄<\/a>\n<i>Port closed in Jeddah<\/i>/)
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
