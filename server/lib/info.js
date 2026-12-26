// 소개와 개인정보 안내. 하는 일이 바뀌면 이 글도 같이 고친다.
const contact = (lang, t) => `<p><a href="/${lang}/tell">${t}</a></p>`

module.exports = {
  about: {
    en: { title: 'About MESAFE', desc: 'Who runs MESAFE, where the information comes from, and how we label official notices, news and rumors.', body: `
<p>MESAFE is a free site about safety in the Middle East, made by AINUS (ainus.dev). It gathers public information in one place so that you can check it quickly and calmly.</p>
<h2>Where it comes from</h2><ul><li>Official notices: US Department of State and UK Foreign, Commonwealth & Development Office travel advice</li><li>News links: <a href="https://www.gdeltproject.org/" rel="noopener">GDELT Project</a></li><li>Heat spots: <a href="https://www.earthdata.nasa.gov/data/tools/firms" rel="noopener">NASA FIRMS</a></li><li>Airports: <a href="https://ourairports.com/" rel="noopener">OurAirports</a></li><li>Aircraft: <a href="https://www.adsb.lol/" rel="noopener">adsb.lol</a>, under <a href="https://opendatacommons.org/licenses/odbl/1-0/" rel="noopener">ODbL 1.0</a>. You may reuse the aircraft data on our map under the same license. We do not receive aircraft over most of Iran, Yemen and western Saudi Arabia, and there are gaps elsewhere, so an empty sky on the map does not mean that no one is flying.</li></ul>
<h2>How we label it</h2><ul><li><strong>OFFICIAL</strong>: published by a government.</li><li><strong>REPORTED</strong>: a known news outlet, or three or more sites that wrote their own version. Copies of one story count once.</li><li><strong>RUMOR</strong>: everything else. Nobody has confirmed it.</li></ul><p>A program does this by looking at who published the story. REPORTED does not mean that we checked that it is true.</p>
<h2>What we cannot do</h2><p>We are not an official warning system. Information can be late, incomplete or wrong. When we cannot get data we write "not confirmed" instead of zero. In danger, follow local authorities and your embassy.</p>
<h2>Money</h2><p>The site is free. It is paid for by its maker and by donations, and may show Google AdSense ads to help with the cost.</p>
<h2>Found a mistake or have an idea?</h2>${contact('en', 'Tips &amp; ideas')}` },
    ko: { title: 'MESAFE 소개', desc: 'MESAFE를 누가 만들고, 정보가 어디서 오며, 공식 안내와 보도와 루머를 어떻게 나누는지 알려 드립니다.', body: `
<p>MESAFE는 AINUS(ainus.dev)가 만든 무료 중동 안전 정보 사이트입니다. 흩어진 공개 정보를 한곳에 모아 빠르고 차분하게 확인하도록 돕습니다.</p>
<h2>정보가 오는 곳</h2><ul><li>공식 안내: 미국 국무부, 영국 외무부 여행 안내</li><li>뉴스 링크: <a href="https://www.gdeltproject.org/" rel="noopener">GDELT Project</a></li><li>열점: <a href="https://www.earthdata.nasa.gov/data/tools/firms" rel="noopener">NASA FIRMS</a></li><li>공항: <a href="https://ourairports.com/" rel="noopener">OurAirports</a></li><li>비행기: <a href="https://www.adsb.lol/" rel="noopener">adsb.lol</a>, <a href="https://opendatacommons.org/licenses/odbl/1-0/" rel="noopener">ODbL 1.0</a> 라이선스. 지도에 나오는 비행기 자료는 같은 조건으로 다시 쓰셔도 됩니다. 이란 대부분, 예멘, 사우디 서부의 비행기는 받지 않고 다른 곳에도 빈틈이 있습니다. 지도가 비어 있다고 비행기가 없는 것은 아닙니다.</li></ul>
<h2>등급을 나누는 방법</h2><ul><li><strong>공식</strong>: 정부가 낸 안내입니다.</li><li><strong>언론 보도</strong>: 알려진 언론사의 글이거나, 서로 다른 사이트 세 곳 이상이 각자 쓴 소식입니다. 같은 글을 옮긴 곳은 한 곳으로 셉니다.</li><li><strong>루머</strong>: 그 밖의 모든 소식입니다. 아무도 확인하지 않았습니다.</li></ul><p>누가 전했는지를 보고 프로그램이 나눕니다. '언론 보도'는 저희가 사실을 확인했다는 뜻이 아닙니다.</p>
<h2>할 수 없는 것</h2><p>공식 경보가 아닙니다. 정보가 늦거나 빠지거나 틀릴 수 있습니다. 자료를 받지 못하면 0이 아니라 '확인 안 됨'이라고 적습니다. 위험할 때는 현지 당국과 대사관의 안내를 따르세요.</p>
<h2>운영비</h2><p>이용은 무료입니다. 만든 사람의 돈과 후원으로 운영하며, 비용을 덜기 위해 Google AdSense 광고가 표시될 수 있습니다.</p>
<h2>틀린 내용이나 아이디어가 있으신가요?</h2>${contact('ko', '제보 · 제안하기')}` },
  },
  privacy: {
    en: { title: 'Privacy', desc: 'What MESAFE stores about visitors and Telegram bot users, and how to delete it.', body: `
<p>Last updated: 26 December 2026</p>
<h2>Website</h2><ul><li>No sign-up. We do not ask for your name and we do not track your location. If you choose the country you are in, the choice stays in your browser and is not sent to us.</li><li>Google Analytics counts visits and button taps and uses cookies. In the European Economic Area, the UK and Switzerland its cookies are off.</li><li>Cloudflare delivers the site and counts visits, so it handles your IP address.</li><li>We keep a live count of how many people are on each page, by country. It uses no cookies and no lasting identifier: a random number that disappears when the tab closes keeps one tab from being counted twice, and the totals stay in server memory for 90 seconds at most. We do not store IP addresses; the two-letter country code comes from Cloudflare's CF-IPCountry header.</li><li>The aircraft map loads map images from Mapbox and NASA, so they see your IP address.</li></ul>
<h2>Telegram bot</h2><p>We store your chat number, language, chosen countries and chosen kinds of news, only to send your alerts. Send /stop to delete them at once.</p>
<h2>Tips and ideas</h2><p>We keep what you wrote, the time and the page you came from, and post it as a public issue on GitHub. We do not store who sent it. Your browser remembers the address of your last report so that you can see the result.</p>
<h2>Donations</h2><p>Donations are handled by Buy Me a Coffee. We never see your card number.</p>
<h2>Ads</h2><p>This site may show ads from Google AdSense. Google and its partners may use cookies to show ads and to measure them. You can change personalised ads in <a href="https://adssettings.google.com/" rel="noopener">Google Ad settings</a>. Google explains how it uses data from sites in <a href="https://policies.google.com/technologies/partner-sites" rel="noopener">How Google uses information from sites that use our services</a>. In the European Economic Area, the UK and Switzerland, advertising cookies are off.</p>
<h2>Questions</h2>${contact('en', 'Contact us')}` },
    ko: { title: '개인정보 안내', desc: 'MESAFE가 방문자와 텔레그램 봇 이용자에 대해 무엇을 저장하고 어떻게 지우는지 알려 드립니다.', body: `
<p>마지막으로 고친 날: 2026년 12월 26일</p>
<h2>사이트</h2><ul><li>회원 가입이 없습니다. 이름을 묻지 않고 위치를 추적하지 않습니다. 내가 있는 나라를 고르면 쓰시는 브라우저에만 저장하고 저희에게 보내지 않습니다.</li><li>Google Analytics로 방문 수와 버튼 누름을 셉니다. 이때 쿠키를 씁니다. 유럽경제지역, 영국, 스위스에서는 쿠키를 끕니다.</li><li>Cloudflare가 사이트를 전달하고 방문 수를 세므로 IP 주소를 처리합니다.</li><li>지금 몇 명이 어느 화면에 있는지 나라별로 익명 집계합니다. 쿠키나 오래 남는 표식은 쓰지 않습니다. 탭을 닫으면 사라지는 임시 번호로 같은 탭을 두 번 세지 않을 뿐이고, 합계는 서버 메모리에 90초까지만 남습니다. IP 주소는 저장하지 않고, 나라 코드는 Cloudflare가 넘겨주는 CF-IPCountry 두 글자만 씁니다.</li><li>비행기 지도는 Mapbox와 NASA에서 지도 그림을 받아 오므로 두 곳이 IP 주소를 봅니다.</li></ul>
<h2>텔레그램 봇</h2><p>알림을 보내기 위해 대화방 번호, 언어, 고른 나라와 소식 종류만 저장합니다. /stop 을 보내면 바로 지웁니다.</p>
<h2>제보 · 제안하기</h2><p>보낸 글과 시각, 보고 있던 화면 주소를 저장하고 GitHub의 공개 이슈로 올립니다. 누가 보냈는지는 저장하지 않습니다. 결과를 다시 볼 수 있게 마지막 제보의 주소를 쓰시는 브라우저에만 저장합니다.</p>
<h2>후원</h2><p>후원 결제는 Buy Me a Coffee가 처리합니다. 저희는 카드 번호를 볼 수 없습니다.</p>
<h2>광고</h2><p>이 사이트에는 Google AdSense 광고가 표시될 수 있습니다. Google과 광고 파트너는 광고를 보여 주고 성과를 재는 데 쿠키를 사용할 수 있습니다. 맞춤 광고는 <a href="https://adssettings.google.com/" rel="noopener">Google 광고 설정</a>에서 바꿀 수 있고, 사이트에서 모은 정보를 Google이 어떻게 쓰는지는 <a href="https://policies.google.com/technologies/partner-sites" rel="noopener">Google의 안내</a>에서 볼 수 있습니다. 유럽경제지역, 영국, 스위스에서는 광고 쿠키를 끕니다.</p>
<h2>문의</h2>${contact('ko', '문의하기')}` },
  },
}
