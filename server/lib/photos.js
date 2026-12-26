// 지도 바탕 사진(NASA). 처음 한 번만 받아 두고 다시 쓴다. 못 받으면 503 이고 화면은 바탕색으로 보인다.
const fs = require('fs')
const path = require('path')
const axios = require('axios')
const { log } = require('./logger')
const { HOME, WAYS, WORLD, BOARD, viewOf, photoUrl } = require('./map')
const { sharpScale } = require('../data/board.json')
const COUNTRIES = require('../data/countries.json')
const download = url => axios.get(url, { responseType: 'arraybuffer', timeout: 60000, headers: { 'User-Agent': 'mesafe-dashboard' } }).then(r => Buffer.from(r.data))
const isJpeg = b => b.length > 5000 && b[0] === 255 && b[1] === 216

function mountPhotos(app, { dir = path.join(__dirname, '..', 'cache', 'photos'), get = download } = {}) {
  const views = Object.fromEntries([HOME, WAYS, WORLD, BOARD, { ...BOARD, key: 'board-xl', scale: sharpScale }, ...COUNTRIES.map(viewOf)].map(v => [v.key, v])), busy = new Map()
  const load = (view, kind) => {
    const file = path.join(dir, `${view.key}-${kind}.jpg`)
    if (fs.existsSync(file)) return Promise.resolve(file)
    if (!busy.has(file)) busy.set(file, get(photoUrl(view, kind)).then(b => { if (!isJpeg(b)) throw new Error('not a photo'); fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(`${file}.part`, b); fs.renameSync(`${file}.part`, file); return file }).finally(() => busy.delete(file)))
    return busy.get(file)
  }
  app.get('/photo/:name', async (req, res) => {
    const m = /^([a-z-]+)-(day|night)\.jpg$/.exec(req.params.name), view = m && Object.hasOwn(views, m[1]) && views[m[1]]
    if (!view) return res.status(404).end()
    try { const file = await load(view, m[2]); res.sendFile(file, { maxAge: 30 * 864e5 }) } catch (e) { log('Photo', `${req.params.name}: ${e.message}`, 'warn'); res.status(503).set('Cache-Control', 'no-store').end() }
  })
}
module.exports = { mountPhotos }
