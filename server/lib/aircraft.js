// 비행기 위치 — adsb.lol. 상업적으로도 쓸 수 있는 공개 자료(ODbL 1.0)라 출처와 라이선스를 화면에 적는다.
// 원 하나가 반지름 250해리까지라 여러 원으로 나눠 받는다. 열쇠 없이 하루 500번까지 부를 수 있다.
const axios = require('axios')
const { log } = require('./logger')
const CONFIG = require('../data/aircraft.json')

// ─── ICAO Doc 7910 registration prefix → country name ─────────────────────────
const REG_PREFIX_COUNTRY = {
  // 3-char
  'A4O': 'Oman',
  'A9C': 'Bahrain',
  // 2-char
  '4K': 'Azerbaijan',
  '4L': 'Georgia',
  '4R': 'Sri Lanka',
  '4W': 'Yemen',
  '4X': 'Israel',
  '5A': 'Libya',
  '5B': 'Cyprus',
  '5H': 'Tanzania',
  '5N': 'Nigeria',
  '5Y': 'Kenya',
  '6V': 'Senegal', '6W': 'Senegal',
  '7T': 'Algeria',
  '9H': 'Malta',
  '9K': 'Kuwait',
  '9M': 'Malaysia',
  '9V': 'Singapore',
  'A6': 'United Arab Emirates',
  'A7': 'Qatar',
  'AP': 'Pakistan',
  'D2': 'Angola',
  'D4': 'Cape Verde',
  'D6': 'Comoros',
  'EC': 'Spain',
  'EI': 'Ireland',
  'EP': 'Iran, Islamic Republic of',
  'ER': 'Moldova',
  'ES': 'Estonia',
  'ET': 'Ethiopia',
  'EW': 'Belarus',
  'EX': 'Kyrgyzstan',
  'EY': 'Tajikistan',
  'EZ': 'Turkmenistan',
  'HA': 'Hungary',
  'HB': 'Switzerland',
  'HK': 'Colombia',
  'HL': 'Korea, Republic of',
  'HS': 'Thailand',
  'HZ': 'Saudi Arabia',
  'J2': 'Djibouti',
  'JA': 'Japan',
  'JY': 'Jordan',
  'LN': 'Norway',
  'LX': 'Luxembourg',
  'LY': 'Lithuania',
  'LZ': 'Bulgaria',
  'OD': 'Lebanon',
  'OE': 'Austria',
  'OH': 'Finland',
  'OK': 'Czech Republic',
  'OO': 'Belgium',
  'OY': 'Denmark',
  'PH': 'Netherlands',
  'PK': 'Indonesia',
  'RA': 'Russia', 'RF': 'Russia',
  'S2': 'Bangladesh',
  'S5': 'Slovenia',
  'SE': 'Sweden',
  'SP': 'Poland',
  'SU': 'Egypt',
  'SX': 'Greece',
  'T7': 'San Marino',
  'TC': 'Turkey',
  'TF': 'Iceland',
  'TJ': 'Cameroon',
  'TN': 'Congo',
  'TS': 'Tunisia',
  'UK': 'Uzbekistan',
  'UN': 'Kazakhstan',
  'UR': 'Ukraine',
  'VH': 'Australia',
  'VN': 'Viet Nam',
  'VP': 'United Kingdom',
  'VT': 'India',
  'XA': 'Mexico', 'XB': 'Mexico', 'XC': 'Mexico',
  'YA': 'Afghanistan',
  'YI': 'Iraq',
  'YK': 'Syrian Arab Republic',
  'YL': 'Latvia',
  'YR': 'Romania',
  'Z3': 'North Macedonia',
  'ZA': 'Albania',
  'ZK': 'New Zealand',
  'ZS': 'South Africa',
  // 1-char
  'B': 'China',
  'C': 'Canada',
  'D': 'Germany',
  'F': 'France',
  'G': 'United Kingdom',
  'I': 'Italy',
  'N': 'United States',
}

function regToCountry(reg) {
  if (!reg) return ''
  const r = reg.trim().toUpperCase()
  const c3 = REG_PREFIX_COUNTRY[r.slice(0, 3)]
  if (c3) return c3
  const c2 = REG_PREFIX_COUNTRY[r.slice(0, 2)]
  if (c2) return c2
  return REG_PREFIX_COUNTRY[r.slice(0, 1)] || ''
}

// ─── 받은 자료 고르기 ──────────────────────────────────────────────────────────
function parseAircraft(ac) {
  const lon = ac.lon
  const lat = ac.lat
  if (lon == null || lat == null) return null
  if (lat < CONFIG.box.latMin || lat > CONFIG.box.latMax) return null
  if (lon < CONFIG.box.lonMin || lon > CONFIG.box.lonMax) return null

  // seen_pos = seconds since last position update from this aircraft
  const seenPos = typeof ac.seen_pos === 'number' ? ac.seen_pos : null

  const icao24   = (ac.hex || '').trim().toLowerCase()
  const callsign = (ac.flight || '').trim()
  const altFt    = typeof ac.alt_baro === 'number' ? ac.alt_baro : null
  const onGround = ac.on_ground || ac.alt_baro === 'ground' || altFt === 0

  return {
    id:             icao24,
    callsign:       callsign || icao24.toUpperCase(),
    lat,
    lon,
    altitude:       altFt != null ? Math.round(altFt) : 0,
    speed:          typeof ac.gs === 'number' ? Math.round(ac.gs) : 0,
    heading:        ac.track != null ? ac.track : null,
    military:       !!(ac.dbFlags & 1),   // 공개 등록 자료의 군용기 표시. 편명으로 짐작하지 않는다
    onGround:       !!onGround,
    actype:         ac.t || 'UNKNOWN',
    registration:   ac.r || '',
    originCountry:  regToCountry(ac.r) || ac.ownOp || '',
    squawk:         ac.squawk || '',
    positionSource: 'ADS-B',
    posAge:         seenPos,  // seconds since last position (null = unknown)
  }
}

// 겹치는 원에서 온 같은 비행기는 하나로 센다. 땅에 있거나 위치가 오래된 것은 뺀다.
function merge(lists) {
  const byId = new Map()
  for (const a of lists.flat().map(parseAircraft)) {
    if (a && a.id && !a.onGround && (a.posAge === null || a.posAge <= CONFIG.staleSeconds)) byId.set(a.id, a)
  }
  return [...byId.values()]
}
// 남은 횟수를 한도가 새로 차는 때까지 고르게 나눠 쓴다
function nextWait({ remaining, resetSec, calls }) {
  if (!Number.isFinite(remaining) || !Number.isFinite(resetSec)) return CONFIG.minWaitMs
  const rounds = Math.floor(remaining / calls)
  return Math.max(CONFIG.minWaitMs, Math.round(resetSec * 1000 / Math.max(1, rounds)))
}

const ask = url => axios.get(url, { timeout: 20000, headers: { 'User-Agent': 'mesafe-dashboard', ...(process.env.ADSBLOL_KEY ? { 'x-api-key': process.env.ADSBLOL_KEY } : {}) } })

// → { aircraft, waitMs }. 원 몇 개가 실패해도 받은 만큼 쓰고, 모두 실패하면 오류를 낸다.
// watch: 길을 찾을 때만 도착하는 쪽 하늘도 하나씩 더 받는다. raw 는 거르지 않은 자료다.
async function fetchAircraft(get = ask, watch = false) {
  const at = ([lat, lon]) => get(`${CONFIG.url}/${lat}/${lon}/${CONFIG.radiusNm}`), done = await Promise.allSettled(CONFIG.points.map(at))
  for (const p of watch ? CONFIG.watch : []) done.push(...await Promise.allSettled([at(p)]))
  const ok = done.filter(r => r.status === 'fulfilled').map(r => r.value)
  if (!ok.length) throw done[0].reason
  const low = key => Math.min(...ok.map(r => parseInt(r.headers?.[key], 10)).filter(Number.isFinite))
  const aircraft = merge(ok.map(r => r.data?.ac || []))
  const waitMs = nextWait({ remaining: low('x-ratelimit-remaining'), resetSec: low('x-ratelimit-reset'), calls: CONFIG.points.length + CONFIG.watch.length })
  log('Aircraft', `${aircraft.length} aircraft, ${done.length - ok.length} of ${done.length} areas failed, next in ${Math.round(waitMs / 60000)} min`)
  return { aircraft, waitMs, raw: ok.flatMap(r => r.data?.ac || []) }
}

module.exports = { CONFIG, merge, nextWait, fetchAircraft }
