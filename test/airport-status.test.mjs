// 공항 상태 — 모르는 것을 '운항 중'으로 보여 주지 않는다.
import test from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'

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
  assert.equal(saved.OMDB.status, 'OPEN')
})
