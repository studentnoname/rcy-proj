import { randomUUID } from 'node:crypto'
import assert from 'node:assert/strict'
import { writeFile, mkdir } from 'node:fs/promises'
import { initializeApp } from 'firebase-admin/app'
import { getAuth } from 'firebase-admin/auth'
import { getFirestore } from 'firebase-admin/firestore'
import { getStorage } from 'firebase-admin/storage'
import sharp from 'sharp'
import { CAPACITY } from '../src/capacity.mjs'
import { hash } from '../src/security.mjs'
import { setTimeout as delay } from 'node:timers/promises'

// Explicit loopback + demo project; never uses production credentials or data.
process.env.FIREBASE_AUTH_EMULATOR_HOST = '127.0.0.1:9099'
process.env.FIRESTORE_EMULATOR_HOST = '127.0.0.1:8080'
process.env.FIREBASE_STORAGE_EMULATOR_HOST = '127.0.0.1:9199'
const projectId = 'demo-rcy-local',
  storageBucket = `${projectId}.appspot.com`
initializeApp({ projectId, storageBucket })
const db = getFirestore(),
  auth = getAuth(),
  storage = getStorage()
const scope = `verify-${randomUUID()}`,
  temporaryUsers = [],
  submissionIds = []
const teamId = scope,
  missionId = scope
const results = []
async function call(name, data, token) {
  const response = await fetch(`http://127.0.0.1:5001/${projectId}/asia-northeast3/${name}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify({ data }),
  })
  return { status: response.status, ...(await response.json()) }
}
async function login(user) {
  const response = await fetch(
    'http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=demo-api-key',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: user.email, password: user.password, returnSecureToken: true }),
    },
  )
  const value = await response.json()
  assert.ok(value.idToken)
  return value.idToken
}
try {
  await db.doc(`teams/${teamId}`).create({ id: teamId, name: '자동 검증 전용 조' })
  await db.doc(`missions/${missionId}`).create({
    id: missionId,
    title: '자동 검증 전용 미션',
    description: '',
    basePoint: 4,
    repeatPoint: 1,
    category: '활동형',
  })
  const password = randomUUID() + '!'
  const administrator = await auth.createUser({ email: `${scope}@admins.rcy.invalid`, password })
  temporaryUsers.push(administrator.uid)
  await auth.setCustomUserClaims(administrator.uid, { admin: true })
  const token = await login({ email: administrator.email, password })
  const ordinary = await auth.createUser({ email: `ordinary-${scope}@example.invalid`, password })
  temporaryUsers.push(ordinary.uid)
  const ordinaryToken = await login({ email: ordinary.email, password })
  for (const name of ['adminSession', 'reviewQueue', 'proofImage', 'reviewMission']) {
    assert.equal((await call(name, { submissionId: 'missing', action: 'approve' })).status, 403)
    assert.equal(
      (await call(name, { submissionId: 'missing', action: 'approve' }, ordinaryToken)).status,
      403,
    )
  }
  results.push('비로그인 및 관리자 권한 없는 계정의 관리자 API 4개 차단')
  const proof = await sharp({ create: { width: 2, height: 2, channels: 3, background: '#667744' } })
    .png()
    .toBuffer()
  const input = () => ({
    teamId,
    missionId,
    requestId: randomUUID(),
    note: '<img src=x onerror=alert(1)> 비공개 설명',
    proofBase64: proof.toString('base64'),
    proofType: 'image/png',
  })
  const firstInput = input()
  const first = await call('submitMission', firstInput)
  assert.equal(first.status, 200, JSON.stringify(first))
  submissionIds.push(first.result.id)
  assert.equal(first.result.status, 'pending')
  assert.equal(first.result.awardedPoint, undefined)
  assert.equal(first.result.note, undefined)
  assert.equal((await call('submitMission', firstInput)).result.id, first.result.id)
  assert.equal((await call('submitMission', { ...firstInput, note: 'changed' })).status, 409)
  const second = await call('submitMission', input())
  assert.equal(second.status, 200, JSON.stringify(second))
  submissionIds.push(second.result.id)
  results.push('로그인 없는 사진 제출, 동일 요청 재전송 한 건, 내용 변조 재사용 거절')
  const rejectedForgery = await call('submitMission', {
    ...input(),
    status: 'approved',
    awardedPoint: 99,
  })
  assert.equal(rejectedForgery.status, 400)
  assert.equal(
    (
      await call('submitMission', {
        ...input(),
        proofBase64: Buffer.from('text').toString('base64'),
      })
    ).status,
    400,
  )
  results.push('직접 요청의 승인 필드 주입 및 MIME 위조 차단')
  const publicData = await call('publicSubmissions', {})
  const visible = publicData.result.submissions.find((item) => item.id === first.result.id)
  const unchanged = await call('publicSubmissions', { version: publicData.result.version })
  assert.equal(unchanged.result.version, publicData.result.version)
  assert.equal(unchanged.result.submissions, undefined)
  assert.equal((await call('publicSubmissions', { version: 42 })).status, 400)
  for (const key of ['note', 'proofPath', 'proofUrl', 'reviewedBy'])
    assert.equal(visible[key], undefined)
  const image = await call('proofImage', { submissionId: first.result.id }, token)
  assert.equal(image.status, 200)
  assert.equal((await sharp(Buffer.from(image.result.base64, 'base64')).metadata()).format, 'jpeg')
  const privateDoc = await db.doc(`submissions/${first.result.id}`).get()
  const directDB = await fetch(
    `http://127.0.0.1:8080/v1/projects/${projectId}/databases/(default)/documents/submissions/${first.result.id}`,
  )
  assert.equal(directDB.status, 403)
  const directStorage = await fetch(
    `http://127.0.0.1:9199/v0/b/${storageBucket}/o/${encodeURIComponent(privateDoc.data().proofPath)}?alt=media`,
  )
  assert.equal(directStorage.status, 403)
  results.push(
    '공개 응답의 인증 자료 제외, 직접 Firestore/Storage 읽기 거절, 관리자만 정제 사진 조회',
  )
  const approvals = await Promise.all(
    submissionIds.map((submissionId) =>
      call('reviewMission', { submissionId, action: 'approve' }, token),
    ),
  )
  approvals.forEach((result) => assert.equal(result.status, 200, JSON.stringify(result)))
  assert.deepEqual(approvals.map((result) => result.result.awardedPoint).sort(), [1, 4])
  assert.equal(
    (await call('reviewMission', { submissionId: first.result.id, action: 'approve' }, token))
      .status,
    400,
  )
  results.push('서로 다른 인증의 동시 승인 시 4점+1점, 재승인 차단')
  const reviewedPublic = await call('publicSubmissions', { version: publicData.result.version })
  assert.notEqual(reviewedPublic.result.version, publicData.result.version)
  assert.equal(
    reviewedPublic.result.submissions.find((item) => item.id === first.result.id).status,
    'approved',
  )
  const third = await call('submitMission', input())
  assert.equal(third.status, 200, JSON.stringify(third))
  submissionIds.push(third.result.id)
  const submittedPublic = await call('publicSubmissions', {
    version: reviewedPublic.result.version,
  })
  assert.equal(
    submittedPublic.result.submissions.find((item) => item.id === third.result.id).status,
    'pending',
  )
  assert.equal(
    (await call('reviewMission', { submissionId: third.result.id, action: 'reject' }, token))
      .status,
    400,
  )
  const rejected = await call(
    'reviewMission',
    { submissionId: third.result.id, action: 'reject', reason: '재촬영 필요' },
    token,
  )
  assert.equal(rejected.status, 200)
  assert.equal(rejected.result.awardedPoint, undefined)
  const rejectedPublic = await call('publicSubmissions', {
    version: submittedPublic.result.version,
  })
  assert.equal(
    rejectedPublic.result.submissions.find((item) => item.id === third.result.id).status,
    'rejected',
  )
  results.push('변경 없는 조회는 버전만 응답, 제출·승인·반려 후 버전과 공개 기록 갱신')
  const audit = await db
    .collection('reviewAudit')
    .where('submissionId', '==', third.result.id)
    .get()
  assert.equal(audit.docs[0].data().reviewedBy, administrator.uid)
  assert.equal(audit.docs[0].data().reason, '재촬영 필요')
  await auth.setCustomUserClaims(administrator.uid, { admin: false })
  assert.equal((await call('reviewQueue', {}, token)).status, 403)
  results.push('반려 사유 필수·심사자 감사 기록·기존 토큰의 관리자 권한 회수 반영')
  // Exercise the real boundary without sending 240 unnecessary invalid photos on every CI run.
  // Leave enough time to test both requests in the same minute and prime its counter.
  if (Date.now() % 60_000 > 50_000) await delay(60_000 - (Date.now() % 60_000) + 50)
  const invalid = () =>
    call('submitMission', { ...input(), proofBase64: Buffer.from('text').toString('base64') })
  assert.equal((await invalid()).status, 400)
  const limitCandidates = await Promise.all(
    ['127.0.0.1', '::ffff:127.0.0.1', '::1', 'unknown'].map((ip) =>
      db
        .doc(
          `requestLimits/${hash(`local-emulator-only:${ip}:${Math.floor(Date.now() / 60_000)}`)}`,
        )
        .get(),
    ),
  )
  const limitRef = limitCandidates.find((item) => item.exists)?.ref
  assert(limitRef, 'Expected loopback rate limit document')
  const savedLimit = await limitRef.get()
  assert(savedLimit.exists, 'Expected loopback rate limit document')
  try {
    await limitRef.update({ count: CAPACITY.attemptsPerIpMinute - 1 })
    assert.equal((await invalid()).status, 400)
    assert.equal((await invalid()).status, 429)
  } finally {
    await limitRef.set(savedLimit.data())
  }
  results.push('직접 API 반복 호출도 서버에서 429로 제한')
  await mkdir('artifacts/local-flow', { recursive: true })
  await writeFile(
    'artifacts/local-flow/security-api-results.json',
    JSON.stringify({ verifiedAt: new Date().toISOString(), passed: results }, null, 2),
  )
  console.log(results.join('\n'))
} finally {
  // Only remove exact documents/accounts created by this run. Existing user/demo records are preserved.
  for (const id of submissionIds) {
    const ref = db.doc(`submissions/${id}`),
      item = await ref.get()
    if (item.data()?.teamId === teamId) {
      if (item.data()?.proofPath)
        await storage.bucket().file(item.data().proofPath).delete({ ignoreNotFound: true })
      await ref.delete()
      await db.doc(`uploadRequests/${id}`).delete()
      const audits = await db.collection('reviewAudit').where('submissionId', '==', id).get()
      for (const audit of audits.docs) await audit.ref.delete()
    }
  }
  await db.doc(`teams/${teamId}`).delete()
  await db.doc(`missions/${missionId}`).delete()
  await db.doc(`reviewLocks/${teamId}`).delete()
  for (const uid of temporaryUsers) await auth.deleteUser(uid)
  await db.doc('publicState/submissions').set({ version: randomUUID() })
}
