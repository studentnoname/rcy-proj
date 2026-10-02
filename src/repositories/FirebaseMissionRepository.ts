import { initializeApp } from 'firebase/app'
import { initializeAppCheck, ReCaptchaEnterpriseProvider } from 'firebase/app-check'
import {
  browserSessionPersistence,
  connectAuthEmulator,
  getAuth,
  setPersistence,
  signInWithEmailAndPassword,
  signOut,
} from 'firebase/auth'
import { connectFunctionsEmulator, getFunctions, httpsCallable } from 'firebase/functions'
import type { AdminSession } from '../domain/admin'
import type { Team } from '../domain/team'
import type { Mission } from '../domain/mission'
import type { Submission } from '../domain/submission'
import type { CreateSubmissionInput, MissionRepository } from './MissionRepository'
import { validateProofContent } from '../services/proofService'
import { PublicSubmissionCache, type PublicSnapshot } from './PublicSubmissionCache'

export class FirebaseMissionRepository implements MissionRepository {
  private app
  private auth
  private functions
  private ready: Promise<void>
  private catalogPromise?: Promise<{ teams: Team[]; missions: Mission[] }>
  private proofUrls = new Map<string, string>()
  private authVersion = 0
  private publicCache = new PublicSubmissionCache((version) =>
    this.call<PublicSnapshot>('publicSubmissions', { version }),
  )

  constructor() {
    const local = import.meta.env.VITE_REPOSITORY === 'local'
    const env = import.meta.env
    if (local && !['127.0.0.1', 'localhost', '::1'].includes(location.hostname))
      throw new Error('로컬 시연은 이 PC에서만 연결할 수 있습니다.')
    const projectId = local ? 'demo-rcy-local' : env.VITE_FIREBASE_PROJECT_ID
    if (
      !projectId ||
      (!local &&
        (!env.VITE_FIREBASE_API_KEY || !env.VITE_FIREBASE_APP_ID || !env.VITE_RECAPTCHA_SITE_KEY))
    )
      throw new Error('Firebase 운영 설정이 필요합니다.')
    this.app = initializeApp({
      projectId,
      apiKey: local ? 'demo-api-key' : env.VITE_FIREBASE_API_KEY,
      appId: local ? '1:123:web:local-demo' : env.VITE_FIREBASE_APP_ID,
      authDomain: local ? 'demo-rcy-local.firebaseapp.com' : env.VITE_FIREBASE_AUTH_DOMAIN,
      storageBucket: local ? 'demo-rcy-local.appspot.com' : env.VITE_FIREBASE_STORAGE_BUCKET,
    })
    if (!local)
      initializeAppCheck(this.app, {
        provider: new ReCaptchaEnterpriseProvider(env.VITE_RECAPTCHA_SITE_KEY),
        isTokenAutoRefreshEnabled: true,
      })
    this.auth = getAuth(this.app)
    this.functions = getFunctions(this.app, 'asia-northeast3')
    if (local) {
      connectAuthEmulator(this.auth, 'http://127.0.0.1:9099', { disableWarnings: true })
      connectFunctionsEmulator(this.functions, '127.0.0.1', 5001)
    }
    this.ready = setPersistence(this.auth, browserSessionPersistence).then(() =>
      this.auth.authStateReady(),
    )
  }
  private async call<T>(name: string, data?: unknown): Promise<T> {
    await this.ready
    try {
      return (await httpsCallable<unknown, T>(this.functions, name)(data)).data
    } catch (error) {
      const code = (error as { code?: string }).code
      if (code === 'functions/permission-denied' || code === 'functions/unauthenticated')
        await this.logoutAdmin()
      throw new Error(
        error instanceof Error ? error.message : '연결하지 못했어요. 다시 시도해 주세요.',
      )
    }
  }
  private catalog() {
    return (this.catalogPromise ??= this.call<{ teams: Team[]; missions: Mission[] }>(
      'catalog',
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
    await this.ready
    if (!this.auth.currentUser) return null
    try {
      return await this.call<AdminSession>('adminSession')
    } catch {
      await this.logoutAdmin()
      return null
    }
  }
  async loginAdmin(username: string, password: string) {
    await this.ready
    if (!/^[a-zA-Z0-9_-]{3,40}$/.test(username))
      throw new Error('아이디 또는 비밀번호가 올바르지 않습니다.')
    try {
      await signInWithEmailAndPassword(
        this.auth,
        `${username.toLowerCase()}@admins.rcy.invalid`,
        password,
      )
    } catch {
      throw new Error('아이디 또는 비밀번호가 올바르지 않거나 잠시 로그인이 제한되었습니다.')
    }
    const session = await this.getAdminSession()
    if (!session) throw new Error('관리자 권한이 없는 계정입니다.')
    return session
  }
  async logoutAdmin() {
    this.authVersion++
    this.proofUrls.forEach((url) => URL.revokeObjectURL(url))
    this.proofUrls.clear()
    await signOut(this.auth)
  }
  getReviewSubmissions() {
    return this.call<Submission[]>('reviewQueue')
  }
  async getProofUrl(submissionId: string) {
    const version = this.authVersion
    // Re-authorize every request; do not serve a cached image after role revocation.
    const result = await this.call<{ base64: string; mime: string }>('proofImage', { submissionId })
    if (version !== this.authVersion) throw new Error('관리자 로그인이 필요합니다.')
    const bytes = Uint8Array.from(atob(result.base64), (char) => char.charCodeAt(0))
    const previous = this.proofUrls.get(submissionId)
    if (previous) URL.revokeObjectURL(previous)
    const url = URL.createObjectURL(new Blob([bytes], { type: result.mime }))
    this.proofUrls.set(submissionId, url)
    // The screen expands one proof at a time; retain at most two decoded images.
    while (this.proofUrls.size > 2) {
      const oldest = this.proofUrls.keys().next().value!
      URL.revokeObjectURL(this.proofUrls.get(oldest)!)
      this.proofUrls.delete(oldest)
    }
    return url
  }
  async createSubmission(input: CreateSubmissionInput) {
    await validateProofContent(input.proof)
    const bytes = new Uint8Array(await input.proof.arrayBuffer())
    let binary = ''
    for (let offset = 0; offset < bytes.length; offset += 8192)
      binary += String.fromCharCode(...bytes.subarray(offset, offset + 8192))
    const submission = await this.call<Submission>('submitMission', {
      teamId: input.teamId,
      missionId: input.missionId,
      requestId: input.requestId,
      note: input.note || '',
      proofBase64: btoa(binary),
      proofType: input.proof.type,
    })
    this.publicCache.invalidate()
    return submission
  }
  async approveSubmission(submissionId: string) {
    const submission = await this.call<Submission>('reviewMission', {
      submissionId,
      action: 'approve',
    })
    this.publicCache.invalidate()
    return submission
  }
  async rejectSubmission(submissionId: string, reason: string) {
    const submission = await this.call<Submission>('reviewMission', {
      submissionId,
      action: 'reject',
      reason,
    })
    this.publicCache.invalidate()
    return submission
  }
}
