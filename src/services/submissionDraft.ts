import type { CreateSubmissionInput } from '../repositories/MissionRepository'
import { compactProof } from './compactProof'

export class SubmissionError extends Error {
  constructor(
    message: string,
    readonly canStartNewRequest = false,
  ) {
    super(message)
  }
}

async function database(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open('rcy-pending-submissions', 1)
    open.onupgradeneeded = () => open.result.createObjectStore('drafts')
    open.onsuccess = () => resolve(open.result)
    open.onerror = () =>
      reject(new Error('브라우저에 제출 정보를 보관하지 못했어요. 저장 공간 설정을 확인해 주세요.'))
  })
}

async function storedDraft(
  key: string,
  operation: 'read' | 'save' | 'replace' | 'remove',
  input?: CreateSubmissionInput,
): Promise<CreateSubmissionInput | undefined> {
  const db = await database()
  try {
    return await new Promise((resolve, reject) => {
      const transaction = db.transaction('drafts', operation === 'read' ? 'readonly' : 'readwrite')
      const store = transaction.objectStore('drafts')
      let result: CreateSubmissionInput | undefined
      const read = store.get(key)
      read.onsuccess = () => {
        result = read.result
        if (operation === 'save' && !result) {
          result = input
          store.put(input, key)
        }
        if (operation === 'replace' && result?.requestId === input?.requestId) {
          result = input
          store.put(input, key)
        }
        if (operation === 'remove' && (!input || result?.requestId === input.requestId)) {
          store.delete(key)
          result = undefined
        }
      }
      transaction.oncomplete = () => resolve(result)
      transaction.onerror = () =>
        reject(new Error('제출 정보 보관에 실패했어요. 다시 시도해 주세요.'))
      transaction.onabort = transaction.onerror
    })
  } finally {
    db.close()
  }
}

export async function prepareDraft(input: CreateSubmissionInput): Promise<CreateSubmissionInput> {
  if (input.prepared && input.receiptFingerprint) return input
  const blob = await compactProof(input.proof)
  const proof = new File([blob], 'proof.jpg', { type: 'image/jpeg' })
  const bytes = new Uint8Array(await proof.arrayBuffer())
  let binary = ''
  for (let offset = 0; offset < bytes.length; offset += 8192)
    binary += String.fromCharCode(...bytes.subarray(offset, offset + 8192))
  const digest = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(
      JSON.stringify([input.teamId, input.missionId, input.note || '', btoa(binary)]),
    ),
  )
  return {
    ...input,
    proof,
    prepared: true,
    createdAt: input.createdAt ?? Date.now(),
    receiptFingerprint: Array.from(new Uint8Array(digest), (b) =>
      b.toString(16).padStart(2, '0'),
    ).join(''),
  }
}

async function sanitizeDraft(key: string, draft: CreateSubmissionInput) {
  // Existing unsanitized drafts must preserve the exact historical retry encoding.
  const next = await prepareDraft(draft)
  if (!next.photoExpired && Date.now() - (next.createdAt ?? 0) >= 72 * 3600_000) {
    next.proof = new File([], 'expired.jpg', { type: 'image/jpeg' })
    next.note = undefined
    next.photoExpired = true
  }
  return storedDraft(key, 'replace', next)
}

export async function cleanSubmissionDrafts() {
  const db = await database()
  const keys = await new Promise<IDBValidKey[]>((resolve, reject) => {
    const request = db.transaction('drafts').objectStore('drafts').getAllKeys()
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  }).finally(() => db.close())
  // Only the production Supabase flow understands photo-free receipt resolution.
  for (const key of keys.filter((key) => typeof key === 'string' && key.startsWith('supabase:'))) {
    const draft = await storedDraft(String(key), 'read')
    if (draft) await sanitizeDraft(String(key), draft)
  }
}

export async function submissionDraft(
  key: string,
  operation: 'read' | 'save' | 'remove',
  input?: CreateSubmissionInput,
) {
  if (operation === 'save' && input && key.startsWith('supabase:'))
    input = await prepareDraft(input)
  const result = await storedDraft(key, operation, input)
  if (result && operation !== 'remove' && key.startsWith('supabase:'))
    return sanitizeDraft(key, result)
  return result
}
