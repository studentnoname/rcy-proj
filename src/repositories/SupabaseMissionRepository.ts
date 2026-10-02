import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import type { AdminSession } from '../domain/admin'
import type { Mission } from '../domain/mission'
import type { Submission } from '../domain/submission'
import type { Team } from '../domain/team'
import type {
  CreateSubmissionInput,
  MissionRepository,
  ReviewQuery,
  ReviewPage,
} from './MissionRepository'
import { PublicSubmissionCache, type PublicSnapshot } from './PublicSubmissionCache'
import { compactProof } from '../services/compactProof'
import { SubmissionError } from '../services/submissionDraft'

export class SupabaseMissionRepository implements MissionRepository {
  private client: SupabaseClient
  private catalogPromise?: Promise<{ teams: Team[]; missions: Mission[] }>
  private authVersion = 0
  private proofUrls = new Map<string, string>()
  private publicCache = new PublicSubmissionCache(async (version) => {
    const response = await this.rpc<PublicSnapshot>('rcy_public_changes', { p_cursor: version })
    if (response.reset) this.catalogPromise = undefined
    return response
  })

  constructor() {
    const url = import.meta.env.VITE_SUPABASE_URL
    const key = import.meta.env.VITE_SUPABASE_ANON_KEY
    if (!url || !key) throw new Error('Supabase 운영 설정이 필요합니다.')
    this.client = createClient(url, key, {
      auth: {
        storage: sessionStorage,
        storageKey: 'rcy-admin-session',
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: false,
      },
    })
    this.client.auth.onAuthStateChange((event) => {
      if (event === 'SIGNED_OUT') this.clearProofs()
    })
  }

  private async rpc<T>(name: string, args: Record<string, unknown> = {}): Promise<T> {
    const { data, error } = await this.client.rpc(name, args)
    if (error) {
      if (error.code === '42501') throw new Error('관리자 로그인이 필요합니다.')
      throw new Error(error.message || '연결하지 못했어요. 다시 시도해 주세요.')
    }
    return data as T
  }

  private catalog() {
    return (this.catalogPromise ??= this.rpc<{ teams: Team[]; missions: Mission[] }>(
      'rcy_catalog',
    ).catch((error) => {
      this.catalogPromise = undefined
      throw error
    }))
  }
  async getTeams() {
    return (await this.catalog()).teams
  }
  async getMissions() {
    return (await this.catalog()).missions
  }
  getSubmissions() {
    return this.publicCache.read()
  }

  async getAdminSession() {
    if (!(await this.client.auth.getSession()).data.session) return null
    const result = await this.rpc<AdminSession | null>('rcy_admin_session')
    if (!result) await this.logoutAdmin()
    return result
  }
  async loginAdmin(username: string, password: string, code?: string) {
    if (!/^[a-zA-Z0-9_-]{3,40}$/.test(username))
      throw new Error('아이디 또는 비밀번호가 올바르지 않습니다.')
    const { error } = await this.client.auth.signInWithPassword({
      email: `${username.toLowerCase()}@admins.rcy.invalid`,
      password,
    })
    if (error)
      throw new Error('아이디 또는 비밀번호가 올바르지 않거나 잠시 로그인이 제한되었습니다.')
    const factors = await this.client.auth.mfa.listFactors()
    if (factors.error) throw new Error('2단계 인증 상태를 확인하지 못했어요.')
    const factor = factors.data.totp[0]
    if (factor) {
      if (!code || !/^\d{6}$/.test(code)) throw new Error('인증 앱의 6자리 코드를 입력해 주세요.')
      await this.verifyMfa(factor.id, code)
    }
    const session = await this.getAdminSession()
    if (!session) throw new Error('관리자 권한이 없는 계정입니다.')
    return session
  }
  private clearProofs() {
    this.authVersion++
    this.proofUrls.forEach((url) => URL.revokeObjectURL(url))
    this.proofUrls.clear()
  }
  releaseProofs() {
    this.clearProofs()
  }
  touchAdmin() {
    return this.rpc<boolean>('rcy_touch_admin')
  }
  async getMfaStatus() {
    const result = await this.client.auth.mfa.listFactors()
    if (result.error) throw new Error('인증 설정을 확인하지 못했어요.')
    return result.data.totp.length > 0
  }
  getPhotoSecurity() {
    return this.rpc<{ allowed: number; unavailable: number; retentionEnabled: boolean }>(
      'rcy_photo_security_summary',
    )
  }
  async enrollMfa() {
    if (!(await this.getAdminSession())) throw new Error('관리자 로그인이 필요합니다.')
    const factors = await this.client.auth.mfa.listFactors()
    if (factors.error) throw new Error('인증 설정을 확인하지 못했어요.')
    if (factors.data.totp.length) throw new Error('이미 2단계 인증을 사용하고 있어요.')
    for (const item of factors.data.all.filter(
      (f) => f.status === 'unverified' && f.factor_type === 'totp',
    )) {
      const removed = await this.client.auth.mfa.unenroll({ factorId: item.id })
      if (removed.error) throw new Error('이전 인증 설정을 정리하지 못했어요.')
    }
    const result = await this.client.auth.mfa.enroll({
      factorType: 'totp',
      friendlyName: 'RCY 관리자',
    })
    if (result.error) throw new Error('인증 앱을 등록하지 못했어요.')
    const svg = result.data.totp.qr_code.replace(/^data:image\/svg\+xml;utf-8,/, '')
    return { id: result.data.id, qr: svg, secret: result.data.totp.secret }
  }
  async verifyMfa(id: string, code: string) {
    const result = await this.client.auth.mfa.challengeAndVerify({ factorId: id, code })
    if (result.error) throw new Error('인증 코드를 확인해 주세요.')
  }
  async logoutAdmin() {
    this.clearProofs()
    const { error } = await this.client.auth.signOut({ scope: 'local' })
    if (error) throw new Error('로그아웃하지 못했어요. 다시 시도해 주세요.')
  }
  getReviewSubmissions() {
    return this.rpc<Submission[]>('rcy_review_queue')
  }
  getReviewPage(query: ReviewQuery) {
    return this.rpc<ReviewPage>('rcy_review_page', {
      p_team: query.teamId ?? null,
      p_after_time: query.cursor?.time ?? null,
      p_after_id: query.cursor?.id ?? null,
      p_limit: query.limit ?? 6,
    })
  }

  async getProofUrl(submissionId: string) {
    const version = this.authVersion
    const session = (await this.client.auth.getSession()).data.session
    if (!session) throw new Error('관리자 로그인이 필요합니다.')
    const response = await fetch(
      `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/rcy-proof?id=${encodeURIComponent(submissionId)}`,
      {
        headers: {
          Authorization: `Bearer ${session.access_token}`,
          apikey: import.meta.env.VITE_SUPABASE_ANON_KEY,
        },
        cache: 'no-store',
        signal: AbortSignal.timeout(20_000),
      },
    )
    if (!response.ok || response.headers.get('content-type') !== 'image/jpeg')
      throw new Error('사진을 불러오지 못했어요. 로그인과 요청량을 확인해 주세요.')
    const data = await response.blob()
    if (data.size > 327680) throw new Error('사진 크기를 확인할 수 없어요.')
    if (version !== this.authVersion) throw new Error('관리자 로그인이 필요합니다.')
    const old = this.proofUrls.get(submissionId)
    if (old) URL.revokeObjectURL(old)
    const url = URL.createObjectURL(data)
    this.proofUrls.set(submissionId, url)
    while (this.proofUrls.size > 2) {
      const oldest = this.proofUrls.keys().next().value!
      URL.revokeObjectURL(this.proofUrls.get(oldest)!)
      this.proofUrls.delete(oldest)
    }
    return url
  }

  async createSubmission(input: CreateSubmissionInput): Promise<Submission> {
    if (input.photoExpired) {
      const result = await this.client.functions.invoke('rcy-submit/receipt', {
        body: { requestId: input.requestId, fingerprint: input.receiptFingerprint },
      })
      if (result.error)
        throw new SubmissionError('이전 제출을 확인하지 못했어요. 잠시 후 다시 확인해 주세요.')
      if (result.data?.status === 'completed' && result.data.submission)
        return result.data.submission
      if (result.data?.status === 'released')
        throw new SubmissionError('이전 인증은 저장되지 않았어요. 사진을 다시 첨부해 주세요.', true)
      throw new SubmissionError(
        '이전 제출을 정리하고 있어요. 잠시 후 다시 확인하거나 관리자에게 알려주세요.',
      )
    }
    const proof = input.prepared ? input.proof : await compactProof(input.proof)
    const bytes = new Uint8Array(await proof.arrayBuffer())
    let binary = ''
    for (let offset = 0; offset < bytes.length; offset += 8192)
      binary += String.fromCharCode(...bytes.subarray(offset, offset + 8192))
    const { data, error } = await this.client.functions.invoke('rcy-submit', {
      body: {
        teamId: input.teamId,
        missionId: input.missionId,
        requestId: input.requestId,
        note: input.note || '',
        proofBase64: btoa(binary),
      },
    })
    if (error) {
      let message = '인증을 보내지 못했어요. 잠시 후 다시 시도해 주세요.'
      let canRestart = false
      if (error.context instanceof Response) {
        const body = await error.context.json().catch(() => null)
        if (typeof body?.error === 'string') message = body.error
        canRestart = body?.restartAllowed === true
      }
      throw new SubmissionError(message, canRestart)
    }
    this.publicCache.invalidate()
    return data as Submission
  }
  private async review(submissionId: string, action: 'approve' | 'reject', reason = '') {
    const result = await this.rpc<Submission>('rcy_review', {
      p_submission_id: submissionId,
      p_action: action,
      p_reason: reason,
    })
    this.publicCache.invalidate()
    return result
  }
  approveSubmission(submissionId: string) {
    return this.review(submissionId, 'approve')
  }
  rejectSubmission(submissionId: string, reason: string) {
    return this.review(submissionId, 'reject', reason)
  }
}
