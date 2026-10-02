import test from 'node:test'
import assert from 'node:assert/strict'
import { cachedRead, versionedRead, limitConcurrent } from '../src/capacity.mjs'

test('200 simultaneous catalog reads share one fetch and refresh after expiry', async () => {
  let calls = 0,
    clock = 0
  const read = cachedRead(
    async () => ({ revision: ++calls }),
    60_000,
    () => clock,
  )
  const first = await Promise.all(Array.from({ length: 200 }, () => read()))
  assert.equal(calls, 1)
  assert(first.every((value) => value === first[0]))
  clock = 60_001
  assert.equal((await read()).revision, 2)
})
test('a failed catalog load does not stay cached', async () => {
  let calls = 0
  const read = cachedRead(async () => {
    if (++calls === 1) throw new Error('offline')
    return []
  }, 60_000)
  await assert.rejects(read(), /offline/)
  assert.deepEqual(await read(), [])
})
test('public snapshots coalesce 200 readers and discard old versions and failures', async () => {
  let calls = 0
  const read = versionedRead(async () => ({ count: ++calls }))
  const values = await Promise.all(Array.from({ length: 200 }, () => read('v1')))
  assert.equal(calls, 1)
  assert(values.every((value) => value === values[0]))
  assert.equal((await read('v2')).count, 2)
  assert.equal((await read('v3')).count, 3)
  assert.equal((await read('v1')).count, 4)
  let failed = true
  const retry = versionedRead(async () => {
    if (failed) {
      failed = false
      throw new Error('offline')
    }
    return 'ok'
  })
  await assert.rejects(retry('v1'), /offline/)
  assert.equal(await retry('v1'), 'ok')
})
test('image work stays bounded and a failure releases the next waiting request', async () => {
  let active = 0,
    peak = 0
  const run = limitConcurrent(2, async (i) => {
    active++
    peak = Math.max(peak, active)
    await new Promise((resolve) => setTimeout(resolve, 2))
    active--
    if (i === 3) throw new Error('invalid image')
    return i
  })
  const results = await Promise.allSettled(Array.from({ length: 20 }, (_, i) => run(i)))
  assert.equal(peak, 2)
  assert.equal(results.filter((item) => item.status === 'fulfilled').length, 19)
  assert.equal(await run(21), 21)
})
