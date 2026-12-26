// 공격 보도 위치 — 실제 제목(2026-12-26)으로 확인한다
import test from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
const { strikeIn, strikesOf, strikeKind, strikeName, parseGkg, labelReports } = createRequire(import.meta.url)('../server/lib/osint.js')
const P = { Gaza: [34.3, 31.4], Damascus: [36.3, 33.5], Dubai: [55.3, 25.3], 'Al Jubail': [49.6, 27.0], Riyadh: [46.8, 24.6], Tehran: [51.5, 35.8], Baghdad: [44.4, 33.3], Jerusalem: [35.2, 31.8], 'Red Sea': [39.5, 19] }
const see = title => { const r = strikeIn(title, Object.entries(P).filter(([n]) => title.includes(n)).map(([name, coords]) => ({ name, coords }))); return r && `${r.name} ${r.kind}` }

test('공격이 일어난 도시를 제목에서 찾고, 앞바다와 요격은 따로 가른다', () => {
  for (const [t, want] of [
    ['Israeli strikes hit across Gaza', 'Gaza land'], ['Car bomb explosion kills at least three in Damascus', 'Damascus land'],
    ['3 Killed, 7 Injured in Damascus Blast as Authorities Launch Investigation', 'Damascus land'], ['Türkiye condemns deadly explosion in Damascus, expresses solidarity with Syria', 'Damascus land'],
    ['2 Palestinians killed in Israeli shelling in northern Gaza', 'Gaza land'],
    ["Tanker hit by unknown projectile off Saudi Arabia's Al Jubail, crew safe: UKMTO", 'Al Jubail sea'], ['Horror as Iran launches strikes on tanker off coast of Dubai', 'Dubai sea'],
    ['Saudi Air Defenses Intercept Drone Attack Directed at Riyadh', 'Riyadh stopped'],
    ['Coalition: Air defenses down Houthi cruise missile targeting Riyadh', 'Riyadh stopped'],
  ]) assert.equal(see(t), want, t)
})
test('공격이 아닌 글, 경고와 계획, 옛 사건은 지도에 찍지 않는다', () => {
  for (const t of [
    'Iran war live: Tehran says has seen no serious US moves on ceasefire talks', 'Kuwait urges Baghdad to stop drone attacks from Iraqi territory', 'Kenyan family revives search for son missing after Dubai police raid',
    'Etihad cancels Abu Dhabi flights to Dammam and Riyadh until January 20, 2027', 'Israeli army says hostage soldier likely killed in Gaza airstrike', 'IDF probe: Gaza hostage Tamir Nimrodi was likely killed in Israeli airstrike',
    'Israel says soldier was likely killed by its strikes early in Gaza war, and other Mideast news', 'Trump receives Eisenkot, no immediate plan to strike Iran. Gaza and aid to Israel are on the table',
    'Gaza Infant Clings to Life While Awaiting Evacuation', 'Tehran warns of missile strikes on Dubai', 'Iran denies drone attack on Riyadh', 'Scott Bessent Accuses IRGC of Lying as Tehran Reports Three Tankers Catch Fire in Hormuz', 'Houthis report airstrikes on 2 Red Sea ports in western Yemen',
  ]) assert.equal(see(t), null, t)
})
test('언론 보도만 싣고, 같은 도시는 가장 새 소식 하나로 묶는다', () => {
  const r = (level, title, place, at) => ({ level, title, url: `https://a.net/${at}`, source: 'a.net', at, places: [{ name: place, coords: P[place] }] })
  const out = strikesOf([r('reported', 'Israeli strikes hit across Gaza', 'Gaza', 5), r('reported', 'Israeli shelling in northern Gaza', 'Gaza', 9), r('rumor', 'Explosion in Riyadh', 'Riyadh', 9), r('reported', 'Car bomb explosion kills three in Damascus', 'Damascus', 7)])
  assert.deepEqual(out.map(s => [s.name, s.at, s.count]), [['Gaza', 9, 2], ['Damascus', 7, 1]]); assert.deepEqual(out[0].coords, P.Gaza)
})
test('뉴스 자료에서 제목에 나온 도시의 좌표만 가져온다', () => {
  const c = Array(27).fill(''); c[1] = '20261226104500'; c[3] = 'arabnews.com'; c[4] = 'https://a.net/1'; c[26] = '<PAGE_TITLE>Explosion in Damascus, Syria</PAGE_TITLE>'
  c[10] = '1#Syria#SY#SY##35#38#SY#9;4#Damascus, Dimashq, Syria#SY#SY13#1#33.5#36.3#-1#5;4#Aleppo, Halab, Syria#SY#SY09#1#36.2#37.2#-1#90'
  const [a] = parseGkg(c.join('\t')); assert.deepEqual(a.places, [{ name: 'Damascus', coords: [36.3, 33.5] }])
  assert.deepEqual(labelReports([a], Date.UTC(2026, 11, 26, 12))[0].places, a.places)
})

test('공격 보도 제목을 4가지 상태로 가른다 — 리야드 파편 사망은 요격+피해, 요격 성공은 요격', () => {
  for (const [title, want] of [
    ['Two women killed by falling shrapnel from intercepted Houthi missile in Riyadh: Civil Defense', 'intercepted_damage'],
    ['Coalition: Air defenses down Houthi cruise missile targeting Riyadh', 'intercepted'],
    ['Saudi Air Defenses Intercept Drone Attack Directed at Riyadh', 'intercepted'],
    ['Saudi air defenses intercept drone, no injuries reported', 'intercepted'],
    ['Drone attack alert in Riyadh', 'alert'],
    ['Air raid sirens sound in Riyadh as missiles fly over the city', 'alert'],
    ['Israeli strikes hit across Gaza', 'hit'],
    ['Car bomb explosion kills at least three in Damascus', 'hit'],
    ['리야드에서 요격된 후티 미사일에서 떨어지는 파편으로 여성 2명 사망: 민방위', 'intercepted_damage'],
    ['리야드를 겨냥한 후티 순항 미사일을 대공 방어', 'intercepted'],
  ]) assert.equal(strikeKind(title), want, title)
})
test('같은 도시의 요격 보도는 한 점으로 묶고, 요격+피해가 있으면 그 상태를 남긴다', () => {
  const r = (title, at) => ({ level: 'reported', title, url: `https://a.net/${at}`, source: 'arabnews.com', at, places: [{ name: 'Riyadh', coords: P.Riyadh }] })
  const out = strikesOf([r('Coalition: Air defenses down Houthi cruise missile targeting Riyadh', 9), r('Two women killed by falling shrapnel from intercepted Houthi missile in Riyadh: Civil Defense', 5)])
  assert.equal(out.length, 1); assert.equal(out[0].kind, 'stopped'); assert.equal(out[0].status, 'intercepted_damage'); assert.equal(out[0].count, 2)
  assert.equal(strikesOf([r('Coalition: Air defenses down Houthi cruise missile targeting Riyadh', 5)])[0].status, 'intercepted')
  const alert = strikesOf([{ level: 'reported', title: 'Drone attack alert in Riyadh', at: 5, url: 'https://a.net/1', source: 'a.net', places: [{ name: 'Riyadh', coords: P.Riyadh }] }])[0]
  assert.equal(alert.status, 'alert'); assert.equal(alert.kind, 'land')
})
test('지도와 목록의 이름표는 상태를 말로 적는다', () => {
  const n = (name, kind, status) => [strikeName({ name, kind, status }, 'ko'), strikeName({ name, kind, status }, 'en')]
  assert.deepEqual(n('Riyadh', 'stopped', 'intercepted_damage'), ['리야드, 요격 · 피해', 'Riyadh, intercepted · damage'])
  assert.deepEqual(n('Riyadh', 'stopped', 'intercepted'), ['리야드, 요격', 'Riyadh, intercepted'])
  assert.deepEqual(n('Riyadh', 'land', 'alert'), ['리야드, 공격 경보', 'Riyadh, attack alert'])
  assert.deepEqual(n('Gaza', 'land', 'hit'), ['가자', 'Gaza'])
})
