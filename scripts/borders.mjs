// 국경 검문소 자료를 만든다: node scripts/borders.mjs → server/data/borders.json
// 위치는 OpenStreetMap(ODbL), 나라 모양은 Natural Earth(누구나 자유롭게). 어느 두 나라 사이인지는 거리로 정한다.
import fs from 'node:fs'
import { createRequire } from 'node:module'
const require = createRequire(import.meta.url)
const { make: C } = require('../server/data/border-rules.json'), COUNTRIES = require('../server/data/countries.json'), { ISOS } = require('../server/lib/places.js'), { km } = require('../server/lib/legs.js')

const REGION = new Set(COUNTRIES.map(c => c.iso)), points = COUNTRIES.flatMap(c => c.polys.flat(Infinity)), lons = points.filter((_, i) => i % 2 === 0), lats = points.filter((_, i) => i % 2)
const min = l => l.reduce((a, b) => Math.min(a, b)), max = l => l.reduce((a, b) => Math.max(a, b)), box = [min(lats) - C.marginDeg, min(lons) - C.marginDeg, max(lats) + C.marginDeg, max(lons) + C.marginDeg]
const ask = async (url, body) => { const r = await fetch(url, { method: body ? 'POST' : 'GET', body, headers: { 'User-Agent': 'mesafe-dashboard' } }); if (!r.ok) throw new Error(`${r.status} ${url}`); return r.json() }
const query = `[out:json][timeout:90];(nwr["barrier"="border_control"](${box});nwr["amenity"="border_control"](${box}););out center tags;`
const [osm, shapes] = await Promise.all([ask(C.overpass, new URLSearchParams({ data: query })), ask(C.shapes)])

const near = ([x, y]) => x > box[1] - 5 && x < box[3] + 5 && y > box[0] - 5 && y < box[2] + 5
const lands = shapes.features.map(f => ({ iso: f.properties.ISO_A2_EH, rings: (f.geometry.type === 'MultiPolygon' ? f.geometry.coordinates : [f.geometry.coordinates]).map(p => p[0]).filter(r => r.some(near)) })).filter(l => l.rings.length)
const inside = ([x, y], ring) => ring.reduce((on, [ax, ay], i) => { const [bx, by] = ring[(i || ring.length) - 1]; return (ay > y) !== (by > y) && x < (bx - ax) * (y - ay) / (by - ay) + ax ? !on : on }, false)
const away = ([x, y], ring) => {
  const k = Math.cos(y * Math.PI / 180); let best = Infinity
  for (let i = 1; i < ring.length; i++) {
    const ax = (ring[i - 1][0] - x) * k, ay = ring[i - 1][1] - y, dx = (ring[i][0] - x) * k - ax, dy = ring[i][1] - y - ay, t = Math.max(0, Math.min(1, -(ax * dx + ay * dy) / (dx * dx + dy * dy || 1)))
    best = Math.min(best, Math.hypot(ax + t * dx, ay + t * dy))
  }
  return best * 111.2
}
const drop = new RegExp(C.notCrossing, 'i'), generic = new RegExp(C.generic, 'giu'), latin = s => /^[\p{Script=Latin}\p{N}\p{P}\p{Zs}]+$/u.test(s)
const tidy = s => String(s || '').replace(/\([^)]*\)|[„“"/].*$/gu, ' ').replace(generic, ' ').replace(/^[^\p{L}]+|[^\p{L}\p{N}]+$/gu, '').replace(/\s+/g, ' ').trim()

const posts = osm.elements.flatMap(e => {
  const c = e.center || e, t = e.tags || {}, at = [c.lon, c.lat], raw = [t.name, t['name:en'], t.int_name].filter(Boolean).join(' ')
  if (!Number.isFinite(c.lon) || C.closedAccess.includes(t.access) || drop.test(raw)) return []
  const [a, b] = lands.map(l => ({ iso: l.iso, d: l.rings.some(r => inside(at, r)) ? 0 : Math.min(...l.rings.map(r => away(at, r))) })).sort((p, q) => p.d - q.d)
  if (b.d > (a.d === 0 ? C.landKm : C.seaKm) || !(REGION.has(a.iso) || REGION.has(b.iso)) || !ISOS.includes(a.iso) || !ISOS.includes(b.iso)) return []
  return [{ pair: [a.iso, b.iso].sort().join(), at, ko: tidy(t['name:ko']), en: tidy([t['name:en'], t.int_name, t.name].find(n => n && latin(n.replace(/^[^\p{L}]+/u, '')) && tidy(n))), own: tidy(t.name) }]
})
const top = list => [...list.filter(Boolean).reduce((m, n) => m.set(n, (m.get(n) || 0) + 1), new Map())].sort((a, b) => b[1] - a[1]).map(([n]) => n)
const pairs = Object.entries(Object.groupBy(posts, p => p.pair)).sort(([a], [b]) => (a < b ? -1 : 1)).map(([pair, list]) => {
  const groups = []
  for (const p of list) { const hit = groups.filter(g => g.some(q => km(p.at, q.at) <= C.clusterKm)); groups.splice(0, groups.length, ...groups.filter(g => !hit.includes(g)), [p, ...hit.flat()]) }
  const all = groups.sort((a, b) => b.length - a.length).map(g => { const en = top(g.map(p => p.en)), own = top(g.map(p => p.own)), ko = top(g.map(p => p.ko)), at = [0, 1].map(i => +(g.reduce((s, p) => s + p.at[i], 0) / g.length).toFixed(4)); return { ...(ko.length && { ko: ko[0] }), ...((en.length || own.length) && { en: (en.length ? en : own).slice(0, 2).join(' / ') }), at } })
  const named = all.filter(p => p.en), [a, b] = pair.split(','); return { a, b, posts: (named.length ? named : all).slice(0, C.maxPosts) }
})
fs.writeFileSync(new URL('../server/data/borders.json', import.meta.url), `{\n"made": "${new Date().toISOString().slice(0, 10)}",\n"credit": "OpenStreetMap contributors (ODbL), Natural Earth",\n"pairs": [\n${pairs.map(p => JSON.stringify(p)).join(',\n')}\n]\n}\n`)
console.log(`${pairs.length} pairs, ${posts.length} posts of ${osm.elements.length}`)
