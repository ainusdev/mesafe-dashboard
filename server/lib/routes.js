// 갈 수 있는 길 — 실제로 뜬 것이 확인된 편만으로 직항, 한 번 갈아타는 길, 이웃 나라로 나가는 길을 찾는다.
// 판정과 그리기는 순수 함수, 받기와 저장은 createRoutes 만 한다. 값은 data/routes.json.
const fs = require('fs')
const path = require('path')
const axios = require('axios')
const CONFIG = require('../data/routes.json')
const { layout, esc } = require('./pages')
const { WAYS, WORLD } = require('./map')
const { A, land, nation, country, resolve, suggest } = require('./places')
const { REGION, HOUR, fresh, hongKongLegs, seenLegs, addLegs, findWays } = require('./legs')
const { RULES: BORDER, byLand, waysOut } = require('./borders')
const { airlines } = CONFIG, RAD = Math.PI / 180

// ─── 화면 ────────────────────────────────────────────────────────────────────
const T = {
  ko: {
    title: '갈 수 있는 길 찾기', desc: '지금 있는 나라에서 한국이나 다른 나라로 가는 직항과 갈아타는 길, 이웃 나라로 나가는 길을 찾아 줍니다. 실제로 뜬 것이 확인된 비행기만 보여 줍니다.',
    lead: h => `최근 ${h}시간 동안 실제로 뜬 비행기만 보여 드립니다.`, from: '지금 있는 나라', fromPick: '나라 고르기', to: '가려는 곳', toPick: '목적지 고르기', noPlace: s => `'${s}'을(를) 찾지 못했습니다. 공항 코드(ICN), 도시(방콕), 나라(일본)로 적어 주세요.`, near: '가까운 나라로 먼저', nearSub: '지금 나라보다 위험 단계가 높지 않은 곳', find: '공항 코드, 도시, 나라로 찾기', noFound: '찾지 못했습니다. 공항 코드(ICN), 도시(방콕), 나라(일본)로 적어 주세요.', hasDirect: '직항 확인', hasStop: '갈아타는 길 확인', fromHere: c => `${c}에서 길이 확인된 곳`,
    direct: '직항', directNone: '직항은 확인되지 않았습니다.', stops: '한 번 갈아타는 길', nearH: '가까운 나라로 먼저 나가는 길', cancelled: '결항',
    none: '지금 확인된 길이 없습니다. 비행기가 없다는 뜻은 아닙니다. 항공사나 영사안전콜센터에 물어보세요.', nearNone: '지금 확인된 편이 없습니다. 비행기가 없다는 뜻은 아닙니다.',
    stale: '확인 안 됨. 항공 자료를 최근에 받지 못했습니다. 잠시 뒤에 다시 열어 보세요.', thin: '이 나라는 수신기가 적어, 떠난 비행기가 자료에 안 잡힐 때가 많습니다.',
    open: '지금 한국까지 길이 확인된 나라', before: '예약하기 전에', checks: ['좌석과 요금은 알 수 없습니다. 항공사에 확인하세요.', '갈아탈 시간이 되는지, 거치는 나라에 비자가 필요한지도 확인하세요. 저희는 확인하지 않았습니다.'],
    ago: m => (m < 60 ? `${Math.max(1, m)}분 전` : `${Math.round(m / 60)}시간 전`), arrive: '홍콩공항 도착', depart: '홍콩공항 출발', via: '홍콩공항 자료로 확인', seen: '비행 중 확인', late: m => `${m >= 60 ? `${Math.floor(m / 60)}시간 ${m % 60 ? `${m % 60}분 ` : ''}` : `${m}분 `}늦음`, level: n => `미국 정부 안내 ${n}단계`,
    source: (hk, sd) => `자료: <a href="${hk}" rel="noopener">홍콩공항</a>, 비행기 위치 <a href="https://adsb.lol" rel="noopener">adsb.lol</a>(<a href="https://opendatacommons.org/licenses/odbl/1-0/" rel="noopener">ODbL</a>), 노선표 <a href="${sd}" rel="noopener">standing-data</a>. '비행 중 확인'은 비행기 위치와 공개 노선표를 맞춰 본 것이라 틀릴 수 있습니다. 화물기는 뺐습니다.`,
    outH: '이웃 나라로 나가서 가는 길', outLead: g => `${g}까지 바로 이어지는 길은 지금 확인되지 않았습니다. 이웃 나라를 거치는 길은 있습니다.`, outTo: c => `${c}${ro(c)} 나가기`, hasOut: '이웃 나라를 거치는 길 확인', plane: '비행기', road: '육로', post: '이름 모르는 검문소', go: '검문소 지도',
    landH: '육로로 넘어가는 국경', landCheck: '국경을 넘기 전에 열렸는지, 비자가 필요한지, 차를 가지고 나갈 수 있는지 확인하세요. 저희는 확인하지 않았습니다.', state: { open: '열려 있다고 안내됨', old: '몇 달 전 안내로는 열려 있음', closed: '닫혔다고 안내됨', mixed: '안내가 엇갈림', unknown: '열렸는지 확인 안 됨' }, day: d => `${d.getUTCMonth() + 1}월 ${d.getUTCDate()}일`,
    landSource: '국경 위치는 <a href="https://www.openstreetmap.org/copyright" rel="noopener">OpenStreetMap</a>, 국경 안내는 <a href="https://www.gov.uk/foreign-travel-advice" rel="noopener">영국 외교부</a>에서 가져옵니다.',
    all: '하늘에 뜬 비행기 모두 보기', help: '<a class="call" href="tel:+82-2-3210-0404">영사안전콜센터(24시간) +82-2-3210-0404</a>', map: names => `${names} 길을 그린 지도`, photo: '사진 NASA',
  },
  en: {
    title: 'Find a way out', desc: 'Direct flights, one-stop routes and flights to neighbouring countries from where you are. Only flights confirmed to have flown.',
    lead: h => `Only flights that actually flew in the last ${h} hours.`, from: 'Where you are', fromPick: 'Choose a country', to: 'Where you want to go', toPick: 'Choose a destination', noPlace: s => `We could not find "${s}". Try an airport code (ICN), a city (Bangkok) or a country (Japan).`, near: 'A nearby country first', nearSub: 'With an advice level no higher than where you are', find: 'Search by airport code, city or country', noFound: 'Nothing found. Try an airport code (ICN), a city (Bangkok) or a country (Japan).', hasDirect: 'Direct confirmed', hasStop: 'One stop confirmed', fromHere: c => `Confirmed routes from ${c}`,
    direct: 'Direct', directNone: 'No direct flight is confirmed.', stops: 'With one stop', nearH: 'To a nearby country first', cancelled: 'Cancelled',
    none: 'No route is confirmed right now. That does not mean there are no flights. Ask an airline or your embassy.', nearNone: 'No flight is confirmed right now. That does not mean there are none.',
    stale: 'Not confirmed. We have not received flight data recently. Please try again shortly.', thin: 'Few receivers cover this country, so departing flights are often missing from our data.',
    open: 'Countries with a confirmed way to South Korea', before: 'Before you book', checks: ['We do not know seats or fares. Check with the airline.', 'Check that you have time to change planes and whether you need a transit visa. We have not checked these.'],
    ago: m => (m < 60 ? `${Math.max(1, m)} min ago` : `${Math.round(m / 60)} h ago`), arrive: 'arrived at Hong Kong', depart: 'left Hong Kong', via: 'confirmed by Hong Kong airport data', seen: 'seen in flight', late: m => `${m} min late`, level: n => `US advice level ${n}`,
    source: (hk, sd) => `Data: <a href="${hk}" rel="noopener">Hong Kong airport</a>, aircraft positions <a href="https://adsb.lol" rel="noopener">adsb.lol</a> (<a href="https://opendatacommons.org/licenses/odbl/1-0/" rel="noopener">ODbL</a>), routes <a href="${sd}" rel="noopener">standing-data</a>. "Seen in flight" matches a position with a public route table and can be wrong. Cargo flights are left out.`,
    outH: 'Through a neighbouring country', outLead: g => `No direct or one-stop route to ${g} is confirmed right now. There are routes through a neighbouring country.`, outTo: c => `Leave through ${c}`, hasOut: 'Confirmed through a neighbour', plane: 'By air', road: 'By land', post: 'Unnamed crossing', go: 'Map of the crossing',
    landH: 'Land borders you could cross', landCheck: 'Before you go, check that the border is open, whether you need a visa and whether you can take your car. We have not checked these.', state: { open: 'Reported open', old: 'Open when last reported, months ago', closed: 'Reported closed', mixed: 'Reports disagree', unknown: 'Not confirmed open' }, day: d => d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' }),
    landSource: 'Crossings from <a href="https://www.openstreetmap.org/copyright" rel="noopener">OpenStreetMap</a>, border advice from <a href="https://www.gov.uk/foreign-travel-advice" rel="noopener">UK FCDO</a>.',
    all: 'See all aircraft', help: '<a href="https://travel.state.gov/" rel="noopener">US Department of State</a><a href="https://www.gov.uk/foreign-travel-advice" rel="noopener">UK foreign travel advice</a>', map: names => `Map of the route ${names}`, photo: 'Photo: NASA',
  },
}
// '오만으로', '카타르로'처럼 받침에 맞춘다
const ro = w => { const f = (w.charCodeAt(w.length - 1) - 0xac00) % 28; return f > 0 && f !== 8 ? '으로' : '로' }
const TABLE_PAGE = 'https://github.com/vradarserver/standing-data'
const cities = way => [way[0].from, ...way.map(l => l.to)]
const title = (way, lang) => cities(way).map(c => A[c][lang]).join(' → ')
const titleHtml = (way, lang) => cities(way).map(c => `${esc(A[c][lang])} <small>${c}</small>`).join(' → ')

function proof(l, lang, now) {
  const t = T[lang], who = airlines[l.airline]?.[lang] || l.airline, ago = t.ago(Math.round((now - l.at) / 60000))
  const what = l.proof === 'seen' ? t.seen : l.to === 'HKG' ? t.arrive : l.from === 'HKG' ? t.depart : t.via
  return `<span>${esc(who)}${l.proof === 'seen' ? '' : ` ${esc(l.flight)}`}, ${ago} ${what}${l.late >= CONFIG.lateMinutes ? `. <b>${t.late(l.late)}</b>` : ''}</span>`
}
const item = (way, lang, now, extra = '') => `<li><strong>${titleHtml(way, lang)}</strong>${way.map(l => proof(l, lang, now)).join('')}${extra}</li>`

// 국경 하나: 검문소 이름과 지도, 열렸는지, 정부 글 원문
function roadHtml(n, lang) {
  const t = T[lang], posts = n.posts.slice(0, BORDER.maxShown).map(p => `<span>${esc(p[lang] || p.en || t.post)} <a href="${esc(BORDER.map + [...p.at].reverse().join(','))}" rel="noopener">${t.go}</a></span>`).join('')
  return `${posts}<span class="st ${n.state}">${t.state[n.state]}</span>${n.quotes.map(q => `<span class="quote"><q lang="en">${esc(q.text)}</q> <a href="${esc(q.url)}" rel="noopener">${BORDER.uk.source[lang]}, ${`${new Date(q.at).getUTCFullYear() === new Date().getUTCFullYear() ? '' : `${new Date(q.at).getUTCFullYear()}${lang === 'ko' ? '년' : ''} `}${t.day(new Date(q.at))}`}</a></span>`).join('')}`
}
// 길 하나만 그린다. 비행기는 그 길에 있는 것만 나온다.
function wayMap(way, lang) {
  const V = [WAYS, WORLD].find(v => cities(way).every(c => { const [x, y] = v.at(A[c].at); return x > 0 && x < v.w && y > 0 && y < v.h })); if (!V) return ''
  const t = T[lang], pts = cities(way).map(c => ({ name: A[c][lang], p: V.at(A[c].at) })), xs = pts.map(q => q.p[0]), ys = pts.map(q => q.p[1])
  const w = Math.min(V.w, Math.max(V.w * .117, (Math.max(...xs) - Math.min(...xs)) * 1.5, (Math.max(...ys) - Math.min(...ys)) * 2.6)), h = w * .56, clamp = (v, max) => Math.max(0, Math.min(max, v))
  const x = clamp((Math.min(...xs) + Math.max(...xs) - w) / 2, V.w - w), y = clamp((Math.min(...ys) + Math.max(...ys)) / 2 - h * .56, V.h - h), u = w / 350, n = v => +v.toFixed(1), half = s => 6 + [...s].reduce((sum, ch) => sum + (/[\u3000-\uffff]/.test(ch) ? 7 : 4.2), 0)
  const arcs = way.map((_, i) => { const [a, b] = [pts[i].p, pts[i + 1].p], d = Math.hypot(b[0] - a[0], b[1] - a[1]), c = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2 - d * .22]; return { d: `M${a.map(n).join(' ')}Q${c.map(n).join(' ')} ${b.map(n).join(' ')}`, m: [(a[0] + 2 * c[0] + b[0]) / 4, (a[1] + 2 * c[1] + b[1]) / 4], turn: Math.atan2(b[1] - a[1], b[0] - a[0]) / RAD + 45, long: d > 60 * u } })
  return `<figure class="way"><svg viewBox="${[x, y, w, h].map(n).join(' ')}" role="img" aria-label="${esc(t.map(title(way, lang)))}"><image href="/photo/${V.key}-day.jpg" width="${V.w}" height="${V.h}" preserveAspectRatio="none"/>${arcs.map(a => `<path d="${a.d}" stroke-width="${n(2.4 * u)}"/>`).join('')}${arcs.filter(a => a.long).map(a => `<text class="jet" transform="translate(${a.m.map(n).join(' ')}) rotate(${Math.round(a.turn)})" font-size="${n(20 * u)}" dy=".36em">✈️</text>`).join('')}${pts.map(q => `<circle cx="${n(q.p[0])}" cy="${n(q.p[1])}" r="${n(4 * u)}" stroke-width="${n(1.6 * u)}"/><text x="${n(Math.max(x + half(q.name) * u, Math.min(x + w - half(q.name) * u, q.p[0])))}" y="${n(q.p[1] + 19 * u)}" font-size="${n(14 * u)}" stroke-width="${n(3 * u)}">${esc(q.name)}</text>`).join('')}</svg><figcaption>${t.photo}</figcaption></figure>`
}

// ─── 고르는 메뉴 ─────────────────────────────────────────────────────────────
const rows = (items, name) => items.map(i => `<li><button name="${name}" value="${esc(i.value)}" data-n="${esc(i.label)}"${i.on ? ' aria-current="true"' : ''}><b>${esc(i.label)}</b>${i.mark ? `<em>${esc(i.mark)}</em>` : ''}${i.sub ? `<small>${esc(i.sub)}</small>` : ''}</button></li>`).join('')
function picker({ name, label, ask, value, shown, groups, find }) {
  const menu = groups.map(g => `${g.title ? `<li class="head">${esc(g.title)}</li>` : ''}${rows(g.items.map(i => ({ ...i, on: i.value === value })), name)}`).join('')
  return `<div class="field"><span id="${name}-label">${label}</span><input type="hidden" id="${name}" name="${name}" value="${esc(value)}"><details class="pick" id="pick-${name}" name="pick"><summary aria-labelledby="${name}-label ${name}-shown"><span id="${name}-shown"${shown ? '' : ' class="ask"'}>${esc(shown || ask)}</span></summary><div class="menu">${find ? `<input type="search" id="q" name="q" maxlength="60" autocomplete="off" autocorrect="off" spellcheck="false" enterkeyhint="search" placeholder="${find}" aria-label="${find}">` : ''}<ul>${menu}</ul></div></details></div>`
}
// 고르면 바로 결과로 간다. 있는 나라는 이 기기에만 적어 둔다. 자바스크립트가 꺼져 있으면 목록의 단추가 그대로 양식을 보낸다.
const PICK_JS = lang => `{const $=i=>document.getElementById(i),f=document.querySelector('.find'),a=$('from'),b=$('to'),q=$('q'),L=q.nextElementSibling,all=L.innerHTML;let k=0;q.removeAttribute('name');
const show=(n,v,t)=>{$(n).value=v;const s=$(n+'-shown');s.textContent=t;s.className='';$('pick-'+n).open=false},go=()=>{if(b.value&&!a.value){$('pick-from').open=true;$('pick-from').scrollIntoView({block:'center'});return}location.href='/${lang}/ways?'+new URLSearchParams([['from',a.value],['to',b.value]].filter(x=>x[1]))};
try{const s=!a.value&&localStorage.mesafeMe,o=s&&[...f.querySelectorAll('button[name=from]')].find(o=>o.value===s);if(o)show('from',s,o.dataset.n)}catch{}
f.addEventListener('click',e=>{const o=e.target.closest('button[name]');if(!o)return;e.preventDefault();show(o.name,o.value,o.dataset.n);if(o.name==='from')try{localStorage.mesafeMe=o.value}catch{}go()});
f.addEventListener('submit',e=>{e.preventDefault();const v=q.value.trim();if(v){show('to',v,v);go()}});
q.addEventListener('input',()=>{const n=++k,v=q.value.trim();if(!v){L.innerHTML=all;return}fetch('/${lang}/places?q='+encodeURIComponent(v)).then(r=>r.ok?r.text():Promise.reject()).then(h=>{if(n===k)L.innerHTML=h}).catch(()=>{})});
document.addEventListener('click',e=>{if(!e.target.closest('.pick'))document.querySelectorAll('.pick[open]').forEach(d=>{d.open=false})})}`

function renderWays({ lang, siteUrl, legs, checkedAt, now, levels = {}, notices = [], from, to }) {
  const t = T[lang], me = REGION.includes(from) ? from : '', goal = resolve(to, lang), known = fresh(checkedAt, now), raw = String(to || '').trim().slice(0, 60), typed = { near: t.near, country: goal.label, airport: `${goal.label} ${goal.airports?.[0]}` }[goal.kind] || raw
  const sorted = [...REGION].sort((a, b) => nation(a, lang).localeCompare(nation(b, lang), lang))
  // 길이 확인된 곳은 표시만 한다. 위로 올리면 나머지는 못 간다는 뜻으로 읽힌다.
  const mark = c => { if (!me || !known || c === me) return ''; const w = findWays({ from: me, to: c, legs, now, levels }); return c === 'near' ? '' : w.direct.length ? t.hasDirect : w.stops.length ? t.hasStop : waysOut({ from: me, to: c, legs, now, levels, notices }).length ? t.hasOut : '' }
  const wanted = CONFIG.suggest.map(g => ({ title: g.title[lang], items: g.to.map(c => (c === 'near' ? { value: c, label: t.near, sub: t.nearSub } : { ...country(c, lang), mark: mark(c) })) }))
  const form = `<form class="find" action="/${lang}/ways"><button class="trap" tabindex="-1" aria-hidden="true"></button>
${picker({ name: 'from', label: t.from, ask: t.fromPick, value: me, shown: me && nation(me, lang), groups: [{ items: sorted.map(c => country(c, lang)) }] })}
${picker({ name: 'to', label: t.to, ask: t.toPick, value: goal.kind === 'none' ? '' : raw, shown: typed, groups: wanted, find: t.find })}</form>
<script>${PICK_JS(lang)}</script>`
  const list = (ways, extra = () => '') => `<ul class="ways">${ways.map(w => item(w, lang, now, extra(w))).join('')}</ul>`
  const level = ([l]) => (levels[land(l.to)] ? `<span>${esc(nation(land(l.to), lang))}, ${t.level(levels[land(l.to)])}</span>` : '')
  const step = (head, html) => `<li><b>${head}</b>${html}</li>`
  const chain = outs => outs.map(o => `<li class="out"><h3>${esc(t.outTo(nation(o.to, lang)))}</h3><span>${t.level(levels[o.to])}</span><ol>${step(`${esc(nation(me, lang))} → ${esc(nation(o.to, lang))}`, `${o.air.map(l => `<div><em>${t.plane}</em><strong>${titleHtml([l], lang)}</strong>${proof(l, lang, now)}</div>`).join('')}${o.land ? `<div><em>${t.road}</em>${roadHtml(o.land, lang)}</div>` : ''}`)}${step(titleHtml(o.onward, lang), o.onward.map(l => proof(l, lang, now)).join(''))}</ol></li>`).join('')
  const borders = done => { const list = byLand({ from: me, levels, notices, now }).filter(n => !done.some(o => o.land?.to === n.to)), any = list.length || done.some(o => o.land); return `${list.length ? `<h2>${t.landH}</h2><ul class="ways">${list.map(n => `<li><strong>${esc(nation(n.to, lang))}</strong><span>${t.level(levels[n.to])}</span>${roadHtml(n, lang)}</li>`).join('')}</ul>` : ''}${any ? `<p>${t.landCheck}</p><p class="note">${t.landSource}</p>` : ''}` }
  const nearby = (w, always) => (w.near.length || always ? `<h2>${t.nearH}</h2>${w.near.length ? list(w.near.map(l => [l]), level) : `<p>${t.nearNone}</p>`}` : '')
  const answer = () => {
    if (goal.kind === 'unknown') return `<p class="big">${t.noPlace(esc(typed))}</p>${goal.hints.length ? `<p class="go">${goal.hints.map(h => `<a href="/${lang}/ways?from=${me}&amp;to=${encodeURIComponent(h)}">${esc(h)}</a>`).join('')}</p>` : ''}`
    if (!known) return `<p class="big">${t.stale}</p>`
    const near = goal.kind === 'near', w = findWays({ from: me, to: near ? 'near' : goal.airports, legs, now, levels }), outs = near || w.direct.length || w.stops.length ? [] : waysOut({ from: me, to: goal.kind === 'country' ? land(goal.airports[0]) : goal.airports, legs, now, levels, notices }), first = outs[0]?.air.find(l => l.to === outs[0].onward[0].from), used = new Set(outs.flatMap(o => o.air)), best = near ? w.near.map(l => [l])[0] : w.direct[0] || w.stops[0] || (outs[0] && [...(first ? [first] : []), ...outs[0].onward])
    const main = near ? '' : outs.length ? `<p class="big">${t.outLead(esc(goal.label))}</p><h2>${t.outH}</h2><ul class="ways">${chain(outs)}</ul>` : !best ? `<p class="big">${t.none}</p>` : `<h2>${t.direct}</h2>${w.direct.length ? list(w.direct) : `<p>${t.directNone}</p>`}${w.stops.length ? `<h2>${t.stops}</h2>${list(w.stops)}` : ''}`
    const gone = w.cancelled.length ? `<h2>${t.cancelled}</h2><ul class="ways">${w.cancelled.map(l => `<li><strong>${titleHtml([l], lang)}</strong><span>${esc(airlines[l.airline]?.[lang] || l.airline)} ${esc(l.flight)}</span></li>`).join('')}</ul>` : ''
    return `${CONFIG.thin.includes(me) ? `<p class="note">${t.thin}</p>` : ''}${best ? wayMap(best, lang) : ''}${main}${nearby({ near: w.near.filter(l => !used.has(l)) }, near)}${near || !(w.direct.length || w.stops.length) ? borders(outs) : ''}${gone}`
  }
  const links = (head, items) => (items.length ? `<h2>${esc(head)}</h2><p class="go">${items.map(([f, c, name]) => `<a href="/${lang}/ways?from=${f}&amp;to=${c}">${esc(name)}</a>`).join('')}</p>` : '')
  // 어디로 갈지 모르면 지금 있는 나라만 골라도 갈 수 있는 곳이 나온다
  const fromHere = () => { const ok = wanted.flatMap(g => g.items).filter(i => i.mark); return !known ? `<p class="big">${t.stale}</p>` : `${ok.length ? `<h2>${esc(t.fromHere(nation(me, lang)))}</h2>${[t.hasDirect, t.hasStop, t.hasOut].map(k => [k, ok.filter(i => i.mark === k)]).filter(([, l]) => l.length).map(([k, l]) => `<h3>${k}</h3><p class="go">${l.map(i => `<a href="/${lang}/ways?from=${me}&amp;to=${i.value}">${esc(i.label)}</a>`).join('')}</p>`).join('')}` : ''}${nearby(findWays({ from: me, to: 'near', legs, now, levels }), true)}${borders([])}` }
  const start = () => links(t.open, known ? sorted.filter(c => { const w = findWays({ from: c, to: 'KR', legs, now, levels }); return w.direct.length || w.stops.length }).map(c => [c, 'KR', nation(c, lang)]) : [])
  const body = `<h1>${t.title}</h1><p class="lead">${t.lead(CONFIG.windowHours)}</p>${form}${!me ? start() : goal.kind === 'none' ? fromHere() : answer()}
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

const last = v => [].concat(v || '').filter(s => typeof s === 'string' && s.trim()).pop() || ''
function mountWays(app, getState, { siteUrl }) {
  for (const lang of Object.keys(T)) {
    app.get(`/${lang}/ways`, (req, res) => res.set('Cache-Control', 'public, max-age=120').type('html').send(renderWays({ lang, siteUrl, now: Date.now(), from: last(req.query.from), to: last(req.query.q) || last(req.query.to), ...getState() })))
    // 적는 동안 찾기. 적은 말은 저장하지 않는다.
    app.get(`/${lang}/places`, (req, res) => res.set({ 'Cache-Control': 'public, max-age=86400', 'X-Robots-Tag': 'noindex' }).type('html').send(rows(suggest(last(req.query.q), lang), 'to') || `<li class="none">${T[lang].noFound}</li>`))
  }
}
module.exports = { renderWays, createRoutes, mountWays }
