// 오신트 — 정부 안내(official) · 언론 보도(reported) · 루머(rumor)를 나눈다. 판정은 순수 함수, 기준은 data/osint.json.
const axios = require('axios')
const CONFIG = require('../data/osint.json')
const COUNTRIES = require('../data/countries.json')

const HOUR = 3600_000
const REPORT_WINDOW = 24 * HOUR
const FRESH = { official: 6 * HOUR, reports: 2 * HOUR }
const UK_SLUG = iso => COUNTRIES.find(c => c.iso === iso)?.slug
const T = {
  en: {
    h: 'Official notices and reports', official: 'OFFICIAL', reported: 'REPORTED', rumor: 'RUMOR · UNCONFIRMED',
    rule: n => `OFFICIAL is a government notice. REPORTED is a known news outlet, or ${n} or more separate sites. RUMOR is anything else: nobody has confirmed it. We link to sources and do not verify them ourselves.`,
    offUnknown: 'Official notices: not confirmed. The government feeds have not answered recently.', repUnknown: 'News and rumors: not confirmed. The news feed has not answered recently.',
    offNone: 'No official notices found.', repNone: 'No reports found in the last 24 hours.', outlets: n => `${n} sites`,
  },
  ko: {
    h: '공식 안내와 소식', official: '공식 (OFFICIAL)', reported: '언론 보도', rumor: '루머 · 미확인',
    rule: n => `공식은 정부가 낸 안내입니다. 언론 보도는 알려진 언론사나 서로 다른 사이트 ${n}곳 이상이 전한 소식입니다. 그 밖은 모두 루머이며 아무도 확인하지 않았습니다. 저희는 출처를 연결할 뿐 직접 확인하지 않습니다.`,
    offUnknown: '공식 안내: 확인 안 됨. 정부 자료를 최근에 받지 못했습니다.', repUnknown: '소식과 루머: 확인 안 됨. 뉴스 자료를 최근에 받지 못했습니다.',
    offNone: '찾은 공식 안내가 없습니다.', repNone: '최근 24시간 동안 찾은 소식이 없습니다.', outlets: n => `${n}곳`,
  },
}
const COLOR = { official: '#86efac;color:#052e16', reported: '#93c5fd;color:#0b2545', rumor: '#fbbf24;color:#3b2500' }

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))
const isFresh = (kind, at, now) => !!at && now - at <= FRESH[kind]
const words = s => new Set(String(s).toLowerCase().match(/[a-z0-9]{3,}/g) || [])
const host = d => String(d || '').toLowerCase().replace(/^www\./, '')
const known = d => CONFIG.knownOutlets.some(k => host(d) === k || host(d).endsWith(`.${k}`))
const seen = s => Date.parse(String(s).replace(/^(\d{4})(\d\d)(\d\d)T(\d\d)(\d\d)(\d\d)Z$/, '$1-$2-$3T$4:$5:$6Z'))

function similar(a, b) {
  const both = [...a].filter(w => b.has(w)).length
  return both / (a.size + b.size - both || 1) >= 0.5
}
function countriesIn(title) {
  const t = ` ${String(title).toLowerCase().replace(/[^a-z0-9]+/g, ' ')} `
  return Object.entries(CONFIG.keywords).filter(([, ks]) => ks.some(k => t.includes(` ${k} `))).map(([iso]) => iso)
}

// 비슷한 제목을 한 이야기로 묶고, 누가 말했는지로만 등급을 정한다. 보도가 많아도 official 은 되지 않는다.
function labelReports(articles, now) {
  const groups = []
  for (const a of articles) {
    const at = seen(a.seendate)
    if (!/^https?:\/\//.test(a.url || '') || !(now - at <= REPORT_WINDOW)) continue
    const w = words(a.title), g = groups.find(x => similar(x.w, w))
    if (g) g.items.push({ ...a, at }); else groups.push({ w, items: [{ ...a, at }] })
  }
  return groups.map(({ items }) => {
    const lead = items.find(i => known(i.domain)) || items[0]
    const outlets = new Set(items.map(i => host(i.domain))).size
    const level = known(lead.domain) || outlets >= CONFIG.minOutlets ? 'reported' : 'rumor'
    return { level, title: lead.title, url: lead.url, source: host(lead.domain), outlets, at: Math.max(...items.map(i => i.at)), isos: countriesIn(lead.title) }
  }).sort((a, b) => b.at - a.at)
}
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

const row = (i, t) => `<li style="margin:12px 0"><span style="background:${COLOR[i.level]};font-weight:700;font-size:.8rem;padding:2px 8px;border-radius:4px">${t[i.level]}</span> <a href="${esc(i.url)}" rel="noopener nofollow">${esc(i.title)}</a><br><span class="muted">${esc(i.source)}${i.outlets > 1 ? ` (${t.outlets(i.outlets)})` : ''}${i.at ? ` · ${new Date(i.at).toISOString().slice(0, i.dateOnly ? 10 : 16).replace('T', ' ')}${i.dateOnly ? '' : ' UTC'}` : ''}</span></li>`
function renderOsint({ lang, official, reports, officialAt, reportsAt, now }) {
  const t = T[lang]
  const part = (fresh, items, unknown, none) => !fresh ? `<p>${unknown}</p>` : items.length ? `<ul style="list-style:none;padding:0">${items.map(i => row(i, t)).join('')}</ul>` : `<p>${none}</p>`
  return `<h2>${t.h}</h2>${part(isFresh('official', officialAt, now), official, t.offUnknown, t.offNone)}${part(isFresh('reports', reportsAt, now), reports.slice(0, 15), t.repUnknown, t.repNone)}<p class="muted">${t.rule(CONFIG.minOutlets)} News links: <a href="https://www.gdeltproject.org/">GDELT Project</a>.</p>`
}

// ─── 받아 오기 ───────────────────────────────────────────────────────────────
const state = { official: [], reports: [], officialAt: null, reportsAt: null }
const get = (url, params) => axios.get(url, { params, timeout: 30000, headers: { 'User-Agent': 'mesafe-dashboard' } }).then(r => r.data)

async function fetchOfficial() {
  const jobs = [get('https://travel.state.gov/_res/rss/TAsTWs.xml').then(parseUs),
    ...COUNTRIES.map(c => get(`https://www.gov.uk/api/content/foreign-travel-advice/${UK_SLUG(c.iso)}`).then(d => [parseUk(c.iso, UK_SLUG(c.iso), d)]))]
  const done = await Promise.allSettled(jobs), items = done.flatMap(r => (r.status === 'fulfilled' ? r.value : []))
  if (items.length) Object.assign(state, { official: items, officialAt: Date.now() })
  return { items: items.length, failed: done.filter(r => r.status === 'rejected').length }
}
async function fetchReports() {
  const d = await get('https://api.gdeltproject.org/api/v2/doc/doc', { query: CONFIG.gdeltQuery, mode: 'artlist', maxrecords: 250, format: 'json', timespan: '24h', sort: 'datedesc' })
  if (!d || typeof d !== 'object') throw new Error('GDELT returned no JSON')
  Object.assign(state, { reports: labelReports(d.articles || [], Date.now()), reportsAt: Date.now() })
  return { items: state.reports.length }
}
const osintFor = iso => ({ official: state.official.filter(i => i.iso === iso), reports: forCountry(state.reports, iso), officialAt: state.officialAt, reportsAt: state.reportsAt })

module.exports = { LABELS: T, isFresh, similar, words, esc, snapshot: () => state, labelReports, countriesIn, parseUs, parseUk, forCountry, renderOsint, fetchOfficial, fetchReports, osintFor }
