// 보는 동안에도 바뀌는 상대 시각. 서버는 화면을 만들 때 한 번 적고, 브라우저가 30초마다 다시 적는다.
// 시계가 어긋나 앞선 시각이어도 '방금 전/just now'에서 멈추고, 하루가 지나면 UTC 날짜로 적는다.
const WORDS = {
  ko: { now: '방금 전', min: n => `${n}분 전`, hour: n => `${n}시간 전` },
  en: { now: 'just now', min: n => `${n} min ago`, hour: n => `${n} h ago` },
}

function relative(at, now, w) {
  const m = Math.max(0, Math.round((now - at) / 60000))
  return m < 1 ? w.now : m < 60 ? w.min(m) : m < 1440 ? w.hour(Math.floor(m / 60)) : new Date(at).toISOString().slice(0, 10)
}

// <time datetime="UTC ISO" data-rel> 안의 글자는 화면에 깔린 작은 스크립트가 다시 계산한다.
const relTag = (at, now, w) => `<time datetime="${new Date(at).toISOString()}" data-rel>${relative(at, now, w)}</time>`

// 화면을 읽는 언어(<html lang>)를 따라간다. 글자를 바꿀 뿐 화면 배치나 다른 요소는 건드리지 않는다.
const LIVE = `<script>(()=>{const es=document.querySelectorAll('time[data-rel]');if(!es.length)return;const w=document.documentElement.lang==='ko'?{now:'방금 전',min:n=>n+'분 전',hour:n=>n+'시간 전'}:{now:'just now',min:n=>n+' min ago',hour:n=>n+' h ago'},r=d=>{const m=Math.max(0,Math.round((Date.now()-d)/60000));return m<1?w.now:m<60?w.min(m):m<1440?w.hour(Math.floor(m/60)):new Date(d).toISOString().slice(0,10)},t=()=>{for(const e of es){const d=Date.parse(e.getAttribute('datetime'));if(!Number.isNaN(d))e.textContent=r(d)}};t();setInterval(t,30000);addEventListener('visibilitychange',()=>{if(!document.hidden)t()})})()</script>`

module.exports = { WORDS, relative, relTag, LIVE }
