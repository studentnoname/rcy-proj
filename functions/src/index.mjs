import { randomUUID } from 'node:crypto'
import { initializeApp } from 'firebase-admin/app'
import { getAuth } from 'firebase-admin/auth'
import { getFirestore, Timestamp } from 'firebase-admin/firestore'
import { getStorage } from 'firebase-admin/storage'
import { onCall, HttpsError } from 'firebase-functions/v2/https'
import { defineSecret } from 'firebase-functions/params'
import { setGlobalOptions } from 'firebase-functions/v2'
import { cleanImage, hash, identifier, nextPoint, publicRecord, requireKeys } from './security.mjs'
import { CAPACITY, cachedRead, versionedRead, limitConcurrent } from './capacity.mjs'

initializeApp()
const db = getFirestore()
const bucket = () => getStorage().bucket()
const local = process.env.FUNCTIONS_EMULATOR === 'true'
const rateSalt = defineSecret('RATE_LIMIT_SALT')
setGlobalOptions({
  region: 'asia-northeast3',
  maxInstances: 5,
  concurrency: 4,
  memory: '512MiB',
  timeoutSeconds: 60,
})
const options = { enforceAppCheck: !local }

async function admin(request) {
  if (!request.auth || request.auth.token.admin !== true)
    throw new HttpsError('permission-denied', '관리자 로그인이 필요합니다.')
  const user = await getAuth().getUser(request.auth.uid)
  const validAfter = Math.floor(Date.parse(user.tokensValidAfterTime || '1970-01-01') / 1000)
  if (
    user.disabled ||
    user.customClaims?.admin !== true ||
    Number(request.auth.token.auth_time) < validAfter
  )
    throw new HttpsError('permission-denied', '관리자 권한이 만료되었습니다. 다시 로그인해 주세요.')
  return user
}

export const adminSession = onCall(options, async (request) => {
  const user = await admin(request)
  return { id: user.uid, username: user.displayName || user.email.split('@')[0] }
})
const readCatalog = cachedRead(async () => {
  const [teams, missions] = await Promise.all([
    db.collection('teams').get(),
    db.collection('missions').get(),
  ])
  return {
    teams: teams.docs.map((doc) => doc.data()),
    missions: missions.docs.map((doc) => doc.data()),
  }
}, 60_000)
export const catalog = onCall(options, readCatalog)
const readPublicSnapshot = versionedRead(() => {
  return db.runTransaction(
    async (tx) => {
      const state = await tx.get(db.doc('publicState/submissions'))
      const version = state.data()?.version || 'initial'
      const records = await tx.get(
        db
          .collection('submissions')
          .select(
            'id',
            'teamId',
            'missionId',
            'status',
            'submittedAt',
            'reviewedAt',
            'awardedPoint',
          ),
      )
      return { version, submissions: records.docs.map((doc) => publicRecord(doc.data())) }
    },
    { readOnly: true },
  )
})
export const publicSubmissions = onCall(options, async (request) => {
  requireKeys(request.data, ['version'])
  const knownVersion = request.data.version
  if (knownVersion != null && (typeof knownVersion !== 'string' || knownVersion.length > 64))
    throw new HttpsError('invalid-argument', '조회 버전을 확인해 주세요.')
  const state = await db.doc('publicState/submissions').get()
  const version = state.data()?.version || 'initial'
  if (knownVersion === version) return { version }
  // Share complete public snapshots across visitors. Marker and records come from one transaction.
  return readPublicSnapshot(version)
})
export const reviewQueue = onCall(options, async (request) => {
  await admin(request)
  const records = await db.collection('submissions').where('status', '==', 'pending').get()
  return records.docs.map((doc) => {
    const item = doc.data()
    return { ...publicRecord(item), note: item.note || '', hasProof: !!item.proofPath }
  })
})
export const proofImage = onCall(options, async (request) => {
  await admin(request)
  requireKeys(request.data, ['submissionId'])
  const record = await db.doc(`submissions/${identifier(request.data.submissionId)}`).get()
  const path = record.data()?.proofPath
  if (!path) throw new HttpsError('not-found', '인증 사진이 없습니다.')
  const [bytes] = await bucket().file(path).download()
  return { base64: bytes.toString('base64'), mime: 'image/jpeg' }
})

async function consumeAttempt(ip) {
  const salt = local ? 'local-emulator-only' : rateSalt.value()
  if (!salt || salt.length < 16)
    throw new HttpsError('failed-precondition', '서버 제출 설정이 필요합니다.')
  const minute = Math.floor(Date.now() / 60_000)
  const ref = db.doc(`requestLimits/${hash(`${salt}:${ip}:${minute}`)}`)
  await db.runTransaction(async (tx) => {
    const value = await tx.get(ref)
    const count = value.data()?.count || 0
    if (count >= CAPACITY.attemptsPerIpMinute)
      throw new HttpsError('resource-exhausted', '잠시 제출이 많아요. 1분 후 다시 시도해 주세요.')
    tx.set(ref, { count: count + 1, expiresAt: Timestamp.fromMillis(Date.now() + 86400_000) })
  })
  return hash(`${salt}:${ip}`)
}

// Serialize quota reservations within each instance; Firestore transactions still protect
// quotas across instances and preserve the hard event count/byte limits.
const reserveQuota = limitConcurrent(1, (work) => db.runTransaction(work))
export const submitMission = onCall(
  {
    ...options,
    secrets: local ? [] : [rateSalt],
    memory: '1GiB',
    concurrency: 2,
    maxInstances: 10,
  },
  limitConcurrent(2, async (request) => {
    requireKeys(request.data, [
      'teamId',
      'missionId',
      'requestId',
      'note',
      'proofBase64',
      'proofType',
    ])
    const {
      teamId: rawTeam,
      missionId: rawMission,
      requestId,
      note = '',
      proofBase64,
      proofType,
    } = request.data
    const teamId = identifier(rawTeam),
      missionId = identifier(rawMission)
    if (
      typeof requestId !== 'string' ||
      !/^[0-9a-f-]{36}$/i.test(requestId) ||
      typeof note !== 'string' ||
      note.length > 1000
    )
      throw new HttpsError('invalid-argument', '인증 요청이나 설명을 확인해 주세요.')
    const ipKey = await consumeAttempt(request.rawRequest.ip || 'unknown')
    const image = await cleanImage(proofBase64, proofType)
    const fingerprint = hash(JSON.stringify([teamId, missionId, note.trim(), image.originalHash]))
    const id = hash(requestId),
      claimRef = db.doc(`uploadRequests/${id}`),
      submissionRef = db.doc(`submissions/${id}`)
    const now = Date.now(),
      day = new Date(now).toISOString().slice(0, 10)
    const budgets = [
      {
        ref: db.doc(`budgets/ip-${ipKey}-${day}`),
        count: CAPACITY.submissionsPerIpDay,
        bytes: CAPACITY.bytesPerIpDay,
      },
      {
        ref: db.doc(`budgets/team-${teamId}-${day}`),
        count: CAPACITY.submissionsPerTeamDay,
        bytes: CAPACITY.bytesPerTeamDay,
      },
      {
        ref: db.doc('budgets/event-total'),
        count: CAPACITY.submissionsPerEvent,
        bytes: CAPACITY.bytesPerEvent,
      },
    ]
    const owner = randomUUID()
    const existing = await reserveQuota(async (tx) => {
      const [claim, saved, team, mission, ...usage] = await Promise.all([
        tx.get(claimRef),
        tx.get(submissionRef),
        tx.get(db.doc(`teams/${teamId}`)),
        tx.get(db.doc(`missions/${missionId}`)),
        ...budgets.map((item) => tx.get(item.ref)),
      ])
      if (!team.exists || !mission.exists)
        throw new HttpsError('not-found', '조 또는 미션을 찾을 수 없습니다.')
      if (claim.exists && claim.data().fingerprint !== fingerprint)
        throw new HttpsError('already-exists', '같은 요청으로 다른 내용을 보낼 수 없습니다.')
      if (saved.exists) return publicRecord(saved.data())
      if (claim.data()?.state === 'uploading' && claim.data().until > now)
        throw new HttpsError('aborted', '사진을 저장하고 있어요. 잠시 후 다시 시도해 주세요.')
      for (const [i, item] of budgets.entries()) {
        const used = usage[i].data() || {}
        if ((used.count || 0) >= item.count || (used.bytes || 0) + image.bytes.length > item.bytes)
          throw new HttpsError(
            'resource-exhausted',
            '오늘의 제출 또는 보관 한도에 도달했어요. 관리자에게 문의해 주세요.',
          )
      }
      tx.set(claimRef, { fingerprint, owner, state: 'uploading', until: now + 120_000 })
      budgets.forEach((item, i) =>
        tx.set(item.ref, {
          count: (usage[i].data()?.count || 0) + 1,
          bytes: (usage[i].data()?.bytes || 0) + image.bytes.length,
        }),
      )
      return null
    })
    if (existing) return existing
    const proofPath = `proofs/${id}/${owner}.jpg`
    try {
      await bucket()
        .file(proofPath)
        .save(image.bytes, {
          resumable: false,
          metadata: { contentType: 'image/jpeg', cacheControl: 'private, no-store' },
        })
      const record = {
        id,
        teamId,
        missionId,
        status: 'pending',
        submittedAt: new Date().toISOString(),
        note: note.trim(),
        proofPath,
      }
      await db.runTransaction(async (tx) => {
        const claim = await tx.get(claimRef)
        if (claim.data()?.owner !== owner) throw new HttpsError('aborted', '다시 시도해 주세요.')
        tx.create(submissionRef, record)
        tx.update(claimRef, { state: 'complete' })
        tx.set(db.doc('publicState/submissions'), { version: randomUUID() })
      })
      return publicRecord(record)
    } catch (error) {
      // Unique upload paths prevent a failed retry from deleting another request's winning image.
      await bucket()
        .file(proofPath)
        .delete({ ignoreNotFound: true })
        .catch(() => {})
      await db
        .runTransaction(async (tx) => {
          const claim = await tx.get(claimRef)
          if (claim.data()?.owner === owner && claim.data()?.state !== 'complete')
            tx.update(claimRef, { state: 'failed', until: 0 })
        })
        .catch(() => {})
      throw error instanceof HttpsError
        ? error
        : new HttpsError('internal', '사진을 저장하지 못했어요. 다시 시도해 주세요.')
    }
  }),
)

export const reviewMission = onCall(options, async (request) => {
  const user = await admin(request)
  requireKeys(request.data, ['submissionId', 'action', 'reason'])
  const { action, reason = '' } = request.data
  if (
    !['approve', 'reject'].includes(action) ||
    typeof reason !== 'string' ||
    reason.length > 300 ||
    (action === 'reject' && !reason.trim())
  )
    throw new HttpsError('invalid-argument', '반려 사유를 300자 이내로 남겨 주세요.')
  const ref = db.doc(`submissions/${identifier(request.data.submissionId)}`)
  return db.runTransaction(async (tx) => {
    const snapshot = await tx.get(ref)
    if (!snapshot.exists) throw new HttpsError('not-found', '인증을 찾을 수 없습니다.')
    const current = snapshot.data()
    if (current.status !== 'pending')
      throw new HttpsError('failed-precondition', '이미 심사가 완료된 인증입니다.')
    const missionRef = db.doc(`missions/${current.missionId}`)
    // Every approval in a team updates this same version document. It contains no score/progress.
    const lockRef = db.doc(`reviewLocks/${current.teamId}`)
    const [mission, lock, prior] = await Promise.all([
      tx.get(missionRef),
      tx.get(lockRef),
      action === 'approve'
        ? tx.get(
            db
              .collection('submissions')
              .where('teamId', '==', current.teamId)
              .where('missionId', '==', current.missionId)
              .where('status', '==', 'approved')
              .limit(1),
          )
        : Promise.resolve(null),
    ])
    if (!mission.exists) throw new HttpsError('not-found', '미션을 찾을 수 없습니다.')
    const updated = {
      ...current,
      status: action === 'approve' ? 'approved' : 'rejected',
      reviewedAt: new Date().toISOString(),
      reviewedBy: user.uid,
    }
    if (action === 'approve')
      updated.awardedPoint = nextPoint(mission.data(), !!prior && !prior.empty)
    else {
      delete updated.awardedPoint
      updated.rejectionReason = reason.trim()
    }
    tx.set(ref, updated)
    tx.set(lockRef, { version: (lock.data()?.version || 0) + 1 })
    tx.set(db.doc('publicState/submissions'), { version: randomUUID() })
    tx.create(db.collection('reviewAudit').doc(), {
      submissionId: current.id,
      action,
      reviewedBy: user.uid,
      reviewedAt: updated.reviewedAt,
      ...(action === 'reject' ? { reason: reason.trim() } : { awardedPoint: updated.awardedPoint }),
    })
    return publicRecord(updated)
  })
})
