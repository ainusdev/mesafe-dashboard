// 비행기 지도의 글과 계산. 화면을 건드리지 않는 함수만 둔다.
export const T = {
  ko: {
    title: '지금 뜬 비행기 | MESAFE', h1: '지금 뜬 비행기', other: 'English', pick: '나라로 이동', me: '나라 고르기', count: n => `비행기 ${n.toLocaleString('ko')}대`, unknown: '비행기 위치: 확인 안 됨', wait: '비행기 위치를 받는 중', lost: '연결이 끊겼습니다. 다시 연결하고 있습니다.',
    now: '방금 받은 위치', old: m => `${m}분 전 위치`, source: '출처', military: '군용기로 등록됨', airport: '공항', noMap: '이 브라우저에서는 지도를 열 수 없습니다. 크롬이나 사파리 최신 버전으로 열어 주세요.',
    note: '지상 수신기가 잡은 비행기만 나옵니다. 이란, 예멘, 사우디 서부는 수신기가 적어 거의 비어 보입니다. 비행기가 없다고 하늘길이 막혔다는 뜻은 아닙니다.',
    tip: '커피 한 잔 보내기', fabWay: '갈 수 있는 길 찾기', fabTg: '텔레그램 알림 구독', fabTell: '제보 · 제안하기', help: '영사안전콜센터 +82-2-3210-0404', back: '지금 중동', type: '기종', kind: '종류', altitude: '고도', speed: '속도', from: '등록 나라', kmh: n => `시속 ${n}km`, open: '운항 여부는 항공사에 확인하세요.', close: '닫기',
  },
  en: {
    title: 'Aircraft in the air now | MESAFE', h1: 'In the air now', other: '한국어', pick: 'Go to a country', me: 'Choose a country', count: n => `${n.toLocaleString('en')} aircraft`, unknown: 'Aircraft positions: not confirmed', wait: 'Getting aircraft positions', lost: 'Connection lost. Reconnecting.',
    now: 'Positions just in', old: m => `Positions from ${m} min ago`, source: 'Source', military: 'Registered as military', airport: 'Airport', noMap: 'This browser cannot open the map. Please use a recent version of Chrome or Safari.',
    note: 'The map shows only aircraft picked up by ground receivers. Iran, Yemen and western Saudi Arabia have few receivers and look almost empty. An empty sky here does not mean the airspace is closed.',
    tip: 'Buy me a coffee', fabWay: 'Find a way out', fabTg: 'Subscribe on Telegram', fabTell: 'Tips & ideas', help: 'Emergency: call the local police or your embassy', back: 'Middle East now', type: 'Type', kind: 'Kind', altitude: 'Altitude', speed: 'Speed', from: 'Registered in', kmh: n => `${n} km/h`, open: 'Check with your airline whether flights are running.', close: 'Close',
  },
}
export function received(at, now, lang) { const m = Math.floor((now - at) / 60000); return m < 1 ? T[lang].now : T[lang].old(m) }
export const countText = (n, at, lang) => (at && n ? T[lang].count(n) : T[lang].unknown)

// 아는 것만 적는다. 고도는 피트, 속도는 노트로 온다.
export function facts(p, lang) {
  const t = T[lang], round = n => Math.round(n / 10) * 10
  return [
    p.military && [t.kind, t.military], p.actype && p.actype !== 'UNKNOWN' && [t.type, p.actype],
    p.altitude > 0 && [t.altitude, `${round(p.altitude * .3048).toLocaleString('en')}m`], p.speed > 0 && [t.speed, t.kmh(round(p.speed * 1.852))], p.originCountry && [t.from, p.originCountry],
  ].filter(Boolean)
}
const point = (coordinates, properties) => ({ type: 'Feature', geometry: { type: 'Point', coordinates }, properties })
export const collection = features => ({ type: 'FeatureCollection', features })
export const toPoints = list => collection(list.map((p, i) => point([p.lon, p.lat], { i, name: p.callsign, heading: p.heading ?? 0, icon: p.heading == null ? 'dot' : p.military ? 'military' : 'plane' })))
export const airportPoints = list => collection(list.filter(a => a.type === 'large_airport' && a.iata).map(a => point(a.coords, { name: a.name, iata: a.iata })))

export function boundsOf(polys) {
  const n = polys.flat(Infinity), xs = n.filter((_, i) => i % 2 === 0), ys = n.filter((_, i) => i % 2)
  return [[Math.min(...xs), Math.min(...ys)], [Math.max(...xs), Math.max(...ys)]]
}

// ─── 밤낮 ─────────────────────────────────────────────────────────────────
// server/lib/map.js 의 sun 과 같은 식이다. 두 값이 같은지 시험이 지킨다.
const RAD = Math.PI / 180
export function sunHeight(lon, lat, t) {
  const d = t / 864e5 - 10957.5, g = (357.529 + .98560028 * d) * RAD, q = 280.459 + .98564736 * d
  const l = (q + 1.915 * Math.sin(g) + .02 * Math.sin(2 * g)) * RAD, tilt = 23.439 * RAD
  const ra = Math.atan2(Math.cos(tilt) * Math.sin(l), Math.cos(l)) / RAD, dec = Math.asin(Math.sin(tilt) * Math.sin(l))
  const hour = (280.46061837 + 360.98564736629 * d + lon - ra) * RAD
  return Math.asin(Math.sin(lat * RAD) * Math.sin(dec) + Math.cos(lat * RAD) * Math.cos(dec) * Math.cos(hour)) / RAD
}
// 해가 지기 조금 전부터 완전히 어두워질 때까지 부드럽게 0에서 1로
export function darkness(height, from = 1, to = -15) { const x = Math.min(1, Math.max(0, (from - height) / (from - to))); return x * x * (3 - 2 * x) }
