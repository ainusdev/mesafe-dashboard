// 틀린 내용 알리기 — 이름 없이 글만 받는다. 이 맥에 먼저 저장하고 GitHub 이슈로 올린다. 누가 보냈는지는 저장하지 않는다.
// 보낸 사람은 비밀 주소에서 결과를 본다. 결과는 이슈에서 정한다: 반영하면 completed, 반려하면 not planned 로 닫고 '답변: 이유' 댓글을 남긴다.
const fs = require('fs')
const path = require('path')
const { execFile } = require('child_process')
const { randomBytes } = require('crypto')
const express = require('express')
const SITE = require('../data/site.json')
const { log } = require('./logger')
const { LANGS, layout, esc } = require('./pages')

const MAX = 1000, WINDOW_MS = 600_000, PER_PERSON = 5, PER_DAY = 50, NTFY_MAX = 500, NTFY_TIMEOUT_MS = 4000
const T = {
  en: { title: 'Report a mistake', desc: 'Tell us what is wrong on MESAFE without giving your name.', note: 'We do not ask for your name or contact. What you write is posted where anyone can read it, so leave out phone numbers and other personal details.', label: 'What is wrong?', send: 'Send', thanks: 'Thank you', done: 'Keep this address to see the result. Only people with the address can open it.', status: { received: 'Received', checking: 'Checking the facts', applied: 'Corrected', declined: 'Not changed', unknown: 'We cannot load the result right now. Please open this page again later.' }, explain: { received: 'We will check it soon.', checking: 'We compare it with the original source before we change anything.', applied: '', declined: '' }, why: 'Reason', noWhy: 'We have not written the reason yet.', yours: 'What you wrote', last: 'See the result of your last report', empty: 'Please write what is wrong.', busy: 'Too many messages just now. Please try again in 10 minutes.', back: 'Back to the map' },
  ko: { title: '틀린 내용 알리기', desc: '이름을 밝히지 않고 MESAFE의 틀린 내용을 알려 주세요.', note: '이름이나 연락처는 받지 않습니다. 보낸 글은 누구나 볼 수 있는 곳에 올라가니 전화번호 같은 개인정보는 적지 마세요.', label: '무엇이 틀렸나요?', send: '보내기', thanks: '고맙습니다', done: '이 주소를 저장해 두면 결과를 볼 수 있습니다. 주소를 아는 사람만 볼 수 있습니다.', status: { received: '접수됨', checking: '확인 중', applied: '반영됨', declined: '반려됨', unknown: '지금은 결과를 불러오지 못했습니다. 나중에 다시 열어 주세요.' }, explain: { received: '곧 확인하겠습니다.', checking: '원문과 맞는지 확인한 다음에만 고칩니다.', applied: '', declined: '' }, why: '이유', noWhy: '이유를 아직 적지 않았습니다.', yours: '보낸 글', last: '지난번에 보낸 글의 결과 보기', empty: '무엇이 틀렸는지 적어 주세요.', busy: '지금은 글이 너무 많습니다. 10분 뒤에 다시 보내 주세요.', back: '지도로 돌아가기' },
}
const pageOf = p => (/^\/[a-z0-9/-]{0,80}$/.test(p || '') ? p : '')

// 새 제보를 ntfy 로 푸시한다. 주소는 TELL_NTFY_URL 환경 변수로만 받고, 없으면 아무것도 하지 않는다.
// 제목은 헤더라서 ASCII 만 쓴다(한국어는 fetch 가 ByteString 오류로 거부한다). 주소와 토큰은 로그에 남기지 않는다.
const ntfyText = ({ lang = '', page = '', text = '', at = '' }) => {
  const head = `[${lang || '?'}] ${page || '/'}`, tail = at ? `\n${String(at).slice(0, 16).replace('T', ' ')} UTC` : ''
  const room = Math.max(1, NTFY_MAX - Array.from(head).length - Array.from(tail).length - 1)
  const chars = Array.from(String(text).replace(/\s+/g, ' ').trim())
  return `${head}\n${chars.length > room ? `${chars.slice(0, room - 1).join('')}…` : chars.join('')}${tail}`
}
function createNtfy({ url = process.env.TELL_NTFY_URL, token = process.env.TELL_NTFY_TOKEN, fetchImpl, timeoutMs = NTFY_TIMEOUT_MS, log: warn = log } = {}) {
  const target = String(url || '').trim(), key = String(token || '').trim()
  if (!/^https?:\/\/\S+$/i.test(target)) return async () => {}
  const hide = s => { let t = String(s); if (key) t = t.split(key).join('<token>'); return t.split(target).join('<url>') }
  return async payload => {
    const headers = { Title: 'MESAFE new report', Tags: 'speech_balloon', Priority: 'default' }
    if (key) headers.Authorization = `Bearer ${key}`
    try {
      const doFetch = fetchImpl || ((...a) => globalThis.fetch(...a))
      const res = await doFetch(target, { method: 'POST', headers, body: ntfyText(payload), signal: AbortSignal.timeout(timeoutMs) })
      if (res && res.ok === false) warn('Feedback', `ntfy ${res.status}`, 'warn')
    } catch (e) {
      warn('Feedback', `ntfy: ${hide(e?.message || e?.name || e)}`, 'warn')
    }
  }
}

// 남의 글은 글상자 안에만 넣어 사람을 부르거나 서식을 바꾸지 못하게 한다
function issueOf({ text, page, at }, siteUrl) {
  const safe = text.replace(/`/g, "'"), line = safe.replace(/\s+/g, ' ')
  return { title: `제보: ${line.length > 50 ? `${line.slice(0, 50)}…` : line}`, body: `화면: ${page ? `${siteUrl}${page}` : '모름'}\n시각: ${at}\n\n\`\`\`text\n${safe}\n\`\`\`\n\n사이트의 익명 제보 화면에서 자동으로 올라온 글입니다. **확인되지 않은 내용입니다.**

처리하는 법
1. 팩트 체크: 원문과 맞는지 보고, 되도록 서로 다른 출처 두 곳에서 확인합니다. 확인되기 전에는 사이트를 고치지 않습니다.
2. 댓글로 \`답변: 이유\` 를 적습니다. 보낸 사람에게 그대로 보입니다.
3. 반영했으면 Close as completed, 반려하면 Close as not planned 로 닫습니다.` }
}
// 이 맥에 이미 로그인된 gh 를 쓴다. 없으면 저장만 한다.
const gh = (args, input) => new Promise((ok, no) => { const c = execFile(SITE.ghPath, ['api', ...args], { timeout: 30000 }, (e, out) => (e ? no(new Error(`gh: ${e.code ?? e.signal}`)) : ok(out))); c.stdin.on('error', () => {}); c.stdin.end(input) })
const toGitHub = siteUrl => row => gh(['--method', 'POST', `repos/${SITE.issueRepo}/issues`, '--input', '-', '--jq', '.number'], JSON.stringify(issueOf(row, siteUrl))).then(Number)
const fromGitHub = n => Promise.all([`repos/${SITE.issueRepo}/issues/${n}`, `repos/${SITE.issueRepo}/issues/${n}/comments?per_page=100`].map(u => gh([u], '').then(JSON.parse)))
// 답변은 저장소 사람이 '답변:'으로 시작해 쓴 마지막 댓글이다
function statusOf(issue, comments) {
  const reply = comments.filter(c => ['OWNER', 'MEMBER', 'COLLABORATOR'].includes(c.author_association) && /^답변:/.test(c.body || '')).pop()
  if (issue.state !== 'closed') return { key: 'checking', reason: '' }
  return { key: issue.state_reason === 'completed' ? 'applied' : 'declined', reason: reply ? reply.body.replace(/^답변:\s*/, '').trim() : '' }
}

function mountFeedback(app, { siteUrl, file = path.join(__dirname, '..', 'state', 'feedback.jsonl'), tell = toGitHub(siteUrl), read = fromGitHub, keepMs = 60_000, notify = createNtfy(), getBotName = () => '' }) {
  const rows = new Map(), results = new Map()   // 비밀 번호 → 보낸 글, 이슈 번호 → 결과
  const write = o => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.appendFileSync(file, `${JSON.stringify(o)}\n`, { mode: 0o600 }) }
  const keep = o => rows.set(o.id, { ...rows.get(o.id), ...o })
  try { for (const l of fs.readFileSync(file, 'utf8').split('\n')) if (l) keep(JSON.parse(l)) } catch { /* 아직 없다 */ }
  const resultOf = async row => {
    if (!row.issue) return { key: 'received', reason: '' }
    const old = results.get(row.issue); if (old && Date.now() - old.at < keepMs) return old
    try { const now = { ...statusOf(...await read(row.issue)), at: Date.now() }; results.set(row.issue, now); return now } catch (e) { log('Feedback', `result ${row.issue}: ${e.message}`, 'warn'); return { key: 'unknown', reason: '' } }
  }
  const seen = new Map(); let day = '', today = 0
  const page = (lang, body, secret) => layout({ lang, path: '/tell', title: `${T[lang].title} | MESAFE`, desc: T[lang].desc, siteUrl, body, secret, fabs: { botName: getBotName(), way: 'show' } })
  const form = (lang, from, error = '') => page(lang, `<h1>${T[lang].title}</h1><p>${T[lang].note}</p>${error ? `<p role="alert"><strong>${error}</strong></p>` : ''}<form class="tell" method="post" action="/${lang}/tell"><label for="text">${T[lang].label}</label><textarea id="text" name="text" rows="6" maxlength="${MAX}" required></textarea><input type="hidden" name="page" value="${esc(pageOf(from))}"><p class="trap" aria-hidden="true"><input name="website" tabindex="-1" autocomplete="off"></p><button type="submit">${T[lang].send}</button></form><p class="go"><a id="last" hidden>${T[lang].last}</a></p><script>try{const i=localStorage.mesafeTell;if(i&&/^[\\w-]+$/.test(i)){last.href='/${lang}/tell/'+i;last.hidden=false}}catch{}</script>`)
  const allowed = who => {
    const now = Date.now(), date = new Date(now).toISOString().slice(0, 10); if (date !== day) { day = date; today = 0 }
    for (const [k, v] of seen) if (now - v[v.length - 1] > WINDOW_MS) seen.delete(k)
    const mine = (seen.get(who) || []).filter(t => now - t < WINDOW_MS); if (mine.length >= PER_PERSON || today >= PER_DAY) return false
    seen.set(who, [...mine, now]); today++; return true
  }
  for (const lang of LANGS) {
    const t = T[lang], send = (res, code, html) => res.status(code).set('Cache-Control', 'no-store').type('html').send(html)
    app.get(`/${lang}/tell`, (req, res) => send(res, 200, form(lang, String(req.query.p || ''))))
    app.post(`/${lang}/tell`, express.urlencoded({ extended: false, limit: '32kb' }), async (req, res) => {
      const { text = '', page: from = '', website = '' } = req.body || {}
      if (req.get('origin') && req.get('origin') !== siteUrl) return send(res, 403, form(lang, ''))
      if (website) return send(res, 200, page(lang, `<h1>${t.thanks}</h1>`))
      const clean = String(text).replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, '').trim().slice(0, MAX); if (!clean) return send(res, 400, form(lang, String(from), t.empty))
      if (!allowed(req.get('cf-connecting-ip') || req.ip)) return send(res, 429, form(lang, String(from), t.busy))
      const row = { id: randomBytes(15).toString('base64url'), at: new Date().toISOString(), page: pageOf(String(from)), text: clean }
      write(row); keep(row)
      // 횟수 제한과 저장을 마친 뒤에만, 기다리지 않고 푸시한다. 느리거나 꺼져 있어도 제출은 그대로 진행한다.
      Promise.resolve().then(() => notify({ lang, ...row })).catch(() => {})
      try { const issue = await tell(row); if (issue > 0) { write({ id: row.id, issue }); keep({ id: row.id, issue }) } log('Feedback', `issue ${issue}`) } catch (e) { log('Feedback', `issue failed, kept in file: ${e.message}`, 'error') }
      res.redirect(303, `/${lang}/tell/${row.id}`)
    })
    // 보낸 사람만 아는 주소. 검색에 나오지 않게 한다.
    app.get(`/${lang}/tell/:id`, async (req, res) => {
      const row = rows.get(req.params.id); if (!row) return send(res, 404, form(lang, ''))
      const { key, reason } = await resultOf(row), ended = key === 'applied' || key === 'declined'
      res.set('X-Robots-Tag', 'noindex').set('Referrer-Policy', 'no-referrer')
      send(res, 200, page(lang, `<h1>${ended ? t.status[key] : t.thanks}</h1>${ended ? `<p><strong>${t.why}</strong></p><p>${esc(reason || t.noWhy)}</p>` : `<p><strong>${t.status[key]}</strong></p>${t.explain[key] ? `<p>${t.explain[key]}</p>` : ''}<p>${t.done}</p>`}<h2>${t.yours}</h2><p>${esc(row.text)}</p><p class="go"><a href="/${lang}">${t.back}</a></p><script>try{localStorage.mesafeTell='${row.id}'}catch{}</script>`, true))
    })
  }
}
const checkGitHub = () => gh([`repos/${SITE.issueRepo}`, '--jq', '.has_issues'], '').then(o => log('Feedback', `GitHub ready: ${o.trim()}`), e => log('Feedback', `GitHub not ready: ${e.message}`, 'warn'))
module.exports = { mountFeedback, issueOf, statusOf, checkGitHub, createNtfy, ntfyText }
