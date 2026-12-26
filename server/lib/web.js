const express = require('express')

// 빌드한 화면(dist)을 자료 API 와 같은 주소로 내보낸다. dir 가 없으면 아무것도 하지 않는다.
function mountWeb(app, dir) {
  if (dir) app.use(express.static(dir, { dotfiles: 'ignore' }))
}

module.exports = { mountWeb }
