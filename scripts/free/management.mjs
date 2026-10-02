import { Entry, findCredentials } from '@napi-rs/keyring'

export const projectRef = 'ycvjhfmoqmxutjnwazgu'
export const organization = 'ryblvnsnjlsjfzwahnkv'
export const projectUrl = `https://${projectRef}.supabase.co`
export const hostingProject = 'rcy-proj'

export function accessToken() {
  let token = process.env.SUPABASE_ACCESS_TOKEN
  for (const account of ['access-token', 'supabase']) {
    if (token) break
    try {
      token = new Entry('Supabase CLI', account).getPassword()
    } catch {
      /* try official legacy account */
    }
    if (!token && process.platform === 'win32') {
      try {
        const found = findCredentials('Supabase CLI', `Supabase CLI:${account}`).find(
          (item) => item.account === account,
        )?.password
        if (found)
          token =
            found.startsWith('sbp_') || found.startsWith('go-keyring-base64:')
              ? found
              : Buffer.from(found, 'utf16le').toString('utf8').replace(/\0+$/, '')
      } catch {
        /* no matching Windows credential */
      }
    }
  }
  if (token?.startsWith('go-keyring-base64:'))
    token = Buffer.from(token.slice(18), 'base64').toString('utf8')
  if (!token?.startsWith('sbp_')) throw new Error('Supabase CLI 로그인이 필요합니다.')
  return token
}

export async function management(path, { method = 'GET', body } = {}) {
  const response = await fetch(`https://api.supabase.com/v1/${path}`, {
    method,
    headers: { Authorization: `Bearer ${accessToken()}`, 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(60000),
  })
  if (!response.ok)
    throw new Error(`Supabase management ${method} ${path}: HTTP ${response.status}`)
  if (response.status === 204) return null
  const text = await response.text()
  return text ? JSON.parse(text) : null
}

export async function assertFreeProject() {
  const org = await management(`organizations/${organization}`)
  if (org.plan !== 'free') throw new Error('Supabase Free 요금제가 아니므로 작업을 중단했습니다.')
  const project = await management(`projects/${projectRef}`)
  if (
    project.organization_id !== organization ||
    project.name !== 'rcy proj' ||
    project.status !== 'ACTIVE_HEALTHY'
  )
    throw new Error('연결할 RCY 프로젝트를 확인해 주세요.')
  return { projectRef, name: project.name, plan: org.plan, status: project.status }
}

export async function query(sql) {
  return management(`projects/${projectRef}/database/query`, {
    method: 'POST',
    body: { query: sql },
  })
}

export async function apiKeys() {
  const keys = await management(`projects/${projectRef}/api-keys`)
  const anon = keys.find((key) => key.name === 'anon')?.api_key
  const service = keys.find((key) => key.name === 'service_role')?.api_key
  if (!anon || !service) throw new Error('Supabase API 키를 확인하지 못했습니다.')
  return { anon, service }
}
