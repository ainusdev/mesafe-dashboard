// 비행기가 실제로 뜬 구간을 모으고 길을 찾는다. 순수 함수만 둔다. 값은 data/routes.json.
const CONFIG = require('../data/routes.json')
const COUNTRIES = require('../data/countries.json')
const { A, ORDER, byIcao, land } = require('./places')
const { airlines, onPath: PATH } = CONFIG
// WINDOW: 보관하는 기간(30일). 화면에서 고른 기간은 hours 로 넘기고, 안 넘기면 defaultDays(7일).
const HOUR = 3600_000, RAD = Math.PI / 180, WINDOW = CONFIG.windowHours * HOUR, DEFAULT_HOURS = CONFIG.defaultDays * 24, MAX_LEGS = CONFIG.maxLegs || 20000
const span = hours => (Number.isFinite(hours) && hours > 0 ? hours : DEFAULT_HOURS) * HOUR
const REGION = COUNTRIES.map(c => c.iso)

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
// 같은 길, 같은 항공사는 가장 최근 것만 남긴다. 보관 기간을 넘은 것과, maxLegs 를 넘는 오래된 것부터 버린다
function addLegs(old, fresh, now) {
  const kept = new Map()
  for (const l of [...old, ...fresh].sort((x, y) => x.at - y.at)) if (now - l.at <= WINDOW) kept.set([l.from, l.to, l.airline, l.state].join('|'), l)
  const out = [...kept.values()].sort((a, b) => a.at - b.at)
  return out.length > MAX_LEGS ? out.slice(-MAX_LEGS) : out
}

// ─── 길 찾기 ─────────────────────────────────────────────────────────────────
const uniq = (list, key) => { const seen = new Set(); return list.filter(x => !seen.has(key(x)) && seen.add(key(x))) }
const far = way => way.reduce((n, l) => n + km(A[l.from].at, A[l.to].at), 0)
// to: 나라 코드, 공항 목록, 또는 'near'. levels: 나라 → 미국 정부 안내 단계. 4단계(여행 금지)인 나라로는 보내지 않는다.
function findWays({ from, to, legs, now, levels = {}, hours = DEFAULT_HOURS }) {
  const recent = legs.filter(l => now - l.at <= span(hours)).sort((a, b) => b.at - a.at), flown = recent.filter(l => l.state === 'flown')
  const out = flown.filter(l => land(l.from) === from && land(l.to) !== from), safe = iso => (levels[iso] || 0) < 4
  const goal = new Set(Array.isArray(to) ? to : ORDER.filter(k => land(k) === to))
  const direct = uniq(out.filter(l => goal.has(l.to)), l => [l.from, l.to, l.airline].join()).map(l => [l])
  const last = flown.filter(l => goal.has(l.to)).sort((a, b) => ORDER.indexOf(a.to) - ORDER.indexOf(b.to))
  const stops = uniq(out.filter(l => !goal.has(l.to) && safe(land(l.to))), l => [l.from, l.to].join())
    .flatMap(l => { const next = last.find(n => n.from === l.to); return next ? [[l, next]] : [] }).sort((a, b) => far(a) - far(b)).slice(0, CONFIG.maxStops)
  const nearby = [...REGION, ...CONFIG.nearExtra], rank = iso => levels[iso] || 9
  const near = uniq(out.filter(l => nearby.includes(land(l.to)) && safe(land(l.to)) && (levels[land(l.to)] || 0) <= (levels[from] || 4)), l => l.to).sort((a, b) => rank(land(a.to)) - rank(land(b.to)) || b.at - a.at).slice(0, CONFIG.maxStops)
  return { direct, stops, near, cancelled: recent.filter(l => l.state === 'cancelled' && land(l.from) === from) }
}

// 한 공항에서 뜬 것이 확인된 편: 마지막으로 뜬 때와 간 곳
function departures(iata, legs, now, hours = DEFAULT_HOURS) {
  const mine = legs.filter(l => l.from === iata && l.state === 'flown' && now - l.at <= span(hours)).sort((a, b) => b.at - a.at)
  return { at: mine[0]?.at || null, to: [...new Set(mine.map(l => l.to))] }
}
const fresh = (at, now) => !!at && now - at <= CONFIG.staleHours * HOUR
module.exports = { REGION, HOUR, DEFAULT_HOURS, km, fresh, hongKongLegs, seenLegs, addLegs, findWays, departures }
