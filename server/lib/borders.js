// 육로 — 이웃 나라로 넘어가는 검문소, 정부가 낸 국경 안내, 이웃 나라에서 이어지는 비행기.
// 어느 나라가 이웃인지는 data/borders.json(공개 지도에서 만든 것)에서만 읽는다. 열렸는지는 정부 글에 적힌 말만 옮긴다.
const axios = require('axios')
const RULES = require('../data/border-rules.json')
const { pairs: PAIRS } = require('../data/borders.json')
const { land, nation, isoOf, longName } = require('./places')
const { REGION, HOUR, findWays } = require('./legs')
const is = Object.fromEntries(['border', 'all', 'open', 'closed', 'unsure'].map(k => [k, new RegExp(RULES[k], 'i')]))

const neighbours = (iso, pairs = PAIRS) => pairs.filter(p => p.a === iso || p.b === iso).map(p => ({ to: p.a === iso ? p.b : p.a, posts: p.posts }))

// ─── 정부 글 읽기 ────────────────────────────────────────────────────────────
const plain = html => html.replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&(?:rsquo|#0?39);/g, '’').replace(/&[a-z]+;|&#\d+;/g, ' ').replace(/\s+/g, ' ').replace(/ ([.,;:])/g, '$1').trim()
// 국경 이야기인 문장만 고른다. 제목이 국경 이야기면 그 아래 문장도 고른다.
function noticesOf(iso, slug, d) {
  const url = RULES.uk.page + slug, at = Date.parse(d.public_updated_at), out = []
  for (const part of d.details?.parts || []) {
    let head = ''
    for (const [, tag, inner] of String(part.body).matchAll(/<(h[1-6]|p|li)\b[^>]*>([\s\S]*?)<\/\1>/g)) {
      if (tag[0] === 'h') { head = plain(inner); continue }
      for (const text of plain(inner).split(/(?<=[.!?])\s+(?=[A-Z])/)) if (is.border.test(text) || is.border.test(head)) out.push({ iso, head, text, url, at })
    }
  }
  return out.filter((n, i) => out.findIndex(o => o.text === n.text) === i)
}
const says = text => (is.unsure.test(text) ? '' : is.closed.test(text) ? 'closed' : is.open.test(text) ? 'open' : '')
const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
// 'United Arab Emirates'는 글에서 'UAE'라고도 적는다
const initials = name => { const w = name.split(' ').filter(x => /^[A-Z]/.test(x)); return w.length > 2 ? w.map(x => x[0]).join('') : name }
const nationWords = iso => new RegExp(`\\b(?:${[nation(iso, 'en'), longName(iso), initials(nation(iso, 'en'))].map(esc).join('|')})\\b`, 'i')
// 두 나라 사이 국경을 말하는 문장만 센다. 열림과 닫힘이 같이 있으면 'mixed'.
function statusOf(from, to, notices, pairs = PAIRS, now = Date.now()) {
  const posts = neighbours(from, pairs).find(n => n.to === to)?.posts || [], names = posts.flatMap(p => (p.en || '').split(' / ')).filter(n => n.length > 3)
  const about = n => { const other = n.iso === from ? to : n.iso === to ? from : ''; return !!other && (nationWords(other).test(n.text) || (is.border.test(n.head) && nationWords(other).test(n.head)) || names.some(p => n.text.toLowerCase().includes(p.toLowerCase())) || (n.iso === from && is.all.test(n.text))) }
  const found = notices.filter(about).map(n => ({ ...n, state: says(n.text) })), kinds = new Set(found.map(n => n.state).filter(Boolean))
  const quotes = found.filter((n, i) => n.state && found.findIndex(o => o.text === n.text) === i).slice(0, RULES.maxQuotes), state = kinds.size > 1 ? 'mixed' : [...kinds][0] || 'unknown'
  return { state: state === 'open' && found.every(n => !n.state || now - n.at > RULES.oldDays * 24 * HOUR) ? 'old' : state, quotes }
}
function levelsIn(xml) {
  return Object.fromEntries([...String(xml).matchAll(/<title>(?:<!\[CDATA\[)?\s*([^<]+?) - Level (\d)/g)].flatMap(([, name, n]) => { const iso = isoOf(name.replace(/&amp;/g, '&')); return iso ? [[iso, +n]] : [] }))
}

// ─── 길 잇기 ─────────────────────────────────────────────────────────────────
// 갈 만한 이웃: 단계를 알고, 4단계가 아니고, 지금 나라보다 위험하지 않은 곳
const calmer = (from, levels) => iso => levels[iso] >= 1 && levels[iso] < 4 && levels[iso] <= (levels[from] || 4)
const RANK = { open: 0, old: 1, unknown: 1, mixed: 1, closed: 2 }
function byLand({ from, levels, notices, now, pairs = PAIRS }) {
  return neighbours(from, pairs).filter(n => calmer(from, levels)(n.to)).map(n => ({ ...n, ...statusOf(from, n.to, notices, pairs, now) })).sort((a, b) => RANK[a.state] - RANK[b.state] || levels[a.to] - levels[b.to])
}
// 이웃 나라로 나간 다음 목적지까지 실제로 뜬 비행기가 이어지는 길. 이웃 나라까지는 비행기, 육로, 또는 둘 다.
function waysOut({ from, to, legs, now, levels = {}, notices = [], pairs = PAIRS, hours }) {
  const goal = new Set(Array.isArray(to) ? to.map(land) : [to]), roads = byLand({ from, levels, notices, now, pairs }).filter(n => n.state !== 'closed')
  const flights = findWays({ from, to: 'near', legs, now, levels, hours }).near.filter(l => calmer(from, levels)(land(l.to)))
  return [...new Set([...roads.map(n => n.to), ...flights.map(l => land(l.to))])].filter(iso => !goal.has(iso)).flatMap(iso => {
    const air = flights.filter(l => land(l.to) === iso), w = findWays({ from: iso, to, legs, now, levels, hours }), next = [...w.direct, ...w.stops].filter(way => way.every(l => land(l.to) !== from))
    const onward = next.find(way => air.some(l => l.to === way[0].from)) || next[0]
    return onward ? [{ to: iso, air, land: roads.find(n => n.to === iso) || null, onward }] : []
  }).sort((a, b) => !!b.air.length - !!a.air.length || a.onward.length - b.onward.length || RANK[a.land?.state || 'unknown'] - RANK[b.land?.state || 'unknown'] || levels[a.to] - levels[b.to])
}

// ─── 받기 ────────────────────────────────────────────────────────────────────
const ask = url => axios.get(url, { timeout: 20000, headers: { 'User-Agent': 'mesafe-dashboard' } }).then(r => r.data)
function createBorders({ get = ask, log = () => {}, clock = Date.now } = {}) {
  const wanted = new Set(PAIRS.flatMap(p => [p.a, p.b])), live = o => clock() - o.at <= RULES.staleHours * HOUR
  let levels = { at: 0, value: {} }; const pages = new Map()
  return {
    state: () => ({ levels: live(levels) ? levels.value : {}, notices: [...pages.values()].filter(live).flatMap(p => p.value) }),
    async refresh() {
      const [index, us] = await Promise.allSettled([get(RULES.uk.index), get(RULES.us)])
      if (us.status === 'fulfilled') levels = { at: clock(), value: levelsIn(us.value) }
      if (index.status === 'rejected') throw index.reason
      const list = index.value.links.children.map(c => c.details?.country).filter(Boolean).map(c => ({ iso: isoOf(c.name), slug: c.slug })).filter(c => wanted.has(c.iso))
      const done = await Promise.allSettled(list.map(async c => pages.set(c.iso, { at: clock(), value: noticesOf(c.iso, c.slug, await get(`${RULES.uk.index}/${c.slug}`)) })))
      log(`Borders: ${done.filter(r => r.status === 'fulfilled').length} of ${wanted.size} countries, ${[...pages.values()].flatMap(p => p.value).length} sentences`)
    },
  }
}
module.exports = { RULES, REGION, neighbours, noticesOf, statusOf, levelsIn, byLand, waysOut, createBorders }
