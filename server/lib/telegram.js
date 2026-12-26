// 텔레그램 봇 — 사람마다 나라와 등급(공식·보도·루머)을 골라 받는다. 판정은 순수 함수, 보내기와 저장은 createBot 만 한다.
const fs = require('fs')
const path = require('path')
const axios = require('axios')
const CONFIG = require('../data/telegram.json')
const COUNTRIES = require('../data/countries.json')
const CITIES = require('../data/cities.json')
const STRIKE = require('../data/strikes.json')
const { LABELS, isFresh, similar, words, esc, snapshot } = require('./osint')
const { getKo } = require('./translate')

const RANK = ['rumor', 'reported', 'official'] // 낮은 것부터
const LEVELS = [...RANK].reverse()
const EMPTY_SENT = { official: [], reports: [], officialReady: false, reportsReady: false }
const T = {
  en: {
    panel: 'Choose what you want to receive.\n\n1. Tap the kinds of news you want.\n2. Tap your countries.\n\nOnly new items are sent. Rumors are off until you turn them on, and arrive without sound.\n\nThis is not an official warning system. We link to sources and do not verify them.\n\n/now shows the current items. /stop ends alerts and deletes your settings. We store only your chat number and these choices.',
    pick: 'Choose at least one country first: /settings', stop: 'Alerts are off and your settings are deleted. /start turns them on again.', help: '/settings, /now, /stop', lang: '한국어로 보기',
    new: 'New', current: 'Current', none: 'No items for your choices.', more: n => `+${n} more on the site`,
  },
  ko: {
    panel: '받고 싶은 것만 고르세요.\n\n1. 받을 소식의 등급을 누르세요.\n2. 나라를 누르세요.\n\n새 소식만 보냅니다. 루머는 직접 켜기 전에는 오지 않고, 켜도 소리 없이 옵니다.\n\n공식 경보가 아닙니다. 출처를 연결할 뿐 직접 확인하지 않습니다.\n\n/now 는 지금 소식을 보여 줍니다. /stop 은 알림을 끝내고 설정을 지웁니다. 저장하는 것은 대화방 번호와 고른 내용뿐입니다.',
    pick: '먼저 나라를 하나 이상 고르세요: /settings', stop: '알림을 끄고 설정을 지웠습니다. /start 로 다시 켤 수 있습니다.', help: '/settings, /now, /stop', lang: 'English',
    new: '새 소식', current: '지금 소식', none: '고른 조건에 맞는 소식이 없습니다.', more: n => `그 밖에 ${n}건은 사이트에 있습니다`,
  },
}

const toggle = (list, v, order) => order.filter(x => (x === v ? !list.includes(v) : list.includes(x)))
const ISOS = COUNTRIES.map(c => c.iso)
const newSub = code => ({ lang: String(code || '').startsWith('ko') ? 'ko' : 'en', levels: [...CONFIG.defaultLevels], countries: [] })
const matches = (sub, i) => sub.levels.includes(i.level) && (i.iso ? [i.iso] : i.isos).some(x => sub.countries.includes(x))

function keyboard(sub) {
  const mark = on => (on ? '✅' : '⬜')
  const countries = COUNTRIES.map(c => ({ text: `${mark(sub.countries.includes(c.iso))} ${c.name[sub.lang]}`, callback_data: `c:${c.iso}` }))
  return { inline_keyboard: [
    ...LEVELS.map(l => [{ text: `${mark(sub.levels.includes(l))} ${LABELS[sub.lang][l]}`, callback_data: `l:${l}` }]),
    ...Array.from({ length: Math.ceil(countries.length / 2) }, (_, i) => countries.slice(i * 2, i * 2 + 2)),
    [{ text: T[sub.lang].lang, callback_data: 'g' }],
  ] }
}

const countryBy = iso => COUNTRIES.find(c => c.iso === iso)
const itemIsos = i => (i.iso ? [i.iso] : i.isos || []).filter(iso => countryBy(iso))
// 소식에 나온 나라 이름. 볼 사람이 고른 나라를 앞에 둔다
function countriesOf(items, sub) {
  const picked = new Set(items.flatMap(itemIsos)), chosen = sub.countries.filter(iso => picked.has(iso)), isos = chosen.length ? chosen : [...picked]
  return isos.map(iso => countryBy(iso).name[sub.lang])
}
// 메시지 맨 위에 어디 이야기인지 적는다. 네 곳 이상이면 두 곳만 적고 나머지는 수로 센다
function whereOf(items, sub) {
  const names = countriesOf(items, sub)
  return names.length <= 3 ? names.join(', ') : sub.lang === 'ko' ? `${names.slice(0, 2).join(', ')} 외 ${names.length - 2}곳` : `${names.slice(0, 2).join(', ')} +${names.length - 2} more`
}
// 제목 앞에 붙일 첫 도시. 나라 이름과 같거나 너무 길면 뺀다
function placeOf(i, lang, iso) {
  const p = i.places?.[0]?.name
  if (!p || COUNTRIES.some(c => c.name.en.toLowerCase() === p.toLowerCase() || c.name.ko === p)) return ''
  if (lang === 'ko') return CITIES[iso]?.find(c => c.en.toLowerCase() === p.toLowerCase())?.ko || STRIKE.ko?.[p] || p
  return p
}
function line(i, lang) {
  const when = i.at ? ` · ${new Date(i.at).toISOString().slice(0, i.dateOnly ? 10 : 16).replace('T', ' ')}${i.dateOnly ? '' : ' UTC'}` : ''
  const isos = itemIsos(i), names = isos.slice(0, 2).map(iso => countryBy(iso).name[lang]), place = placeOf(i, lang, isos[0])
  const parts = [...names, place, LABELS[lang][i.level]].filter(Boolean), badge = parts.join(' · ').length <= 44 ? parts : [...names, LABELS[lang][i.level]].filter(Boolean)
  const ko = lang === 'ko' ? (i.titleKo || getKo(i.title)) : null, en = esc(String(i.title).slice(0, 200))
  // /ko 로 받는 사람에게는 저장된 한국어 제목을 링크로, 원문 영어는 그 아래 작게 둔다
  const title = ko && ko !== i.title ? `<a href="${esc(i.url)}">${esc(String(ko).slice(0, 200))}</a>\n<i>${en}</i>` : `<a href="${esc(i.url)}">${en}</a>`
  return `<b>[${esc(badge.join(' · '))}]</b> ${title}\n${esc(i.source)}${i.state ? ` · ${LABELS[lang].state}` : ''}${when}`
}
// 고른 나라 가운데 이 소식에 나온 나라의 페이지로 잇는다
function pageLinks(items, sub, siteUrl) {
  const isos = new Set(items.flatMap(i => (i.iso ? [i.iso] : i.isos)))
  return COUNTRIES.filter(c => isos.has(c.iso) && sub.countries.includes(c.iso)).map(c => `<a href="${esc(siteUrl)}/${sub.lang}/${c.slug}">${c.name[sub.lang]}</a>`).join(' · ')
}
function digest(items, sub, head, siteUrl) {
  const { lang } = sub
  const sorted = [...items].sort((a, b) => RANK.indexOf(b.level) - RANK.indexOf(a.level) || b.at - a.at), max = CONFIG.maxItemsPerMessage
  const more = sorted.length > max ? [`<a href="${esc(siteUrl)}/${lang}">${T[lang].more(sorted.length - max)}</a>`] : []
  return [`<b>📍 ${esc([whereOf(items, sub), head].filter(Boolean).join(' · '))}</b>`, ...sorted.slice(0, max).map(i => line(i, lang)), ...more, `🗺 ${pageLinks(items, sub, siteUrl)}`].join('\n\n')
}

function nowText(sub, { osint, now, siteUrl }) {
  const t = T[sub.lang], l = LABELS[sub.lang]
  if (!sub.countries.length) return t.pick
  const offOk = isFresh('official', osint.officialAt, now), repOk = isFresh('reports', osint.reportsAt, now)
  const items = [...(offOk ? osint.official : []), ...(repOk ? osint.reports : [])].filter(i => matches(sub, i))
  const unknown = [!offOk && sub.levels.includes('official') && l.offUnknown, !repOk && sub.levels.some(x => x !== 'official') && l.repUnknown].filter(Boolean)
  return [items.length || !unknown.length ? (items.length ? digest(items, sub, t.current, siteUrl) : t.none) : '', ...unknown].filter(Boolean).join('\n\n')
}

// 받은 말 하나 → 새 구독 목록과 보낼 답. 1:1 대화만 받는다.
function handle(update, subs, ctx) {
  const cq = update.callback_query, m = cq ? cq.message : update.message
  if (!m || m.chat?.type !== 'private') return { subs, calls: [] }
  const id = m.chat.id, sub = subs[id] || newSub((cq || m).from?.language_code)
  const say = (text, extra) => ({ method: 'sendMessage', params: { chat_id: id, text, parse_mode: 'HTML', link_preview_options: { is_disabled: true }, ...extra } })
  if (cq) {
    const [kind, value] = String(cq.data || '').split(':')
    const next = kind === 'l' ? { ...sub, levels: toggle(sub.levels, value, LEVELS) }
      : kind === 'c' ? { ...sub, countries: toggle(sub.countries, value, ISOS) }
        : kind === 'g' ? { ...sub, lang: sub.lang === 'ko' ? 'en' : 'ko' } : sub
    return { subs: { ...subs, [id]: next }, calls: [
      { method: 'answerCallbackQuery', params: { callback_query_id: cq.id } },
      { method: 'editMessageText', params: { chat_id: id, message_id: m.message_id, text: T[next.lang].panel, reply_markup: keyboard(next) } },
    ] }
  }
  const [first, arg] = String(m.text || '').trim().split(/\s+/), cmd = first.split('@')[0]
  if (cmd === '/start' || cmd === '/settings') {
    // 사이트 버튼으로 오면 /start SA 처럼 나라가 붙어 온다
    const next = ISOS.includes(arg) ? { ...sub, countries: ISOS.filter(x => x === arg || sub.countries.includes(x)) } : sub
    return { subs: { ...subs, [id]: next }, calls: [say(T[next.lang].panel, { reply_markup: keyboard(next) })] }
  }
  if (cmd === '/stop') { const { [id]: _gone, ...rest } = subs; return { subs: rest, calls: [say(T[sub.lang].stop)] } }
  if (cmd === '/now') return { subs, calls: [say(nowText(sub, ctx))] }
  return { subs, calls: [say(T[sub.lang].help)] }
}

// 아직 안 보낸 것만 고른다. 처음 받은 자료는 기준으로만 삼는다. 같은 이야기는 등급이 올라갔을 때만 다시 고른다.
function pickNew({ official, reports, officialAt, reportsAt }, sent, now) {
  const key = i => `${i.iso}|${i.source}|${i.at}`
  const newOfficial = officialAt ? official.filter(i => !sent.official.includes(key(i))) : []
  const known = sent.reports.filter(r => now - r.sentAt < CONFIG.rememberHours * 3600_000), newReports = []
  for (const i of reportsAt ? reports : []) {
    if (known.some(s => RANK.indexOf(s.level) >= RANK.indexOf(i.level) && similar(words(s.title), words(i.title)))) continue
    newReports.push(i); known.push({ level: i.level, title: i.title, sentAt: now })
  }
  return {
    fresh: [...(sent.officialReady ? newOfficial : []), ...(sent.reportsReady ? newReports : [])],
    sent: { official: [...sent.official, ...newOfficial.map(key)], reports: known, officialReady: sent.officialReady || !!officialAt, reportsReady: sent.reportsReady || !!reportsAt },
  }
}
// 한 사람에게 한 번에 한 통으로 묶는다. 루머만 있으면 소리 없이 보낸다.
function alertsFor(subs, fresh, siteUrl) {
  return Object.entries(subs).flatMap(([chat_id, sub]) => {
    const mine = fresh.filter(i => matches(sub, i))
    return mine.length ? [{ chat_id, text: digest(mine, sub, T[sub.lang].new, siteUrl), parse_mode: 'HTML', link_preview_options: { is_disabled: true }, disable_notification: mine.every(i => CONFIG.silentLevels.includes(i.level)) }] : []
  })
}

// 연결이 여러 길로 다 실패하면 message 가 비어 있다
const why = e => e.message || e.code || e.errors?.map(x => x.message || x.code).filter(Boolean).join(', ') || e.name

function createBot({ call, file, siteUrl, getOsint = snapshot, log, gapMs = 50 }) {
  let state = { subs: {}, sent: EMPTY_SENT }, offset = 0, dirReady = false
  try { state = { ...state, ...JSON.parse(fs.readFileSync(file, 'utf8')) } } catch (e) { if (e.code !== 'ENOENT') throw e }
  const save = () => {
    if (!dirReady) { fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 }); dirReady = true }
    fs.writeFileSync(`${file}.tmp`, JSON.stringify(state), { mode: 0o600 }); fs.renameSync(`${file}.tmp`, file)
  }
  // 한 번의 갱신에 여러 번 부를 때는 함께 보낸다 — 단추 답(answerCallbackQuery)이 화면 고치기(editMessageText)를 기다리게 하지 않는다
  const run = c => Promise.resolve().then(() => call(c.method, c.params)).catch(e => log(`${c.method}: ${why(e)}`, 'error'))
  async function step() {
    for (const u of await call('getUpdates', { offset, timeout: 50, allowed_updates: ['message', 'callback_query'] })) {
      offset = u.update_id + 1
      const r = handle(u, state.subs, { osint: getOsint(), now: Date.now(), siteUrl })
      state.subs = r.subs; save()
      await Promise.all(r.calls.map(run))
    }
  }
  // 보냈다고 먼저 적고 보낸다. 실패해도 다시 보내지 않으므로 두 번 가는 일이 없다.
  async function notify() {
    const { fresh, sent } = pickNew(getOsint(), state.sent, Date.now())
    state.sent = sent; save()
    for (const m of alertsFor(state.subs, fresh, siteUrl)) {
      try { await call('sendMessage', m) } catch (e) {
        if (e.response?.status === 403) { delete state.subs[m.chat_id]; save() } else log(`sendMessage: ${why(e)}`, 'error')
      }
      await new Promise(r => setTimeout(r, gapMs))
    }
  }
  return { step, notify }
}

// 텔레그램 메뉴에 올릴 짧은 명령. 기본은 영어, 한국어 화면에는 한국어로 보인다
const COMMANDS = { en: [['now', 'Current reports'], ['settings', 'Alert settings'], ['stop', 'Stop alerts']], ko: [['now', '지금 소식 보기'], ['settings', '알림 설정'], ['stop', '알림 끄기']] }
const commandList = lang => COMMANDS[lang].map(([command, description]) => ({ command, description }))
// 봇을 켤 때 한 번만 부른다. 텔레그램이 거절해도 봇은 그대로 뜬다
function setCommands(call, log) {
  const send = (params, tag) => Promise.resolve().then(() => call('setMyCommands', params)).catch(e => log(`setMyCommands${tag}: ${why(e)}`, 'error'))
  return Promise.all([send({ commands: commandList('en') }, ''), send({ commands: commandList('ko'), language_code: 'ko' }, '(ko)')])
}

function startTelegram({ token, siteUrl, file, log }) {
  const safe = (m, level) => log(String(m).split(token).join('<token>'), level)
  const call = (method, params) => axios.post(`https://api.telegram.org/bot${token}/${method}`, params, { timeout: 65000 }).then(r => r.data.result)
  const bot = createBot({ call, file, siteUrl, log: safe })
  bot.name = null // 사이트가 이 이름으로 버튼을 만든다
  ;(async () => {
    while (!bot.name) bot.name = await call('getMe', {}).then(me => me.username).catch(e => { safe(`getMe: ${why(e)}`, 'error'); return new Promise(r => setTimeout(r, 30000)) })
    safe(`ready @${bot.name}`)
    setCommands(call, safe)
    for (;;) await bot.step().catch(e => { safe(`getUpdates: ${why(e)}`, 'error'); return new Promise(r => setTimeout(r, 10000)) })
  })()
  return bot
}

module.exports = { why, handle, pickNew, alertsFor, createBot, startTelegram, setCommands, COMMANDS, EMPTY_SENT }
