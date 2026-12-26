// 나라 모양(Natural Earth 50m)을 server/data/countries.json 으로 뽑는다. 이름·주소는 아래 표에서 고친다.
import fs from 'node:fs'
import { createRequire } from 'node:module'
import * as topojson from 'topojson-client'
const topo = createRequire(import.meta.url)('world-atlas/countries-50m.json')
const TABLE = [
  ['682', 'SA', 'saudi-arabia', 'Saudi Arabia', '사우디아라비아'], ['784', 'AE', 'united-arab-emirates', 'United Arab Emirates', '아랍에미리트'],
  ['634', 'QA', 'qatar', 'Qatar', '카타르'], ['414', 'KW', 'kuwait', 'Kuwait', '쿠웨이트'], ['048', 'BH', 'bahrain', 'Bahrain', '바레인'],
  ['512', 'OM', 'oman', 'Oman', '오만'], ['368', 'IQ', 'iraq', 'Iraq', '이라크'], ['364', 'IR', 'iran', 'Iran', '이란'],
  ['400', 'JO', 'jordan', 'Jordan', '요르단'], ['422', 'LB', 'lebanon', 'Lebanon', '레바논'], ['376', 'IL', 'israel', 'Israel', '이스라엘'],
  ['760', 'SY', 'syria', 'Syria', '시리아'], ['887', 'YE', 'yemen', 'Yemen', '예멘'], ['792', 'TR', 'turkey', 'Turkey', '튀르키예'],
]
const all = topojson.feature(topo, topo.objects.countries).features
const out = TABLE.map(([id, iso, slug, en, ko]) => {
  const g = all.find(f => f.id === id).geometry
  const polys = (g.type === 'Polygon' ? [g.coordinates] : g.coordinates).map(p => p.map(r => r.map(([x, y]) => [+x.toFixed(3), +y.toFixed(3)])))
  return { iso, slug, name: { en, ko }, polys }
})
fs.writeFileSync(new URL('../server/data/countries.json', import.meta.url), JSON.stringify(out))
