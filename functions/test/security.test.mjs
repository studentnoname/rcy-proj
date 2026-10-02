import { test } from 'node:test'
import assert from 'node:assert/strict'
import sharp from 'sharp'
import { cleanImage, nextPoint, publicRecord, requireKeys } from '../src/security.mjs'

test('server rejects forged MIME, truncated files, animation, excessive dimensions and missing photos', async () => {
  await assert.rejects(cleanImage(Buffer.from('plain text').toString('base64'), 'image/png'))
  await assert.rejects(cleanImage('', 'image/png'))
  const png = await sharp({ create: { width: 2, height: 2, channels: 3, background: '#667744' } })
    .png()
    .toBuffer()
  await assert.rejects(cleanImage(png.subarray(0, 24).toString('base64'), 'image/png'))
  await assert.rejects(cleanImage(png.toString('base64'), 'image/jpeg'))
  const wide = await sharp({ create: { width: 8001, height: 1, channels: 3, background: 'white' } })
    .png()
    .toBuffer()
  await assert.rejects(cleanImage(wide.toString('base64'), 'image/png'))
  const blue = await sharp({ create: { width: 2, height: 2, channels: 3, background: 'blue' } })
    .png()
    .toBuffer()
  const animated = await sharp([png, blue], { join: { animated: true } })
    .gif({ loop: 0, delay: [100, 100] })
    .toBuffer()
  assert.equal((await sharp(animated).metadata()).pages, 2)
  await assert.rejects(cleanImage(animated.toString('base64'), 'image/gif'))
})
test('server rewrites real photos and removes EXIF metadata', async () => {
  const input = await sharp({ create: { width: 8, height: 6, channels: 3, background: '#667744' } })
    .withMetadata({ orientation: 6 })
    .jpeg()
    .toBuffer()
  const result = await cleanImage(input.toString('base64'), 'image/jpeg')
  const meta = await sharp(result.bytes).metadata()
  assert.equal(meta.format, 'jpeg')
  assert.equal(meta.width, 6)
  assert.equal(meta.height, 8)
  assert.equal(meta.exif, undefined)
})
test('public record never returns evidence, internal storage path or reviewer identity', () => {
  const item = {
    id: 's',
    teamId: 't',
    missionId: 'm',
    status: 'pending',
    submittedAt: 'now',
    note: 'private',
    proofPath: 'private/photo',
    reviewedBy: 'admin',
    awardedPoint: 999,
  }
  assert.deepEqual(publicRecord(item), {
    id: 's',
    teamId: 't',
    missionId: 'm',
    status: 'pending',
    submittedAt: 'now',
  })
})
test('server score and request allowlist reject client-chosen approval fields', () => {
  assert.equal(nextPoint({ basePoint: 4 }, false), 4)
  assert.equal(nextPoint({ basePoint: 4 }, true), 1)
  assert.throws(() => nextPoint({ basePoint: 99 }, false))
  assert.throws(() => requireKeys({ action: 'approve', awardedPoint: 99 }, ['action']))
})
