// 공항 상태 — 모르는 것을 '운항 중'으로 보여 주지 않는다.
import test from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { currentStatus, STATUS_VIEW, MAX_AGE_MS } from '../src/airportStatus.js'
import { AIRPORT_STATUS } from '../src/facilities.js'

const { readBoards, judge, toCsv, fromCsv } = createRequire(import.meta.url)('../server/lib/airportStatus.js')
const NOW = 1_800_000_000_000
const boards = (arr, enr, sch, dep) => ['arrivals', 'enroute', 'scheduled', 'departures']
  .map((n, i) => `<div id="${n}-board">${'<tr id="Row_1">'.repeat([arr, enr, sch, dep][i])}</div>`).join('') + '<script>'

test('조회에 실패한 공항은 확인 안 됨이다', () => {
  assert.equal(judge(null, NOW).status, 'UNKNOWN')
})
test('화면 구조가 바뀌어 표를 못 찾으면 닫힘이 아니라 확인 안 됨이다', () => {
  assert.equal(readBoards('<html>새 화면</html>'), null)
  assert.equal(readBoards('<div id="arrivals-board"></div><div id="departures-board"></div>'), null)
})
test('표를 읽었을 때만 판정한다', () => {
  assert.equal(judge(readBoards(boards(2, 0, 0, 1)), NOW).status, 'OPEN')
  assert.equal(judge(readBoards(boards(0, 1, 3, 0)), NOW).status, 'RESTRICTED')
  assert.equal(judge(readBoards(boards(0, 0, 0, 0)), NOW).status, 'CLOSED')
})
test('저장했다가 읽어도 확인한 시각이 남고, 시각이 없는 옛 파일은 믿지 않는다', () => {
  const saved = fromCsv(toCsv({ OMDB: judge(readBoards(boards(2, 0, 0, 1)), NOW) }))
  assert.equal(saved.OMDB.at, NOW)
  assert.equal(currentStatus(saved.OMDB, NOW), 'OPEN')
  assert.equal(currentStatus(fromCsv('icao,status,note\nOMDB,OPEN,"2 arr, 1 dep"').OMDB, NOW), 'UNKNOWN')
})
test('오래된 값과 없는 값은 확인 안 됨이다', () => {
  assert.equal(currentStatus({ status: 'OPEN', at: NOW - MAX_AGE_MS - 1 }, NOW), 'UNKNOWN')
  assert.equal(currentStatus(undefined, NOW), 'UNKNOWN')
  assert.equal(currentStatus({ status: 'OPEN' }, NOW), 'UNKNOWN')
})
test('서버에 연결되기 전에는 어떤 공항도 운항 중이 아니다', () => {
  for (const [icao, st] of Object.entries(AIRPORT_STATUS)) assert.equal(currentStatus(st, NOW), 'UNKNOWN', icao)
})
test('추정한 상태는 추정이라고 적는다', () => {
  assert.match(STATUS_VIEW.CLOSED.label, /추정/)
  assert.match(STATUS_VIEW.RESTRICTED.label, /추정/)
  assert.equal(STATUS_VIEW.UNKNOWN.label, '확인 안 됨')
})
test('팝업은 모르는 공항을 확인 안 됨으로, 아는 공항은 확인한 때와 함께 보여 준다', async () => {
  const { buildAirportPopupHTML } = await import('../src/popups.js')
  const base = { iata: 'DXB', icao: 'OMDB', name: 'Dubai', type: 'large_airport' }
  const unknown = buildAirportPopupHTML(base)
  assert.match(unknown, /확인 안 됨/)
  assert.doesNotMatch(unknown, /운항 중|OPEN|분 전 확인/)
  const known = buildAirportPopupHTML({ ...base, opStatus: 'OPEN', opNote: '도착 2', opAt: Date.now() - 5 * 60000 })
  assert.match(known, /운항 중/)
  assert.match(known, /5분 전 확인/)
})
test('새 소식이 끊기면 켜 둔 화면의 운항 중도 확인 안 됨으로 바뀐다', async () => {
  const { airportStatusProps } = await import('../src/airportStatus.js')
  const st = { status: 'OPEN', note: '도착 2', at: NOW }
  assert.equal(airportStatusProps(st, NOW).opStatus, 'OPEN')
  assert.equal(airportStatusProps(st, NOW + MAX_AGE_MS + 1).opStatus, 'UNKNOWN')
})
