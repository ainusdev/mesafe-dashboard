import { io } from 'socket.io-client'
import mapboxgl from 'mapbox-gl'
import 'mapbox-gl/dist/mapbox-gl.css'
import './index.css'
import CONFIG from '../server/data/map.json'
import COUNTRIES from '../server/data/countries.json'
import { MAPBOX_TOKEN, BACKEND_URL } from './constants.js'
import { T, received, countText, facts, toPoints, airportPoints, collection, boundsOf, sunHeight, darkness } from './planes.js'

const asked = new URLSearchParams(location.search).get('lang'), lang = T[asked] ? asked : navigator.language.startsWith('ko') ? 'ko' : 'en', t = T[lang]
const $ = id => document.getElementById(id), { home, planes: P } = CONFIG
let list = [], at = 0, online = true, map, card

// ─── 글 ───────────────────────────────────────────────────────────────────
document.documentElement.lang = lang; document.title = t.title
for (const [id, text] of Object.entries({ h1: t.h1, other: t.other, note: t.note, back: t.back, help: t.help, source: t.source, 'key-plane': t.civil, 'key-military': t.military })) $(id).textContent = text
$('home').href = $('back').href = `/${lang}`; $('other').href = `/map?lang=${lang === 'ko' ? 'en' : 'ko'}`
$('help').href = lang === 'ko' ? 'tel:+82-2-3210-0404' : `/${lang}`
const show = () => {
  $('count').textContent = at ? countText(list.length, at, lang) : t.wait
  $('when').textContent = !online ? t.lost : at ? received(at, Date.now(), lang) : ''
}
show(); setInterval(show, 15000)

// ─── 그림 ─────────────────────────────────────────────────────────────────
// 멀리서는 빛나는 점과 지나온 쪽의 꼬리로, 가까이서는 작은 비행기 모양으로 그린다. 점이 받은 위치다
const COLORS = { plane: '255,255,255', military: '255,138,112', dot: '255,255,255' }, SIZE = 80, K = 3
const JET = 'M32 1.500c-1.700 0-2.800 3-2.800 7V22.800L23.600 26.700v-2.200c0-.8-.6-1.300-1.400-1.300h-1.300c-.8 0-1.400.5-1.400 1.300v5L5.500 39.300v2.900l23.700-6.700v14.300l-6 4.700v2.600L32 54.700l8.800 2.400v-2.600l-6-4.700V35.500l23.700 6.700v-2.900L44.500 29.500v-5c0-.8-.6-1.300-1.400-1.300h-1.300c-.8 0-1.400.5-1.400 1.300v2.200L34.800 22.800V8.500c0-4-1.100-7-2.800-7z'
function canvas(draw) { const c = document.createElement('canvas'); c.width = c.height = SIZE * K; const g = c.getContext('2d'); g.scale(K, K); draw(g); return g.getImageData(0, 0, c.width, c.height) }
const glow = (g, rgb, r) => { const m = SIZE / 2, a = g.createRadialGradient(m, m, 0, m, m, r); a.addColorStop(0, `rgba(${rgb},.75)`); a.addColorStop(.35, `rgba(${rgb},.28)`); a.addColorStop(1, `rgba(${rgb},0)`); g.fillStyle = a; g.fillRect(0, 0, SIZE, SIZE) }
const light = name => canvas(g => {
  const m = SIZE / 2, rgb = COLORS[name]
  g.shadowColor = 'rgba(2,8,20,.6)'; g.shadowBlur = 5 * K
  if (name !== 'dot') { const a = g.createLinearGradient(0, m, 0, SIZE - 3); a.addColorStop(0, `rgba(${rgb},.95)`); a.addColorStop(1, `rgba(${rgb},0)`); g.fillStyle = a; g.beginPath(); g.moveTo(m - 2.6, m); g.lineTo(m + 2.6, m); g.lineTo(m, SIZE - 3); g.fill() }
  g.shadowBlur = 0; glow(g, rgb, 13); g.fillStyle = '#fff'; g.beginPath(); g.arc(m, m, 3.4, 0, 7); g.fill()
})
const jet = name => canvas(g => { g.translate(20, 20); g.scale(.625, .625); g.shadowColor = 'rgba(2,8,20,.8)'; g.shadowBlur = 6 * K; g.fillStyle = `rgb(${COLORS[name]})`; g.fill(new Path2D(JET)) })
// 첫 화면과 같은 밤 사진을 해 높이만큼 비치게 겹친다
const merc = lat => Math.log(Math.tan(Math.PI / 4 + lat * Math.PI / 360)), unmerc = y => (2 * Math.atan(Math.exp(y)) - Math.PI / 2) * 180 / Math.PI
function paintNight(canvas, photo, now) {
  const mask = document.createElement('canvas'), w = mask.width = 220, h = mask.height = 128, m = mask.getContext('2d'), px = m.createImageData(w, h), top = merc(home.north), low = merc(home.south)
  for (let y = 0; y < h; y++) { const lat = unmerc(top + (low - top) * (y + .5) / h); for (let x = 0; x < w; x++) px.data[(y * w + x) * 4 + 3] = 255 * darkness(sunHeight(home.west + (home.east - home.west) * (x + .5) / w, lat, now), CONFIG.twilight.from, CONFIG.twilight.to) }
  m.putImageData(px, 0, 0)
  const g = canvas.getContext('2d'); g.globalCompositeOperation = 'source-over'; g.clearRect(0, 0, canvas.width, canvas.height); g.drawImage(photo, 0, 0, canvas.width, canvas.height)
  g.globalCompositeOperation = 'destination-in'; g.imageSmoothingQuality = 'high'; g.drawImage(mask, 0, 0, canvas.width, canvas.height)
}
async function addNight() {
  const photo = new Image(); photo.src = P.night; await photo.decode()
  const canvas = document.createElement('canvas'); canvas.width = photo.naturalWidth; canvas.height = photo.naturalHeight
  const { west, east, south, north } = home, paint = () => paintNight(canvas, photo, Date.now()), coordinates = [[west, north], [east, north], [east, south], [west, south]]
  paint(); map.addSource('night', { type: 'canvas', canvas, coordinates, animate: false })
  map.addLayer({ id: 'night', type: 'raster', source: 'night', paint: { 'raster-fade-duration': 0, 'raster-opacity': ['interpolate', ['linear'], ['zoom'], 6, 1, 9, .35] } }, 'edges')
  setInterval(() => { paint(); const s = map.getSource('night'); s.play(); map.once('idle', () => s.pause()) }, 300_000)
}

// ─── 지도 ─────────────────────────────────────────────────────────────────
const style = {
  version: 8, glyphs: 'mapbox://fonts/mapbox/{fontstack}/{range}.pbf',
  sources: {
    earth: { type: 'raster', tiles: [P.earth], tileSize: 256, maxzoom: 8, attribution: `<a href="${CONFIG.photo.credit}">NASA</a>` },
    edges: { type: 'geojson', data: collection(COUNTRIES.map(c => ({ type: 'Feature', properties: {}, geometry: { type: 'MultiPolygon', coordinates: c.polys } }))) },
    names: { type: 'geojson', data: collection(COUNTRIES.map(c => ({ type: 'Feature', properties: { name: CONFIG.short[lang][c.iso] || c.name[lang] }, geometry: { type: 'Point', coordinates: CONFIG.labels[c.iso] } }))) },
    airports: { type: 'geojson', data: collection([]) }, planes: { type: 'geojson', data: collection([]) },
  },
  layers: [
    { id: 'sea', type: 'background', paint: { 'background-color': '#12305a' } },
    { id: 'earth', type: 'raster', source: 'earth', paint: { 'raster-brightness-max': .8, 'raster-saturation': -.12 } },
    { id: 'edges', type: 'line', source: 'edges', paint: { 'line-color': '#fff', 'line-opacity': .5, 'line-width': 1 } },
    { id: 'names', type: 'symbol', source: 'names', maxzoom: 6.5, layout: { 'text-field': ['get', 'name'], 'text-font': ['DIN Offc Pro Bold', 'Arial Unicode MS Bold'], 'text-size': 14 }, paint: { 'text-color': '#fff', 'text-opacity': .85, 'text-halo-color': 'rgba(4,14,30,.75)', 'text-halo-width': 1.4 } },
    { id: 'airports', type: 'circle', source: 'airports', minzoom: 4.2, paint: { 'circle-radius': 4, 'circle-color': '#fff', 'circle-stroke-color': '#07111f', 'circle-stroke-width': 1.6 } },
    { id: 'airport-names', type: 'symbol', source: 'airports', minzoom: 4.8, layout: { 'text-field': ['get', 'iata'], 'text-font': ['DIN Offc Pro Bold', 'Arial Unicode MS Bold'], 'text-size': 12, 'text-anchor': 'top', 'text-offset': [0, .6] }, paint: { 'text-color': '#fff', 'text-halo-color': 'rgba(4,14,30,.85)', 'text-halo-width': 1.4 } },
    { id: 'planes', type: 'symbol', source: 'planes', layout: {
      'icon-image': ['step', ['zoom'], ['get', 'icon'], P.nameZoom, ['concat', ['get', 'icon'], '-near']], 'icon-size': ['interpolate', ['linear'], ['zoom'], ...P.size.flat()], 'icon-rotate': ['get', 'heading'], 'icon-rotation-alignment': 'map', 'icon-allow-overlap': true, 'icon-ignore-placement': true,
      'text-field': ['step', ['zoom'], '', P.nameZoom, ['get', 'name']], 'text-font': ['DIN Offc Pro Bold', 'Arial Unicode MS Bold'], 'text-size': 13, 'text-anchor': 'top', 'text-offset': [0, 1.5], 'text-optional': true,
    }, paint: { 'text-color': '#fff', 'text-halo-color': 'rgba(4,14,30,.9)', 'text-halo-width': 1.6 } },
  ],
}
function openCard(lngLat, title, rows, note) {
  const box = document.createElement('div'), add = (tag, text, to = box) => { const e = document.createElement(tag); e.textContent = text; to.append(e); return e }
  add('strong', title); if (rows.length) { const dl = add('dl', ''); for (const [k, v] of rows) { add('dt', k, dl); add('dd', v, dl) } } if (note) add('p', note)
  card.setLngLat(lngLat).setDOMContent(box).addTo(map)
}
// 손가락으로도 눌리게 둘레 18픽셀 안에서 가장 가까운 것을 고른다
function pick(e, layer) {
  const r = 18, far = f => { const p = map.project(f.geometry.coordinates); return Math.hypot(p.x - e.point.x, p.y - e.point.y) }
  return map.queryRenderedFeatures([[e.point.x - r, e.point.y - r], [e.point.x + r, e.point.y + r]], { layers: [layer] }).sort((a, b) => far(a) - far(b))[0]
}
const goTo = iso => { const c = COUNTRIES.find(c => c.iso === iso); map.fitBounds(c ? boundsOf(c.polys) : P.view, { padding: { top: 130, bottom: 40, left: 24, right: 24 }, maxZoom: 7 }) }

function start() {
  mapboxgl.accessToken = MAPBOX_TOKEN
  const narrow = innerWidth < 720
  map = new mapboxgl.Map({ container: 'map', style, projection: 'mercator', bounds: P.view, fitBoundsOptions: { padding: narrow ? 0 : 40 }, maxBounds: [[home.west, home.south], [home.east, home.north]], maxZoom: 9, dragRotate: false, pitchWithRotate: false, touchPitch: false, attributionControl: false, localIdeographFontFamily: '"Apple SD Gothic Neo","Noto Sans KR",sans-serif' })
  map.touchZoomRotate.disableRotation(); map.addControl(new mapboxgl.AttributionControl({ compact: true }), 'bottom-right'); if (!narrow) map.addControl(new mapboxgl.NavigationControl({ showCompass: false }), 'bottom-right')
  card = new mapboxgl.Popup({ className: 'card', maxWidth: '280px', offset: 16, focusAfterOpen: false })
  map.on('load', () => {
    for (const name of Object.keys(COLORS)) { map.addImage(name, light(name), { pixelRatio: K }); map.addImage(`${name}-near`, name === 'dot' ? light(name) : jet(name), { pixelRatio: K }) }
    map.getSource('planes').setData(toPoints(list)); map.getSource('airports').setData(airportPoints(airports))
    addNight().catch(() => { /* 밤 사진이 없으면 낮 지도로 본다 */ })
    if (me.value) goTo(me.value)
    document.body.dataset.ready = '1'
  })
  map.on('click', e => {
    const f = pick(e, 'planes'); if (f) { const p = list[f.properties.i]; return openCard([p.lon, p.lat], p.callsign, facts(p, lang), received(at, Date.now(), lang)) }
    const a = pick(e, 'airports'); if (a) openCard(a.geometry.coordinates, `${a.properties.name} (${a.properties.iata})`, [], t.open)
  })
  map.on('mousemove', e => { map.getCanvas().style.cursor = pick(e, 'planes') ? 'pointer' : '' })
}

// ─── 나라 고르기. 기본값은 없고, 고른 나라는 이 브라우저에만 남는다 ────────────────────
const me = $('me'); me.setAttribute('aria-label', t.me); me.append(new Option(t.pick, ''))
for (const c of [...COUNTRIES].sort((a, b) => a.name[lang].localeCompare(b.name[lang], lang))) me.append(new Option(c.name[lang], c.iso))
try { me.value = localStorage.mesafeMe || '' } catch { /* 저장을 막은 브라우저 */ } if (me.selectedIndex < 0) me.value = ''
me.onchange = () => { try { localStorage.mesafeMe = me.value } catch { /* 저장을 막은 브라우저 */ } goTo(me.value) }

// ─── 자료. 받은 위치를 그대로 그리고, 계산으로 움직이지 않는다 ───────────────────────
let airports = []
try { start() } catch { $('map').textContent = t.noMap }
const socket = io(BACKEND_URL, { transports: ['polling', 'websocket'], reconnectionDelayMax: 10000 })
socket.on('connect', () => { online = true; show(); socket.emit('data:init') }); socket.on('disconnect', () => { online = false; show() })
socket.on('aircraft:update', (data, when) => { list = data; at = data.length ? when : 0; map?.getSource('planes')?.setData(toPoints(list)); show() })
socket.on('airports:update', data => { airports = data || []; map?.getSource('airports')?.setData(airportPoints(airports)) })
