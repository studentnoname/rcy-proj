export const PROOF_PROTOCOL = 1
export function createProofHandler({ client, log = console.error }) {
  return async (request) => {
    const origin = request.headers.get('origin')
    const allowed = ['https://rcy-proj.web.app', 'https://rcy-proj.firebaseapp.com']
    const headers = new Headers({
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
      'Content-Type': 'application/json',
      Vary: 'Origin, Authorization',
      'Access-Control-Allow-Methods': 'GET, OPTIONS',
      'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info',
    })
    if (allowed.includes(origin)) headers.set('Access-Control-Allow-Origin', origin)
    const reply = (status, error) => new Response(JSON.stringify({ error }), { status, headers })
    if (origin && !allowed.includes(origin)) return reply(403, '접근할 수 없습니다.')
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers })
    if (request.method !== 'GET') return reply(405, '지원하지 않는 요청입니다.')
    const url = new URL(request.url)
    if (url.pathname.endsWith('/health') && !url.search)
      return new Response(JSON.stringify({ protocol: PROOF_PROTOCOL }), { headers })
    const id = url.searchParams.get('id')
    if (
      !id ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id) ||
      [...url.searchParams.keys()].length !== 1
    )
      return reply(400, '인증 정보를 확인해 주세요.')
    const token = request.headers.get('authorization')?.match(/^Bearer (\S+)$/i)?.[1]
    if (!token || token.length > 8192) return reply(401, '관리자 로그인이 필요합니다.')
    try {
      // getUser validates the JWT with Auth before any claims are trusted.
      const user = await client.auth.getUser(token)
      if (user.error || !user.data.user) return reply(401, '관리자 로그인이 필요합니다.')
      const encoded = token.split('.')[1].replaceAll('-', '+').replaceAll('_', '/')
      const claims = JSON.parse(atob(encoded))
      if (claims.sub !== user.data.user.id || typeof claims.session_id !== 'string')
        return reply(403, '접근할 수 없습니다.')
      const result = await client.rpc('rcy_authorize_proof', {
        p_user: user.data.user.id,
        p_session: claims.session_id,
        p_aal: claims.aal || '',
        p_submission: id,
      })
      if (result.error) throw new Error('authorization')
      if (result.data?.status !== 200)
        return reply(
          [403, 404, 429].includes(result.data?.status) ? result.data.status : 403,
          '사진을 열 수 없어요. 로그인과 요청량을 확인해 주세요.',
        )
      const path = result.data.path
      if (typeof path !== 'string' || !new RegExp(`^${id}/[0-9a-f-]{36}\\.jpg$`, 'i').test(path))
        throw new Error('path')
      const photo = await client.storage.from('rcy-proofs').download(path)
      if (photo.error || !photo.data) throw new Error('download')
      if (photo.data.size > 327680 || photo.data.type !== 'image/jpeg') throw new Error('type')
      headers.set('Content-Type', 'image/jpeg')
      headers.set('Content-Disposition', 'inline; filename="proof.jpg"')
      return new Response(photo.data, { headers })
    } catch {
      log({ event: 'rcy_proof_failed' })
      return reply(503, '사진을 불러오지 못했어요. 다시 시도해 주세요.')
    }
  }
}
