// 현황판: 사무실 큰 화면에 띄워 두는 한 장. 글자와 칸은 모두 --u(화면 크기의 1%)로 정해서 노트북부터 300인치까지 같은 모양이다.
const crypto = require('crypto')
const CONFIG = require('../data/board.json')
const { esc, COUNTRIES, LANGS, levelOf, T: PAGE, stepText, ANALYTICS, snapshot } = require('./pages')
const { BOARD, renderMap } = require('./map')
const { strikeName, ago, LABELS } = require('./osint')
const { getKo } = require('./translate')
const { reach } = require('./routes')
const { tip } = require('./ads')
const { fresh } = require('./legs')
const ROUTES = require('../data/routes.json')

const T = {
  ko: { title: '중동 현황판', desc: '중동 14개 나라의 공격 보도, 여행 단계, 한국까지 가는 길을 한 화면에 띄워 두는 현황판입니다. 스스로 새로 고칩니다.', heads: ['나라', '미국 정부 안내', '24시간 보도', '한국까지'], none: '찾지 못함', unknown: '확인 안 됨', full: '전체 화면으로', got: '자료', old: n => `${n}분 전 자료입니다. 인터넷 연결을 확인하세요.`,
    phone: '영사안전콜센터(24시간)', note: `한국까지: 최근 ${ROUTES.defaultDays}일 동안 뜬 비행기와 국경 자료 기준. 찾지 못했다고 길이 없는 것은 아닙니다.`, count: n => `${n}건` },
  en: { title: 'Middle East status board', desc: 'Attack reports and travel advice levels for 14 Middle East countries on one screen that refreshes itself.', heads: ['Country', 'US government advice', 'Reports, 24 h'], none: 'None found', unknown: 'Not confirmed', full: 'Full screen', got: 'Data', old: n => `This data is ${n} minutes old. Check the internet connection.`,
    phone: 'Korean consular call centre (24 h)', note: 'Levels are set by the US Department of State.', count: n => String(n) },
}
const CSS = `:root{--u:min(1vw,1.78vh);--t4:#ff8b7a;--t3:#ffbe66;--t2:#ffe28a;--t1:#93e0a8}*{box-sizing:border-box;margin:0;padding:0}
html,body{height:100%;overflow:hidden;background:#0d1626;color:#f2f5f9}body{font:600 calc(var(--u)*1.6)/1.3 "Apple SD Gothic Neo","Noto Sans KR","Malgun Gothic",system-ui,sans-serif;word-break:keep-all;-webkit-font-smoothing:antialiased}body.idle{cursor:none}
main{height:100%;display:grid;grid-template:auto minmax(0,1fr) auto/minmax(0,1fr) calc(var(--u)*48.4)}a{color:inherit;text-decoration:none}
.bar{grid-column:1/-1;display:flex;align-items:center;height:calc(var(--u)*4.4);overflow:hidden;white-space:nowrap;background:#c8140a;font-size:calc(var(--u)*2)}.bar strong{flex:none;align-self:stretch;display:flex;align-items:center;padding:0 calc(var(--u)*1.6);background:#8f0b04;font-weight:800;z-index:1}.bar b{font-weight:800;font-size:1.15em}.bar q{quotes:none}.bar.calm{background:#1b2b47;padding:0 calc(var(--u)*1.6);font-size:calc(var(--u)*1.7)}
.run{display:flex;width:max-content;animation:run var(--t) linear infinite;will-change:transform}.lane{display:flex;flex:none;min-width:100vw}.lane span{padding-left:calc(var(--u)*3)}@keyframes run{to{transform:translateX(-50%)}}@media(prefers-reduced-motion:reduce){.run{animation:none}}
.map{position:relative;overflow:hidden;background:#12305a}.map svg{position:absolute;inset:0;width:100%;height:100%;overflow:visible}.edge{fill:transparent;stroke:#fff;stroke-opacity:.5;stroke-width:1.2}.map text{font-weight:700;font-size:22px;fill:#fff;paint-order:stroke;stroke:rgba(4,14,30,.75);stroke-width:4px;stroke-linejoin:round;letter-spacing:-.02em}.land rect{fill:transparent}.hit{--c:#ff2a17}.hit.intercepted{--c:#22c55e}.hit.alert{--c:#ffd23f}.hit.intercepted_damage{--c:#ff8a1f}.hit circle{fill:var(--c);stroke:#fff;stroke-width:2}.hit.alert circle:not(.glow){stroke:#101d2b}.hit .glow{fill:var(--c);fill-opacity:.5;stroke:none}.hit text{font-weight:800;font-size:25px}
.head{position:absolute;left:calc(var(--u)*1.6);bottom:calc(var(--u)*5.6);z-index:2;text-shadow:0 0 calc(var(--u)*.8) rgba(4,14,30,.95),0 0 calc(var(--u)*.3) rgba(4,14,30,.9)}h1{font-size:calc(var(--u)*2.6);font-weight:800;letter-spacing:-.04em;line-height:1.1}#clock{display:block;font-size:calc(var(--u)*5.6);font-weight:800;letter-spacing:-.04em;line-height:1.1;font-variant-numeric:tabular-nums}#day,#age{display:block}#age.late{color:#101d2b;background:#ffd23f;padding:.2em .6em;text-shadow:none;font-weight:800}
.legend,.credit{position:absolute;bottom:calc(var(--u)*.9);z-index:2;font-size:calc(var(--u)*1.15);text-shadow:0 0 calc(var(--u)*.5) rgba(4,14,30,.95)}.legend{left:calc(var(--u)*1.6);display:flex;flex-wrap:wrap;gap:0 calc(var(--u)*1.4);max-width:calc(100% - var(--u)*8);margin:0;padding:calc(var(--u)*.25) calc(var(--u)*.8);border-radius:calc(var(--u)*.5);background:rgba(4,14,30,.55);list-style:none;line-height:1.35}.legend li{display:inline-flex;align-items:center;white-space:nowrap}.legend .d{flex:none;display:inline-block;width:.8em;height:.8em;margin-right:.45em;border-radius:50%;border:calc(var(--u)*.14) solid #fff;box-sizing:border-box}.legend .d-none{background:#fff;border-color:#0d1626;box-shadow:0 0 0 calc(var(--u)*.16) rgba(255,255,255,.9)}.legend .d-intercepted{background:#22c55e}.legend .d-alert{background:#ffd23f}.legend .d-intercepted_damage{background:#ff8a1f}.legend .d-hit{background:#ff2a17}.credit{right:calc(var(--u)*1);font-size:calc(var(--u)*.9)}
.list{display:grid;grid-template-rows:auto repeat(14,minmax(0,1fr));padding:0 calc(var(--u)*1.6);list-style:none}.list li{display:grid;grid-template-columns:${'calc(var(--u)*11.4) calc(var(--u)*13.8) calc(var(--u)*7.4)'} 1fr;align-items:center;gap:calc(var(--u)*.6);border-bottom:calc(var(--u)*.08) solid #22304a;font-size:calc(var(--u)*1.75);white-space:nowrap}.list .heads{font-size:calc(var(--u)*1.2);color:#9fb0c4;padding:calc(var(--u)*.7) 0 calc(var(--u)*.5)}.list strong{font-weight:800;letter-spacing:-.03em}.list em{font-style:normal}.list .no{color:#9fb0c4;font-weight:500}.s4{color:var(--t4)}.s3{color:var(--t3)}.s2{color:var(--t2)}.s1{color:var(--t1)}.s0{color:#9fb0c4}
.foot{grid-column:1/-1;display:flex;align-items:center;gap:calc(var(--u)*2.4);padding:calc(var(--u)*.7) calc(var(--u)*1.6);background:#091020;font-size:calc(var(--u)*1.25)}.foot p{color:#9fb0c4;font-weight:500}.foot .call{flex:none;font-size:calc(var(--u)*1.7);font-weight:800}.foot .site{flex:none;margin-left:auto;font-weight:800}.foot button{flex:none;font:inherit;color:inherit;background:none;border:calc(var(--u)*.12) solid #9fb0c4;padding:.4em .9em;cursor:pointer}.tip{flex:none;display:flex;align-items:center;gap:.5em;padding:.45em 1em;border-radius:9em;background:#ffd23f;color:#101d2b;font-weight:800}.tip svg{width:1.3em;height:1.3em}:fullscreen .foot button,.idle .foot button{visibility:hidden}
@media(max-aspect-ratio:1/1){:root{--u:min(1.95vw,1.08vh)}main{grid-template:auto minmax(0,1fr) calc(var(--u)*45) auto/minmax(0,1fr)}.foot{flex-wrap:wrap;gap:calc(var(--u)*.6) calc(var(--u)*2)}}`
// 1분마다 새 화면을 받아 바뀐 칸만 갈아 끼운다. 새 판이 배포되면 통째로 다시 연다. 시각은 보는 사람 기기의 시각이다.
const JS = lang => `const C=${JSON.stringify({ every: CONFIG.refreshMs, late: CONFIG.staleMinutes, sharp: CONFIG.sharpFrom })},$=q=>document.querySelector(q),old=${T[lang].old},got=${JSON.stringify(T[lang].got)},f=o=>new Intl.DateTimeFormat('${lang}',o),hm=f({hour:'2-digit',minute:'2-digit',hourCycle:'h23'}),dd=f({month:'long',day:'numeric',weekday:'long'}),agoOf=m=>${lang === 'ko' ? "m<1?'방금 전':m<60?m+'분 전':Math.floor(m/60)+'시간 전'" : "m<1?'just now':m<60?m+' min ago':Math.floor(m/60)+' h ago'"};
const tick=()=>{const n=Date.now(),a=$('#age'),m=Math.floor((n-a.dataset.at)/6e4),late=m>=C.late;$('#clock').textContent=hm.format(n);$('#day').textContent=dd.format(n);a.textContent=late?old(m):got+' '+hm.format(+a.dataset.at);a.className=late?'late':'';document.querySelectorAll('[data-ago]').forEach(e=>{e.textContent=agoOf(Math.max(0,Math.round((n-e.dataset.ago)/6e4)))})};
const sharp=()=>{if(innerWidth*devicePixelRatio<=C.sharp)return;document.querySelectorAll('.map image').forEach(i=>{const u=i.getAttribute('href').replace('/board-','/board-xl-').replace('-xl-xl-','-xl-'),p=new Image();p.onload=()=>i.setAttribute('href',u);p.src=u})};
const load=async()=>{try{const r=await fetch(location.href,{cache:'no-store'});if(!r.ok)return;const d=new DOMParser().parseFromString(await r.text(),'text/html');if(!d.querySelector('#age'))return;if(d.documentElement.dataset.v!==document.documentElement.dataset.v)return location.reload();
for(const q of ['.bar','.map-in','.list']){const a=$(q),b=d.querySelector(q);if(a.dataset.k!==b.dataset.k){a.replaceWith(document.adoptNode(b));if(q==='.map-in')sharp()}}$('#age').dataset.at=d.querySelector('#age').dataset.at;tick()}catch{}};
let z;const wake=()=>{document.body.className='';clearTimeout(z);z=setTimeout(()=>{document.body.className='idle'},4000)},awake=()=>{if(document.visibilityState==='visible')navigator.wakeLock?.request('screen').catch(()=>{})};
addEventListener('mousemove',wake);document.addEventListener('visibilitychange',()=>{awake();tick()});$('#full').onclick=()=>document.documentElement.requestFullscreen?.();tick();sharp();wake();awake();setInterval(tick,5000);setInterval(load,C.every)`
const VERSION = crypto.createHash('sha1').update(CSS + JS.toString() + JSON.stringify(CONFIG)).digest('hex').slice(0, 8)
const keyOf = v => crypto.createHash('sha1').update(JSON.stringify(v)).digest('hex').slice(0, 10)

// ways: 나라별 '경유 1회' 같은 글자. 목적지가 없는 언어에서는 칸을 만들지 않는다.
function renderBoard({ lang, siteUrl, now, rows, strikes, ways, waysKnown }) {
  const t = T[lang], p = PAGE[lang], url = `${siteUrl}/${lang}/board`, line = c => rows?.[c.iso] || {}, to = CONFIG.to[lang]
  const sorted = [...COUNTRIES].sort((a, b) => levelOf(line(b).advice) - levelOf(line(a).advice) || (line(b).reported || 0) - (line(a).reported || 0))
  const cell = c => (!waysKnown ? `<span class="no">${t.unknown}</span>` : ways?.[c.iso] ? `<em>${esc(ways[c.iso])}</em>` : `<span class="no">${t.none}</span>`)
  const list = `<li class="heads">${t.heads.map(h => `<span>${h}</span>`).join('')}</li>${sorted.map(c => { const r = line(c), n = r.reported; return `<li data-iso="${c.iso}"><strong>${c.name[lang]}</strong>${stepText(p, r.advice)}<span>${n === null || n === undefined ? '?' : t.count(n)}</span>${to ? cell(c) : ''}</li>` }).join('')}`
  const lane = (strikes || []).slice(0, 8).map(s => `<span><b>${esc(strikeName(s, lang))}</b> <i data-ago="${s.at}" style="font-style:normal">${esc(ago(LABELS[lang], s.at, now))}</i>, ${esc(s.source)} <q>${esc((lang === 'ko' && getKo(s.title)) || s.title)}</q></span>`).join('')
  const bar = strikes?.length ? `<div class="bar" data-k="${keyOf(strikes.map(s => s.url))}"><strong>${p.alarm}</strong><div class="run" style="--t:${Math.max(3, strikes.length) * CONFIG.secondsPerReport}s"><div class="lane">${lane}</div><div class="lane" aria-hidden="true">${lane}</div></div></div>` : `<div class="bar calm" data-k="${strikes ? 'none' : 'unknown'}">${strikes ? p.hitsNone : p.hitsUnknown}</div>`
  const levels = Object.fromEntries(COUNTRIES.map(c => [c.iso, levelOf(line(c).advice)])), map = renderMap({ view: BOARD, lang, now, countries: COUNTRIES, labels: true, strikes: strikes || [], levels })
  return `<!doctype html>
<html lang="${lang}" data-v="${VERSION}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${t.title} | MESAFE</title><meta name="description" content="${t.desc}"><link rel="canonical" href="${url}">
<style>${CSS}</style></head><body><main>${bar}
<section class="map"><div class="map-in" data-k="${keyOf([Math.floor(now / 600_000), strikes?.map(s => s.url), levels])}">${map}</div><div class="head"><h1>${p.h1}</h1><time id="clock"></time><span id="day"></span><span id="age" data-at="${now}"></span></div></section>
<ul class="list" data-k="${keyOf(list)}">${list}</ul>
<footer class="foot"><a class="call" href="tel:+82-2-3210-0404">${t.phone} +82-2-3210-0404</a><p>${p.warn}<br>${t.note}</p><button id="full">${t.full}</button><a class="site" href="/${lang}">mesafe.ainus.dev</a>${tip(lang)}</footer></main>
<script>${JS(lang)}</script>
${ANALYTICS}</body></html>`
}

function mountBoard(app, getState, getRoutes, { siteUrl }) {
  for (const lang of LANGS) {
    let html, at = 0
    app.get(`/${lang}/board`, (_req, res) => {
      const now = Date.now()
      if (!html || now - at >= CONFIG.refreshMs / 2) {
        const { legs, checkedAt, levels, notices } = getRoutes(), to = CONFIG.to[lang], waysKnown = fresh(checkedAt, now), { rows, strikes } = snapshot(getState, now)
        html = renderBoard({ lang, siteUrl, now, rows, strikes, waysKnown, ways: to && waysKnown ? Object.fromEntries(COUNTRIES.map(c => [c.iso, reach({ from: c.iso, to, lang, legs, now, levels, notices })])) : null }); at = now
      }
      res.set('Cache-Control', 'public, max-age=30').type('html').send(html)
    })
  }
}
module.exports = { renderBoard, mountBoard }
