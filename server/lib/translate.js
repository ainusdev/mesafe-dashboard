// 오신트 제목 한국어 번역 — 무료 번역 주소로 제목만 옮겨 저장해 두고, 화면은 기다리지 않고 저장된 것만 바로 쓴다.
const fs = require('fs')
const path = require('path')

const ENDPOINT = 'https://translate.googleapis.com/translate_a/single'
const MAX_CHARS = 300
const DEFAULT_CACHE = path.join(__dirname, '..', 'cache', 'ko-titles.json')
const HANGUL = /[\u1100-\u11ff\u3130-\u318f\uac00-\ud7a3]/
const hasHangul = s => HANGUL.test(String(s ?? ''))
// 제목처럼 짧은 영어 글만 옮긴다. 이미 한국어이거나 너무 긴 글은 그대로 둔다
const eligible = title => { const t = String(title ?? '').trim(); return t.length >= 2 && t.length <= MAX_CHARS && !hasHangul(t) && /[a-z]/i.test(t) }
const urlFor = (text, endpoint = ENDPOINT) => `${endpoint}${endpoint.includes('?') ? '&' : '?'}client=gtx&sl=en&tl=ko&dt=t&q=${encodeURIComponent(text)}`
// [[["번역문","원문",...],["번역문2","원문2"]],...] → 이어 붙인 번역문
function parseResult(data) {
  const out = (Array.isArray(data?.[0]) ? data[0] : []).map(s => (Array.isArray(s) ? s[0] : '')).filter(x => typeof x === 'string').join('').replace(/\s+/g, ' ').trim()
  return out || null
}
const why = e => e?.message || e?.code || e?.name || String(e)

// createTranslator({ fetchImpl, cacheFile, disabled, timeoutMs, maxPerBatch, concurrency, minGapMs, negativeMs, endpoint, log, now })
// getKo(title): 저장된 번역이 있으면 바로 돌려주고 없으면 null. queueTitles(titles): 뒤에서 천천히 옮긴다. flush(): 지금 차례가 끝날 때까지 기다린다(검사용)
function createTranslator(options = {}) {
  const opt = {
    fetchImpl: options.fetchImpl || ((...args) => globalThis.fetch(...args)),
    cacheFile: options.cacheFile === undefined ? DEFAULT_CACHE : options.cacheFile,
    endpoint: options.endpoint || process.env.TRANSLATE_URL || ENDPOINT,
    disabled: options.disabled ?? /^(1|true|yes)$/i.test(String(process.env.TRANSLATE_DISABLED || '')),
    timeoutMs: options.timeoutMs ?? 4000,
    maxPerBatch: options.maxPerBatch ?? 20,
    concurrency: Math.max(1, options.concurrency ?? 1),
    minGapMs: options.minGapMs ?? 150,
    negativeMs: options.negativeMs ?? 15 * 60_000,
    log: options.log || (() => {}),
    now: options.now || (() => Date.now()),
  }
  const cache = new Map()   // 제목 → 한국어
  const failed = new Map()  // 제목 → 이 시각까지는 다시 시도하지 않는다
  const pending = new Map() // 지금 옮기는 중인 제목 → 약속
  const queue = [], queued = new Set(), idle = []
  let active = 0, budget = 0, saving = null, dirty = false, writable = true

  if (opt.cacheFile) try {
    const saved = JSON.parse(fs.readFileSync(opt.cacheFile, 'utf8'))
    for (const [k, v] of Object.entries(saved || {})) if (typeof v === 'string' && v) cache.set(k, v)
  } catch { /* 캐시가 없거나 깨졌으면 빈 채로 시작한다 */ }

  function saveNow() {
    if (!opt.cacheFile || !writable) return
    try {
      fs.mkdirSync(path.dirname(opt.cacheFile), { recursive: true })
      const tmp = `${opt.cacheFile}.tmp`
      fs.writeFileSync(tmp, JSON.stringify(Object.fromEntries(cache)))
      fs.renameSync(tmp, opt.cacheFile)
    } catch (e) { writable = false; opt.log(`cache write skipped: ${why(e)}`, 'warn') }
  }
  function scheduleSave() {
    dirty = true
    if (saving || !opt.cacheFile) return
    saving = setTimeout(() => { saving = null; if (dirty) { dirty = false; saveNow() } }, 1000)
    saving.unref?.()
  }

  async function translateOne(title) {
    const res = await opt.fetchImpl(urlFor(title, opt.endpoint), { signal: AbortSignal.timeout(opt.timeoutMs), headers: { Accept: 'application/json' } })
    if (!res || !res.ok) throw new Error(`HTTP ${res?.status ?? 'error'}`)
    const ko = parseResult(await res.json())
    if (!ko) throw new Error('empty translation')
    return ko
  }

  async function work() {
    active++
    try {
      while (budget > 0 && queue.length) {
        const title = queue.shift(); queued.delete(title)
        if (cache.has(title) || pending.has(title) || (failed.get(title) || 0) > opt.now()) continue
        budget--
        const p = translateOne(title)
        pending.set(title, p)
        try {
          const ko = await p
          cache.set(title, ko); scheduleSave()
        } catch (e) {
          failed.set(title, opt.now() + opt.negativeMs) // 실패는 잠시 기억해 고장 난 동안 되풀이하지 않는다
          opt.log(`translate failed: ${why(e)}`, 'warn')
        } finally { pending.delete(title) }
        if (budget > 0 && queue.length && opt.minGapMs > 0) await new Promise(r => setTimeout(r, opt.minGapMs))
      }
    } finally {
      active--
      pump()
      if (active === 0) settle()
    }
  }
  function pump() {
    if (opt.disabled) return
    while (active < opt.concurrency && budget > 0 && queue.length) work()
  }
  function settle() {
    if (active > 0) return
    while (idle.length) idle.shift()()
  }
  function getKo(title) {
    const t = String(title ?? '').trim()
    return t ? cache.get(t) ?? null : null
  }
  // 새 소식이 들어올 때 부른다. 한 차례에 maxPerBatch 개까지만 옮기고 남은 것은 다음 차례로 미룬다
  function queueTitles(titles) {
    if (opt.disabled) return 0
    let added = 0
    for (const raw of titles || []) {
      const t = String(raw ?? '').trim()
      if (!eligible(t) || cache.has(t) || pending.has(t) || queued.has(t)) continue
      if ((failed.get(t) || 0) > opt.now()) continue
      queue.push(t); queued.add(t); added++
    }
    budget = opt.maxPerBatch // 차례마다 새로 센다
    if (queue.length) pump()
    return added
  }
  function flush() {
    return new Promise(resolve => {
      idle.push(() => { if (dirty) { dirty = false; saveNow() } resolve() })
      if (active === 0 && (budget <= 0 || !queue.length)) { while (idle.length) idle.shift()() }
    })
  }
  return { getKo, queueTitles, flush, urlFor }
}

// 서버 전체가 같이 쓰는 번역기 하나. server.js 가 기록을 붙여 바꿔 끼운다
let shared = null
const translator = () => shared || (shared = createTranslator())
const setTranslator = t => { shared = t || null }
const getKo = title => translator().getKo(title)
const queueTitles = titles => translator().queueTitles(titles)

module.exports = { createTranslator, setTranslator, getKo, queueTitles, eligible, hasHangul, parseResult, urlFor, ENDPOINT, MAX_CHARS }
