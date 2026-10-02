import { test } from 'node:test'
import assert from 'node:assert/strict'
import jpeg from 'jpeg-js'
import { cleanProof, readInput, fingerprint } from '../../supabase/functions/rcy-submit/proof.mjs'

const encoded = jpeg.encode(
  { data: new Uint8Array(64 * 64 * 4).fill(255), width: 64, height: 64 },
  70,
).data
const proofBase64 = Buffer.from(encoded).toString('base64')
const body = {
  teamId: 'team01',
  missionId: 'sports',
  requestId: 'request_number_123',
  note: '사진',
  proofBase64,
}
const request = (value) =>
  new Request('http://localhost', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(value),
  })

test('Anonymous input cannot choose score, status or overrun bounded body', async () => {
  assert.deepEqual(await readInput(request(body)), body)
  await assert.rejects(readInput(request({ ...body, awardedPoint: 5 })), /제출 내용/)
  await assert.rejects(readInput(request({ ...body, status: 'approved' })), /제출 내용/)
  await assert.rejects(readInput(request({ ...body, note: 'a'.repeat(1001) })), /설명/)
  await assert.rejects(
    readInput(request({ ...body, proofBase64: 'a'.repeat(300000) })),
    (e) => e.status === 413,
  )
  assert.notEqual(await fingerprint(body), await fingerprint({ ...body, teamId: 'team02' }))
})

test('Server fully decodes JPEG and strips metadata while rejecting malformed images', () => {
  const comment = Buffer.from('PRIVATE GPS COMMENT')
  const withComment = Buffer.concat([
    encoded.subarray(0, 2),
    Buffer.from([255, 254, 0, comment.length + 2]),
    comment,
    encoded.subarray(2),
  ])
  const clean = cleanProof(withComment.toString('base64'), jpeg)
  assert.equal(jpeg.decode(clean).width, 64)
  assert.equal(Buffer.from(clean).includes(comment), false)
  assert.throws(() => cleanProof(Buffer.from('not a photo').toString('base64'), jpeg))
  const bomb = Buffer.from(encoded)
  const sof = bomb.indexOf(Buffer.from([255, 192]))
  assert.ok(sof > 0)
  bomb[sof + 5] = 127
  bomb[sof + 6] = 255
  assert.throws(() => cleanProof(bomb.toString('base64'), jpeg), /크기/)
  assert.throws(() =>
    cleanProof(Buffer.concat([encoded, Buffer.from('payload')]).toString('base64'), jpeg),
  )
})
