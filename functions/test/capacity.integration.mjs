import assert from 'node:assert/strict'
import { randomUUID, randomBytes } from 'node:crypto'
import { mkdir, writeFile } from 'node:fs/promises'
import { performance } from 'node:perf_hooks'
import { initializeApp, deleteApp, getApps } from 'firebase-admin/app'
import { createRequire } from 'node:module'
import { once } from 'node:events'
import { limitConcurrent } from '../src/capacity.mjs'
import { getFirestore } from 'firebase-admin/firestore'
import { getStorage } from 'firebase-admin/storage'
import sharp from 'sharp'

// Only loopback emulators: this test never loads cloud credentials or production configuration.
process.env.FIRESTORE_EMULATOR_HOST = '127.0.0.1:8080'
process.env.FIREBASE_STORAGE_EMULATOR_HOST = '127.0.0.1:9199'
process.env.FIREBASE_AUTH_EMULATOR_HOST = '127.0.0.1:9099'
process.env.GCLOUD_PROJECT = 'demo-rcy-local'
process.env.FIREBASE_CONFIG = JSON.stringify({
  projectId: 'demo-rcy-local',
  storageBucket: 'demo-rcy-local.appspot.com',
})
process.env.FUNCTIONS_EMULATOR = 'true'
await fetch('http://127.0.0.1:8080/', { signal: AbortSignal.timeout(3000) }).catch(() => {
  throw new Error(
    'Local Firestore is unavailable. Start npm run emulators before the capacity test.',
  )
})
const app = initializeApp(
  {
    projectId: 'demo-rcy-local',
    storageBucket: 'demo-rcy-local.appspot.com',
  },
  'capacity-fixtures',
)
// Reuse the SDK's Express dependency and actual callable exports in one bounded process.
// The CLI emulator otherwise starts a separate process for every busy request.
const require = createRequire(import.meta.url)
const sdkRequire = createRequire(require.resolve('firebase-functions'))
const express = sdkRequire('express')
const handlers = await import('../src/index.mjs')
const serverApp = express()
serverApp.use(express.json({ limit: '15mb' }))
const jobs = new Set()
for (const name of ['catalog', 'publicSubmissions', 'submitMission']) {
  const invoke = limitConcurrent(name === 'submitMission' ? 2 : 4, (req, res) =>
    handlers[name](req, res),
  )
  serverApp.post(`/${name}`, (req, res) => {
    const job = invoke(req, res)
    jobs.add(job)
    job
      .catch(() => {
        if (!res.headersSent) res.status(500).end()
      })
      .finally(() => jobs.delete(job))
  })
}
const httpServer = serverApp.listen(0, '127.0.0.1')
await once(httpServer, 'listening')
const apiBase = `http://127.0.0.1:${httpServer.address().port}`
const db = getFirestore(app),
  storage = getStorage(app)
const scope = `load-${randomUUID()}`
const refs = [],
  uploadIds = []
const report = {
  environment:
    'one bounded HTTP process running actual callable handlers + local Firestore/Storage',
  virtualViewers: 200,
  simultaneousUploads: 20,
  stages: [],
}
async function call(name, data) {
  const response = await fetch(`${apiBase}/${name}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ data }),
    signal: AbortSignal.timeout(90_000),
  })
  const text = await response.text()
  return { status: response.status, bytes: Buffer.byteLength(text), value: JSON.parse(text) }
}
async function stage(name, count, task) {
  const start = performance.now()
  const outcomes = await Promise.all(
    Array.from({ length: count }, async (_, i) => {
      const begin = performance.now()
      try {
        const response = await task(i)
        return { ms: performance.now() - begin, status: response.status, bytes: response.bytes }
      } catch (error) {
        return { ms: performance.now() - begin, status: 0, error: error.message, bytes: 0 }
      }
    }),
  )
  const times = outcomes.map((outcome) => outcome.ms).sort((a, b) => a - b)
  const result = {
    name,
    requests: count,
    successful: outcomes.filter((outcome) => outcome.status === 200).length,
    p50Ms: Math.round(times[Math.floor(count * 0.5)]),
    p95Ms: Math.round(times[Math.min(count - 1, Math.ceil(count * 0.95) - 1)]),
    totalMs: Math.round(performance.now() - start),
    responseBytes: outcomes.reduce((sum, outcome) => sum + outcome.bytes, 0),
    failures: outcomes.filter((outcome) => outcome.status !== 200),
  }
  report.stages.push(result)
  console.log(JSON.stringify(result))
  assert.equal(result.successful, count, `${name}: requests failed`)
}
try {
  const existing = await db.collection('submissions').count().get()
  const seedCount = Math.max(0, 4000 - existing.data().count - 20)
  assert(seedCount <= 4000)
  await db.doc(`teams/${scope}`).create({ id: scope, name: '부하 검증 전용 조' })
  await db.doc(`missions/${scope}`).create({
    id: scope,
    title: '부하 검증',
    description: '',
    category: '활동형',
    basePoint: 4,
    repeatPoint: 1,
  })
  for (let start = 0; start < seedCount; start += 400) {
    const batch = db.batch()
    for (let i = start; i < Math.min(seedCount, start + 400); i++) {
      const ref = db.doc(`submissions/${scope}-${i}`)
      refs.push(ref)
      batch.create(ref, {
        id: ref.id,
        teamId: scope,
        missionId: scope,
        status: 'approved',
        awardedPoint: 1,
        submittedAt: new Date().toISOString(),
      })
    }
    await batch.commit()
  }
  await db.doc('publicState/submissions').set({ version: randomUUID() })
  // A noisy 1.9MP JPEG approximates meaningful photo processing, unlike a tiny solid-color fixture.
  const photo = await sharp(randomBytes(1600 * 1200 * 3), {
    raw: { width: 1600, height: 1200, channels: 3 },
  })
    .jpeg({ quality: 85 })
    .toBuffer()
  report.uploadBytesEach = photo.length
  const proofBase64 = photo.toString('base64')
  await stage('20 concurrent photo submissions, shared IP', 20, async () => {
    const response = await call('submitMission', {
      teamId: scope,
      missionId: scope,
      requestId: randomUUID(),
      note: scope,
      proofBase64,
      proofType: 'image/jpeg',
    })
    if (response.value.result?.id) uploadIds.push(response.value.result.id)
    return response
  })
  report.publicRecords = (await db.collection('submissions').count().get()).data().count
  await stage('200 concurrent catalog requests', 200, () => call('catalog', {}))
  await stage('200 concurrent initial public snapshots', 200, () =>
    call('publicSubmissions', { version: null }),
  )
  const snapshot = await call('publicSubmissions', { version: null })
  const version = snapshot.value.result.version
  await stage('200 concurrent unchanged polls', 200, async () => {
    const response = await call('publicSubmissions', { version })
    assert.equal(response.value.result?.submissions, undefined)
    return response
  })
} finally {
  await Promise.allSettled([...jobs])
  // Delete only records/photos created for this unique scope, even after a partial failure.
  const uploaded = await db.collection('submissions').where('teamId', '==', scope).get()
  for (const doc of uploaded.docs) {
    if (doc.data().proofPath)
      await storage.bucket().file(doc.data().proofPath).delete({ ignoreNotFound: true })
    if (!refs.some((ref) => ref.id === doc.id)) refs.push(doc.ref)
    if (doc.data().proofPath) refs.push(db.doc(`uploadRequests/${doc.id}`))
  }
  refs.push(
    db.doc(`teams/${scope}`),
    db.doc(`missions/${scope}`),
    db.doc(`budgets/team-${scope}-${new Date().toISOString().slice(0, 10)}`),
  )
  for (let start = 0; start < refs.length; start += 400) {
    const batch = db.batch()
    refs.slice(start, start + 400).forEach((ref) => batch.delete(ref))
    await batch.commit()
  }
  await db.doc('publicState/submissions').set({ version: randomUUID() })
  report.cleaned = true
  report.verifiedAt = new Date().toISOString()
  await mkdir('artifacts/optimization', { recursive: true })
  await writeFile('artifacts/optimization/capacity-200.json', JSON.stringify(report, null, 2))
  httpServer.closeAllConnections()
  await new Promise((resolve) => httpServer.close(resolve))
  await Promise.all(getApps().map((app) => deleteApp(app)))
}
