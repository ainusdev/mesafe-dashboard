// 돈 버는 자리: 어느 화면에나 떠 있는 커피 버튼과 구글 광고. 광고는 data/ads.json 에 애드센스 번호를 넣어야 켜진다.
// 구글은 경보나 길 안내에 쓰는 화면과 글이 거의 없는 화면에 광고를 싣지 못하게 한다. 그래서 실을 화면(on)을 정해 둔다.
const SITE = require('../data/site.json')
const T = { ko: { ad: '광고', coffee: '커피 한 잔 보내기' }, en: { ad: 'Ad', coffee: 'Buy me a coffee' } }

function makeAds({ client = '', slot = '', on = [] }) {
  if (!client) return { live: false, head: '', box: () => '', txt: null }
  if (!/^ca-pub-\d{16}$/.test(client) || !/^\d*$/.test(slot)) throw new Error('ads.json: 애드센스 번호가 이상합니다')
  return {
    live: true, txt: `google.com, ${client.slice(3)}, DIRECT, f08c47fec0942fa0\n`,
    head: `<script async src="https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${client}" crossorigin="anonymous"></script>`,
    box: (kind, lang) => (slot && on.includes(kind) ? `<aside class="ad"><p>${T[lang].ad}</p><ins class="adsbygoogle" style="display:block" data-ad-client="${client}" data-ad-slot="${slot}" data-ad-format="auto" data-full-width-responsive="true"></ins><script>(adsbygoogle=window.adsbygoogle||[]).push({})</script></aside>` : ''),
  }
}
const ADS = makeAds(require('../data/ads.json'))
const CUP = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 9h12v6a5 5 0 0 1-5 5h-2a5 5 0 0 1-5-5zM17 10.5h1.5a2.5 2.5 0 0 1 0 5H17M8.5 3v3M13.5 3v3" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>'
const tip = lang => `<a class="tip" data-ev="donate" href="${SITE.coffeeUrl}" rel="noopener">${CUP}${T[lang].coffee}</a>`
const mountAds = app => app.get('/ads.txt', (_req, res) => (ADS.txt ? res.type('text/plain').send(ADS.txt) : res.status(404).end()))
module.exports = { ADS, makeAds, tip, mountAds }
