import test from 'node:test'
import assert from 'node:assert/strict'
import { decide } from '../scripts/watch.mjs'

const run = oks => oks.reduce(({ state, said }, ok) => { const r = decide(state, ok); return { state: r.state, said: [...said, r.say] } }, { state: undefined, said: [] }).said

test('한 번 실패로는 알리지 않고, 두 번 이어서 실패하면 한 번만 알린다', () => {
  assert.deepEqual(run([true, false, true, false]), [null, null, null, null])
  assert.deepEqual(run([false, false, false, false]), [null, 'down', null, null])
})
test('알린 뒤에 살아나면 한 번 알린다', () => {
  assert.deepEqual(run([false, false, true, true]), [null, 'down', 'up', null])
})
