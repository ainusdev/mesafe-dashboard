// 공항 상태 판정 — 입력만 보고 정한다. 모르면 UNKNOWN 이고, 확인한 시각(at)을 함께 남긴다.

const BOARDS = ['arrivals', 'enroute', 'scheduled', 'departures']

// 네 표를 모두 찾았을 때만 개수를 돌려준다. 하나라도 없으면 화면이 바뀐 것이라 null.
function readBoards(html) {
  const starts = BOARDS.map(name => html.indexOf(`id="${name}-board"`))
  if (starts.some(i => i < 0)) return null
  const counts = {}
  BOARDS.forEach((name, i) => {
    const end = Math.min(...starts.filter(s => s > starts[i]), html.length)
    counts[name] = (html.slice(starts[i], end).match(/id="Row_/g) || []).length
  })
  return counts
}

function judge(counts, at) {
  if (!counts) return { status: 'UNKNOWN', note: '', at }
  const { arrivals, enroute, scheduled, departures } = counts
  const note = `도착 ${arrivals} · 출발 ${departures} · 비행 중 ${enroute} · 예정 ${scheduled}`
  if (arrivals + departures > 0) return { status: 'OPEN', note, at }
  return { status: enroute + scheduled > 0 ? 'RESTRICTED' : 'CLOSED', note, at }
}

function toCsv(statuses) {
  return ['icao,status,at,note', ...Object.entries(statuses)
    .map(([icao, s]) => `${icao},${s.status},${s.at || ''},"${(s.note || '').replace(/"/g, "'")}"`)].join('\n')
}

function fromCsv(text) {
  const out = {}
  for (const line of text.trim().split('\n').slice(1)) {
    const m = line.match(/^([^,]+),([^,]+),(\d*),"(.*)"$/)
    if (m) out[m[1]] = { status: m[2], note: m[4], at: Number(m[3]) || null }
  }
  return out
}

module.exports = { readBoards, judge, toCsv, fromCsv }
