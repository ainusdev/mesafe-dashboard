// 검색으로 들어오는 사람을 위한 나라별 글 페이지. 자료를 받아 HTML 을 돌려주는 순수 함수와 경로 연결만 둔다.
const COUNTRIES = require('../data/countries.json')
const SITE = require('../data/site.json')
const INFO = require('./info')
const { renderOsint, isFresh } = require('./osint')

const HOUR = 3600_000
const FRESH_MS = 3 * HOUR
const LANGS = ['en', 'ko']
const LOCALE = { en: 'en_US', ko: 'ko_KR' }
const OG_IMAGE = { en: '/og-image.jpg', ko: '/og-image-ko.jpg' }
const T = {
  en: {
    title: n => `${n} live safety map: satellite heat spots and airports | MESAFE`,
    desc: n => `Satellite heat spots detected in ${n} in the last 24 hours, with the nearest airports and official travel advice. Updated through the day.`,
    h1: n => `${n}: what satellites see right now`,
    count: n => `Heat spots in the last 24 hours: <strong>${n}</strong>`,
    unknown: 'Heat spots in the last 24 hours: <strong>Not confirmed</strong>. The satellite feed has not answered recently.',
    checked: m => `Checked ${m} min ago (NASA FIRMS)`,
    warn: 'This is not an official warning system. Follow your government and local authorities.',
    what: 'What a heat spot means', whatText: 'Satellites report places that are hotter than their surroundings. In this region many are gas flares at oil and gas fields, farm burning or industry. A heat spot alone does not mean an attack.',
    list: 'Strongest heat spots', time: 'Detected (UTC)', power: 'Power (MW)', place: 'Nearest airport', near: (d, a) => `${d} km from ${a}`, none: '-',
    airports: 'Main airports', airportNote: 'We do not confirm whether an airport is open. Check with your airline.',
    official: 'Official travel advice', links: [['US Department of State', 'https://travel.state.gov/'], ['UK foreign travel advice', 'https://www.gov.uk/foreign-travel-advice']],
    map: 'Open the live map', all: 'All countries', index: 'Middle East safety by country', indexDesc: 'Satellite heat spots, airports and official travel advice for 14 Middle East countries.', tg: '🔔 Get alerts on Telegram', coffee: 'Buy me a coffee', support: 'This site is free. Its maker pays for the server and the domain. If it helped you, you can chip in.',
    share: '📤 Share', copy: '📋 Copy summary', copied: 'Copied', sumTitle: 'Summary to share', about: 'About', privacy: 'Privacy', contact: 'Report a mistake', source: 'Source code',
    stamp: d => `${d.toISOString().slice(5, 10).replace('-', '/')} ${d.toISOString().slice(11, 13)}:00 UTC`, ogCountry: n => `${n} safety status & airport routes | MESAFE`,
    counts: (a, b, c) => `Last 24 hours: ${a} news reports, ${b} rumors (unconfirmed), ${c} heat spots`, other: '한국어',
    cols: ['Country', 'US advice', 'News reports', 'Rumors', 'Heat spots'], unk: 'not confirmed', note: 'Last 24 hours. Rumors are not confirmed. Heat spots include gas flares.',
  },
  ko: {
    title: n => `${n} 실시간 상황 지도: 위성 열점과 공항 | MESAFE`,
    desc: n => `최근 24시간 동안 ${n}에서 위성이 찾은 열점과 가까운 공항, 외교부 안전 정보를 모았습니다. 하루 종일 새로 고칩니다.`,
    h1: n => `${n}, 지금 위성에 보이는 것`,
    count: n => `최근 24시간 열점: <strong>${n}</strong>건`,
    unknown: '최근 24시간 열점: <strong>확인 안 됨</strong>. 위성 자료를 최근에 받지 못했습니다.',
    checked: m => `${m}분 전 확인 (NASA FIRMS)`,
    warn: '공식 경보가 아닙니다. 외교부와 현지 당국의 안내를 따르세요.',
    what: '열점이란?', whatText: '주변보다 뜨거운 곳을 위성이 찾아낸 것입니다. 이 지역에서는 유전의 가스 불꽃, 농지 소각, 공장인 경우가 많습니다. 열점만으로 공격이라고 볼 수 없습니다.',
    list: '가장 강한 열점', time: '발견 시각 (UTC)', power: '세기 (MW)', place: '가까운 공항', near: (d, a) => `${a}에서 ${d}km`, none: '-',
    airports: '주요 공항', airportNote: '공항이 열려 있는지는 확인해 드리지 않습니다. 항공사에 확인하세요.',
    official: '공식 안전 정보', links: [['외교부 해외안전여행', 'https://www.0404.go.kr/']],
    map: '실시간 지도 열기', all: '모든 나라', index: '중동 나라별 상황', indexDesc: '중동 14개 나라의 위성 열점, 공항, 공식 안전 정보를 모았습니다.', tg: '🔔 텔레그램으로 알림 받기', coffee: '커피 한 잔 보내기', support: '이 사이트는 무료입니다. 서버와 도메인 비용은 만든 사람이 냅니다. 도움이 됐다면 조금 보태 주세요.',
    share: '📤 공유', copy: '📋 요약 복사', copied: '복사했어요', sumTitle: '공유할 요약', about: '소개', privacy: '개인정보 안내', contact: '틀린 내용 알리기', source: '소스 코드',
    stamp: d => { const k = new Date(d.getTime() + 9 * HOUR).toISOString(); return `${k.slice(5, 10).replace('-', '/')} ${k.slice(11, 13)}시 한국시간` }, ogCountry: n => `${n} 현재 안전 상황·공항 안내 | MESAFE`,
    counts: (a, b, c) => `최근 24시간: 언론 보도 ${a}, 루머 ${b}(미확인), 위성 열점 ${c}`, other: 'English',
    cols: ['나라', '미국 정부 안내', '언론 보도', '루머', '열점'], unk: '확인 안 됨', note: '최근 24시간. 루머는 확인되지 않은 것입니다. 열점에는 가스 불꽃이 섞여 있습니다.',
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

function km([lon1, lat1], [lon2, lat2]) {
  const r = Math.PI / 180, a = Math.sin((lat2 - lat1) * r / 2) ** 2 + Math.cos(lat1 * r) * Math.cos(lat2 * r) * Math.sin((lon2 - lon1) * r / 2) ** 2
  return 12742 * Math.asin(Math.sqrt(a))
}

// 방문 집계와 버튼 누름. 유럽에서는 쿠키를 쓰지 않는다.
const ANALYTICS = `<script async src="https://www.googletagmanager.com/gtag/js?id=${SITE.googleAnalyticsId}"></script>
<script>window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments)}gtag('consent','default',{analytics_storage:'denied',ad_storage:'denied',ad_user_data:'denied',ad_personalization:'denied',region:${JSON.stringify(SITE.consentRegions)}});gtag('js',new Date());gtag('config','${SITE.googleAnalyticsId}')
document.addEventListener('click',async e=>{const b=e.target.closest('[data-ev]');if(!b)return;const ev=b.dataset.ev,s=document.getElementById('sum');gtag('event',ev,{page_path:location.pathname});if(!s||(ev!=='share'&&ev!=='copy'))return;const text=s.textContent;if(ev==='share'&&navigator.share){try{await navigator.share({text})}catch{}return}try{await navigator.clipboard.writeText(text);b.textContent=b.dataset.done}catch{s.parentElement.open=true}})</script>
<script defer src="https://static.cloudflareinsights.com/beacon.min.js" data-cf-beacon='{"token":"${SITE.cloudflareAnalyticsToken}"}'></script>`

const shareBox = (t, text) => `<p><button class="btn" data-ev="share" data-done="${t.copied}">${t.share}</button> <button class="btn" data-ev="copy" data-done="${t.copied}">${t.copy}</button></p><details><summary>${t.sumTitle}</summary><pre id="sum">${esc(text)}</pre></details>`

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

function layout({ lang, path, title, ogTitle = title, desc, siteUrl, body, jsonLd }) {
  const t = T[lang], other = LANGS.find(l => l !== lang), url = `${siteUrl}/${lang}${path}`, ogImage = `${siteUrl}${OG_IMAGE[lang]}`
  return `<!doctype html>
<html lang="${lang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title><meta name="description" content="${esc(desc)}">
<link rel="canonical" href="${url}">
${LANGS.map(l => `<link rel="alternate" hreflang="${l}" href="${siteUrl}/${l}${path}">`).join('\n')}
<link rel="alternate" hreflang="x-default" href="${siteUrl}/en${path}">
<meta property="og:type" content="website"><meta property="og:site_name" content="MESAFE"><meta property="og:locale" content="${LOCALE[lang]}"><meta property="og:locale:alternate" content="${LOCALE[other]}"><meta property="og:title" content="${esc(ogTitle)}"><meta property="og:description" content="${esc(desc)}"><meta property="og:url" content="${url}"><meta property="og:image" content="${ogImage}"><meta property="og:image:type" content="image/jpeg"><meta property="og:image:width" content="1200"><meta property="og:image:height" content="630">
<meta name="twitter:card" content="summary_large_image"><meta name="twitter:title" content="${esc(ogTitle)}"><meta name="twitter:description" content="${esc(desc)}"><meta name="twitter:image" content="${ogImage}">
${jsonLd ? `<script type="application/ld+json">${JSON.stringify(jsonLd).replace(/</g, '\\u003c')}</script>\n` : ''}<style>body{margin:0;background:#0b0f0d;color:#e5e7eb;font:17px/1.65 system-ui,sans-serif}main{max-width:720px;margin:auto;padding:20px}h1{font-size:1.7rem;line-height:1.3}h2{margin-top:2rem;font-size:1.2rem}a{color:#6ee7a0}table{width:100%;border-collapse:collapse;font-size:.95rem}th,td{text-align:left;padding:8px 6px;border-bottom:1px solid #26332c}.big{font-size:1.25rem}.warn{border-left:4px solid #fbbf24;padding:8px 12px;background:#1b1a12}.muted{color:#9ca3af;font-size:.9rem}.btn{font:inherit;border:0;cursor:pointer;margin:4px 0;display:inline-block;padding:12px 18px;background:#14532d;color:#fff;border-radius:8px;text-decoration:none}nav{display:flex;justify-content:space-between}pre{white-space:pre-wrap;overflow-wrap:anywhere;font:inherit;background:#111814;padding:12px;border-radius:8px}footer{margin-top:3rem;border-top:1px solid #26332c;padding-top:1rem}footer a{margin-right:14px;display:inline-block}</style>
</head><body><main><nav><a href="/">MESAFE</a><a href="/${other}${path}" hreflang="${other}">${t.other}</a></nav>
${body}
<footer><p>${t.support}</p><p><a class="btn" data-ev="donate" href="${esc(SITE.coffeeUrl)}" rel="noopener">☕ ${t.coffee}</a></p>
<p class="muted"><a href="/${lang}/about">${t.about}</a><a href="/${lang}/privacy">${t.privacy}</a><a href="${esc(SITE.contactUrl)}" rel="noopener">${t.contact}</a><a href="${esc(SITE.sourceUrl)}" rel="noopener">${t.source}</a></p></footer></main>
${ANALYTICS}</body></html>`
}

const tgButton = (t, name, iso) => (name ? `<a class="btn" data-ev="open_telegram" href="https://t.me/${esc(name)}${iso ? `?start=${iso}` : ''}" rel="noopener">${t.tg}</a>` : '')

function renderCountry({ country, lang, fires, airports, checkedAt, now, siteUrl, osint, botName }) {
  const t = T[lang], name = country.name[lang]
  const known = checkedAt && now - checkedAt <= FRESH_MS
  const state = { fires, firesCheckedAt: checkedAt, osint }, sum = osint && summarize(country, state, now)
  const mine = airports.filter(a => a.country === country.iso && a.iata && a.type === 'large_airport')
  const hubs = airports.filter(a => a.iata && a.type !== 'small_airport')
  const spots = known ? fires.filter(f => now - f.acqTimestamp <= 24 * HOUR && countryOf(f.coords) === country) : []
  const top = [...spots].sort((a, b) => (b.frp || 0) - (a.frp || 0)).slice(0, 10)
  const nearest = p => hubs.map(a => ({ a, d: km(p, a.coords) })).sort((x, y) => x.d - y.d)[0]
  const rows = top.map(f => {
    const n = nearest(f.coords)
    return `<tr><td>${new Date(f.acqTimestamp).toISOString().slice(5, 16).replace('T', ' ')}</td><td>${Math.round(f.frp || 0)}</td><td>${n ? t.near(Math.round(n.d), esc(n.a.iata)) : t.none}</td></tr>`
  }).join('')
  const body = `<h1>${esc(t.h1(name))}</h1>
<p class="big">${known ? t.count(spots.length) : t.unknown}</p>
${known ? `<p class="muted">${t.checked(Math.max(0, Math.round((now - checkedAt) / 60000)))}</p>` : ''}
<p class="warn">${t.warn}</p>
<p><a class="btn" data-ev="open_map" href="/map">${t.map}</a> ${tgButton(t, botName, country.iso)}</p>
${osint ? shareBox(t, summaryText({ country, lang, state, now, siteUrl })) : ''}
${osint ? renderOsint({ ...osint, lang, now }) : ''}
${rows ? `<h2>${t.list}</h2><table><tr><th>${t.time}</th><th>${t.power}</th><th>${t.place}</th></tr>${rows}</table>` : ''}
<h2>${t.what}</h2><p>${t.whatText}</p>
${mine.length ? `<h2>${t.airports}</h2><ul>${mine.map(a => `<li>${esc(a.name)} (${esc(a.iata)})${a.municipality ? `, ${esc(a.municipality)}` : ''}</li>`).join('')}</ul><p class="muted">${t.airportNote}</p>` : ''}
<h2>${t.official}</h2><ul>${t.links.map(([l, u]) => `<li><a href="${u}" rel="noopener">${l}</a></li>`).join('')}</ul>
<p><a href="/${lang}">${t.all}</a></p>`
  return layout({ lang, path: `/${country.slug}`, title: t.title(name), ogTitle: t.ogCountry(name), desc: t.desc(name), siteUrl, body, jsonLd: countryLd({ country, lang, siteUrl, title: t.title(name), desc: t.desc(name) }) })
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
function renderInfo({ lang, key, siteUrl }) {
  const { title, desc, body } = INFO[key][lang]
  return layout({ lang, path: `/${key}`, title: `${title} | MESAFE`, desc, siteUrl, body: `<h1>${title}</h1>${body}` })
}

function renderIndex({ lang, siteUrl, rows, botName, now }) {
  const t = T[lang], cell = v => `<td>${v === null || v === undefined ? `<span class="muted">${t.unk}</span>` : esc(v)}</td>`
  const list = rows
    ? `<div style="overflow-x:auto"><table><tr>${t.cols.map(c => `<th>${c}</th>`).join('')}</tr>${COUNTRIES.map(c => { const r = rows[c.iso] || {}; return `<tr><td><a href="/${lang}/${c.slug}">${c.name[lang]}</a></td>${[r.advice, r.reported, r.rumor, r.spots].map(cell).join('')}</tr>` }).join('')}</table></div><p class="muted">${t.note}</p>`
    : `<ul>${COUNTRIES.map(c => `<li><a href="/${lang}/${c.slug}">${c.name[lang]}</a></li>`).join('')}</ul>`
  const body = `<h1>${t.index}</h1><p class="warn">${t.warn}</p><p><a class="btn" data-ev="open_map" href="/map">${t.map}</a> ${tgButton(t, botName)}</p>${list}${rows && now ? shareBox(t, indexText({ lang, rows, now, siteUrl })) : ''}`
  return layout({ lang, path: '', title: `${t.index} | MESAFE`, desc: t.indexDesc, siteUrl, body, jsonLd: websiteLd({ lang, siteUrl, desc: t.indexDesc }) })
}

// 검색에 알리는 지도. 언어별 짝이 있는 주소에는 서로를 가리키는 hreflang 을 붙인다.
function sitemap(siteUrl, lastmod = new Date().toISOString().slice(0, 10)) {
  const tail = ['', ...COUNTRIES.map(c => `/${c.slug}`), ...Object.keys(INFO).map(k => `/${k}`)]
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

function mountPages(app, getState, { siteUrl }) {
  const stampOf = ({ firesCheckedAt, osint, botName }) => [firesCheckedAt, osint?.officialAt, osint?.reportsAt, botName].join('|')
  const page = (path, draw) => { const kept = keep(draw); app.get(path, (_req, res) => send(res, kept(stampOf(getState()), Date.now()))) }
  const send = (res, html) => res.set('Cache-Control', 'public, max-age=300').type('html').send(html)
  app.get('/', (req, res) => res.vary('Accept-Language').set('Cache-Control', 'no-store').redirect(302, `/${req.acceptsLanguages('en', 'ko') === 'ko' ? 'ko' : 'en'}`))
  app.get('/sitemap.xml', (_req, res) => {
    const s = getState(), at = [s.firesCheckedAt, s.osint?.reportsAt, s.osint?.officialAt].filter(Boolean)
    res.type('application/xml').send(sitemap(siteUrl, new Date(at.length ? Math.max(...at) : Date.now()).toISOString().slice(0, 10)))
  })
  for (const lang of LANGS) {
    page(`/${lang}`, now => renderIndex({ lang, siteUrl, now, botName: getState().botName, rows: Object.fromEntries(COUNTRIES.map(c => [c.iso, summarize(c, getState(c.iso), now)])) }))
    for (const key of Object.keys(INFO)) app.get(`/${lang}/${key}`, (_req, res) => send(res, renderInfo({ lang, key, siteUrl })))
    for (const country of COUNTRIES) {
      page(`/${lang}/${country.slug}`, now => {
        const { fires, airports, firesCheckedAt, osint, botName } = getState(country.iso)
        return renderCountry({ country, lang, fires, airports, checkedAt: firesCheckedAt, now, siteUrl, osint, botName })
      })
    }
  }
}

module.exports = { COUNTRIES, countryOf, renderCountry, renderIndex, summarize, sitemap, summaryText, renderInfo, mountPages }
