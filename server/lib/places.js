// 장소 — 공항 코드, 도시, 나라 이름을 공항 목록으로 바꾼다. 순수 함수만 둔다.
// 세계 공항표(data/airports.json)는 OurAirports 와 Natural Earth 에서 만들었다. 둘 다 누구나 자유롭게 쓸 수 있다.
const WORLD = require('../data/airports.json')
const CONFIG = require('../data/routes.json')
const COUNTRIES = require('../data/countries.json')

// 직접 이름을 확인한 공항이 앞에 온다. 같은 나라에서는 이 순서대로 고른다.
const A = Object.fromEntries([...new Set([...Object.keys(CONFIG.airports), ...CONFIG.first, ...Object.keys(CONFIG.names), ...Object.keys(WORLD)])].map(iata => {
  const [icao, country, en, ko, lon, lat] = WORLD[iata] || [], own = CONFIG.airports[iata], fix = CONFIG.names[iata] || []
  return [iata, { icao: own?.icao || icao, country: own?.country || country, ko: own?.ko || fix[0] || ko || en, en: own?.en || fix[1] || en, at: own?.at || [lon, lat] }]
}))
const ORDER = Object.keys(A)
const byIcao = Object.fromEntries([...ORDER.map(k => [WORLD[k]?.[0], k]), ...ORDER.map(k => [A[k].icao, k])])
const land = iata => A[iata]?.country
const region = { ko: ['short', 'long'], en: ['short', 'long'] }
const names = Object.fromEntries(Object.entries(region).map(([l, styles]) => [l, styles.map(style => new Intl.DisplayNames(l, { type: 'region', style }))]))
const nation = (iso, lang) => COUNTRIES.find(c => c.iso === iso)?.name[lang] || names[lang][0].of(iso)
const ISOS = [...new Set(ORDER.map(land))]

const plain = s => String(s || '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').normalize('NFC').toLowerCase().replace(/[^\p{L}\p{N} ]/gu, ' ').replace(/\s+/g, ' ').trim()
const tight = s => plain(s).replace(/ /g, '')
const keyed = o => Object.fromEntries(Object.entries(o).map(([k, v]) => [tight(k), v]))
const NATIONS = { ...Object.fromEntries(ISOS.flatMap(iso => [[tight(iso), iso], ...['ko', 'en'].flatMap(l => [nation(iso, l), ...names[l].map(n => n.of(iso))]).map(n => [tight(n), iso])])), ...keyed(CONFIG.alias.countries) }
const isoOf = name => NATIONS[tight(name)] || ''
const CITIES = keyed(CONFIG.alias.cities), NEAR = CONFIG.alias.near.map(tight)
// '도쿄'는 '도쿄 나리타'와 '도쿄 하네다'를 모두 찾는다
const inCity = (iata, text) => ['ko', 'en'].some(l => { const n = plain(A[iata][l]); return tight(n) === tight(text) || n.startsWith(`${text} `) })

// → { kind: none|near|country|city|airport|unknown, label, airports, hints }
function resolve(input, lang) {
  const text = plain(String(input || '').slice(0, 60)), t = tight(text), of = (kind, label, airports) => ({ kind, label, airports: airports.filter(k => A[k]) })
  if (!t) return { kind: 'none' }
  if (NEAR.includes(t)) return { kind: 'near' }
  if (NATIONS[t]) return of('country', nation(NATIONS[t], lang), ORDER.filter(k => land(k) === NATIONS[t]))
  if (CITIES[t]) return of('city', String(input).trim(), CITIES[t])
  const city = ORDER.filter(k => inCity(k, text)), code = A[t.toUpperCase()] && /^[a-z]{3}$/.test(t)
  if (code && !(city.length && String(input).trim() !== t.toUpperCase())) return of('airport', A[t.toUpperCase()][lang], [t.toUpperCase()])
  if (city.length) return of('city', String(input).trim(), city.filter(k => land(k) === land(city[0])))   // 이름이 같으면 큰 도시가 있는 나라만
  const like = [...ISOS.map(i => nation(i, lang)), ...ORDER.map(k => A[k][lang])].filter(n => t.length > 1 && (tight(n).startsWith(t) || t.startsWith(tight(n))))
  return { kind: 'unknown', hints: [...new Set(like)].slice(0, 5) }
}

// ─── 적는 동안 찾기 ──────────────────────────────────────────────────────────
// 한글은 자모로 풀어 맞춘다. 받침은 다음 글자의 첫소리일 수 있다('박'은 '바그다드'를 적는 중이다).
const FINAL = Object.fromEntries([...'\u11a8\u11ab\u11ae\u11af\u11b7\u11b8\u11ba\u11bc\u11bd\u11be\u11bf\u11c0\u11c1\u11c2'].map((c, i) => [c, '\u1100\u1102\u1103\u1105\u1106\u1107\u1109\u110b\u110c\u110e\u110f\u1110\u1111\u1112'[i]]))
const jamo = s => tight(s).normalize('NFKD').replace(/[\u11a8-\u11c2]/g, c => FINAL[c] || c)
const tails = n => plain(n).split(' ').map((_, i, w) => jamo(w.slice(i).join(' ')))
const portNames = (keys, lang, n = 3) => keys.slice(0, n).map(k => `${A[k][lang]} ${k}`).join(', ')
const portsOf = Object.fromEntries(ISOS.map(iso => [iso, ORDER.filter(k => land(k) === iso)]))
const both = f => ['ko', 'en'].flatMap(l => tails(f(l)))
const country = (iso, lang) => ({ value: iso, label: nation(iso, lang), sub: portNames(portsOf[iso], lang) })
const INDEX = Object.fromEntries(['ko', 'en'].map(lang => {
  const cities = new Map(); for (const k of ORDER) { const id = `${land(k)}|${A[k][lang]}`; cities.set(id, [...(cities.get(id) || []), k]) }
  const nicks = Object.entries(CONFIG.alias.cities).filter(([k]) => (lang === 'ko' ? /[\uac00-\ud7a3]/.test(k) : /^[a-z ]{4,}$/.test(k))).map(([k, ports]) => ({ value: k, label: k.replace(/^[a-z]/, c => c.toUpperCase()), sub: portNames(ports, lang), keys: [jamo(k)] }))
  return [lang, [
    ...ISOS.map(iso => ({ ...country(iso, lang), keys: [...both(l => nation(iso, l)), ...Object.keys(NATIONS).filter(n => NATIONS[n] === iso && n.length > 2).map(jamo)] })), ...nicks,
    ...[...cities.values()].map(ks => ({ value: ks.length > 1 && resolve(A[ks[0]][lang], lang).airports?.includes(ks[0]) ? A[ks[0]][lang] : ks[0], label: A[ks[0]][lang], sub: `${nation(land(ks[0]), lang)}, ${ks.slice(0, 4).join(' ')}`, keys: both(l => A[ks[0]][l]) })),
  ]]
}))
function suggest(input, lang) {
  const text = String(input || '').slice(0, 60), t = jamo(text), code = tight(text).toUpperCase(); if (!t) return []
  const exact = /^[A-Z]{3}$/.test(code) && A[code] ? [{ value: code, label: A[code][lang], sub: `${nation(land(code), lang)}, ${code}` }] : []
  const found = INDEX[lang].filter(e => e.keys.some(k => k.startsWith(t)))
  return [...exact, ...found].filter((e, i, all) => all.findIndex(o => o.label === e.label && o.sub === e.sub) === i).slice(0, CONFIG.maxFound).map(({ value, label, sub }) => ({ value, label, sub }))
}
module.exports = { A, ORDER, ISOS, byIcao, land, nation, isoOf, longName: iso => names.en[1].of(iso), country, resolve, suggest }
