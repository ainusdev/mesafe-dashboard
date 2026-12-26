// 제보 · 제안하기 — 이름도 이메일도 없이 글만 받는다
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createRequire } from 'node:module'
const require = createRequire(import.meta.url), { mountFeedback, issueOf, statusOf, createNtfy } = require('../server/lib/feedback.js'), { renderInfo, renderIndex } = require('../server/lib/pages.js'), express = createRequire(new URL('../server/lib/pages.js', import.meta.url))('express')
const SITE = 'https://mesafe.ainus.dev'
async function open(o = {}) {
  const file = o.file || path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'fb-')), 'feedback.jsonl'), told = [], app = express()
  mountFeedback(app, { siteUrl: SITE, read: async () => [issue('open'), []], tell: t => { told.push(t); return Promise.reject(new Error('github down')) }, ...o, file })
  const s = app.listen(0, '127.0.0.1'); await new Promise(r => s.once('listening', r)); const base = `http://127.0.0.1:${s.address().port}`
  const send = (body, h = {}) => fetch(`${base}/ko/tell`, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', origin: SITE, 'cf-connecting-ip': '203.0.113.9', ...h }, body: new URLSearchParams(body) })
  return { file, told, send, get: u => fetch(base + u), rows: () => (fs.existsSync(file) ? fs.readFileSync(file, 'utf8').trim().split('\n').map(l => JSON.parse(l)) : []), close: () => s.close() }
}
test('글만 적으면 저장되고, 누구인지는 묻지도 적지도 않는다', async () => {
  const f = await open()
  try {
    const page = await (await f.get('/ko/tell?p=/ko/yemen')).text()
    assert.match(page, /<title>제보 · 제안하기 \| MESAFE<\/title>/); assert.match(page, /<h1>제보 · 제안하기<\/h1>/)
    assert.match(page, /이메일 없이 바로 전달됩니다\./); assert.match(page, /공개 이슈로 올라가니/); assert.match(page, /<label for="text">무엇을 알려 주시겠어요\?<\/label>/)
    assert.match(page, /<textarea[^>]*name="text"/); assert.match(page, /value="\/ko\/yemen"/); assert.doesNotMatch(page, /틀린 내용 알리기/)
    assert.doesNotMatch(page, /type="(email|tel)"|name="name"/)
    const en = await (await f.get('/en/tell')).text()
    assert.match(en, /<title>Tips &amp; ideas \| MESAFE<\/title>/); assert.match(en, /no email needed/i); assert.match(en, /<label for="text">What would you like to share\?<\/label>/)
    const r = await f.send({ text: ' 예멘 핀 위치가 틀렸어요 <b> ', page: '/ko/yemen' }); assert.equal(r.status, 200); assert.match(r.url, /\/ko\/tell\/[\w-]{16,}$/); assert.match(await r.text(), /고맙습니다/)
    const [row] = f.rows(); assert.deepEqual(Object.keys(row).sort(), ['at', 'id', 'page', 'text']); assert.equal(row.text, '예멘 핀 위치가 틀렸어요 <b>'); assert.doesNotMatch(fs.readFileSync(f.file, 'utf8'), /203\.0/)
    assert.equal(f.told.length, 1, '이슈 등록이 안 돼도 저장은 된다'); assert.equal(fs.statSync(f.file).mode & 0o077, 0, '남이 읽을 수 없게 저장한다')
  } finally { f.close() }
})
test('보내기 단추는 첫 제출에 잠가서 두 번 눌러도 한 번만 보내게 한다', async () => {
  const f = await open()
  try {
    const ko = await (await f.get('/ko/tell')).text(), en = await (await f.get('/en/tell')).text()
    assert.match(ko, /<form class="tell" method="post" action="\/ko\/tell" onsubmit="const b=this\.querySelector\('button\[type=submit\]'\);if\(b\)\{b\.disabled=true;b\.textContent='보내는 중…'\}">/)
    assert.match(en, /onsubmit="const b=this\.querySelector\('button\[type=submit\]'\);if\(b\)\{b\.disabled=true;b\.textContent='Sending…'\}">/)
    const code = ko.match(/onsubmit="([^"]+)"/)[1], btn = { disabled: false, textContent: '보내기' }
    new Function(code).call({ querySelector: () => btn })
    assert.equal(btn.disabled, true); assert.equal(btn.textContent, '보내는 중…')
  } finally { f.close() }
})
test('결과 화면은 저장을 강요하지 않고, 한 번에 주소를 복사하거나 공유 시트로 저장하게 한다', async () => {
  const f = await open({ tell: async () => 7, read: async () => [issue('open'), []] })
  try {
    const r = await f.send({ text: '예멘 핀 위치가 틀렸어요' }), html = await r.text()
    assert.match(html, /이 브라우저에서는 다시 들어오면 결과를 자동으로 볼 수 있어요\. 다른 기기에서도 확인하고 싶을 때만 아래 버튼으로 주소를 저장해 두세요\./)
    assert.doesNotMatch(html, /이 주소를 저장해 두면|볼 수 없습니다|저장해야/)
    assert.match(html, /<button type="button" id="copy" data-done="복사했어요!">주소 복사하기<\/button>/)
    assert.match(html, /<button type="button" id="share" hidden>공유 · 메모에 저장<\/button>/)
    const js = html.match(/<script>(\(function\(\)\{var u=location\.href[\s\S]*?)<\/script>/)[1], href = 'https://mesafe.ainus.dev/ko/tell/abcdefghij0123456789'
    const docOf = (copy, share) => ({ title: '고맙습니다 | MESAFE', getElementById: id => (id === 'copy' ? copy : share), createElement: () => ({ setAttribute() {}, style: {}, select() {}, remove() {} }), body: { appendChild() {} }, execCommand: () => false })
    const copied = [], copy = { dataset: { done: '복사했어요!' }, textContent: '주소 복사하기' }, share = { hidden: true }
    new Function('document', 'navigator', 'location', js)(docOf(copy, share), { clipboard: { writeText: t => { copied.push(t); return Promise.resolve() } } }, { href })
    assert.equal(share.hidden, true, '공유를 못 하면 공유 단추는 숨긴다')
    copy.onclick(); await tick()
    assert.deepEqual(copied, [href]); assert.equal(copy.textContent, '복사했어요!')
    const shared = [], copy2 = { dataset: { done: '복사했어요!' }, textContent: '주소 복사하기' }, share2 = { hidden: true }
    new Function('document', 'navigator', 'location', js)(docOf(copy2, share2), { share: d => { shared.push(d); return Promise.resolve() } }, { href })
    assert.equal(share2.hidden, false); share2.onclick()
    assert.deepEqual(shared, [{ title: '고맙습니다 | MESAFE', url: href }])
    const made = [], fbCopy = { dataset: { done: '복사했어요!' }, textContent: '주소 복사하기' }, fbShare = { hidden: true }
    const fbDoc = { ...docOf(fbCopy, fbShare), createElement: () => { const a = { value: '', setAttribute() {}, style: {}, select() {}, remove() { made.removed = true } }; made.push(a); return a }, execCommand: () => true }
    new Function('document', 'navigator', 'location', js)(fbDoc, {}, { href })
    fbCopy.onclick()
    assert.equal(fbCopy.textContent, '복사했어요!'); assert.equal(made.length, 1); assert.equal(made[0].value, href); assert.ok(made.removed)
    const en = await (await f.get(new URL(r.url).pathname.replace('/ko/', '/en/'))).text()
    assert.match(en, /This browser will remember the result when you come back\./); assert.match(en, /id="copy" data-done="Copied!">Copy address<\/button>/); assert.match(en, /id="share" hidden>Share or save to Notes<\/button>/)
  } finally { f.close() }
})
test('빈 글, 자동으로 채운 글, 다른 사이트에서 보낸 글, 너무 잦은 글은 저장하지 않는다', async () => {
  const f = await open()
  try {
    assert.equal((await f.send({ text: '  ' })).status, 400); assert.equal((await f.send({ text: 'spam', website: 'http://x' })).status, 200); assert.equal((await f.send({ text: 'x' }, { origin: 'https://evil.example' })).status, 403); assert.equal(f.rows().length, 0)
    assert.equal((await f.send({ text: 'a'.repeat(5000), page: 'javascript:alert(1)' })).status, 200); assert.equal(f.rows()[0].text.length, 1000); assert.equal(f.rows()[0].page, '')
    for (let i = 0; i < 4; i++) assert.equal((await f.send({ text: `n${i}` })).status, 200); assert.equal((await f.send({ text: 'too many' })).status, 429)
    assert.equal((await f.send({ text: 'other person' }, { 'cf-connecting-ip': '203.0.113.10' })).status, 200)
  } finally { f.close() }
})
test('모든 화면의 알리기 링크는 GitHub 가 아니라 이 사이트로 간다', () => {
  for (const html of [renderIndex({ lang: 'ko', siteUrl: SITE }), renderInfo({ lang: 'ko', key: 'about', siteUrl: SITE })]) { assert.match(html, /href="\/ko\/tell[^"]*"/); assert.doesNotMatch(html, /github\.com[^"]*issues/) }
  assert.match(renderInfo({ lang: 'ko', key: 'privacy', siteUrl: SITE }), /보낸 글과 시각/)
})
test('이슈에는 글이 그대로 실리되, 남을 부르거나 서식을 깨지 못한다', () => {
  const i = issueOf({ text: '@octocat 핀이\n틀림 ```\n# 제목', page: '/ko/yemen', at: '2026-12-26T12:00:00.000Z' }, SITE)
  assert.equal(i.title, '제보: @octocat 핀이 틀림 \'\'\' # 제목'); assert.ok(i.body.includes(`${SITE}/ko/yemen`)); assert.match(i.body, /확인되지 않은/)
  const [, inner] = i.body.split('```text\n'); assert.ok(inner.includes('@octocat') && inner.indexOf('```') > inner.indexOf('# 제목')); assert.equal((i.body.match(/```/g) || []).length, 2)
  assert.ok(issueOf({ text: '가'.repeat(500), page: '', at: '' }, SITE).title.length < 70)
})
const issue = (state, state_reason = null) => ({ state, state_reason }), say = (body, author_association = 'COLLABORATOR') => ({ body, author_association })
test('결과는 이슈가 닫힌 까닭과 우리가 쓴 답변으로 정한다', () => {
  assert.deepEqual(statusOf(issue('open'), [say('내부 메모')]), { key: 'checking', reason: '' })
  assert.deepEqual(statusOf(issue('closed', 'completed'), [say('답변: 예전 답'), say('답변: 원문과 달라서 고쳤습니다.')]), { key: 'applied', reason: '원문과 달라서 고쳤습니다.' })
  assert.deepEqual(statusOf(issue('closed', 'not_planned'), [say('답변: 두 곳에서 확인하니 지금 내용이 맞습니다.'), say('답변: 가짜', 'NONE')]), { key: 'declined', reason: '두 곳에서 확인하니 지금 내용이 맞습니다.' })
  assert.deepEqual(statusOf(issue('closed', 'completed'), []), { key: 'applied', reason: '' })
})
test('보낸 사람은 비밀 주소에서 결과와 이유를 보고, 다시 켜도 남아 있다', async () => {
  let now = [issue('open'), []], asked = 0
  const f = await open({ tell: async () => 7, read: async n => { asked++; assert.equal(n, 7); return now }, keepMs: 0 })
  try {
    const first = await f.send({ text: '틀렸어요' }), url = new URL(first.url).pathname; assert.match(await first.text(), /확인 중/)
    now = [issue('closed', 'not_planned'), [say('답변: 원문이 <맞습니다>')]]
    const html = await (await f.get(url)).text(); assert.match(html, /반려됨/); assert.match(html, /원문이 &lt;맞습니다&gt;/); assert.match(html, /noindex/); assert.doesNotMatch(html, /googletagmanager|cloudflareinsights|og:url|canonical/, '비밀 주소를 방문 집계에 넘기지 않는다')
    assert.ok(asked >= 1); assert.equal((await f.get('/ko/tell/aaaaaaaaaaaaaaaa')).status, 404)
    const again = await open({ file: f.file, read: async () => now, keepMs: 0 }); try { assert.match(await (await again.get(url)).text(), /반려됨/) } finally { again.close() }
    now = null; const broken = await open({ file: f.file, read: async () => { throw new Error('x') }, keepMs: 0 }); try { assert.match(await (await broken.get(url)).text(), /지금은 결과를 불러오지 못했습니다/) } finally { broken.close() }
  } finally { f.close() }
})
test('이슈에는 팩트 체크 뒤에만 반영하라고 적고, 결과 주소는 적지 않는다', () => {
  const b = issueOf({ id: 'secret-secret-secret', text: 'x', page: '', at: '' }, SITE).body; assert.match(b, /팩트 체크/); assert.match(b, /답변:/); assert.doesNotMatch(b, /secret/)
})
test('보낸 적이 없는 사람에게는 지난번 글 링크를 보여 주지 않는다', async () => {
  const f = await open()
  try {
    const js = (await (await f.get('/ko/tell')).text()).match(/<script>(try\{const i=localStorage[\s\S]*?)<\/script>/)[1]
    const run = store => { const last = { hidden: true }; new Function('localStorage', 'last', js)(store, last); return last }
    assert.equal(run({}).hidden, true); assert.equal(run({ mesafeTell: 'abcdefghij0123456789' }).href, '/ko/tell/abcdefghij0123456789')
  } finally { f.close() }
})
test('제보 화면은 커피 원과 함께 텔레그램 원도 떠 있고, 봇 이름은 요청할 때 읽는다', async () => {
  let name = ''
  const f = await open({ getBotName: () => name })
  try {
    const off = await (await f.get('/ko/tell')).text()
    assert.match(off, /<a class="fab fab-coffee"/); assert.doesNotMatch(off, /fab fab-tg/); assert.doesNotMatch(off, /fab fab-tell/, '이미 제보하는 화면에는 제보 원을 띄우지 않는다')
    name = 'mesafe_bot'
    const on = await (await f.get('/en/tell')).text()
    assert.match(on, /<a class="fab fab-tg" data-ev="open_telegram" href="https:\/\/t\.me\/mesafe_bot" rel="noopener" aria-label="Subscribe on Telegram"/)
    assert.match(on, /<a class="fab fab-coffee"/); assert.doesNotMatch(on, /fab fab-tell/)
    assert.equal((on.match(/data-ev="open_telegram"/g) || []).length, 1)
    const sent = await (await f.send({ text: '제보 화면 확인' })).text()
    assert.match(sent, /fab fab-coffee/); assert.doesNotMatch(sent, /fab fab-tell/, '결과 화면에도 제보 원은 없다')
  } finally { f.close() }
})
const tick = (ms = 20) => new Promise(r => setTimeout(r, ms))
test('TELL_NTFY_URL 이 없거나 비어 있으면 ntfy 로 아무것도 보내지 않는다', async () => {
  const before = [process.env.TELL_NTFY_URL, process.env.TELL_NTFY_TOKEN], calls = []
  const fake = (...a) => { calls.push(a); return Promise.resolve({ ok: true }) }
  try {
    delete process.env.TELL_NTFY_URL; delete process.env.TELL_NTFY_TOKEN
    await createNtfy({ fetchImpl: fake })({ lang: 'ko', page: '/ko/yemen', text: '틀렸어요', at: '2026-12-26T12:00:00.000Z' })
    await createNtfy({ url: '   ', token: 'tk_x', fetchImpl: fake })({ lang: 'ko', text: '틀렸어요' })
    assert.equal(calls.length, 0)
    const f = await open()
    try { const r = await f.send({ text: '주소가 없으면 조용히 저장만' }); assert.equal(r.status, 200); assert.equal(f.rows().length, 1) } finally { f.close() }
  } finally { for (const [k, v] of [['TELL_NTFY_URL', before[0]], ['TELL_NTFY_TOKEN', before[1]]]) { if (v === undefined) delete process.env[k]; else process.env[k] = v } }
})
test('제보가 저장되면 ntfy 로 ASCII 제목과 짧은 본문을 보내고, 토큰이 있으면 Bearer 로 붙인다', async () => {
  const url = 'https://ntfy.example.test/mesafe-test-topic', token = 'tk_test_123', sent = []
  const notify = createNtfy({ url, token, fetchImpl: async (u, init) => { sent.push({ u, init }); return { ok: true, status: 200 } } })
  const f = await open({ notify })
  try {
    const r = await f.send({ text: '예멘 핀 위치가 틀렸어요\n두 번째 줄', page: '/ko/yemen' })
    assert.equal(r.status, 200); assert.match(r.url, /\/ko\/tell\/[\w-]{16,}$/)
    for (let i = 0; i < 20 && !sent.length; i++) await tick(10)
    assert.equal(sent.length, 1)
    const [{ u, init }] = sent
    assert.equal(u, url); assert.equal(init.method, 'POST'); assert.ok(init.signal instanceof AbortSignal)
    assert.equal(init.headers.Title, 'MESAFE new report'); assert.match(init.headers.Title, /^[\x20-\x7e]+$/, '헤더는 ASCII 만')
    assert.equal(init.headers.Tags, 'speech_balloon'); assert.equal(init.headers.Priority, 'default'); assert.equal(init.headers.Authorization, `Bearer ${token}`)
    assert.match(init.body, /^\[ko\] \/ko\/yemen\n예멘 핀 위치가 틀렸어요 두 번째 줄\n\d{4}-\d\d-\d\d \d\d:\d\d UTC$/)
    assert.ok(Array.from(init.body).length <= 500)
  } finally { f.close() }
  const long = [], noTok = createNtfy({ url, fetchImpl: async (u, init) => { long.push(init); return { ok: true } } })
  await noTok({ lang: 'en', page: '/en/yemen', text: '가'.repeat(2000), at: '2026-12-26T12:00:00.000Z' })
  assert.equal(long[0].headers.Authorization, undefined, '토큰이 없으면 Authorization 을 붙이지 않는다')
  assert.ok(Array.from(long[0].body).length <= 500); assert.match(long[0].body, /…\n2026-12-26 12:00 UTC$/)
})
test('횟수 제한·스팸 함정·빈 글은 ntfy 로 보내지 않는다', async () => {
  const sent = [], f = await open({ notify: async p => { sent.push(p) } })
  try {
    assert.equal((await f.send({ text: 'trap', website: 'http://x' })).status, 200); assert.equal((await f.send({ text: '  ' })).status, 400)
    for (let i = 0; i < 6; i++) await f.send({ text: `n${i}` })
    await tick()
    assert.deepEqual(sent.map(p => p.text), ['n0', 'n1', 'n2', 'n3', 'n4']); assert.equal(sent[0].lang, 'ko')
  } finally { f.close() }
})
test('ntfy 가 죽거나 응답이 없어도 제보는 그대로 저장되고, 로그에 주소·토큰을 남기지 않는다', async () => {
  const url = 'https://ntfy.example.test/very-secret-topic', token = 'tk_super_secret_999', logs = [], warn = (tag, msg) => logs.push(String(msg))
  const down = createNtfy({ url, token, log: warn, fetchImpl: async () => { throw new Error(`connect ECONNREFUSED ${url} ${token}`) } })
  const f = await open({ notify: down })
  try {
    const r = await f.send({ text: '서버가 죽어도 저장' }); assert.equal(r.status, 200); assert.match(r.url, /\/ko\/tell\//); assert.equal(f.rows()[0].text, '서버가 죽어도 저장')
  } finally { f.close() }
  for (let i = 0; i < 20 && !logs.length; i++) await tick(10)
  assert.equal(logs.length, 1); assert.match(logs[0], /<url>/); assert.doesNotMatch(logs.join('\n'), new RegExp(`${url}|${token}`))
  const slowLogs = []
  const hanging = createNtfy({ url, timeoutMs: 40, log: (tag, msg) => slowLogs.push(String(msg)), fetchImpl: (u, init) => new Promise((_, no) => init.signal.addEventListener('abort', () => no(init.signal.reason))) })
  const g = await open({ notify: hanging })
  try {
    const started = Date.now(), r = await g.send({ text: '느린 푸시' }); assert.equal(r.status, 200)
    assert.ok(Date.now() - started < 500, '제출은 ntfy 를 기다리지 않는다')
    await tick(80)
    assert.equal(slowLogs.length, 1); assert.match(slowLogs[0], /TimeoutError|aborted|timeout/i)
  } finally { g.close() }
})
