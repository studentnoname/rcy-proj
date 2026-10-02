import { cleanProof, fingerprint, hex, InputError, readInput, readJson } from './proof.mjs'
export const SUBMIT_PROTOCOL = 4

export async function createSubmitHandler({ client, jpeg, salt, log = console.error }) {
  const allowed = new Set(['https://rcy-proj.web.app', 'https://rcy-proj.firebaseapp.com'])
  if (!salt || salt.length < 32) throw new Error('RCY_RATE_SALT must be configured')
  const hmacKey = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(salt),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  )

  async function rpc(name, args) {
    const { data, error } = await client.rpc(name, args)
    if (error) {
      if (error.code === 'P0429') throw new InputError(error.message, 429)
      if (error.code === 'P0409') throw new InputError(error.message, 409)
      if (error.code === 'P0001') throw new InputError(error.message)
      throw Object.assign(new Error('Database request failed'), { code: error.code })
    }
    return data
  }

  return async (request) => {
    const origin = request.headers.get('origin')
    const headers = new Headers({
      'Content-Type': 'application/json',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      Vary: 'Origin',
    })
    if (origin && allowed.has(origin)) headers.set('Access-Control-Allow-Origin', origin)
    headers.set('Access-Control-Allow-Methods', 'POST, GET, OPTIONS')
    headers.set(
      'Access-Control-Allow-Headers',
      'authorization, apikey, content-type, x-client-info, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version',
    )
    const reply = (body, status = 200) => new Response(JSON.stringify(body), { status, headers })
    if (origin && !allowed.has(origin))
      return reply({ error: '허용되지 않은 접속 주소입니다.' }, 403)
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers })
    if (request.method === 'GET') return reply({ protocol: SUBMIT_PROTOCOL })
    if (request.method !== 'POST') return reply({ error: '지원하지 않는 요청입니다.' }, 405)
    let claim
    let requestId
    let requestFingerprint
    let stage = 'attempt'
    try {
      // Platform-provided IP is an additional signal; team/event budgets do not depend on it.
      const ip = (request.headers.get('x-forwarded-for') || 'unknown')
        .split(',')[0]
        .trim()
        .slice(0, 128)
      const ipHash = hex(await crypto.subtle.sign('HMAC', hmacKey, new TextEncoder().encode(ip)))
      await rpc('rcy_attempt', { p_ip_hash: ipHash })
      if (new URL(request.url).pathname.endsWith('/receipt')) {
        const receipt = await readJson(request, { maxBytes: 1024, timeoutMs: 5000 })
        if (
          !receipt ||
          typeof receipt !== 'object' ||
          Array.isArray(receipt) ||
          Object.keys(receipt).length !== 2 ||
          typeof receipt.requestId !== 'string' ||
          !/^[A-Za-z0-9_-]{16,80}$/.test(receipt.requestId) ||
          typeof receipt.fingerprint !== 'string' ||
          !/^[0-9a-f]{64}$/.test(receipt.fingerprint)
        )
          throw new InputError('제출 정보를 확인해 주세요.')
        return reply(
          await rpc('rcy_resolve_upload', {
            p_request_id: receipt.requestId,
            p_fingerprint: receipt.fingerprint,
          }),
        )
      }
      const body = await readInput(request)
      requestId = body.requestId
      requestFingerprint = await fingerprint(body)
      stage = 'image'
      const proof = cleanProof(body.proofBase64, jpeg)
      stage = 'reserve'
      const reservation = await rpc('rcy_begin_upload', {
        p_request_id: requestId,
        p_fingerprint: requestFingerprint,
        p_ip_hash: ipHash,
        p_bytes: proof.length,
        p_team_id: body.teamId,
        p_mission_id: body.missionId,
        p_note: body.note,
      })
      if (reservation.submission) return reply(reservation.submission)
      claim = reservation
      stage = 'upload'
      const { error } = await client.storage
        .from('rcy-proofs')
        .upload(claim.path, proof, { contentType: 'image/jpeg', upsert: false, cacheControl: '0' })
      stage = 'commit'
      // An upload response may be lost or the immutable retry object may already exist.
      // The DB verifies that the object exists before committing this exact reservation.
      let submission
      try {
        submission = await rpc('rcy_commit_upload', {
          p_request_id: requestId,
          p_owner: claim.owner,
        })
      } catch (cause) {
        if (error) throw Object.assign(new Error('Photo upload failed'), { code: error.statusCode })
        throw cause
      }
      return reply(submission, 201)
    } catch (error) {
      if (claim && requestId) {
        // If commit succeeded but its response was lost, this returns null and preserves the photo.
        try {
          const safePath = await rpc('rcy_abort_upload', {
            p_request_id: requestId,
            p_owner: claim.owner,
          })
          if (safePath === claim.path) {
            const removed = await client.storage.from('rcy-proofs').remove([safePath])
            if (removed.error) throw new Error('Photo cleanup failed')
            await rpc('rcy_release_upload', { p_request_id: requestId, p_owner: claim.owner })
          } else if (safePath === null) {
            // Commit completed before its response failed: return the committed result.
            const saved = await rpc('rcy_commit_upload', {
              p_request_id: requestId,
              p_owner: claim.owner,
            })
            return reply(saved)
          }
        } catch {
          log({ event: 'rcy_cleanup_pending', requestId, stage })
        }
      }
      let restartAllowed = false
      if (requestId && requestFingerprint) {
        try {
          const state = await rpc('rcy_upload_status', {
            p_request_id: requestId,
            p_fingerprint: requestFingerprint,
          })
          restartAllowed = state === 'absent' || state === 'released'
        } catch {
          /* Keep durable retry state if the DB cannot confirm failure. */
        }
      }
      if (error instanceof InputError)
        return reply({ error: error.message, restartAllowed }, error.status)
      log({
        event: 'rcy_submission_failed',
        requestId,
        stage,
        code: String(error?.code || 'unknown'),
      })
      return reply(
        {
          error: '인증을 보내지 못했어요. 잠시 후 같은 화면에서 다시 시도해 주세요.',
          restartAllowed,
        },
        503,
      )
    }
  }
}
