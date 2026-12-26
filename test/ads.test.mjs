// 돈 버는 자리 — 커피 버튼은 모든 화면에 떠 있고, 광고는 구글 번호를 넣기 전에는 흔적도 없다
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
const require = createRequire(import.meta.url), { renderIndex, renderInfo, renderCountry, COUNTRIES } = require('../server/lib/pages.js'), { renderWays } = require('../server/lib/routes.js'), { renderBoard } = require('../server/lib/board.js'), { makeAds } = require('../server/lib/ads.js'), SITE = 'https://m.test', now = Date.UTC(2026, 11, 26, 12)
const pages = () => [renderIndex({ lang: 'ko', siteUrl: SITE }), renderInfo({ lang: 'ko', key: 'about', siteUrl: SITE }), renderWays({ lang: 'ko', siteUrl: SITE, legs: [], checkedAt: now, now }), renderBoard({ lang: 'ko', siteUrl: SITE, now }), renderCountry({ country: COUNTRIES[0], lang: 'ko', fires: [], airports: [], checkedAt: 0, now, siteUrl: SITE, osint: { official: [], reports: [] } })]
test('커피 버튼이 모든 화면에 하나씩 떠 있고, 목록을 열면 비켜난다', () => {
  const all = pages(), board = all[3]
  for (const html of all.filter((_, i) => i !== 3)) assert.equal((html.match(/<a class="fab fab-coffee" data-ev="donate" href="https:\/\/buymeacoffee\.com\/ainus"/g) || []).length, 1)
  assert.match(board, /<a class="tip" data-ev="donate" href="https:\/\/buymeacoffee\.com\/ainus"/)
  assert.match(readFileSync(new URL('../index.html', import.meta.url), 'utf8'), /<a class="fab fab-coffee"[^>]*href="https:\/\/buymeacoffee\.com\/ainus"/)
  assert.match(readFileSync(new URL('../src/index.css', import.meta.url), 'utf8'), /\.fabs\{position:fixed/)
  const css = all[0].match(/<style>([\s\S]*?)<\/style>/)[1]; assert.match(css, /\.fabs\{[^}]*position:fixed/); assert.match(css, /:has\(\.pick\[open\]\) \.fabs\{display:none\}/)
})
test('광고 번호가 없으면 구글 광고를 부르지 않고 ads.txt 도 없다', () => {
  const off = makeAds({ client: '' }); assert.equal(off.head, ''); assert.equal(off.box('country', 'ko'), ''); assert.equal(off.txt, null); for (const html of pages()) assert.doesNotMatch(html, /adsbygoogle|googlesyndication/)
})
test('번호를 넣으면 정한 화면에만 광고라고 적고 싣는다', () => {
  const on = makeAds({ client: 'ca-pub-1234567890123456', slot: '111', on: ['country'] }); assert.match(on.head, /client=ca-pub-1234567890123456/); assert.equal(on.txt, 'google.com, pub-1234567890123456, DIRECT, f08c47fec0942fa0\n')
  assert.match(on.box('country', 'ko'), /<aside class="ad"><p>광고<\/p><ins class="adsbygoogle"/); assert.equal(on.box('index', 'ko'), ''); assert.throws(() => makeAds({ client: '"><script>' }))
})
