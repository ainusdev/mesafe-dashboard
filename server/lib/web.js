const path = require('path')
const express = require('express')

// 빌드한 화면(dist)을 자료 API 와 같은 주소로 내보낸다. dir 가 없으면 아무것도 하지 않는다.
// mapPath 를 주면 지도 화면은 그 주소에만 두고 첫 주소는 다른 화면에 맡긴다.
function mountWeb(app, dir, { mapPath } = {}) {
  if (!dir) return
  if (mapPath) app.get(mapPath, (_req, res) => res.sendFile(path.resolve(dir, 'index.html')))
  app.use(express.static(dir, { dotfiles: 'ignore', index: mapPath ? false : 'index.html' }))
}

module.exports = { mountWeb }
