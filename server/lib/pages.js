// 검색으로 들어오는 사람을 위한 나라별 글 페이지. 자료를 받아 HTML 을 돌려주는 순수 함수와 경로 연결만 둔다.
const COUNTRIES = require('../data/countries.json')
const SITE = require('../data/site.json')
const { ADS, VERIFY, CUP } = require('./ads')
const ZONES = require('../data/timezones.json')
const INFO = require('./info')
const fs = require('fs')
const path = require('path')
const { renderOsint, newsList, strikeName, strikeState, isFresh, LABELS: osintText } = require('./osint')
const { getKo } = require('./translate')
const { relTag, LIVE } = require('./time')
const { HOME, viewOf, renderMap } = require('./map')
const { LIVE_PING } = require('./presence')
const CITIES = require('../data/cities.json')
const ROUTES = require('../data/routes.json')
const { A, land } = require('./places')
const { km, fresh: freshLegs, departures } = require('./legs')
const CSS = fs.readFileSync(path.join(__dirname, 'page.css'), 'utf8')

const HOUR = 3600_000
const FRESH_MS = 3 * HOUR
const LANGS = ['en', 'ko']
const LOCALE = { en: 'en_US', ko: 'ko_KR' }
const OG_IMAGE = { en: '/og-image.jpg', ko: '/og-image-ko.jpg' }
const T = {
  en: {
    title: n => `${n} live safety map: satellite heat spots and airports | MESAFE`,
    desc: n => `Satellite heat spots detected in ${n} in the last 24 hours, with the nearest airports and official travel advice. Updated through the day.`,
    h1: 'Middle East now', me: 'Where you are', pick: 'Choose where you are',
    count: n => `Heat spots in the last 24 hours: <strong>${n}</strong>`,
    unknown: 'Heat spots in the last 24 hours: <strong>Not confirmed</strong>. The satellite feed has not answered recently.',
    checked: rel => `Checked ${rel} (NASA FIRMS)`,
    warn: 'This is not an official warning system. Follow your government and local authorities.',
    what: 'What a heat spot means', whatText: 'Satellites report places that are hotter than their surroundings. In this region many are gas flares at oil and gas fields, farm burning or industry. A heat spot alone does not mean an attack.',
    list: 'Strongest heat spots', time: 'Detected (UTC)', power: 'Power (MW)', place: 'Nearest airport', near: (d, a) => `${d} km from ${a}`, none: '-',
    airports: 'Airports', airportNote: d => `From the last ${d} days. An airport with no confirmed flight is not necessarily closed. Check with your airline before you travel.`, portSeen: (rel, n) => `A flight left ${rel}, ${n} ${n === 1 ? 'destination' : 'destinations'}`, portNone: 'No departing flight confirmed', portStale: 'Not confirmed. We have not received flight data recently.',
    official: 'Official travel advice', links: [['US Department of State', 'https://travel.state.gov/'], ['UK foreign travel advice', 'https://www.gov.uk/foreign-travel-advice']],
    board: 'Status board for big screens', map: 'Aircraft map', ways: 'Find a way out', all: 'All countries', index: 'Middle East safety by country', indexDesc: 'Satellite heat spots, airports and official travel advice for 14 Middle East countries.', tg: 'Telegram alerts', tgSub: 'Subscribe on Telegram', coffee: 'Buy me a coffee', support: 'This site is free. Its maker pays for the server and the domain. If it helped you, you can chip in.',
    share: 'Share', copied: 'Copied', about: 'About', privacy: 'Privacy', contact: 'Tips & ideas', source: 'Source code',
    stamp: d => `${d.toISOString().slice(5, 10).replace('-', '/')} ${d.toISOString().slice(11, 13)}:00 UTC`, ogCountry: n => `${n} safety status & airport routes | MESAFE`,
    counts: (a, b, c) => `Last 24 hours: ${a} news reports, ${b} rumors (unconfirmed), ${c} heat spots`, other: '한국어',
    cols: ['Country', 'US advice', 'News reports', 'Rumors', 'Heat spots'], unk: 'not confirmed', noteOne: 'The level is from the US State Department. Your own government may advise differently.',
    alarm: 'Attacks reported', hold: 'Pause', hitsH: 'Where attacks were reported', hitsNote: 'Circles are cities that news outlets named in attack reports in the last 24 hours. City named in news reports · location unverified. Times show when the article entered the news feed.', hitsStates: 'Circle colours: red struck · orange intercepted with shrapnel or damage · yellow attack alert · green intercepted, no damage reported · white no attack reported.', hitsNone: 'We found no news headline in the last 24 hours that names an attacked city. That does not mean there were no attacks.', hitsUnknown: 'Attack reports: not confirmed. The news feed has not answered recently.',
    step: (n, words) => words, fresh: 'Latest reports', freshUnknown: 'Latest reports: not confirmed. The news feed has not answered recently.', freshNone: 'No new reports in the last 24 hours.', byCountry: 'By country', rep: n => `News <b>${n}</b>`, rum: n => `Rumors ${n}`,
  },
  ko: {
    title: n => `${n} 지금 상황: 공격 보도, 공항, 안전 정보 | MESAFE`,
    desc: n => `최근 24시간 동안 ${n}에서 보도된 공격과 소식, 비행기가 뜨는 공항, 외교부 안전 정보를 모았습니다. 하루 종일 새로 고칩니다.`,
    h1: '지금 중동', me: '내가 있는 나라', pick: '내가 있는 나라 고르기',
    count: n => `최근 24시간 열점: <strong>${n}</strong>건`,
    unknown: '최근 24시간 열점: <strong>확인 안 됨</strong>. 위성 자료를 최근에 받지 못했습니다.',
    checked: rel => `${rel} 확인 (NASA FIRMS)`,
    warn: '공식 경보가 아닙니다. 외교부와 현지 당국의 안내를 따르세요.',
    what: '열점이란?', whatText: '주변보다 뜨거운 곳을 위성이 찾아낸 것입니다. 이 지역에서는 유전의 가스 불꽃, 농지 소각, 공장인 경우가 많습니다. 열점만으로 공격이라고 볼 수 없습니다.',
    list: '가장 강한 열점', time: '발견 시각 (UTC)', power: '세기 (MW)', place: '가까운 공항', near: (d, a) => `${a}에서 ${d}km`, none: '-',
    airports: '공항', airportNote: d => `최근 ${d}일 자료입니다. 확인하지 못했다고 공항이 닫힌 것은 아닙니다. 타기 전에 항공사에 확인하세요.`, portSeen: (rel, n) => `${rel} 비행 확인, 도착지 ${n}곳`, portNone: '뜬 비행기를 확인하지 못했습니다', portStale: '확인 안 됨. 항공 자료를 최근에 받지 못했습니다.',
    official: '공식 안전 정보', links: [['외교부 해외안전여행', 'https://www.0404.go.kr/'], ['영사안전콜센터(24시간) +82-2-3210-0404', 'tel:+82-2-3210-0404']],
    board: '큰 화면 현황판', map: '비행기 지도', ways: '갈 수 있는 길 찾기', all: '모든 나라', index: '중동 나라별 상황', indexDesc: '중동 14개 나라의 위성 열점, 공항, 공식 안전 정보를 모았습니다.', tg: '텔레그램 알림', tgSub: '텔레그램 알림 구독', coffee: '커피 한 잔 보내기', support: 'MESAFE는 무료입니다. 서버와 도메인 비용은 만든 사람이 냅니다. 도움이 됐다면 커피 한 잔으로 응원해 주세요.',
    share: '공유하기', copied: '복사했어요', about: '소개', privacy: '개인정보 안내', contact: '제보 · 제안하기', source: '소스 코드',
    stamp: d => { const k = new Date(d.getTime() + 9 * HOUR).toISOString(); return `${k.slice(5, 10).replace('-', '/')} ${k.slice(11, 13)}시 한국시간` }, ogCountry: n => `${n} 현재 안전 상황·공항 안내 | MESAFE`,
    counts: (a, b, c) => `최근 24시간: 언론 보도 ${a}, 루머 ${b}(미확인), 위성 열점 ${c}`, other: 'English',
    cols: ['나라', '미국 정부 안내', '언론 보도', '루머', '열점'], unk: '확인 안 됨', noteOne: '단계는 미국 국무부 기준입니다. 한국 외교부 경보와 다를 수 있습니다.',
    alarm: '공격 보도', hold: '흐름 멈추기', hitsH: '공격이 보도된 곳', hitsNote: '원 표시는 최근 24시간 동안 언론이 공격을 보도한 도시입니다. 언론 보도에 나온 도시 기준 · 위치 미검증. 시각은 기사가 뉴스 자료에 들어온 때입니다.', hitsStates: '원 색: 빨강 피격 · 주황 요격+파편·피해 · 노랑 공격 경보 · 초록 요격·방어(피해 보도 없음) · 흰색 공격 보도 없음.', hitsNone: '최근 24시간 뉴스 제목에서 공격받은 도시 이름을 찾지 못했습니다. 공격이 없었다는 뜻은 아닙니다.', hitsUnknown: '공격 보도: 확인 안 됨. 뉴스 자료를 최근에 받지 못했습니다.',
    step: (n, words) => `${n}단계 ${{ 1: '일반 주의', 2: '주의 강화', 3: '여행 재검토', 4: '여행 금지' }[n] || words}`, fresh: '새로 들어온 보도', freshUnknown: '새 보도: 확인 안 됨. 뉴스 자료를 최근에 받지 못했습니다.', freshNone: '최근 24시간 동안 새 보도가 없습니다.', byCountry: '나라별', rep: n => `보도 <b>${n}</b>`, rum: n => `루머 ${n}`,
  },
}

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))

function inRing([x, y], ring) {
  let inside = false
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j]
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside
  }
  return inside
}
const inPoly = (p, [outer, ...holes]) => inRing(p, outer) && !holes.some(h => inRing(p, h))
const countryOf = p => COUNTRIES.find(c => c.polys.some(poly => inPoly(p, poly))) || null

// 이 나라 안이거나, 어느 나라 땅에도 안 들면 국경에서 가까운 곳
const belongs = (p, country) => { const c = countryOf(p); return c ? c === country : country.polys.flat(2).some(q => km(p, q) < 60) }
const townsOf = (country, lang) => { const ports = Object.keys(A).filter(k => land(k) === country.iso); return (CITIES[country.iso] || []).map(c => ({ name: c[lang], at: c.at, airport: ports.some(k => km(A[k].at, c.at) < 45) })) }

// 방문 집계와 버튼 누름. 유럽에서는 쿠키를 쓰지 않는다.
const ANALYTICS = `<script async src="https://www.googletagmanager.com/gtag/js?id=${SITE.googleAnalyticsId}"></script>
<script>window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments)}gtag('consent','default',{analytics_storage:'denied',ad_storage:'denied',ad_user_data:'denied',ad_personalization:'denied',region:${JSON.stringify(SITE.consentRegions)}});gtag('js',new Date());gtag('config','${SITE.googleAnalyticsId}')
document.addEventListener('click',async e=>{const b=e.target.closest('[data-ev]');if(!b)return;const ev=b.dataset.ev,s=document.getElementById('sum');gtag('event',ev,{page_path:location.pathname});if(!s||(ev!=='share'&&ev!=='copy'))return;const text=s.textContent;if(ev==='share'&&navigator.share){try{await navigator.share({text})}catch{}return}try{await navigator.clipboard.writeText(text);b.textContent=b.dataset.done}catch{s.parentElement.open=true}})</script>
<script defer src="https://static.cloudflareinsights.com/beacon.min.js" data-cf-beacon='{"token":"${SITE.cloudflareAnalyticsToken}"}'></script>`

const pinNote = (t, strikes) => `${t.hitsNote}${strikes.some(s => strikeState(s) !== 'hit') ? ` ${t.hitsStates}` : ''}`
const levelOf = advice => +(/Level (\d)/.exec(advice || '')?.[1] || 0)
const stepText = (t, advice) => (advice ? `<span class="s s${levelOf(advice)}">${esc(t.step(levelOf(advice), advice))}</span>` : `<span class="s s0">${t.unk}</span>`)
// 어디에 있는지 추적하지 않는다. 보는 사람이 고르고, 고른 나라는 그 사람 브라우저에만 남는다.
// 기본값은 없다. 어느 나라도 앞세우지 않게 이름순으로 늘어놓는다. 고르면 그 나라 시각을 보여 주고 목록에서 맨 위로 올린다.
const byName = (list, lang) => [...list].sort((a, b) => a.name[lang].localeCompare(b.name[lang], lang))
const placePicker = (t, lang) => `<span class="me"><select id="me" aria-label="${t.me}"><option value="">${t.pick}</option>${byName(COUNTRIES, lang).map(c => `<option value="${c.iso}" data-tz="${ZONES[c.iso]}">${c.name[lang]}</option>`).join('')}</select> <b id="mine"></b></span>
<script>addEventListener('DOMContentLoaded',()=>{const q=i=>document.getElementById(i),me=q('me'),list=document.querySelector('.rows'),first=list?[...list.children]:[],at=z=>new Intl.DateTimeFormat('${lang}',{timeZone:z,hour:'numeric',minute:'2-digit'}).format(Date.now())
const show=()=>{const o=me.selectedOptions[0],z=o&&o.dataset.tz;q('mine').textContent=z?at(z):''}
const move=()=>{if(!list)return;list.append(...first);const li=me.value&&list.querySelector('[data-iso="'+me.value+'"]');if(li)list.prepend(li)}
try{me.value=localStorage.mesafeMe||''}catch{}if(me.selectedIndex<0)me.value=''
me.onchange=()=>{try{localStorage.mesafeMe=me.value}catch{}show();move()};show();move();setInterval(show,15000)})</script>`

// 오른쪽 아래에 원형 버튼을 세로로 세운다. 길 찾기 원은 위쪽 길 찾기 버튼이 화면 밖으로 나가면 나타나고, 텔레그램과 커피는 늘 있다.
const FAB_ICON = {
  way: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" stroke-width="2"/><path d="m15.5 8.5-2 4.5-4.5 2 2-4.5z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/></svg>',
  tg: '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M9.8 18.6l.3-4.2 7.7-6.9c.3-.3-.1-.5-.5-.2L7.7 13.3l-4.1-1.3c-.9-.3-.9-.9.2-1.3l16-6.2c.7-.3 1.4.2 1.2 1.3l-2.7 12.8c-.2.9-.7 1.1-1.5.7L12.6 16.3l-2 1.9c-.2.2-.4.4-.8.4z"/><circle cx="18.6" cy="5.4" r="2.7" fill="#fff" stroke="#26a5e4" stroke-width="1.6"/></svg>',
  tell: '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="5.5" width="18" height="13" rx="2"/><path d="m3.8 7 8.2 6.2L20.2 7"/></svg>',
}
const FAB_WATCH = `<script>{const w=(s,f)=>{const b=document.querySelector(s),e=document.querySelector(f);if(!b||!e)return;window.IntersectionObserver?new IntersectionObserver(c=>e.classList.toggle('on',!c[0].isIntersecting)).observe(b):e.classList.add('on')};w('.go .main','.fab-way')}</script>`
// way: 'watch' 위쪽 버튼이 화면 밖으로 나가면 보임, 'show' 늘 보임, '' 넣지 않음. 텔레그램과 제보와 커피는 늘 보인다. /tell 화면에서는 제보 원을 넣지 않는다
function fabStack(lang, t, { botName = '', iso = '', way = 'show', path = '' } = {}) {
  const a = (cls, ev, href, label, icon, rel = '') => `<a class="fab ${cls}" data-ev="${ev}" href="${esc(href)}"${rel} aria-label="${esc(label)}" title="${esc(label)}">${icon}</a>`
  const out = []
  if (way) out.push(a(`fab-way${way === 'show' ? ' on' : ''}`, 'open_ways', `/${lang}/ways${iso ? `?from=${esc(iso)}` : ''}`, t.ways, FAB_ICON.way))
  if (botName) out.push(a('fab-tg', 'open_telegram', `https://t.me/${esc(botName)}${iso ? `?start=${esc(iso)}` : ''}`, t.tgSub, FAB_ICON.tg, ' rel="noopener"'))
  if (!/^\/tell(\/|$)/.test(path)) out.push(a('fab-tell', 'open_tell', `/${lang}/tell?p=/${lang}${path}`, t.contact, FAB_ICON.tell))
  out.push(a('fab-coffee', 'donate', SITE.coffeeUrl, t.coffee, CUP, ' rel="noopener"'))
  return `<div class="fabs">${out.join('')}</div>${way === 'watch' ? FAB_WATCH : ''}`
}

// 검색 엔진에 알려 주는 구조. 없는 것은 지어내지 않는다.
const websiteLd = ({ lang, siteUrl, desc }) => ({ '@context': 'https://schema.org', '@type': 'WebSite', name: 'MESAFE', url: `${siteUrl}/${lang}`, description: desc, inLanguage: lang, image: `${siteUrl}${OG_IMAGE[lang]}` })
function countryLd({ country, lang, siteUrl, title, desc }) {
  const url = `${siteUrl}/${lang}/${country.slug}`, name = country.name[lang]
  return {
    '@context': 'https://schema.org',
    '@graph': [
      { '@type': 'WebPage', url, name: title, description: desc, inLanguage: lang, image: `${siteUrl}${OG_IMAGE[lang]}`, isPartOf: { '@type': 'WebSite', name: 'MESAFE', url: `${siteUrl}/${lang}` } },
      { '@type': 'BreadcrumbList', itemListElement: [
        { '@type': 'ListItem', position: 1, name: 'MESAFE', item: `${siteUrl}/${lang}` },
        { '@type': 'ListItem', position: 2, name, item: url },
      ] },
      { '@type': 'Place', name, address: { '@type': 'PostalAddress', addressCountry: country.iso } },
    ],
  }
}

// secret: 보낸 사람만 아는 화면. 검색과 방문 집계에 주소를 넘기지 않는다.
// hero: 지도와 그 위의 제목. 없으면 글만 있는 화면이다. summary: 공유하기를 눌렀을 때 나누는 글
function layout({ lang, path, title, ogTitle = title, desc, siteUrl, body, hero, summary, secret, alarm = '', kind = '', fabs = {}, jsonLd }) {
  const t = T[lang], other = LANGS.find(l => l !== lang), url = `${siteUrl}/${lang}${path}`, ogImage = `${siteUrl}${OG_IMAGE[lang]}`
  const bar = `<div class="bar"><a class="name" href="/${lang}">MESAFE</a>${summary ? `<button data-ev="share" data-done="${t.copied}">${t.share}</button>` : ''}<a href="/${other}${path}" hreflang="${other}">${t.other}</a></div>`
  return `<!doctype html>
<html lang="${lang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title><meta name="description" content="${esc(desc)}">
${secret ? '<meta name="robots" content="noindex">' : `<link rel="canonical" href="${url}">
${LANGS.map(l => `<link rel="alternate" hreflang="${l}" href="${siteUrl}/${l}${path}">`).join('\n')}
<link rel="alternate" hreflang="x-default" href="${siteUrl}/en${path}">
<meta property="og:type" content="website"><meta property="og:site_name" content="MESAFE"><meta property="og:locale" content="${LOCALE[lang]}"><meta property="og:locale:alternate" content="${LOCALE[other]}"><meta property="og:title" content="${esc(ogTitle)}"><meta property="og:description" content="${esc(desc)}"><meta property="og:url" content="${url}"><meta property="og:image" content="${ogImage}"><meta property="og:image:type" content="image/jpeg"><meta property="og:image:width" content="1200"><meta property="og:image:height" content="630">
<meta name="twitter:card" content="summary_large_image"><meta name="twitter:title" content="${esc(ogTitle)}"><meta name="twitter:description" content="${esc(desc)}"><meta name="twitter:image" content="${ogImage}">`}
${jsonLd && !secret ? `<script type="application/ld+json">${JSON.stringify(jsonLd).replace(/</g, '\\u003c')}</script>\n` : ''}
<style>${CSS}</style>${secret ? '' : ADS.head}${VERIFY.meta}</head><body>
${alarm}${hero ? `<header class="hero${hero.small ? ' small' : ''}"><div class="over"><div class="top">${bar}<h1>${esc(hero.title)}</h1>${hero.line ? `<div class="line">${hero.line}</div>` : ''}</div></div>${hero.map}</header>` : `<header class="top">${bar}</header>`}
<main${hero ? '' : ' class="text"'}>${body}</main>
${ADS.box(kind, lang)}<footer><p>${t.support}</p><p><a class="give" data-ev="donate" href="${esc(SITE.coffeeUrl)}" rel="noopener">${t.coffee}</a></p>
<p><a href="/${lang}/about">${t.about}</a><a href="/${lang}/privacy">${t.privacy}</a><a href="/${lang}/tell?p=/${lang}${path}">${esc(t.contact)}</a><a href="${esc(SITE.sourceUrl)}" rel="noopener">${t.source}</a></p></footer>
${summary ? `<pre id="sum" hidden>${esc(summary)}</pre>` : ''}
${fabStack(lang, t, { ...fabs, path })}
${secret ? '' : LIVE}${secret ? '' : ANALYTICS}${LIVE_PING}</body></html>`
}

// 나라 화면 위쪽 버튼 줄의 텔레그램 알림 링크. 첫 화면은 늘 떠 있는 텔레그램 원(.fab-tg)만 둔다.
const tgButton = (t, name, iso) => (name ? `<a data-ev="open_telegram" href="https://t.me/${esc(name)}${iso ? `?start=${iso}` : ''}" rel="noopener">${t.tg}</a>` : '')

function renderCountry({ country, lang, fires, airports, checkedAt, now, siteUrl, osint, botName, legs = [], legsAt }) {
  const t = T[lang], name = country.name[lang]
  const known = checkedAt && now - checkedAt <= FRESH_MS
  const state = { fires, firesCheckedAt: checkedAt, osint }, sum = osint && summarize(country, state, now)
  const ports = portList(country, { lang, legs, legsAt, now })
  const hubs = airports.filter(a => a.iata && a.type !== 'small_airport')
  const spots = known ? fires.filter(f => now - f.acqTimestamp <= 24 * HOUR && countryOf(f.coords) === country) : []
  const top = [...spots].sort((a, b) => (b.frp || 0) - (a.frp || 0)).slice(0, 10)
  const nearest = p => hubs.map(a => ({ a, d: km(p, a.coords) })).sort((x, y) => x.d - y.d)[0]
  const rows = top.map(f => {
    const n = nearest(f.coords)
    return `<tr><td>${new Date(f.acqTimestamp).toISOString().slice(5, 16).replace('T', ' ')}</td><td>${Math.round(f.frp || 0)}</td><td>${n ? t.near(Math.round(n.d), esc(n.a.iata)) : t.none}</td></tr>`
  }).join('')
  const heard = osint && isFresh('reports', osint.reportsAt, now), strikes = heard ? (osint.strikes || []).filter(s => belongs(s.coords, country)) : []
  const hero = { small: true, title: name, line: stepText(t, sum?.advice).replace(/class="s s\d"/, 'class="s"'), map: renderMap({ view: viewOf(country), lang, now, countries: COUNTRIES, strikes, cities: townsOf(country, lang) }) }
  const body = `<p class="note">${t.noteOne} ${t.warn}</p>
<p class="go"><a class="main" data-ev="open_ways" href="/${lang}/ways?from=${country.iso}">${t.ways}</a>${tgButton(t, botName, country.iso)}</p>
<div class="cols"><section>${ports}
${osint ? `<h2 id="hits"${strikes.length ? ' class="hot"' : ''}>${t.hitsH}</h2>${!heard ? `<p>${t.hitsUnknown}</p>` : strikes.length ? `<div class="hits">${newsList(strikes, { lang, now, head: s => strikeName(s, lang) })}</div><p class="note">${pinNote(t, strikes)}</p>` : `<p>${t.hitsNone}</p>`}${renderOsint({ ...osint, lang, now })}` : ''}</section>
<section><h2>${t.what}</h2><p>${known ? t.count(spots.length) : t.unknown}${known ? ` <span class="muted">${t.checked(relTag(checkedAt, now, osintText[lang]))}</span>` : ''}</p><p>${t.whatText}</p>
${rows ? `<table><tr><th>${t.time}</th><th>${t.power}</th><th>${t.place}</th></tr>${rows}</table>` : ''}
<h2>${t.official}</h2><ul class="plain">${t.links.map(([l, u]) => `<li><a${u.startsWith('tel:') ? ' class="call"' : ''} href="${u}" rel="noopener">${l}</a></li>`).join('')}</ul></section></div>
<p class="go"><a href="/${lang}">${t.all}</a></p>`
  return layout({ kind: 'country', alarm: alarmBar(t, strikes, { lang, now }), lang, path: `/${country.slug}`, title: t.title(name), ogTitle: t.ogCountry(name), desc: t.desc(name), siteUrl, body, hero, summary: osint && summaryText({ country, lang, state, now, siteUrl }), fabs: { botName, iso: country.iso, way: 'watch' }, jsonLd: countryLd({ country, lang, siteUrl, title: t.title(name), desc: t.desc(name) }) })
}

// 공항마다 마지막으로 뜬 것이 확인된 비행기. 이름을 직접 확인한 공항과, 뜬 비행기가 있는 공항을 보여 준다.
function portList(country, { lang, legs, legsAt, now }) {
  const t = T[lang], left = Object.fromEntries(Object.keys(A).filter(k => land(k) === country.iso).map(k => [k, departures(k, legs, now)]))
  const shown = Object.keys(left).filter(k => ROUTES.airports[k] || left[k].at).sort((a, b) => left[b].to.length - left[a].to.length).slice(0, ROUTES.maxPorts)
  const row = k => { const d = left[k], name = `<strong>${esc(A[k][lang])} <small>${k}</small></strong>`; return d.at ? `<li><details><summary>${name}<span>${t.portSeen(relTag(d.at, now, osintText[lang]), d.to.length)}</span></summary><p>${d.to.map(c => esc(A[c][lang])).join(', ')}</p></details></li>` : `<li>${name}<span>${t.portNone}</span></li>` }
  return `<h2>${t.airports}</h2>${freshLegs(legsAt, now) ? `<ul class="ways ports">${shown.map(row).join('')}</ul><p class="muted">${t.airportNote(ROUTES.defaultDays)}</p>` : `<p>${t.portStale}</p>`}`
}

// 한 나라의 한 줄. 자료를 못 받은 칸은 0 이 아니라 null 이다.
function summarize(country, { fires, firesCheckedAt, osint }, now) {
  const offOk = isFresh('official', osint.officialAt, now), repOk = isFresh('reports', osint.reportsAt, now), count = l => (repOk ? osint.reports.filter(r => r.level === l).length : null)
  const us = offOk && osint.official.find(o => o.source === 'US Department of State')
  return {
    advice: us ? us.title.split(' - ').slice(1).join(' - ') : null, reported: count('reported'), rumor: count('rumor'),
    spots: firesCheckedAt && now - firesCheckedAt <= FRESH_MS ? fires.filter(f => now - f.acqTimestamp <= 24 * HOUR && countryOf(f.coords) === country).length : null,
  }
}

// 단체방에 그대로 붙일 짧은 글. 루머는 수만 적고 제목은 옮기지 않는다.
function summaryText({ country, lang, state, now, siteUrl }) {
  const t = T[lang], s = summarize(country, state, now), n = v => (v === null ? t.unk : lang === 'ko' ? `${v}건` : v)
  const top = s.reported ? state.osint.reports.filter(r => r.level === 'reported').slice(0, 3) : []
  return [`[${country.name[lang]} · ${t.stamp(new Date(now))}]`, `${t.cols[1]}: ${s.advice ?? t.unk}`, t.counts(n(s.reported), n(s.rumor), n(s.spots)), ...top.map(r => `• ${r.title} (${r.source})`), t.warn, `${siteUrl}/${lang}/${country.slug}`].join('\n')
}
// 상황판의 요약은 보도가 많은 나라부터 다섯 곳
function indexText({ lang, rows, now, siteUrl }) {
  const t = T[lang], busy = COUNTRIES.filter(c => rows[c.iso]?.reported > 0).sort((a, b) => rows[b.iso].reported - rows[a.iso].reported).slice(0, 5)
  return [`[${t.index} · ${t.stamp(new Date(now))}]`, ...busy.map(c => `• ${c.name[lang]}: ${t.cols[2]} ${rows[c.iso].reported}, ${t.cols[3]} ${rows[c.iso].rumor}`), t.warn, `${siteUrl}/${lang}`].join('\n')
}
function renderInfo({ lang, key, siteUrl, botName }) {
  const { title, desc, body } = INFO[key][lang]
  return layout({ lang, path: `/${key}`, title: `${title} | MESAFE`, desc, siteUrl, body: `<h1>${title}</h1>${body}`, fabs: { botName, way: 'show' } })
}

// news: 최근 보도(루머는 뺀다). null 이면 못 받은 것이다.
// 맨 위에 흐르는 빨간 띠. 어디서, 언제, 무슨 제목인지만 적는다. 끊기지 않게 같은 줄을 두 번 놓는다.
// 빨간 띠의 제목. /ko 에서 번역이 있으면 한국어로, 원문 영어는 작게 뒤에 둔다
const strikeQ = (s, lang) => { const ko = lang === 'ko' ? getKo(s.title) : null; return ko && ko !== s.title ? `<q>${esc(ko)}</q> <span class="orig" lang="en">${esc(s.title)}</span>` : `<q>${esc(s.title)}</q>` }
function alarmBar(t, strikes, { lang, now }) {
  if (!strikes?.length) return ''
  const lane = strikes.slice(0, 8).map(s => `<span><b>${esc(strikeName(s, lang))}</b> ${relTag(s.at, now, osintText[lang])}, ${esc(s.source)} ${strikeQ(s, lang)}</span>`).join('')
  return `<div class="alarm"><input type="checkbox" id="hold" aria-label="${t.hold}"><strong>${t.alarm}</strong><a class="go-hits" href="#hits"><span class="run" style="--t:${Math.max(18, strikes.length * 9)}s"><span class="lane">${lane}</span><span class="lane" aria-hidden="true">${lane}</span></span></a></div>\n`
}
function renderIndex({ lang, siteUrl, rows, botName, now, news, strikes }) {
  const t = T[lang], line = c => rows?.[c.iso] || {}, num = v => (v === null || v === undefined ? '?' : v)
  const sorted = [...COUNTRIES].sort((a, b) => levelOf(line(b).advice) - levelOf(line(a).advice) || (line(b).reported || 0) - (line(a).reported || 0))
  const list = `<ul class="rows">${sorted.map(c => { const r = line(c); return `<li data-iso="${c.iso}"><a href="/${lang}/${c.slug}"><strong>${c.name[lang]}</strong>${stepText(t, r.advice)}<span>${t.rep(num(r.reported))}</span><span>${t.rum(num(r.rumor))}</span></a></li>` }).join('')}</ul>`
  const fresh = (news || []).filter(r => r.level === 'reported').sort((a, b) => b.at - a.at).slice(0, 6)
  const latest = !news ? `<p>${t.freshUnknown}</p>` : fresh.length ? newsList(fresh, { lang, now, countries: true }) : `<p>${t.freshNone}</p>`
  const hits = !strikes ? `<p>${t.hitsUnknown}</p>` : strikes.length ? `<div class="hits">${newsList(strikes, { lang, now, head: s => strikeName(s, lang) })}</div><p class="note">${pinNote(t, strikes)}</p>` : `<p>${t.hitsNone}</p>`
  const at = now || Date.now(), hero = { title: t.h1, line: placePicker(t, lang), map: renderMap({ view: HOME, lang, now: at, countries: COUNTRIES, labels: true, strikes: strikes || [], levels: Object.fromEntries(COUNTRIES.map(c => [c.iso, levelOf(line(c).advice)])) }) }
  const body = `<p class="note">${t.warn}</p><p class="go"><a class="main" data-ev="open_ways" href="/${lang}/ways">${t.ways}</a><a class="desk" data-ev="open_board" href="/${lang}/board">${t.board}</a></p>
<div class="cols"><section><h2 id="hits"${strikes?.length ? ' class="hot"' : ''}>${t.hitsH}</h2>${hits}<h2>${t.fresh}</h2>${latest}</section><section><h2>${t.byCountry}</h2><p class="note">${t.noteOne}</p>${list}</section></div>`
  return layout({ lang, path: '', title: `${t.index} | MESAFE`, desc: t.indexDesc, siteUrl, body, hero, alarm: alarmBar(t, strikes, { lang, now: at }), summary: rows && now ? indexText({ lang, rows, now, siteUrl }) : '', fabs: { botName, way: 'watch' }, jsonLd: websiteLd({ lang, siteUrl, desc: t.indexDesc }) })
}

// 검색에 알리는 지도. 언어별 짝이 있는 주소에는 서로를 가리키는 hreflang 을 붙이고, 마지막으로 자료를 받은 날을 적는다.
function sitemap(siteUrl, lastmod = new Date().toISOString().slice(0, 10)) {
  const tail = ['', '/ways', '/board', ...COUNTRIES.map(c => `/${c.slug}`), ...Object.keys(INFO).map(k => `/${k}`)]
  const alternates = path => [...LANGS.map(l => `<xhtml:link rel="alternate" hreflang="${l}" href="${siteUrl}/${l}${path}"/>`), `<xhtml:link rel="alternate" hreflang="x-default" href="${siteUrl}/en${path}"/>`].join('')
  const rows = [`<url><loc>${siteUrl}/map</loc><lastmod>${lastmod}</lastmod></url>`]
  for (const path of tail) for (const lang of LANGS) rows.push(`<url><loc>${siteUrl}/${lang}${path}</loc><lastmod>${lastmod}</lastmod>${alternates(path)}</url>`)
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">\n${rows.join('\n')}\n</urlset>\n`
}

// getState(iso) → { fires, airports, firesCheckedAt, osint, botName }
// 그린 화면을 잠깐 다시 쓴다. 새 자료(stamp)가 오거나 시간이 지나면 다시 그린다.
const KEEP_MS = 60_000
function keep(draw) {
  let html, stamp, at = 0
  return (nextStamp, now) => {
    if (html === undefined || stamp !== nextStamp || now - at >= KEEP_MS) { html = draw(now); stamp = nextStamp; at = now }
    return html
  }
}

// 첫 화면과 현황판이 같이 쓰는 자료
function snapshot(getState, now) {
  const states = COUNTRIES.map(c => [c, getState(c.iso)]), all = states.map(([, x]) => x.osint), ok = isFresh('reports', all[0]?.reportsAt, now)
  return { rows: Object.fromEntries(states.map(([c, x]) => [c.iso, summarize(c, x, now)])), news: ok ? [...new Map(all.flatMap(o => o.reports).map(r => [r.url, r])).values()] : null, strikes: ok ? all[0].strikes || [] : null }
}
function mountPages(app, getState, { siteUrl }) {
  const stampOf = ({ firesCheckedAt, osint, botName, legsAt }) => [legsAt, firesCheckedAt, osint?.officialAt, osint?.reportsAt, botName].join('|')
  const page = (path, draw) => { const kept = keep(draw); app.get(path, (_req, res) => send(res, kept(stampOf(getState()), Date.now()))) }
  const send = (res, html) => res.set('Cache-Control', 'public, max-age=300').type('html').send(html)
  app.get('/', (req, res) => res.vary('Accept-Language').set('Cache-Control', 'no-store').redirect(302, `/${req.acceptsLanguages('en', 'ko') === 'ko' ? 'ko' : 'en'}`))
  app.get('/sitemap.xml', (_req, res) => {
    const s = getState(), at = [s.firesCheckedAt, s.osint?.reportsAt, s.osint?.officialAt].filter(Boolean)
    res.type('application/xml').send(sitemap(siteUrl, new Date(at.length ? Math.max(...at) : Date.now()).toISOString().slice(0, 10)))
  })
  for (const lang of LANGS) {
    page(`/${lang}`, now => {
      return renderIndex({ lang, siteUrl, now, botName: getState().botName, ...snapshot(getState, now) })
    })
    for (const key of Object.keys(INFO)) app.get(`/${lang}/${key}`, (_req, res) => send(res, renderInfo({ lang, key, siteUrl, botName: getState().botName })))
    for (const country of COUNTRIES) {
      page(`/${lang}/${country.slug}`, now => {
        const { fires, airports, firesCheckedAt, osint, botName, legs, legsAt } = getState(country.iso)
        return renderCountry({ country, lang, fires, airports, checkedAt: firesCheckedAt, now, siteUrl, osint, botName, legs, legsAt })
      })
    }
  }
}

module.exports = { T, ANALYTICS, stepText, snapshot, LANGS, layout, esc, levelOf, COUNTRIES, countryOf, renderCountry, renderIndex, summarize, sitemap, summaryText, renderInfo, mountPages }
