require('dotenv').config()
const express = require('express')
const http    = require('http')
const { Server } = require('socket.io')
const cors   = require('cors')
const axios  = require('axios')
const fs     = require('fs')
const path   = require('path')

const { log }                                     = require('./lib/logger')
const { loadFiresCache, loadAirportsCache,
        saveFiresCache, saveAirportsCache,
        latestCacheFile } = require('./lib/cache')
const { initFirestore,
        saveFiresToFirestore, saveAirportsToFirestore,
        loadFiresFromFirestore, loadAirportsFromFirestore,
}                                                 = require('./lib/firestore')
const { fetchAirports }                           = require('./lib/airports')
const ROUTES = require('./data/routes.json')
const { fetchAircraft, CONFIG: AIRCRAFT }         = require('./lib/aircraft')
const { fetchFIRMS, deduplicateFires }             = require('./lib/fires')
const { mountWeb }                                = require('./lib/web')
const { mountPages, summarize, levelOf, COUNTRIES } = require('./lib/pages')
const { createRoutes, mountWays }                 = require('./lib/routes')
const { mountBoard }                              = require('./lib/board')
const { mountAds }                                = require('./lib/ads')
const { createBorders, RULES: BORDER } = require('./lib/borders')
const { mountFeedback, checkGitHub }             = require('./lib/feedback')
const { mountPhotos }                             = require('./lib/photos')
const { fetchOfficial, fetchReports, osintFor }   = require('./lib/osint')
const { createTranslator, setTranslator }         = require('./lib/translate')
const { startTelegram }                           = require('./lib/telegram')
const { createPresence, mountPresence, withLive } = require('./lib/presence')
const { fetchAirspaceStatus, getCachedAirspaceStatus }  = require('./lib/notam')

// ─── Express + Socket.io ──────────────────────────────────────────────────────
// 오신트 제목 번역기 — 소식이 들어올 때마다 뒤에서 조금씩 옮겨 저장한다. 실패해도 화면은 원문 그대로 보여 준다
setTranslator(createTranslator({ log: (m, level) => log('Translate', m, level || 'warn') }))

const app = express()
app.set('json spaces', 2)
const server = http.createServer(app)

const io = new Server(server, {
  cors: { origin: '*', methods: ['GET', 'POST'] },
  pingInterval: 25000,
  pingTimeout:  20000,
  transports:   ['polling', 'websocket'],
})
// 지금 사이트를 보는 사람 — 메모리에만 두는 익명 집계. IP·쿠키·기록은 남기지 않는다
const presence = createPresence()

app.disable('x-powered-by')
app.use(cors())
app.use(express.json())
mountPresence(app, presence)
mountWeb(app, process.env.WEB_DIR, { mapPath: process.env.SITE_URL ? '/map' : undefined })
// 나라별 글 페이지와 사이트맵 — SITE_URL 이 있을 때만
if (process.env.SITE_URL) {
  mountPhotos(app); mountAds(app)
  mountFeedback(app, { siteUrl: process.env.SITE_URL, getBotName: () => telegramBot?.name }); checkGitHub()
  const roadsNow = () => ({ ...routes.state(), ...borders.state(), levels: { ...borders.state().levels, ...adviceLevels() } }), stateOf = iso => ({ fires: fireData, airports: airportData, firesCheckedAt, osint: osintFor(iso), botName: telegramBot?.name, legs: routes.state().legs, legsAt: routes.state().checkedAt })
  mountWays(app, () => ({ ...roadsNow(), botName: telegramBot?.name }), { siteUrl: process.env.SITE_URL }); mountPages(app, stateOf, { siteUrl: process.env.SITE_URL }); mountBoard(app, stateOf, roadsNow, { siteUrl: process.env.SITE_URL })
}

const PORT = process.env.PORT || 3001
const HOST = process.env.HOST   // 비우면 모든 주소. 이 맥에서만 받을 때는 127.0.0.1
// 안전망 브로드캐스트: fetch 시 이미 io.emit()하므로 긴 주기로만 (기본 5분)
const BROADCAST_MS = parseInt(process.env.SOCKET_BROADCAST_INTERVAL_MS) || 300_000

// ─── 데이터 상태 ─────────────────────────────────────────────────────────────

// 갈 수 있는 길 — 홍콩공항 자료와 비행기 위치에서 실제로 뜬 편을 모은다
const routes = createRoutes({ file: path.join(__dirname, 'state', 'legs.json'), tableDir: path.join(__dirname, 'cache', 'routes'), log: m => log('Routes', m) })
const borders = createBorders({ log: m => log('Borders', m) })
const adviceLevels = () => Object.fromEntries(COUNTRIES.map(c => [c.iso, levelOf(summarize(c, { fires: [], osint: osintFor(c.iso) }, Date.now()).advice)]).filter(([, n]) => n))
let aircraftWatchAt = 0

let aircraftData   = []
let aircraftAt = 0, aircraftNextAt = 0   // 비행기를 받은 때, 다음에 받아도 되는 때
let fireData       = loadFiresCache()
let airportData    = loadAirportsCache()
let telegramBot = null
const fetchLock = { aircraft: false, fires: false, airports: false }
let firesCheckedAt = null   // 화재 자료를 실제로 받은 마지막 시각
let airspaceStatus = getCachedAirspaceStatus() || null   // load from CSV cache on boot
const debugLog     = []     // 최근 에러/이벤트 캡쳐 (최대 50개)
function dlog(msg) { debugLog.push(`${new Date().toISOString()} ${msg}`); if (debugLog.length > 50) debugLog.shift() }

// ─── 핵심 로직: 부트스트랩 ───────────────────────────────────────────────────

async function bootstrap() {
  // 문을 먼저 연다. 자료가 아직 없으면 화면은 '확인 안 됨'으로 보인다.
  server.listen(PORT, HOST, () => {
    console.log(`
╔══════════════════════════════════════════╗
║  MESAFE   // CONFLICT MONITOR — BACKEND  ║
║  http://localhost:${PORT}                   ║
╚══════════════════════════════════════════╝`)
  })
  try { initFirestore() } catch (e) { log('System', 'Running in Local Mode (Cloud Auth Missing)', 'warn') }
  try { startPollingCycles() } catch (err) { log('System', `Critical Error: ${err.message}`, 'error') }
  await syncFirestore().catch(e => log('Firestore', `Sync skipped: ${e.message}`, 'warn'))
}

// 옛 저장소에서 모자란 자료만 채운다. 기다리는 동안 새로 받은 자료는 덮지 않는다.
async function syncFirestore() {
  const [fsFires, fsAirports] = await Promise.all([
    loadFiresFromFirestore().catch(() => []),
    airportData.length ? [] : loadAirportsFromFirestore().catch(() => []),
  ])
  if (fsAirports.length > 0 && !airportData.length) { saveAirportsCache(fsAirports); airportData = loadAirportsCache() }
  if (fsFires.length > 0) {
    saveFiresCache(fsFires)
    const merged = deduplicateFires(loadFiresCache())
    if (merged.length > fireData.length) { fireData = merged; io.emit('fires:update', fireData) }
  }
  log('Firestore', 'Sync complete')
}

// ─── 데이터 폴링 로직 ────────────────────────────────────────────────────────

function startPollingCycles() {
  const fiInt = parseInt(process.env.FIRMS_INTERVAL_MS) || 300_000
  const asInt = parseInt(process.env.AIRSPACE_INTERVAL_MS) || 60_000
  const jitterMult = parseFloat(process.env.INTERVAL_JITTER_MULTIPLIER) || 3

  const schedule = (fn, baseMs, tag) => {
    const next = Math.round(baseMs + (Math.random() * baseMs * jitterMult))
    setTimeout(async () => {
      await fn().catch(err => log(tag, `Fetch error: ${err.message}`, 'error'))
      schedule(fn, baseMs, tag)
    }, next)
  }

  doFetchAirports().catch(e => dlog(`airports err: ${e.message}`))
  setInterval(doFetchAircraft, 60_000)
  if (process.env.SITE_URL) {
    const hongKong = () => routes.fetchHongKong().catch(e => log('Routes', `Hong Kong: ${e.message}`, 'error'))
    hongKong(); setInterval(hongKong, ROUTES.hongKong.everyMs); doFetchAircraft()
    const roads = () => borders.refresh().catch(e => log('Borders', e.message, 'error'))
    roads(); setInterval(roads, BORDER.everyMs)
  }
  doFetchFIRMS().catch(e => dlog(`fires err: ${e.message}`))
  // FlightAware 화면을 읽는 일이라 끌 수 있게 둔다. 끄면 공항은 모두 '확인 안 됨'
  const airspaceOn = process.env.AIRSPACE_ENABLED !== 'false'
  if (airspaceOn) doFetchAirspace().catch(e => dlog(`airspace err: ${e.message}`))

  // 오신트는 글 페이지에만 쓰므로 그 페이지를 켰을 때만 받는다. GDELT 는 요청이 잦으면 막는다.
  if (process.env.SITE_URL) {
    // 봇은 토큰이 있을 때만 켠다. 새 자료를 받을 때마다 고른 사람에게만 알린다.
    telegramBot = process.env.TELEGRAM_BOT_TOKEN ? startTelegram({ token: process.env.TELEGRAM_BOT_TOKEN, siteUrl: process.env.SITE_URL, file: path.join(__dirname, 'state', 'telegram.json'), log: (m, level) => log('Telegram', m, level) }) : null
    const run = (fn, tag) => () => fn().then(r => { log(tag, JSON.stringify(r)); return telegramBot?.notify() })
    for (const [fn, ms, tag] of [[run(fetchOfficial, 'Official'), 3600_000, 'Official'], [run(fetchReports, 'Reports'), 900_000, 'Reports']]) {
      fn().catch(e => log(tag, `Fetch error: ${e.message}`, 'error'))
      setInterval(() => fn().catch(e => log(tag, `Fetch error: ${e.message}`, 'error')), ms)
    }
  }

  schedule(doFetchFIRMS, fiInt, 'FIRMS')
  if (airspaceOn) schedule(doFetchAirspace, asInt, 'Airspace')
}

// 비행기는 지도를 보는 사람이 있을 때만 받는다 — 하루에 부를 수 있는 횟수가 정해져 있다.
async function doFetchAircraft() {
  // 길 찾기에 쓸 자료는 보는 사람이 없어도 띄엄띄엄 받는다
  const watch = !!process.env.SITE_URL && Date.now() - aircraftWatchAt >= AIRCRAFT.watchMs
  if (fetchLock.aircraft || (!watch && (!io.engine.clientsCount || Date.now() < aircraftNextAt))) return
  if (watch) aircraftWatchAt = Date.now()
  fetchLock.aircraft = true
  try {
    const { aircraft, waitMs, raw } = await fetchAircraft(undefined, watch)
    aircraftData = aircraft; aircraftAt = Date.now(); aircraftNextAt = aircraftAt + waitMs
    io.emit('aircraft:update', aircraftData, aircraftAt)
    if (process.env.SITE_URL) await routes.observe(raw).catch(e => log('Routes', e.message, 'error'))
  } catch (err) {
    aircraftNextAt = Date.now() + AIRCRAFT.minWaitMs
    log('Aircraft', `Fetch error: ${err.message || err.code}`, 'error')
  } finally { fetchLock.aircraft = false }
}
// 오래된 위치를 지금 위치처럼 보여 주지 않는다
const aircraftNow = () => (Date.now() - aircraftAt <= AIRCRAFT.keepMs ? aircraftData : [])

async function doFetchFIRMS() {
  try {
    const data = await fetchFIRMS()
    dlog(`fires fetch: ${data.length} items`)
    if (data.length > 0) {
      fireData = deduplicateFires(loadFiresCache())
      firesCheckedAt = Date.now()
      dlog(`fires after dedup+cache: ${fireData.length}`)
      const bytes = JSON.stringify(fireData).length
      log('Socket', `emit fires:update → ${fireData.length} items (${(bytes / 1024).toFixed(1)} KB) → ${io.engine.clientsCount} clients`)
      io.emit('fires:update', fireData)
    } else {
      dlog('fires fetch returned 0')
    }
  } catch (err) {
    dlog(`fires fetch ERROR: ${err.message}`)
    throw err
  }
}

async function doFetchAirports() {
  const data = await fetchAirports()
  if (data.length > 0) {
    airportData = data
    saveAirportsToFirestore(data).catch(() => {})
  }
}

async function doFetchAirspace() {
  try {
    const status = await fetchAirspaceStatus()
    if (status) {
      airspaceStatus = status
      const bytes = (JSON.stringify(status).length / 1024).toFixed(1)
      log('Socket', `emit airspace:update → ${Object.keys(status).length} airports (${bytes}KB) → ${io.engine.clientsCount} clients`)
      io.emit('airspace:update', airspaceStatus)
      dlog(`airspace fetch: ${Object.keys(status).length} airports`)
    }
  } catch (err) {
    dlog(`airspace fetch ERROR: ${err.message}`)
  }
}


// ─── Socket.io 이벤트 및 브로드캐스트 ───────────────────────────────────────────

// 안전망 브로드캐스트 — fetch 주기에서 이미 push하므로 여기선 긴 주기(5분)로 보험용
// airports는 거의 변하지 않으므로 여기서 제외 (data:init에서만 전송)
setInterval(() => {
  if (io.engine.clientsCount > 0) {
    const flying = aircraftNow(), acBytes = (JSON.stringify(flying).length / 1024).toFixed(1)
    const frBytes = (JSON.stringify(fireData).length / 1024).toFixed(1)
    log('Socket', `Safety broadcast → ${io.engine.clientsCount} clients | aircraft:${flying.length}(${acBytes}KB) fires:${fireData.length}(${frBytes}KB)`)
    io.emit('aircraft:update', flying, aircraftAt)
    io.emit('fires:update', fireData)
  }
}, BROADCAST_MS)

io.on('connection', (socket) => {
  log('Socket', `Client connected: ${socket.id}`)
  // /map 화면은 이 연결로 센다(같은 화면에 /api/ping 을 따로 보내지 않는다)
  presence.touch(`s-${socket.id}`, '/map', socket.handshake.headers['cf-ipcountry'])

  let lastInit = 0
  socket.on('data:init', async () => {
    // 한 접속이 큰 자료를 되풀이해 받아 가지 못하게 한다
    if (Date.now() - lastInit < 5000) return
    lastInit = Date.now()
    const sizes = {
      airports: (JSON.stringify(airportData).length / 1024).toFixed(1),
      aircraft: (JSON.stringify(aircraftNow()).length / 1024).toFixed(1),
      fires:    (JSON.stringify(fireData).length / 1024).toFixed(1),
      airspace: airspaceStatus ? (JSON.stringify(airspaceStatus).length / 1024).toFixed(1) : '0',
    }
    log('Socket', `data:init → ${socket.id} | airports:${airportData.length}(${sizes.airports}KB) aircraft:${aircraftNow().length}(${sizes.aircraft}KB) fires:${fireData.length}(${sizes.fires}KB) airspace:${sizes.airspace}KB`)
    socket.emit('airports:update', airportData)
    socket.emit('aircraft:update', aircraftNow(), aircraftAt)
    doFetchAircraft()
    socket.emit('fires:update', fireData)
    if (airspaceStatus) socket.emit('airspace:update', airspaceStatus)


    if (airportData.length === 0 && !fetchLock.airports) {
      fetchLock.airports = true
      const fetched = await fetchAirports().finally(() => fetchLock.airports = false)
      if (fetched.length > 0) {
        airportData = fetched
        socket.emit('airports:update', airportData)
      }
    }
  })

  socket.on('disconnect', () => {
    presence.leave(`s-${socket.id}`)
    log('Socket', `Client disconnected: ${socket.id}`)
  })
})

// ─── REST API ────────────────────────────────────────────────────────────────

app.get('/', (req, res) => {
  res.json({
    status: 'ok',
    uptime: Math.floor(process.uptime()),
    connections: io.engine.clientsCount,
    counts: {
      aircraft: aircraftNow().length,
      fires: fireData.length,
      airspaceTracked: airspaceStatus ? Object.keys(airspaceStatus).length : 0,
    },
    aircraft: aircraftNow(),
    fires: fireData,
    airports: airportData,
    airspace: airspaceStatus || {},
  })
})

app.get('/health', (req, res) => {
  res.json(withLive({
    status: 'ok',
    uptime: Math.floor(process.uptime()),
    connections: io.engine.clientsCount,
    counts: {
      aircraft: aircraftNow().length,
      fires: fireData.length,
      airspaceTracked: airspaceStatus ? Object.keys(airspaceStatus).length : 0,
    },
  }, presence))
})

app.get('/aircraft',    (req, res) => res.json(aircraftNow()))
app.get('/fires',       (req, res) => res.json(fireData))
app.get('/airports',    (req, res) => res.json(airportData))
app.get('/airspace',    (req, res) => res.json(airspaceStatus || {}))

// Legacy /api/* redirects (UptimeRobot pings /api/health)
app.get('/api/health',       (req, res) => res.redirect(301, '/health'))
app.get('/api/aircraft',     (req, res) => res.redirect(301, '/aircraft'))
app.get('/api/fires',        (req, res) => res.redirect(301, '/fires'))
app.get('/api/airports/me',  (req, res) => res.redirect(301, '/airports'))
app.get('/api/airspace',     (req, res) => res.redirect(301, '/airspace'))

bootstrap()