// 글 페이지의 지도. 시각과 자료를 받아 SVG 글자를 돌려주는 순수 함수만 둔다. 값은 data/map.json.
const CONFIG = require('../data/map.json')
const { strikeName, strikeState } = require('./osint')
const RAD = Math.PI / 180, METERS = 20037508.34 / 180
const mercator = lat => Math.log(Math.tan(Math.PI / 4 + lat * RAD / 2)) / RAD
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))

// 화면 한 장: 왼쪽 경도, 위쪽(메르카토르), 1도에 몇 칸, 크기
const makeView = (key, west, top, k, w, h) => ({ key, w, h, k, west, at: ([x, y]) => [(x - west) * k, (top - mercator(y)) * k], bbox: [west, top - h / k, west + w / k, top].map(n => Math.round(n * METERS)).join(',') })
const wide = (key, { west, east, south, north, width }) => { const k = width / (east - west); return makeView(key, west, mercator(north), k, width, Math.round((mercator(north) - mercator(south)) * k)) }
const HOME = wide('home', CONFIG.home), WAYS = wide('ways', CONFIG.ways), WORLD = wide('world', CONFIG.world), HOME_K = HOME.k
// 현황판: core 는 14개 나라가 다 들어가는 네모. 화면이 길쭉해도 core 는 잘리지 않고 남는 곳은 사진이 채운다.
const BOARD = (() => {
  const v = wide('board', CONFIG.board), pts = require('../data/countries.json').flatMap(c => c.polys.flat(2)).map(v.at), xs = pts.map(p => p[0]), ys = pts.map(p => p[1]), m = CONFIG.board.margin * v.k * 40
  const [x, y] = [Math.floor(Math.min(...xs) - m), Math.floor(Math.min(...ys) - m)]; return { ...v, size: CONFIG.board.size, core: [x, y, Math.ceil(Math.max(...xs) + m) - x, Math.ceil(Math.max(...ys) + m) - y] }
})()
// 나라가 휴대폰 화면에도 다 들어오게 맞춘다. 제목 자리를 비우려고 조금 아래에 둔다.
function viewOf(country) {
  const { width: w, height: h, phoneWidth, minDegrees } = CONFIG.country, pts = country.polys.flat(2), xs = pts.map(p => p[0]), ys = pts.map(p => mercator(p[1]))
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)], k = Math.min(phoneWidth * .82 / Math.max(minDegrees, x1 - x0), h * .68 / Math.max(minDegrees, y1 - y0))
  return makeView(country.slug, (x0 + x1) / 2 - w / 2 / k, (y0 + y1) / 2 + h * .59 / k, k, w, h)
}

// 태양이 바로 위에 있는 자리(적위는 라디안, 경도는 도)
function sun(t) {
  const d = t / 864e5 - 10957.5, g = (357.529 + .98560028 * d) * RAD, q = 280.459 + .98564736 * d
  const l = (q + 1.915 * Math.sin(g) + .02 * Math.sin(2 * g)) * RAD, tilt = 23.439 * RAD
  const ra = Math.atan2(Math.cos(tilt) * Math.sin(l), Math.cos(l)) / RAD, gmst = 280.46061837 + 360.98564736629 * d
  return { dec: Math.asin(Math.sin(tilt) * Math.sin(l)), lon: (((ra - gmst) % 360) + 540) % 360 - 180 }
}
// 해 높이가 alt 도보다 낮은 곳. 위도마다 해가 지는 경도와 뜨는 경도를 잇는다.
function nightPath(t, alt, view) {
  const s = sun(t), dusk = [], dawn = [], [lo, hi] = [-10, 62]
  for (let i = 0; i <= 16; i++) {
    const la = lo + (hi - lo) * i / 16, c = (Math.sin(alt * RAD) - Math.sin(la * RAD) * Math.sin(s.dec)) / (Math.cos(la * RAD) * Math.cos(s.dec)), h = Math.acos(Math.max(-1, Math.min(1, c))) / RAD
    dusk.push([s.lon + h, la]); dawn.unshift([s.lon + 360 - h, la])
  }
  return [-360, 0].flatMap(turn => { const p = [...dusk, ...dawn].map(([x, y]) => view.at([x + turn, y])); return p.some(q => q[0] > -200) && p.some(q => q[0] < view.w + 200) ? [`M${p.map(q => q.map(Math.round).join(' ')).join('L')}Z`] : [] }).join('')
}
// 해 질 녘부터 깜깜해질 때까지 조금씩 진하게. 마지막에 흐려서 층이 보이지 않게 한다.
function nightMask(t, view) {
  const { from, to, steps, blur } = CONFIG.twilight, ease = x => x * x * (3 - 2 * x); let before = 0
  const layers = Array.from({ length: steps }, (_, i) => { const now = ease((i + 1) / steps), a = (now - before) / (1 - before || 1); before = now; return `<path fill-opacity="${Math.min(1, a).toFixed(3)}" d="${nightPath(t, from + (to - from) * i / (steps - 1), view)}"/>` })
  const size = `x="-80" y="-80" width="${view.w + 160}" height="${view.h + 160}"`, sd = Math.round(blur * Math.min(3, view.k / HOME_K))
  return `<defs><filter id="soft" filterUnits="userSpaceOnUse" ${size}><feGaussianBlur stdDeviation="${sd}"/></filter><mask id="night" maskUnits="userSpaceOnUse" ${size}><g fill="#fff" filter="url(#soft)">${layers.join('')}</g></mask></defs>`
}

const outline = (polys, view) => polys.flatMap(poly => poly.map(ring => {
  const out = []; let last
  for (const p of ring) { const q = view.at(p).map(Math.round); if (!last || Math.hypot(q[0] - last[0], q[1] - last[1]) > 2) { out.push(q.join(' ')); last = q } }
  return out.length > 2 ? `M${out.join('L')}Z` : ''
})).join('')
const photoUrl = (view, kind) => `${CONFIG.photo.url}?SERVICE=WMS&REQUEST=GetMap&VERSION=1.3.0&LAYERS=${CONFIG.photo[kind]}&STYLES=&CRS=EPSG:3857&BBOX=${view.bbox}&WIDTH=${Math.round(view.w * (view.scale || CONFIG.photo.scale))}&HEIGHT=${Math.round(view.h * (view.scale || CONFIG.photo.scale))}&FORMAT=image/jpeg`

// 지도 점과 범례의 5단계 상태. none 은 공격 보도가 없는 곳의 바탕값(흰색)이다.
const STATES = ['none', 'intercepted', 'alert', 'intercepted_damage', 'hit']
const T = {
  en: { level: n => `Level ${n}`, unknown: 'not confirmed', alt: 'Satellite map of the Middle East. Tap a country to open it.', photo: 'Photo: NASA', hit: p => `Attack reported: ${p}`, legend: 'Map legend',
    states: { none: 'No attack reported', intercepted: 'Intercepted / defended (no damage reported)', alert: 'Attack alert', intercepted_damage: 'Intercepted + damage reported', hit: 'Struck / hit reported' } },
  ko: { level: n => `${n}단계`, unknown: '확인 안 됨', alt: '중동 위성 지도. 나라를 누르면 그 나라 화면이 열립니다.', photo: '사진 NASA', hit: p => `${p}, 공격 보도`, legend: '지도 범례',
    states: { none: '공격 보도 없음', intercepted: '요격·방어 성공 (피해 보도 없음)', alert: '공격 경보', intercepted_damage: '요격 + 파편·피해 보도', hit: '피격 (공격 당함)' } },
}
function renderMap({ view, lang, now, levels = {}, strikes = [], cities = [], countries, labels }) {
  const t = T[lang], img = kind => `<image${kind === 'night' ? ' mask="url(#night)"' : ''} href="/photo/${view.key}-${kind}.jpg" width="${view.w}" height="${view.h}" preserveAspectRatio="none"/>`
  const legend = `<ul class="legend" aria-label="${esc(t.legend)}">${STATES.map(k => `<li><i class="d d-${k}" aria-hidden="true"></i>${esc(t.states[k])}</li>`).join('')}</ul>`
  const hits = strikes.map(h => ({ ...h, p: view.at(h.coords) })).filter(({ p: [x, y] }) => x > 0 && x < view.w && y > 0 && y < view.h)
  const areas = countries.map(c => { const d = outline(c.polys, view); return labels ? `<a href="/${lang}/${c.slug}" tabindex="-1" aria-hidden="true"><path class="edge" d="${d}"/></a>` : `<path class="edge" d="${d}"/>` }).join('')
  const size = view.size || (view === HOME ? 1 : 1.3)   // 나라 화면은 글자가 더 크다
  const taken = []   // 글자가 있는 자리. 겹치는 도시 이름은 적지 않는다
  const box = (x, y, text, left) => { const w = [...text].reduce((n, ch) => n + (/[\u3000-\uffff]/.test(ch) ? 16 : 9), 0) * size; return left ? [x - w, y - 11, x, y + 9] : [x, y - 11, x + w, y + 9] }
  const free = b => b[0] > 0 && b[2] < view.w && taken.every(o => b[2] < o[0] || b[0] > o[2] || b[3] < o[1] || b[1] > o[3])
  const names = labels ? countries.map(c => {
    const [x, y] = view.at(CONFIG.labels[c.iso]).map(Math.round), left = CONFIG.labelLeft.includes(c.iso), name = CONFIG.short[lang][c.iso] || c.name[lang], lv = levels[c.iso] || 0
    const wide = box(x, y, name)[2] - x, b = left ? box(x, y, name, true) : [x - wide / 2, y - 11, x + wide / 2, y + 9]; taken.push(b)
    return `<a class="land" href="/${lang}/${c.slug}" aria-label="${esc(c.name[lang])}, ${lv ? t.level(lv) : t.unknown}"><rect x="${Math.round(b[0] - 10)}" y="${y - 19}" width="${Math.round(wide + 20)}" height="38"/><text x="${x}" y="${y + 5}" text-anchor="${left ? 'end' : 'middle'}">${esc(name)}</text></a>`
  }).join('') : ''
  // 아는 것은 도시까지다. 정확한 지점처럼 보이지 않게 핀 대신 번지는 원을 둔다.
  const spot = (x, y, name, gap) => { const left = [false, true].find(l => free(box(l ? x - gap : x + gap, y, name, l))); if (left !== undefined) taken.push(box(left ? x - gap : x + gap, y, name, left)); return left === undefined ? '' : `<text x="${left ? -gap : gap}" y="${Math.round(5 * size)}"${left ? ' text-anchor="end"' : ''}>${esc(name)}</text>` }
  const marks = hits.map(({ p, kind = 'land', url, ...s }) => { const [x, y] = p.map(Math.round), hit = { ...s, kind }, name = strikeName(hit, lang), state = strikeState(hit); return `<a class="hit ${kind} ${state}" href="${esc(url)}" rel="noopener nofollow" aria-label="${esc(t.hit(name))}" transform="translate(${x} ${y})"><circle class="glow" r="${Math.round(17 * size)}"/><circle r="${Math.round(5 * size)}"/>${spot(x, y, name, Math.round(14 * size))}</a>` }).join('')
  const towns = cities.map(c => ({ ...c, p: view.at(c.at).map(Math.round) })).filter(({ p: [x, y] }) => hits.every(h => Math.hypot(h.p[0] - x, h.p[1] - y) > 24)).map(({ name, airport, p: [x, y] }) => `<g transform="translate(${x} ${y})">${airport ? '<text class="jet" text-anchor="middle" y="7">✈️</text>' : '<circle class="quiet" r="4"/>'}${spot(x, y, name, airport ? 15 : 10)}</g>`).join('')
  return `<svg viewBox="${view.core ? view.core.join(' ') : `0 0 ${view.w} ${view.h}`}" preserveAspectRatio="${view.core ? 'xMidYMid meet' : 'xMidYMax slice'}" role="group" aria-label="${t.alt}">${nightMask(now, view)}${img('day')}${img('night')}${areas}${names}${towns}${marks}</svg>${legend}<a class="credit" href="${CONFIG.photo.credit}" rel="noopener">${t.photo}</a>`
}
module.exports = { HOME, WAYS, WORLD, BOARD, STATES, viewOf, sun, nightPath, renderMap, photoUrl }
