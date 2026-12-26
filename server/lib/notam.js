const axios = require('axios')
const fs    = require('fs')
const path  = require('path')
const { log } = require('./logger')
const { readBoards, judge, toCsv, fromCsv } = require('./airportStatus')

const CACHE_FILE = path.join(__dirname, '../cache/airspace_status.csv')

// ─── Load all ICAO codes from airports.csv ──────────────────────────────────

function loadIcaoCodes() {
  try {
    const file = path.join(__dirname, '../cache/airports.csv')
    if (!fs.existsSync(file)) return []
    const lines = fs.readFileSync(file, 'utf8').trim().split('\n')
    const codes = []
    for (let i = 1; i < lines.length; i++) {
      const cols = lines[i].split(',')
      const icao = (cols[3] || '').replace(/"/g, '').trim()
      if (/^[A-Z]{4}$/.test(icao)) codes.push(icao)
    }
    return [...new Set(codes)]
  } catch {
    return []
  }
}

// ─── Load civilian airports for FlightAware check ───────────────────────────
const MILITARY_KEYWORDS = /\b(air base|air field|airbase|airfield|military|naval base|army|air force|air college|air academy)\b/i
const ICAO_TO_FA = { OKBK: 'KWI' }

function loadCivilianAirports() {
  try {
    const file = path.join(__dirname, '../cache/airports.csv')
    if (!fs.existsSync(file)) return []
    const lines = fs.readFileSync(file, 'utf8').trim().split('\n')
    const airports = []
    const seen = new Set()
    for (let i = 1; i < lines.length; i++) {
      const cols = lines[i].split(',')
      const type = (cols[4] || '').replace(/"/g, '').trim()
      if (type !== 'large_airport' && type !== 'medium_airport') continue
      const name = (cols[1] || '').replace(/"/g, '').trim()
      if (MILITARY_KEYWORDS.test(name)) continue
      const icao = (cols[3] || '').replace(/"/g, '').trim()
      const iata = (cols[2] || '').replace(/"/g, '').trim()
      if (!iata) continue
      const validIcao = /^[A-Z]{4}$/.test(icao)
      const key = icao
      const faCode = ICAO_TO_FA[icao] || (validIcao ? icao : iata || null)
      if (!faCode || seen.has(key)) continue
      seen.add(key)
      airports.push({ key, faCode, validIcao })
    }
    return airports
  } catch {
    return []
  }
}

// ─── CSV cache ──────────────────────────────────────────────────────────────

function saveAirspaceCache(statuses) {
  try {
    fs.writeFileSync(CACHE_FILE, toCsv(statuses), 'utf8')
  } catch (err) {
    log('Airspace', `Cache save error: ${err.message}`, 'warn')
  }
}

function loadAirspaceCache() {
  try {
    if (!fs.existsSync(CACHE_FILE)) return null
    const statuses = fromCsv(fs.readFileSync(CACHE_FILE, 'utf8'))
    if (Object.keys(statuses).length === 0) return null
    log('Airspace', `Loaded ${Object.keys(statuses).length} entries from cache`)
    return statuses
  } catch {
    return null
  }
}

// ─── FlightAware scraper ────────────────────────────────────────────────────

const FA_URL = 'https://www.flightaware.com/live/airport'
const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'

async function scrapeAirportFlights(faCode) {
  const res = await axios.get(`${FA_URL}/${faCode}`, {
    headers: { 'User-Agent': UA },
    timeout: 15000,
  })
  return readBoards(String(res.data))
}

// Run FlightAware scrapes with concurrency limit
async function scrapeWithConcurrency(entries, concurrency, delayMs) {
  const results = {}
  let idx = 0

  async function worker() {
    while (idx < entries.length) {
      const i = idx++
      const { key, faCode } = entries[i]
      try {
        results[key] = await scrapeAirportFlights(faCode)
      } catch {
        results[key] = null
      }
      if (delayMs > 0) await new Promise(r => setTimeout(r, delayMs))
    }
  }

  const workers = []
  for (let w = 0; w < Math.min(concurrency, entries.length); w++) {
    workers.push(worker())
  }
  await Promise.all(workers)
  return results
}

// ─── Public fetch function ──────────────────────────────────────────────────

let cachedStatus = loadAirspaceCache()

async function fetchAirspaceStatus() {
  const allIcao = loadIcaoCodes()
  if (allIcao.length === 0) {
    log('Airspace', 'No airports in cache — skipping', 'warn')
    return cachedStatus || {}
  }

  const statuses = {}
  for (const icao of allIcao) {
    statuses[icao] = judge(null, Date.now())
  }

  // ── FlightAware activity check (civilian airports only) ──
  const civilianAirports = loadCivilianAirports()
  for (const ap of civilianAirports) {
    if (!statuses[ap.key]) statuses[ap.key] = judge(null, Date.now())
  }
  log('Airspace', `FlightAware: checking ${civilianAirports.length} civilian airports (concurrency 5)`)

  const faResults = await scrapeWithConcurrency(civilianAirports, 5, 200)
  let faSuccess = 0

  for (const ap of civilianAirports) {
    const counts = faResults[ap.key]
    if (counts) faSuccess++
    statuses[ap.key] = judge(counts, Date.now())
  }

  cachedStatus = statuses

  // Save to CSV cache
  saveAirspaceCache(statuses)

  const count = name => Object.values(statuses).filter(s => s.status === name).length
  log('Airspace', `${Object.keys(statuses).length} airports | FA:${faSuccess}/${civilianAirports.length} | ${['OPEN', 'RESTRICTED', 'CLOSED', 'UNKNOWN'].map(n => `${count(n)} ${n}`).join(', ')}`)

  return cachedStatus
}

function getCachedAirspaceStatus() {
  return cachedStatus
}

module.exports = { fetchAirspaceStatus, getCachedAirspaceStatus }
