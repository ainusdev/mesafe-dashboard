// 돈 버는 자리 — 커피 버튼은 모든 화면에 떠 있고, 광고는 구글 번호를 넣기 전에는 흔적도 없다
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
const require = createRequire(import.meta.url), { renderIndex, renderInfo, renderCountry, COUNTRIES } = require('../server/lib/pages.js'), { renderWays } = require('../server/lib/routes.js'), { renderBoard } = require('../server/lib/board.js'), { makeAds, mountAds } = require('../server/lib/ads.js'), SITE = 'https://m.test', now = Date.UTC(2026, 11, 26, 12)
const pages = () => [renderIndex({ lang: 'ko', siteUrl: SITE }), renderInfo({ lang: 'ko', key: 'about', siteUrl: SITE }), renderWays({ lang: 'ko', siteUrl: SITE, legs: [], checkedAt: now, now }), renderBoard({ lang: 'ko', siteUrl: SITE, now }), renderCountry({ country: COUNTRIES[0], lang: 'ko', fires: [], airports: [], checkedAt: 0, now, siteUrl: SITE, osint: { official: [], reports: [] } })]
test('커피 버튼이 모든 화면에 하나씩 떠 있고, 목록을 열면 비켜난다', () => {
  const all = pages(), board = all[3]
  for (const html of all.filter((_, i) => i !== 3)) assert.equal((html.match(/<a class="fab fab-coffee" data-ev="donate" href="https:\/\/buymeacoffee\.com\/ainus"/g) || []).length, 1)
  assert.match(board, /<a class="tip" data-ev="donate" href="https:\/\/buymeacoffee\.com\/ainus"/)
  assert.match(readFileSync(new URL('../index.html', import.meta.url), 'utf8'), /<a class="fab fab-coffee"[^>]*href="https:\/\/buymeacoffee\.com\/ainus"/)
  assert.match(readFileSync(new URL('../src/index.css', import.meta.url), 'utf8'), /\.fabs\{position:fixed/)
  const css = all[0].match(/<style>([\s\S]*?)<\/style>/)[1]; assert.match(css, /\.fabs\{[^}]*position:fixed/); assert.match(css, /:has\(\.pick\[open\]\) \.fabs\{display:none\}/)
})
test('광고 번호가 없으면 구글 광고를 부르지 않는다', () => {
  const off = makeAds({ client: '' }); assert.equal(off.head, ''); assert.equal(off.box('country', 'ko'), ''); assert.equal(off.txt, null); for (const html of pages()) assert.doesNotMatch(html, /adsbygoogle|googlesyndication/)
})
test('번호를 넣으면 정한 화면에만 광고라고 적고 싣는다', () => {
  const on = makeAds({ client: 'ca-pub-1234567890123456', slot: '111', on: ['country'] }); assert.match(on.head, /client=ca-pub-1234567890123456/); assert.equal(on.txt, 'google.com, pub-1234567890123456, DIRECT, f08c47fec0942fa0\n')
  assert.match(on.box('country', 'ko'), /<aside class="ad"><p>광고<\/p><ins class="adsbygoogle"/); assert.equal(on.box('index', 'ko'), ''); assert.throws(() => makeAds({ client: '"><script>' }))
})
test('구글 애드센스 소유 확인 ads.txt 와 머리 표시가 있고 광고 스크립트는 부르지 않는다', () => {
  const line = 'google.com, pub-3562385732702588, DIRECT, f08c47fec0942fa0\n'
  assert.equal(readFileSync(new URL('../public/ads.txt', import.meta.url), 'utf8'), line)
  const meta = /<meta name="google-adsense-account" content="ca-pub-3562385732702588"\s*\/?>/
  const head = html => html.slice(html.indexOf('<head>'), html.indexOf('</head>'))
  for (const html of pages().filter((_, i) => i !== 3)) { assert.match(head(html), meta); assert.doesNotMatch(html, /adsbygoogle|googlesyndication/) }
  const spa = readFileSync(new URL('../index.html', import.meta.url), 'utf8')
  assert.match(head(spa), meta); assert.doesNotMatch(spa, /adsbygoogle|googlesyndication/)
})
test('/ads.txt 는 광고 번호가 없어도 200 text/plain 으로 소유 확인 줄을 준다', () => {
  let handler; mountAds({ get: (path, h) => { if (path === '/ads.txt') handler = h } })
  const res = { type(t) { this.ct = t; return this }, send(b) { this.body = b; return this }, status(c) { this.code = c; return this }, end() { return this } }
  handler({}, res)
  assert.equal(res.code ?? 200, 200); assert.equal(res.ct, 'text/plain'); assert.equal(res.body, 'google.com, pub-3562385732702588, DIRECT, f08c47fec0942fa0\n')
})
test('Search Console 확인 파일은 공개 폴더에 그대로 있고 같은 바이트로 내보내며, 머리에도 확인 표시가 있다', async () => {
  const want = Buffer.from('google-site-verification: google6823c1ed12266da9.html'), file = readFileSync(new URL('../public/google6823c1ed12266da9.html', import.meta.url))
  assert.equal(file.length, 53); assert.deepEqual(file, want)
  const express = createRequire(new URL('../server/lib/pages.js', import.meta.url))('express'), app = express(); mountAds(app)
  const s = app.listen(0, '127.0.0.1'); await new Promise(r => s.once('listening', r))
  try {
    const r = await fetch(`http://127.0.0.1:${s.address().port}/google6823c1ed12266da9.html`)
    assert.equal(r.status, 200); assert.match(r.headers.get('content-type') || '', /text\/html/); assert.deepEqual(Buffer.from(await r.arrayBuffer()), want)
  } finally { s.close() }
  const gsc = /<meta name="google-site-verification" content="1hkT91fJJ-rIUyqG9pv9z_Ri8GDifoEccgPSp6xFh_o"\s*\/?>/, head = html => html.slice(html.indexOf('<head>'), html.indexOf('</head>'))
  for (const html of pages().filter((_, i) => i !== 3)) { assert.match(head(html), gsc); assert.match(head(html), /google-adsense-account/) }
  const spa = readFileSync(new URL('../index.html', import.meta.url), 'utf8'); assert.match(head(spa), gsc); assert.match(head(spa), /google-adsense-account/)
})
test('개인정보 안내와 소개는 광고가 없다고 하지 않고, 애드센스 쿠키와 구글 광고 설정을 차분히 알린다', () => {
  for (const lang of ['ko', 'en']) for (const key of ['privacy', 'about']) {
    const html = renderInfo({ lang, key, siteUrl: SITE })
    assert.doesNotMatch(html, /광고가 없습니다|There are no ads|no ads now/i)
    assert.match(html, /Google AdSense/)
  }
  for (const lang of ['ko', 'en']) {
    const html = renderInfo({ lang, key: 'privacy', siteUrl: SITE })
    assert.match(html, /https:\/\/adssettings\.google\.com\//); assert.match(html, /https:\/\/policies\.google\.com\/technologies\/partner-sites/)
  }
  assert.match(renderInfo({ lang: 'ko', key: 'privacy', siteUrl: SITE }), /쿠키를 사용할 수 있습니다/); assert.match(renderInfo({ lang: 'en', key: 'privacy', siteUrl: SITE }), /may use cookies/)
})
