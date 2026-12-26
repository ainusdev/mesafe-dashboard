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
// Buy Me a Coffee 컵(뚜껑·테두리·잔)을 그대로 본떠 그린다
const CUP = '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><ellipse cx="12" cy="4.4" rx="4.5" ry="2.1"/><rect x="5.1" y="6.5" width="13.8" height="3.5" rx="1.75"/><path d="M6.9 10h10.2l-.8 8.3a2.3 2.3 0 0 1-2.3 2.2h-3.7a2.3 2.3 0 0 1-2.3-2.2z"/></svg>'
const tip = lang => `<a class="tip" data-ev="donate" href="${SITE.coffeeUrl}" rel="noopener">${CUP}${T[lang].coffee}</a>`
// 구글 소유 확인: 광고 스크립트를 싣기 전에도 사이트 주인 표시(meta)와 ads.txt, Search Console 확인 파일을 내보낸다.
const VERIFY = {
  meta: '<meta name="google-adsense-account" content="ca-pub-3562385732702588"><meta name="google-site-verification" content="1hkT91fJJ-rIUyqG9pv9z_Ri8GDifoEccgPSp6xFh_o">',
  txt: 'google.com, pub-3562385732702588, DIRECT, f08c47fec0942fa0\n',
  gscFile: 'google6823c1ed12266da9.html', gsc: 'google-site-verification: google6823c1ed12266da9.html',
}
const mountAds = app => {
  app.get('/ads.txt', (_req, res) => res.type('text/plain').send(ADS.txt || VERIFY.txt))
  app.get(`/${VERIFY.gscFile}`, (_req, res) => res.type('text/html').send(VERIFY.gsc))
}
module.exports = { ADS, VERIFY, makeAds, tip, CUP, mountAds }
