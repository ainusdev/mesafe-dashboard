// 화면에 보여 줄 공항 상태 — 오래됐거나 확인한 시각이 없으면 '확인 안 됨'.

export const MAX_AGE_MS = 60 * 60 * 1000

export const STATUS_VIEW = {
  OPEN:       { label: '운항 중',             color: '#4ade80' },
  RESTRICTED: { label: '예정 편만 있음 (추정)', color: '#fbbf24' },
  CLOSED:     { label: '항공편 없음 (추정)',    color: '#ef4444' },
  UNKNOWN:    { label: '확인 안 됨',           color: '#6b7280' },
}

export function currentStatus(st, now = Date.now()) {
  const known = st && STATUS_VIEW[st.status] && st.at && now - st.at <= MAX_AGE_MS
  return known ? st.status : 'UNKNOWN'
}

// 지도 점에 붙이는 값. 같은 자료라도 시간이 지나면 UNKNOWN 이 되므로 주기적으로 다시 만든다.
export function airportStatusProps(st, now = Date.now()) {
  return { opStatus: currentStatus(st, now), opNote: st?.note || '', opAt: st?.at || 0 }
}
