// 오신트 — 정부 안내(official) · 언론 보도(reported) · 루머(rumor)를 나눈다. 판정은 순수 함수, 기준은 data/osint.json.
const fs = require('fs')
const path = require('path')
const zlib = require('zlib')
const axios = require('axios')
const CONFIG = require('../data/osint.json')
const COUNTRIES = require('../data/countries.json')
const STRIKE = require('../data/strikes.json')
const { WORDS, relative, relTag } = require('./time')
const translate = require('./translate')

const HOUR = 3600_000
const REPORT_WINDOW = 24 * HOUR
const FRESH = { official: 6 * HOUR, reports: 2 * HOUR }
const UK_SLUG = iso => COUNTRIES.find(c => c.iso === iso)?.slug
const T = {
  en: {
    h: 'Official notices', newsH: 'News reports', rumorH: n => `Rumors, not confirmed (${n})`, official: 'OFFICIAL', reported: 'REPORTED', rumor: 'RUMOR · UNCONFIRMED', now: WORDS.en.now, min: WORDS.en.min, hour: WORDS.en.hour,
    rule: n => `OFFICIAL is a government notice. REPORTED is a known news outlet, or ${n} or more separate sites with their own wording; copies of one story count once. RUMOR is anything else: nobody has confirmed it. We link to sources and do not verify them ourselves.`,
    offUnknown: 'Official notices: not confirmed. The government feeds have not answered recently.', repUnknown: 'News and rumors: not confirmed. The news feed has not answered recently.',
    offNone: 'No official notices found.', repNone: 'No reports found in the last 24 hours.', outlets: n => `${n} sites`, state: 'state media',
  },
  ko: {
    h: '정부 안내', newsH: '언론 보도', rumorH: n => `루머 ${n}건 보기 (확인 안 된 이야기)`, official: '공식 (OFFICIAL)', reported: '언론 보도', rumor: '루머 · 미확인', now: WORDS.ko.now, min: WORDS.ko.min, hour: WORDS.ko.hour,
    rule: n => `공식은 정부가 낸 안내입니다. 언론 보도는 알려진 언론사나 서로 다른 사이트 ${n}곳 이상이 각자 쓴 소식입니다. 같은 글을 옮긴 곳은 한 곳으로 셉니다. 그 밖은 모두 루머이며 아무도 확인하지 않았습니다. 저희는 출처를 연결할 뿐 직접 확인하지 않습니다.`,
    offUnknown: '공식 안내: 확인 안 됨. 정부 자료를 최근에 받지 못했습니다.', repUnknown: '소식과 루머: 확인 안 됨. 뉴스 자료를 최근에 받지 못했습니다.',
    offNone: '찾은 공식 안내가 없습니다.', repNone: '최근 24시간 동안 찾은 소식이 없습니다.', outlets: n => `${n}곳`, state: '국영 매체',
  },
}

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))
const isFresh = (kind, at, now) => !!at && now - at <= FRESH[kind]
const words = s => new Set(String(s).toLowerCase().match(/[a-z0-9]{3,}/g) || [])
const host = d => String(d || '').toLowerCase().replace(/^www\./, '')
const listed = (list, d) => list.some(k => host(d) === k || host(d).endsWith(`.${k}`))
const known = d => listed(CONFIG.knownOutlets, d)
const seen = s => Date.parse(String(s).replace(/^(\d{4})(\d\d)(\d\d)T(\d\d)(\d\d)(\d\d)Z$/, '$1-$2-$3T$4:$5:$6Z'))
// GDELT 가 원문에서 뽑은 발행 시각(PAGE_PRECISEPUBTIMESTAMP, 일부 글만) → 그다음 GDELT 가 본 시각(seendate)
const pubAtOf = a => { const p = a.pub ? seen(a.pub) : NaN, s = seen(a.seendate); return Number.isFinite(p) && p <= s ? p : s }
const itemKind = a => { const p = a.pub ? seen(a.pub) : NaN, s = seen(a.seendate); return Number.isFinite(p) && p <= s ? 'gdelt' : 'seen' }

// 원문이 밝힌 발행 시각 — GDELT 가 본 시각(seendate)은 발행보다 몇 시간 늦을 수 있다(예: DW 6시간).
// 카드가 가리키는 원문 주소를 직접 열어 datePublished 를 읽고, 읽으면 그 시각으로 보여 준다.
const PUB = new Map() // url -> { at, checked }
const PUB_TTL = 6 * HOUR
const PUB_FAIL_TTL = 20 * 60_000 // 못 읽은 주소는 20분 뒤에 다시 시도한다
const HAS_TZ = /(?:Z|[+-]\d\d:?\d\d)$/i
const PUB_PATTERNS = [
  /"datePublished"\s*:\s*"([^"]+)"/,
  /property=["']article:published_time["'][^>]*content=["']([^"']+)["']/i,
  /content=["']([^"']+)["'][^>]*property=["']article:published_time["']/i,
  /property=["']og:published_time["'][^>]*content=["']([^"']+)["']/i,
  /<meta[^>]+name=["']pubdate["'][^>]*content=["']([^"']+)["']/i,
  /<meta[^>]+name=["']publish-date["'][^>]*content=["']([^"']+)["']/i,
]
async function publishedAt(url, now) {
  const hit = PUB.get(url)
  if (hit && now - hit.checked < (hit.at ? PUB_TTL : PUB_FAIL_TTL)) return hit.at
  let at = null
  try {
    const html = String(await axios.get(url, { timeout: 8000, responseType: 'text', maxContentLength: 2_000_000,
      headers: { 'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120 Safari/537.36' } }).then(r => r.data) || '')
    for (const rx of PUB_PATTERNS) {
      const m = html.match(rx); if (!m) continue
      const val = m[1].trim()
      if (!HAS_TZ.test(val)) continue // 시간대가 없는 값·날짜만 있는 값은 발행 시각으로 쓰지 않는다
      const t = Date.parse(val)
      if (Number.isFinite(t) && t <= now + 60_000) { at = t; break }
    }
  } catch { /* 못 읽으면 GDELT 시각 그대로 */ }
  PUB.set(url, { at, checked: now })
  return at
}
// 모든 보도(보도·루머 전부)에 원문 사이트 시각을 붙인다 — 6개씩 나눠 받고, 하나가 실패해도 나머지는 그대로 돈다.
async function stampPublished(reports, now) {
  const queue = [...reports]
  const worker = async () => {
    while (queue.length) {
      const r = queue.shift(), at = await publishedAt(r.url, now)
      if (at) { r.at = at; r.atSource = 'article' }
    }
  }
  await Promise.all(Array.from({ length: Math.min(6, reports.length) }, worker))
  reports.sort((a, b) => b.at - a.at)
  return reports
}

function similar(a, b) {
  const both = [...a].filter(w => b.has(w)).length
  return both / (a.size + b.size - both || 1) >= 0.5
}
// 긴 이름부터 찾고 찾은 글자는 지운다 — 이라크의 카타이브 헤즈볼라가 레바논 소식이 되지 않게
const NAMES = Object.entries(CONFIG.keywords).flatMap(([iso, ks]) => ks.map(k => [iso, k])).sort((a, b) => b[1].length - a[1].length)
function countriesIn(title) {
  let t = ` ${String(title).toLowerCase().replace(/[^a-z0-9]+/g, ' ')} `
  const found = new Set()
  for (const [iso, k] of NAMES) if (t.includes(` ${k} `)) { found.add(iso); t = t.replaceAll(` ${k} `, ' | ') }
  return Object.keys(CONFIG.keywords).filter(iso => found.has(iso))
}

// 비슷한 제목을 한 이야기로 묶고, 누가 말했는지로만 등급을 정한다. 보도가 많아도 official 은 되지 않는다.
function labelReports(articles, now) {
  const groups = []
  for (const a of articles) {
    const at = pubAtOf(a)
    if (!/^https?:\/\//.test(a.url || '') || !(now - at <= REPORT_WINDOW)) continue
    const w = words(a.title), g = groups.find(x => similar(x.w, w))
    if (g) g.items.push({ ...a, at }); else groups.push({ w, items: [{ ...a, at }] })
  }
  return groups.map(({ items }) => {
    const lead = items.find(i => known(i.domain)) || items[0]
    // 통신사 글을 그대로 실은 사이트들은 한 곳으로 센다 — 제목이 다른 글과 다른 사이트가 둘 다 여럿이어야 한다
    const outlets = Math.min(new Set(items.map(i => host(i.domain))).size, new Set(items.map(i => [...words(i.title)].sort().join(' '))).size)
    const level = known(lead.domain) || outlets >= CONFIG.minOutlets ? 'reported' : 'rumor'
    return { level, title: lead.title, url: lead.url, source: host(lead.domain), state: listed(CONFIG.stateOutlets, lead.domain), outlets, at: lead.at, atSource: itemKind(lead), isos: countriesIn(lead.title), places: lead.places || [] }
  }).sort((a, b) => b.at - a.at)
}
// 제목에 중동 나라와 안전 낱말이 함께 있는 글만 남긴다
const spaced = s => ` ${String(s).toLowerCase().replace(/[^a-z0-9]+/g, ' ')} `
const decode = s => s.replace(/&#x([0-9a-f]{1,6});/gi, (_, h) => String.fromCodePoint(Math.min(parseInt(h, 16), 0x10ffff))).replace(/&#(\d{1,7});/g, (_, d) => String.fromCodePoint(Math.min(+d, 0x10ffff))).replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&').trim()
// 제목에 붙은 신문 이름을 뗀다 — 'The Peninsula Qatar' 때문에 다른 나라 소식이 카타르 소식이 되지 않게
function withoutSiteName(title, domain) {
  const flat = s => String(s).toLowerCase().replace(/[^a-z0-9]/g, ''), site = flat(host(domain).split('.')[0])
  const parts = title.split(/(\s+[|\u2013\u2014-]\s+)/), keep = []
  for (let i = 0; i < parts.length; i += 2) {
    const p = flat(parts[i])
    if (p && !site.includes(p) && !(site.length > 4 && p.includes(site))) keep.push(keep.length ? parts[i - 1] : '', parts[i])
  }
  return keep.join('').trim() || title
}
// 제목에 이름이 나온 도시와 그 좌표. 나라 이름이나 바다 이름은 도시로 치지 않는다.
const NOT_PLACES = new Set([...STRIKE.notPlaces, ...COUNTRIES.map(c => c.name.en)].map(n => n.toLowerCase()))
function placesIn(title, locations) {
  const found = new Map()
  for (const l of String(locations || '').split(';').map(x => x.split('#'))) {
    const name = (l[1] || '').split(',')[0].trim(), coords = [+l[6], +l[5]]
    if (l[0] === '4' && name.length > 2 && coords.every(Number.isFinite) && !NOT_PLACES.has(name.toLowerCase()) && spaced(title).includes(spaced(name))) found.set(name, { name, coords })
  }
  return [...found.values()]
}
function parseGkg(tsv) {
  return tsv.split('\n').flatMap(row => {
    const c = row.split('\t'), extra = c[26] || '', title = withoutSiteName(decode(extra.match(/<PAGE_TITLE>(.*?)<\/PAGE_TITLE>/)?.[1] || ''), c[3])
    if (!title || !/^\d{14}$/.test(c[1]) || !countriesIn(title).length || !CONFIG.safetyWords.some(w => spaced(title).includes(` ${w} `))) return []
    const pub = extra.match(/<PAGE_PRECISEPUBTIMESTAMP>(\d{14})<\/PAGE_PRECISEPUBTIMESTAMP>/)?.[1]
    // GDELT 가 원문에서 읽은 발행 시각. 시각이 비어 있는 값(000000)은 쓰지 않는다
    const item = { title, url: c[4], domain: c[3], seendate: c[1].replace(/^(\d{8})(\d{6})$/, '$1T$2Z'), places: placesIn(title, c[10]) }
    if (pub && !/000000$/.test(pub)) item.pub = pub.replace(/^(\d{8})(\d{6})$/, '$1T$2Z')
    return [item]
  })
}
// 파일이 하나 든 zip 을 푼다
function unzipFirst(buf) {
  const b = Buffer.from(buf), end = b.lastIndexOf(Buffer.from([0x50, 0x4b, 5, 6]))
  if (end < 0) throw new Error('not a zip file')
  const dir = b.readUInt32LE(end + 16), size = b.readUInt32LE(dir + 20), at = b.readUInt32LE(dir + 42)
  const start = at + 30 + b.readUInt16LE(at + 26) + b.readUInt16LE(at + 28), body = b.subarray(start, start + size)
  return (b.readUInt16LE(dir + 10) === 0 ? body : zlib.inflateRawSync(body, { maxOutputLength: 200e6 })).toString('utf8')
}
// 뉴스 묶음은 적힌 시각보다 몇 분 먼저 나온다. 처음 본 시각보다 뒤로는 적지 않는다.
const notFuture = (articles, now) => articles.map(a => (seen(a.seendate) > now ? { ...a, seendate: `${new Date(now).toISOString().slice(0, 19).replace(/[-:]/g, '')}Z` } : a))
function fileTimes(latest, hours) {
  const t0 = Date.parse(latest.replace(/^(\d{4})(\d\d)(\d\d)(\d\d)(\d\d)(\d\d)$/, '$1-$2-$3T$4:$5:$6Z'))
  return Array.from({ length: hours * 4 }, (_, i) => new Date(t0 - i * 900_000).toISOString().replace(/[-:T]/g, '').slice(0, 14))
}
// ─── 공격 보도 위치 ──────────────────────────────────────────────────────────
// 제목이 '어느 도시에서 공격이 있었다'고 말할 때만 그 도시를 돌려준다. kind: land 땅, sea 앞바다, stopped 요격
const has = (list, s) => new RegExp(`\\b(?:${list})\\b`, 'i').test(s)
// 공격 보도 제목을 5단계 상태로 가른다. none(공격 보도 없음)은 보도가 없는 곳의 바탕값이라 제목에는 쓰지 않는다.
// intercepted_damage 요격+파편·피해 · intercepted 요격(피해 보도 없음) · alert 공격 경보 · hit 피격
const SEVERITY = { intercepted: 1, alert: 2, intercepted_damage: 3, hit: 4 }
const STATE_RX = (() => {
  const S = STRIKE.status, quote = w => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const alt = k => [...S[k].map(w => `\\b${quote(w).replace(/\\\*/g, '\\w*')}\\b`), ...(S.ko[k] || []).map(quote)].join('|')
  const stopped = `\\b(?:defen[cs]es? down|destroy\\w*)\\b.{0,30}\\b(?:missile|drone|rocket)\\w*\\b`
  return { intercept: new RegExp(`${alt('intercept')}|${stopped}`, 'i'), damage: new RegExp(alt('damage'), 'i'), alert: new RegExp(alt('alert'), 'i'), impact: new RegExp(alt('impact'), 'i') }
})()
// "피해 없음" 같은 부정은 피해 보도로 세지 않는다
const NO_HARM = /\bno\s+(?:reported\s+)?(?:injur\w*|casualt\w*|damage|deaths?|fatalit\w*|fatal\w*|wounded|kill\w*|harm)\b|\bwithout\s+(?:injur\w*|casualt\w*|damage|harm)\b|(?:피해|사상자|인명\s*피해)\s*없(?:음|다)/gi
function strikeKind(title) {
  const s = String(title ?? '').replace(NO_HARM, ' ')
  if (STATE_RX.intercept.test(s)) return STATE_RX.damage.test(s) ? 'intercepted_damage' : 'intercepted'
  if (STATE_RX.alert.test(s) && !STATE_RX.impact.test(s) && !STATE_RX.damage.test(s)) return 'alert'
  return 'hit'
}
const strikeState = s => s.status || (s.kind === 'stopped' ? 'intercepted' : s.title ? strikeKind(s.title) : 'hit')
function strikeIn(title, places) {
  if (!places?.length || title.includes('?') || has(STRIKE.exclude, title)) return null
  const gap = n => `(?:(?!\\b(?:${STRIKE.breaks})\\b)[^,;:|]){0,${n}}?`
  for (const p of [...places].sort((a, b) => b.name.length - a.name.length)) {
    if (NOT_PLACES.has(p.name.toLowerCase())) continue
    const name = p.name.replace(/[^a-z0-9]+/gi, '\\W+')
    if (new RegExp(`\\b(?:${STRIKE.attack})\\b${gap(45)}\\b(?:${STRIKE.toward})\\b${gap(30)}\\b${name}\\b|\\b${name}\\s+(?:${STRIKE.attack})\\b`, 'i').test(title)) { const status = strikeKind(title); return { ...p, kind: status === 'intercepted' || status === 'intercepted_damage' ? 'stopped' : has(STRIKE.sea, title) ? 'sea' : 'land', status } }
  }
  return null
}
// 언론이 보도한 것만. 같은 도시의 같은 종류는 가장 새 소식 하나로 묶고 몇 건인지 센다. 상태는 묶인 보도 중 가장 심한 것을 남긴다.
function strikesOf(reports) {
  const by = new Map()
  for (const r of [...reports].sort((a, b) => b.at - a.at)) {
    const hit = r.level === 'reported' && strikeIn(r.title, r.places); if (!hit) continue
    const key = `${hit.name}|${hit.kind}`, old = by.get(key)
    if (old) { old.count++; if (SEVERITY[hit.status] > SEVERITY[old.status]) old.status = hit.status }
    else by.set(key, { ...hit, title: r.title, url: r.url, source: r.source, state: r.state, at: r.at, count: 1 })
  }
  return [...by.values()]
}
const STRIKE_SUFFIX = { ko: { hit: '', intercepted: ', 요격', intercepted_damage: ', 요격 · 피해', alert: ', 공격 경보' }, en: { hit: '', intercepted: ', intercepted', intercepted_damage: ', intercepted · damage', alert: ', attack alert' } }
const strikeName = (s, lang) => { const n = (lang === 'ko' && STRIKE.ko[s.name]) || s.name, base = s.kind === 'sea' ? (lang === 'ko' ? `${n} 앞바다` : `Off ${n}`) : n; return base + (STRIKE_SUFFIX[lang][strikeState(s)] ?? '') }

const forCountry = (items, iso) => items.filter(i => i.isos.includes(iso))

const unxml = s => s.replace(/<!\[CDATA\[|\]\]>/g, '').replace(/&amp;/g, '&').replace(/&#0?39;/g, "'").trim()
// 시각 없이 날짜만 오는 공지라 UTC 자정으로 읽고, 화면에도 날짜만 적는다
const day = s => Date.parse(`${s.replace(/\s+\d\d:\d\d.*$/, '')} 00:00:00 GMT`)
function parseUs(xml) {
  return [...String(xml).matchAll(/<item>([\s\S]*?)<\/item>/g)].flatMap(([, i]) => {
    const get = tag => unxml(i.match(new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`))?.[1] || '')
    const title = get('title'), c = COUNTRIES.find(x => title.startsWith(`${x.name.en} - `)), url = get('link')
    return c && url.startsWith('https://travel.state.gov/') ? [{ level: 'official', iso: c.iso, title, url, source: 'US Department of State', at: day(get('pubDate')), dateOnly: true }] : []
  })
}
function parseUk(iso, slug, d) {
  const alert = (d.details?.alert_status || []).map(s => s.replace(/_/g, ' ')).join('; ')
  const title = [`UK travel advice: ${alert || 'no travel warning level set'}`, d.details?.change_description].filter(Boolean).join('. ')
  return { level: 'official', iso, title, url: `https://www.gov.uk/foreign-travel-advice/${slug}`, source: 'UK FCDO', at: Date.parse(d.public_updated_at) }
}

const ago = (t, at, now) => relative(at, now, t)
// 소식 목록. 등급은 늘 글자로 적는다. countries: 어느 나라 소식인지 함께 적는다
// 시각은 <time datetime>으로 넣어 화면을 보는 동안 30초마다 바뀌게 둔다.
// /ko 에서는 저장된 한국어 제목을 크게, 원문 영어를 작게 아래에 둔다. 번역이 없으면 원문 그대로다
function newsList(items, { lang, now, countries, head, getKo: lookup = translate.getKo }) {
  const t = T[lang], names = i => (i.isos || []).slice(0, 2).map(iso => COUNTRIES.find(c => c.iso === iso)?.name[lang]).filter(Boolean).join(', ')
  const when = i => (i.dateOnly ? esc(new Date(i.at).toISOString().slice(0, 10)) : relTag(i.at, now, t) + (i.atSource === 'seen' ? (lang === 'ko' ? ' 수집' : ' collected') : ''))
  const meta = i => [i.at && when(i), i.source && esc(i.source), i.state && esc(t.state), i.outlets > 1 && esc(t.outlets(i.outlets))].filter(Boolean).join(', ')
  const title = i => {
    const ko = lang === 'ko' ? (i.titleKo || lookup(i.title)) : null
    return ko && ko !== i.title ? `<q>${esc(ko)}</q><span class="orig" lang="en">${esc(i.title)}</span>` : `<q>${esc(i.title)}</q>`
  }
  return `<ul class="news">${items.map(i => `<li><a href="${esc(i.url)}" rel="noopener nofollow"><span><b>${esc((head && head(i)) || (countries && names(i)) || (i.level === 'rumor' ? t.rumor : ''))}</b> ${meta(i)}</span>${title(i)}</a></li>`).join('')}</ul>`
}
// 루머는 접어 두고, 펼치기 전부터 루머라고 적는다
function renderOsint({ lang, official, reports, officialAt, reportsAt, now }) {
  const t = T[lang], shown = [...reports].sort((a, b) => (a.level === 'rumor') - (b.level === 'rumor') || b.at - a.at).slice(0, CONFIG.maxShown), of = l => shown.filter(r => r.level === l), rumors = of('rumor')
  const part = (fresh, items, unknown, none) => (!fresh ? `<p>${unknown}</p>` : items.length ? newsList(items, { lang, now }) : `<p>${none}</p>`)
  const ok = isFresh('reports', reportsAt, now)
  return `<h2>${t.newsH}</h2>${part(ok, of('reported'), t.repUnknown, t.repNone)}${ok && rumors.length ? `<details class="rumor"><summary>${t.rumorH(rumors.length)}</summary>${newsList(rumors, { lang, now })}</details>` : ''}
<h2>${t.h}</h2>${part(isFresh('official', officialAt, now), official, t.offUnknown, t.offNone)}<p class="muted">${t.rule(CONFIG.minOutlets)} <a href="https://www.gdeltproject.org/" rel="noopener">GDELT Project</a></p>`
}

// ─── 받아 오기 ───────────────────────────────────────────────────────────────
const state = { official: [], reports: [], strikes: [], officialAt: null, reportsAt: null }
const get = (url, params, responseType) => axios.get(url, { params, responseType, timeout: 30000, headers: { 'User-Agent': 'mesafe-dashboard' } }).then(r => r.data)

async function fetchOfficial() {
  const jobs = [get('https://travel.state.gov/_res/rss/TAsTWs.xml').then(parseUs),
    ...COUNTRIES.map(c => get(`https://www.gov.uk/api/content/foreign-travel-advice/${UK_SLUG(c.iso)}`).then(d => [parseUk(c.iso, UK_SLUG(c.iso), d)]))]
  const done = await Promise.allSettled(jobs), items = done.flatMap(r => (r.status === 'fulfilled' ? r.value : []))
  if (items.length) Object.assign(state, { official: items, officialAt: Date.now() })
  return { items: items.length, failed: done.filter(r => r.status === 'rejected').length }
}
// GDELT 가 15분마다 공개하는 뉴스 파일. 검색 창구는 자주 막혀서 파일을 직접 읽고, 고른 글만 저장해 둔다.
const GDELT = { list: 'https://data.gdeltproject.org/gdeltv2/lastupdate.txt', file: t => `https://storage.googleapis.com/data.gdeltproject.org/gdeltv2/${t}.gkg.csv.zip` }
const STORE_VERSION = 3
const STORE = path.join(__dirname, '..', 'cache', 'reports.json')
let news = null // { files: [시각], articles: [...] }

async function fetchReports() {
  if (!news) { try { news = JSON.parse(fs.readFileSync(STORE, 'utf8')) } catch { /* 처음이다 */ }
    // 도시 좌표가 없던 때의 자료는 다시 받는다
    if (news?.v !== STORE_VERSION) news = { files: [], articles: [] } }
  const latest = String(await get(GDELT.list)).match(/(\d{14})\.gkg\.csv\.zip/)?.[1]
  if (!latest) throw new Error('GDELT file list not understood')
  const times = fileTimes(latest, CONFIG.windowHours), todo = times.filter(t => !news.files.includes(t))
  let failed = 0
  for (let i = 0; i < todo.length; i += 4) {
    const done = await Promise.allSettled(todo.slice(i, i + 4).map(async t => ({ t, found: parseGkg(unzipFirst(await get(GDELT.file(t), undefined, 'arraybuffer'))) })))
    for (const d of done) d.status === 'fulfilled' ? (news.files.push(d.value.t), news.articles.push(...d.value.found)) : failed++
  }
  const now = Date.now(), oldest = times[times.length - 1]
  // 같은 주소를 여러 번 봤으면 가장 이른 시각 쪽을 남긴다 — 나중에 본 시각이 발행 시각을 밀지 않게
  const merged = new Map()
  for (const a of news.articles) { const old = merged.get(a.url); if (!old || pubAtOf(a) < pubAtOf(old)) merged.set(a.url, a) }
  news = { v: STORE_VERSION, files: news.files.filter(t => t >= oldest), articles: notFuture([...merged.values()], now).filter(a => now - pubAtOf(a) <= REPORT_WINDOW) }
  // 하루치의 대부분을 못 읽었으면 '소식 없음'이라고 말할 수 없다
  if (news.files.length < times.length * 0.8) throw new Error(`GDELT files missing: ${times.length - news.files.length}/${times.length}`)
  fs.mkdirSync(path.dirname(STORE), { recursive: true }); fs.writeFileSync(STORE, JSON.stringify(news))
  const reports = labelReports(news.articles, now)
  await stampPublished(reports, now).catch(() => {})
  // 원문 발행 시각을 붙이면 24시간보다 오래된 글이 드러난다 — 다시 거른다
  const fresh = reports.filter(r => now - r.at <= REPORT_WINDOW)
  Object.assign(state, { reports: fresh, strikes: strikesOf(fresh), reportsAt: now })
  queueTranslations(reports)
  return { files: todo.length, failed, articles: news.articles.length, items: state.reports.length }
}
// 언론 보도를 먼저, 루머는 뒤에 옮긴다. 실패해도 화면은 원문 그대로 보인다
const queueTranslations = (reports = state.reports) => translate.queueTitles([...reports].sort((a, b) => (a.level === 'rumor') - (b.level === 'rumor') || b.at - a.at).map(r => r.title))
const osintFor = iso => ({ official: state.official.filter(i => i.iso === iso), reports: forCountry(state.reports, iso), strikes: state.strikes, officialAt: state.officialAt, reportsAt: state.reportsAt })

module.exports = { notFuture, parseGkg, unzipFirst, fileTimes, LABELS: T, ago, isFresh, similar, words, esc, snapshot: () => state, labelReports, countriesIn, parseUs, parseUk, forCountry, renderOsint, newsList, strikeKind, strikeState, strikeIn, strikesOf, strikeName, fetchOfficial, fetchReports, queueTranslations, osintFor, publishedAt, stampPublished }
