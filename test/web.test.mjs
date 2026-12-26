// 서버 하나로 화면과 자료를 같이 보낸다.
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createRequire } from 'node:module'
const require = createRequire(new URL('../server/server.js', import.meta.url))
const express = require('express')
const { mountWeb } = require('./lib/web.js')

async function get(dir, url, use, opts) {
  const app = express()
  mountWeb(app, dir, opts)
  app.get('/', (_q, r) => r.json({ api: true }))
  app.get('/health', (_q, r) => r.json({ status: 'ok' }))
  const s = app.listen(0, '127.0.0.1')
  await new Promise(r => s.once('listening', r))
  try { const r = await fetch(`http://127.0.0.1:${s.address().port}${url}`); return use(r, await r.text()) } finally { s.close() }
}
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mesafe-'))
fs.writeFileSync(path.join(dir, 'index.html'), '<title>MESAFE</title>')
fs.writeFileSync(path.join(dir, '.env'), 'SECRET=1')
test.after(() => fs.rmSync(dir, { recursive: true }))

test('화면 폴더를 정하면 첫 주소는 화면이고 자료 주소는 그대로다', async () => {
  await get(dir, '/', (r, b) => assert.match(b, /MESAFE/))
  await get(dir, '/health', (r, b) => assert.equal(JSON.parse(b).status, 'ok'))
})
test('화면 폴더가 없으면 예전처럼 자료만 보낸다', async () => {
  await get(undefined, '/', (r, b) => assert.equal(JSON.parse(b).api, true))
})
test('점으로 시작하는 파일은 내보내지 않는다', async () => {
  await get(dir, '/.env', (r, b) => { assert.equal(r.status, 404); assert.doesNotMatch(b, /SECRET/) })
})

test('지도 주소를 정하면 지도는 그 주소에만 있고 첫 주소는 비워 둔다', async () => {
  await get(dir, '/map', (r, b) => assert.match(b, /MESAFE/), { mapPath: '/map' })
  await get(dir, '/', (r, b) => assert.equal(JSON.parse(b).api, true), { mapPath: '/map' })
})
