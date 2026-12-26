// 갈 수 있는 길 — 실제로 뜬 것이 확인된 편만으로 직항, 한 번 갈아타는 길, 이웃 나라로 나가는 길을 찾는다.
// 판정과 그리기는 순수 함수, 받기와 저장은 createRoutes 만 한다. 값은 data/routes.json.
const fs = require('fs')
const path = require('path')
const axios = require('axios')
const CONFIG = require('../data/routes.json')
const COUNTRIES = require('../data/countries.json')
const { layout, esc } = require('./pages')
const { WAYS } = require('./map')
const { airports: A, airlines, onPath: PATH } = CONFIG
const HOUR = 3600_000, RAD = Math.PI / 180, WINDOW = CONFIG.windowHours * HOUR
const ORDER = Object.keys(A), REGION = COUNTRIES.map(c => c.iso)
const byIcao = Object.fromEntries(Object.entries(A).map(([iata, a]) => [a.icao, iata]))

// ─── 근거 모으기 ─────────────────────────────────────────────────────────────
// 구간 하나: from, to, flight, airline, at(확인한 때), proof(airport|seen), state(flown|cancelled), late(분)
function hongKongLegs(days, arrival) {
  return days.flatMap(({ date, list }) => list.flatMap(x => {
    const { no, airline } = x.flight?.[0] || {}, planned = Date.parse(`${date}T${x.time}:00+08:00`)
    const done = /^(?:At gate|Landed|Dep)\s+(\d\d:\d\d)(?:\s+\((\d\d)\/(\d\d)\/(\d{4})\))?/.exec(x.status || ''), cancelled = /^cancel/i.test(x.status || '')
    if (!no || !Number.isFinite(planned) || (!done && !cancelled)) return []
    const at = done ? Date.parse(`${done[2] ? `${done[4]}-${done[3]}-${done[2]}` : date}T${done[1]}:00+08:00`) : planned
    const stops = arrival ? [...x.origin, 'HKG'] : ['HKG', x.destination[0]]
    return stops.slice(1).map((to, i) => ({ from: stops[i], to, flight: no, airline: airline || '', at, proof: 'airport', state: done ? 'flown' : 'cancelled', late: done && i === stops.length - 2 ? Math.max(0, Math.round((at - planned) / 60000)) : 0 }))
  })).filter(l => A[l.from] && A[l.to])
}

function km([lon1, lat1], [lon2, lat2]) {
  const a = Math.sin((lat2 - lat1) * RAD / 2) ** 2 + Math.cos(lat1 * RAD) * Math.cos(lat2 * RAD) * Math.sin((lon2 - lon1) * RAD / 2) ** 2
  return 12742 * Math.asin(Math.sqrt(a))
}
function bearing([lon1, lat1], [lon2, lat2]) {
  const d = (lon2 - lon1) * RAD
  return Math.atan2(Math.sin(d) * Math.cos(lat2 * RAD), Math.cos(lat1 * RAD) * Math.sin(lat2 * RAD) - Math.sin(lat1 * RAD) * Math.cos(lat2 * RAD) * Math.cos(d)) / RAD
}
// 두 공항을 잇는 길 가까이에 있고 그쪽으로 가는가. 공항 바로 옆에서는 돌고 있을 수 있어 방향을 보지 않는다.
function onPath(p, track, a, b) {
  const [da, db] = [km(a, p), km(p, b)]
  if (da + db > km(a, b) * PATH.stretch + PATH.slackKm) return false
  if (Math.min(da, db) <= PATH.turnKm) return true
  return Number.isFinite(track) && Math.abs(((track - bearing(p, b)) % 360 + 540) % 360 - 180) <= PATH.maxAngle
}
// 사람이 탈 수 있는 편인가. 이름을 아는 여객 항공사만 쓰고, 화물편 번호와 화물기로 쓰는 기종, 기종을 모르는 비행기는 뺀다.
const cargoNumber = Object.fromEntries(Object.entries(CONFIG.cargo.numbers).map(([k, v]) => [k, new RegExp(`^(?:${v})$`)]))
function carriesPeople(ac, flight) {
  const code = flight.slice(0, 3), number = flight.slice(3)
  return !!airlines[code] && !!ac.t && !(ac.dbFlags & 1) && !CONFIG.cargo.types.includes(ac.t) && !cargoNumber['*'].test(number) && !cargoNumber[code]?.test(number)
}
// table: 호출부호 → 공항(ICAO) 목록
function seenLegs(aircraft, table, now) {
  return aircraft.flatMap(ac => {
    const flight = String(ac.flight || '').trim(), stops = table[flight]
    if (!stops || ac.lat == null || ac.lon == null || ac.alt_baro === 'ground' || ac.seen_pos > 120 || !carriesPeople(ac, flight)) return []
    const i = stops.findIndex((c, n) => { const [a, b] = [A[byIcao[c]], A[byIcao[stops[n + 1]]]]; return a && b && onPath([ac.lon, ac.lat], ac.track, a.at, b.at) })
    return i < 0 ? [] : [{ from: byIcao[stops[i]], to: byIcao[stops[i + 1]], flight, airline: flight.slice(0, 3), at: Math.round(now - (ac.seen_pos || 0) * 1000), proof: 'seen', state: 'flown', late: 0 }]
  })
}
// 같은 길, 같은 항공사는 가장 최근 것만 남긴다
function addLegs(old, fresh, now) {
  const kept = new Map()
  for (const l of [...old, ...fresh].sort((x, y) => x.at - y.at)) if (now - l.at <= WINDOW) kept.set([l.from, l.to, l.airline, l.state].join('|'), l)
  return [...kept.values()]
}

// ─── 길 찾기 ─────────────────────────────────────────────────────────────────
const uniq = (list, key) => { const seen = new Set(); return list.filter(x => !seen.has(key(x)) && seen.add(key(x))) }
const land = iata => A[iata].country
const far = way => way.reduce((n, l) => n + km(A[l.from].at, A[l.to].at), 0)
// levels: 나라 → 미국 정부 안내 단계. 4단계(여행 금지)인 나라로는 보내지 않는다.
function findWays({ from, to, legs, now, levels = {} }) {
  const recent = legs.filter(l => now - l.at <= WINDOW).sort((a, b) => b.at - a.at), flown = recent.filter(l => l.state === 'flown')
  const out = flown.filter(l => land(l.from) === from && land(l.to) !== from), safe = iso => (levels[iso] || 0) < 4
  const direct = uniq(out.filter(l => land(l.to) === to), l => [l.from, l.to, l.airline].join()).map(l => [l])
  const last = flown.filter(l => land(l.to) === to).sort((a, b) => ORDER.indexOf(a.to) - ORDER.indexOf(b.to))
  const stops = uniq(out.filter(l => land(l.to) !== to && safe(land(l.to))), l => [l.from, l.to].join())
    .flatMap(l => { const next = last.find(n => n.from === l.to); return next ? [[l, next]] : [] }).sort((a, b) => far(a) - far(b)).slice(0, CONFIG.maxStops)
  const nearby = [...REGION, ...CONFIG.nearExtra], rank = iso => levels[iso] || 9
  const near = uniq(out.filter(l => nearby.includes(land(l.to)) && safe(land(l.to)) && (levels[land(l.to)] || 0) <= (levels[from] || 4)), l => l.to).sort((a, b) => rank(land(a.to)) - rank(land(b.to)) || b.at - a.at).slice(0, CONFIG.maxStops)
  return { direct, stops, near, cancelled: recent.filter(l => l.state === 'cancelled' && land(l.from) === from) }
}

// ─── 화면 ────────────────────────────────────────────────────────────────────
const T = {
  ko: {
    title: '갈 수 있는 길 찾기', desc: '지금 있는 나라에서 한국이나 다른 나라로 가는 직항과 갈아타는 길, 이웃 나라로 나가는 길을 찾아 줍니다. 실제로 뜬 것이 확인된 비행기만 보여 줍니다.',
    lead: h => `최근 ${h}시간 동안 실제로 뜬 비행기만 보여 드립니다.`, from: '지금 있는 나라', fromPick: '나라 고르기', to: '가려는 곳', toPick: '목적지 고르기', near: '가까운 나라로 먼저', go: '길 찾기',
    direct: '직항', directNone: '직항은 확인되지 않았습니다.', stops: '한 번 갈아타는 길', nearH: '가까운 나라로 먼저 나가는 길', cancelled: '결항',
    none: '지금 확인된 길이 없습니다. 비행기가 없다는 뜻은 아닙니다. 항공사나 영사안전콜센터에 물어보세요.', nearNone: '지금 확인된 편이 없습니다. 비행기가 없다는 뜻은 아닙니다.',
    stale: '확인 안 됨. 항공 자료를 최근에 받지 못했습니다. 잠시 뒤에 다시 열어 보세요.', thin: '이 나라는 수신기가 적어, 떠난 비행기가 자료에 안 잡힐 때가 많습니다.',
    open: '지금 한국까지 길이 확인된 나라', before: '예약하기 전에', checks: ['좌석과 요금은 알 수 없습니다. 항공사에 확인하세요.', '갈아탈 시간이 되는지, 거치는 나라에 비자가 필요한지도 확인하세요. 저희는 확인하지 않았습니다.'],
    ago: m => (m < 60 ? `${Math.max(1, m)}분 전` : `${Math.round(m / 60)}시간 전`), arrive: '홍콩공항 도착', depart: '홍콩공항 출발', via: '홍콩공항 자료로 확인', seen: '비행 중 확인', late: m => `${m >= 60 ? `${Math.floor(m / 60)}시간 ${m % 60 ? `${m % 60}분 ` : ''}` : `${m}분 `}늦음`, level: n => `미국 정부 안내 ${n}단계`,
    source: (hk, sd) => `자료: <a href="${hk}" rel="noopener">홍콩공항</a>, 비행기 위치 <a href="https://adsb.lol" rel="noopener">adsb.lol</a>(<a href="https://opendatacommons.org/licenses/odbl/1-0/" rel="noopener">ODbL</a>), 노선표 <a href="${sd}" rel="noopener">standing-data</a>. '비행 중 확인'은 비행기 위치와 공개 노선표를 맞춰 본 것이라 틀릴 수 있습니다. 화물기는 뺐습니다.`,
    all: '하늘에 뜬 비행기 모두 보기', help: '<a href="tel:+82-2-3210-0404">영사안전콜센터(24시간) +82-2-3210-0404</a>', map: names => `${names} 길을 그린 지도`, photo: '사진 NASA',
  },
  en: {
    title: 'Find a way out', desc: 'Direct flights, one-stop routes and flights to neighbouring countries from where you are. Only flights confirmed to have flown.',
    lead: h => `Only flights that actually flew in the last ${h} hours.`, from: 'Where you are', fromPick: 'Choose a country', to: 'Where you want to go', toPick: 'Choose a destination', near: 'A nearby country first', go: 'Find routes',
    direct: 'Direct', directNone: 'No direct flight is confirmed.', stops: 'With one stop', nearH: 'To a nearby country first', cancelled: 'Cancelled',
    none: 'No route is confirmed right now. That does not mean there are no flights. Ask an airline or your embassy.', nearNone: 'No flight is confirmed right now. That does not mean there are none.',
    stale: 'Not confirmed. We have not received flight data recently. Please try again shortly.', thin: 'Few receivers cover this country, so departing flights are often missing from our data.',
    open: 'Countries with a confirmed way to South Korea', before: 'Before you book', checks: ['We do not know seats or fares. Check with the airline.', 'Check that you have time to change planes and whether you need a transit visa. We have not checked these.'],
    ago: m => (m < 60 ? `${Math.max(1, m)} min ago` : `${Math.round(m / 60)} h ago`), arrive: 'arrived at Hong Kong', depart: 'left Hong Kong', via: 'confirmed by Hong Kong airport data', seen: 'seen in flight', late: m => `${m} min late`, level: n => `US advice level ${n}`,
    source: (hk, sd) => `Data: <a href="${hk}" rel="noopener">Hong Kong airport</a>, aircraft positions <a href="https://adsb.lol" rel="noopener">adsb.lol</a> (<a href="https://opendatacommons.org/licenses/odbl/1-0/" rel="noopener">ODbL</a>), routes <a href="${sd}" rel="noopener">standing-data</a>. "Seen in flight" matches a position with a public route table and can be wrong. Cargo flights are left out.`,
    all: 'See all aircraft', help: '<a href="https://travel.state.gov/" rel="noopener">US Department of State</a><a href="https://www.gov.uk/foreign-travel-advice" rel="noopener">UK foreign travel advice</a>', map: names => `Map of the route ${names}`, photo: 'Photo: NASA',
  },
}
const TABLE_PAGE = 'https://github.com/vradarserver/standing-data'
const names = Object.fromEntries(['ko', 'en'].map(l => [l, new Intl.DisplayNames(l, { type: 'region', style: 'short' })]))
const nation = (iso, lang) => COUNTRIES.find(c => c.iso === iso)?.name[lang] || names[lang].of(iso)
const cities = way => [way[0].from, ...way.map(l => l.to)]
const title = (way, lang) => cities(way).map(c => A[c][lang]).join(' → ')

function proof(l, lang, now) {
  const t = T[lang], who = airlines[l.airline]?.[lang] || l.airline, ago = t.ago(Math.round((now - l.at) / 60000))
  const what = l.proof === 'seen' ? t.seen : l.to === 'HKG' ? t.arrive : l.from === 'HKG' ? t.depart : t.via
  return `<span>${esc(who)}${l.proof === 'seen' ? '' : ` ${esc(l.flight)}`}, ${ago} ${what}${l.late >= CONFIG.lateMinutes ? `. <b>${t.late(l.late)}</b>` : ''}</span>`
}
const item = (way, lang, now, extra = '') => `<li><strong>${esc(title(way, lang))}</strong>${way.map(l => proof(l, lang, now)).join('')}${extra}</li>`

// 길 하나만 그린다. 비행기는 그 길에 있는 것만 나온다.
function wayMap(way, lang) {
  const t = T[lang], pts = cities(way).map(c => ({ name: A[c][lang], p: WAYS.at(A[c].at) })), xs = pts.map(q => q.p[0]), ys = pts.map(q => q.p[1])
  const w = Math.min(WAYS.w, Math.max(150, (Math.max(...xs) - Math.min(...xs)) * 1.5, (Math.max(...ys) - Math.min(...ys)) * 2.6)), h = w * .56, clamp = (v, max) => Math.max(0, Math.min(max, v))
  const x = clamp((Math.min(...xs) + Math.max(...xs) - w) / 2, WAYS.w - w), y = clamp((Math.min(...ys) + Math.max(...ys)) / 2 - h * .56, WAYS.h - h), u = w / 350, n = v => +v.toFixed(1), half = s => 6 + [...s].reduce((sum, ch) => sum + (/[\u3000-\uffff]/.test(ch) ? 7 : 4.2), 0)
  const arcs = way.map((_, i) => { const [a, b] = [pts[i].p, pts[i + 1].p], d = Math.hypot(b[0] - a[0], b[1] - a[1]), c = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2 - d * .22]; return { d: `M${a.map(n).join(' ')}Q${c.map(n).join(' ')} ${b.map(n).join(' ')}`, m: [(a[0] + 2 * c[0] + b[0]) / 4, (a[1] + 2 * c[1] + b[1]) / 4], turn: Math.atan2(b[1] - a[1], b[0] - a[0]) / RAD + 45, long: d > 60 * u } })
  return `<figure class="way"><svg viewBox="${[x, y, w, h].map(n).join(' ')}" role="img" aria-label="${esc(t.map(title(way, lang)))}"><image href="/photo/${WAYS.key}-day.jpg" width="${WAYS.w}" height="${WAYS.h}" preserveAspectRatio="none"/>${arcs.map(a => `<path d="${a.d}" stroke-width="${n(2.4 * u)}"/>`).join('')}${arcs.filter(a => a.long).map(a => `<text class="jet" transform="translate(${a.m.map(n).join(' ')}) rotate(${Math.round(a.turn)})" font-size="${n(20 * u)}" dy=".36em">✈️</text>`).join('')}${pts.map(q => `<circle cx="${n(q.p[0])}" cy="${n(q.p[1])}" r="${n(4 * u)}" stroke-width="${n(1.6 * u)}"/><text x="${n(Math.max(x + half(q.name) * u, Math.min(x + w - half(q.name) * u, q.p[0])))}" y="${n(q.p[1] + 19 * u)}" font-size="${n(14 * u)}" stroke-width="${n(3 * u)}">${esc(q.name)}</text>`).join('')}</svg><figcaption>${t.photo}</figcaption></figure>`
}

function renderWays({ lang, siteUrl, legs, checkedAt, now, levels = {}, from, to }) {
  const t = T[lang], me = REGION.includes(from) ? from : '', goal = CONFIG.to.includes(to) ? to : '', known = checkedAt && now - checkedAt <= CONFIG.staleHours * HOUR
  const option = (v, label, on) => `<option value="${v}"${v && v === on ? ' selected' : ''}>${esc(label)}</option>`
  const sorted = [...REGION].sort((a, b) => nation(a, lang).localeCompare(nation(b, lang), lang))
  const form = `<form class="find" action="/${lang}/ways"><label>${t.from}<select id="me" name="from" required>${option('', t.fromPick)}${sorted.map(c => option(c, nation(c, lang), me)).join('')}</select></label>
<label>${t.to}<select name="to" required>${option('', t.toPick)}${CONFIG.to.map(c => option(c, c === 'near' ? t.near : nation(c, lang), goal)).join('')}</select></label><button data-ev="find_way">${t.go}</button></form>
<script>{const m=document.getElementById('me');try{if(!m.value)m.value=localStorage.mesafeMe||'';if(m.selectedIndex<0)m.value='';m.onchange=()=>{localStorage.mesafeMe=m.value}}catch{}}</script>`
  const list = (ways, extra = () => '') => `<ul class="ways">${ways.map(w => item(w, lang, now, extra(w))).join('')}</ul>`
  const answer = () => {
    if (!known) return `<p class="big">${t.stale}</p>`
    const w = findWays({ from: me, to: goal, legs, now, levels }), best = goal === 'near' ? w.near.map(l => [l])[0] : w.direct[0] || w.stops[0]
    const level = ([l]) => (levels[land(l.to)] ? `<span>${esc(nation(land(l.to), lang))}, ${t.level(levels[land(l.to)])}</span>` : '')
    const main = goal === 'near' ? '' : !best ? `<p class="big">${t.none}</p>` : `<h2>${t.direct}</h2>${w.direct.length ? list(w.direct) : `<p>${t.directNone}</p>`}${w.stops.length ? `<h2>${t.stops}</h2>${list(w.stops)}` : ''}`
    const near = w.near.length || goal === 'near' ? `<h2>${t.nearH}</h2>${w.near.length ? list(w.near.map(l => [l]), level) : `<p>${t.nearNone}</p>`}` : ''
    const gone = w.cancelled.length ? `<h2>${t.cancelled}</h2><ul class="ways">${w.cancelled.map(l => `<li><strong>${esc(title([l], lang))}</strong><span>${esc(airlines[l.airline]?.[lang] || l.airline)} ${esc(l.flight)}</span></li>`).join('')}</ul>` : ''
    return `${CONFIG.thin.includes(me) ? `<p class="note">${t.thin}</p>` : ''}${best ? wayMap(best, lang) : ''}${main}${near}${gone}`
  }
  const start = () => { const ok = known ? sorted.filter(c => { const w = findWays({ from: c, to: 'KR', legs, now, levels }); return w.direct.length || w.stops.length }) : []; return ok.length ? `<h2>${t.open}</h2><p class="go">${ok.map(c => `<a href="/${lang}/ways?from=${c}&amp;to=KR">${esc(nation(c, lang))}</a>`).join('')}</p>` : '' }
  const body = `<h1>${t.title}</h1><p class="lead">${t.lead(CONFIG.windowHours)}</p>${form}${me && goal ? answer() : start()}
<h2>${t.before}</h2><ul class="checks">${t.checks.map(c => `<li>${c}</li>`).join('')}</ul><p class="go">${t.help}</p>
<p class="note">${t.source(CONFIG.hongKong.credit, TABLE_PAGE)}</p><p class="go"><a data-ev="open_map" href="/map?lang=${lang}">${t.all}</a></p>`
  return layout({ lang, path: '/ways', title: `${t.title} | MESAFE`, desc: t.desc, siteUrl, body })
}

// ─── 받기와 저장 ─────────────────────────────────────────────────────────────
const ask = url => axios.get(url, { timeout: 20000, headers: { 'User-Agent': 'mesafe-dashboard' }, validateStatus: s => s === 200 || s === 404 })
const parseTable = csv => Object.fromEntries(String(csv).split(/\r?\n/).slice(1).map(r => r.split(',')).filter(r => r.length >= 5).map(r => [r[0], r[4].split('-')]))
function createRoutes({ file, tableDir, get = ask, log = () => {}, clock = Date.now }) {
  let state = { legs: [], checkedAt: 0 }; const tables = new Map()
  try { state = JSON.parse(fs.readFileSync(file, 'utf8')) } catch { /* 처음 켤 때는 없다 */ }
  const save = legs => { const now = clock(); state = { legs: addLegs(state.legs, legs, now), checkedAt: now }; fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(`${file}.part`, JSON.stringify(state)); fs.renameSync(`${file}.part`, file) }
  // 항공사 노선표. 며칠 동안 다시 쓴다. 이름은 밖에서 온 글자라 세 글자인 것만 받는다.
  async function table(code) {
    if (tables.has(code)) return tables.get(code)
    const saved = path.join(tableDir, `${code}.csv`), age = fs.existsSync(saved) ? clock() - fs.statSync(saved).mtimeMs : Infinity
    let csv = age < Infinity ? fs.readFileSync(saved, 'utf8') : ''
    if (age > CONFIG.table.keepDays * 24 * HOUR) {
      const r = await get(`${CONFIG.table.url}routes/schema-01/${code[0]}/${code}-all.csv`).catch(() => null)
      if (r) { csv = r.status === 404 ? '' : String(r.data); fs.mkdirSync(tableDir, { recursive: true }); fs.writeFileSync(saved, csv) } else if (age === Infinity) return {}
    }
    const parsed = parseTable(csv); tables.set(code, parsed); return parsed
  }
  return {
    state: () => state,
    async fetchHongKong() {
      const day = n => new Date(clock() + 8 * HOUR - n * 24 * HOUR).toISOString().slice(0, 10), asks = [0, 1].flatMap(n => [true, false].map(arrival => [day(n), arrival]))
      const done = await Promise.allSettled(asks.map(([date, arrival]) => get(`${CONFIG.hongKong.url}?date=${date}&arrival=${arrival}&cargo=false&lang=en`).then(r => { if (!Array.isArray(r.data)) throw new Error('not a flight list'); return hongKongLegs(r.data, arrival) })))
      const ok = done.filter(r => r.status === 'fulfilled'); if (!ok.length) throw done[0].reason
      const legs = ok.flatMap(r => r.value); save(legs); log(`Hong Kong: ${legs.length} legs, ${done.length - ok.length} of ${done.length} lists failed`)
    },
    async observe(aircraft) {
      const codes = [...new Set(aircraft.map(a => /^([A-Z]{3})\d/.exec(String(a.flight || '').trim())?.[1]).filter(Boolean))], all = {}
      for (let i = 0; i < codes.length; i += CONFIG.table.parallel) Object.assign(all, ...(await Promise.all(codes.slice(i, i + CONFIG.table.parallel).map(table))))
      const legs = seenLegs(aircraft, all, clock()); save(legs); log(`Seen: ${legs.length} legs from ${aircraft.length} aircraft`)
    },
  }
}

function mountWays(app, getState, { siteUrl }) {
  for (const lang of Object.keys(T)) app.get(`/${lang}/ways`, (req, res) => res.set('Cache-Control', 'public, max-age=120').type('html').send(renderWays({ lang, siteUrl, now: Date.now(), from: req.query.from, to: req.query.to, ...getState() })))
}
module.exports = { hongKongLegs, seenLegs, addLegs, findWays, renderWays, createRoutes, mountWays }
