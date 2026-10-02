import type { Mission } from '../domain/mission'
import type { Submission } from '../domain/submission'
import type { Team } from '../domain/team'
import { createMockSubmissions, mockMissions, mockTeams } from '../data/mockData'
import { calculateNextAwardPoint } from '../services/scoringService'
import { missionRestriction } from '../services/missionRules'
import { validateProof, validateProofContent } from '../services/proofService'
import { DEMO_ADMIN, type AdminSession } from '../domain/admin'
import { publicSubmission } from '../services/submissionPrivacy'
import type { CreateSubmissionInput, MissionRepository } from './MissionRepository'

export class MockMissionRepository implements MissionRepository {
  private teams: Team[]
  private missions: Mission[]
  private submissions: Submission[]
  private requests = new Map<string, { id: string; fingerprint: string }>()
  private proofUrls = new Set<string>()
  private sessionUntil = 0
  private loginFailures = 0
  private loginBlockedUntil = 0
  private createdAt: number[] = []
  private proofBytes = 0

  constructor(seed?: { teams: Team[]; missions: Mission[]; submissions: Submission[] }) {
    this.teams = structuredClone(seed?.teams ?? mockTeams)
    this.missions = structuredClone(seed?.missions ?? mockMissions)
    this.submissions = structuredClone(seed?.submissions ?? createMockSubmissions())
  }

  async getTeams() {
    return structuredClone(this.teams)
  }
  async getMissions() {
    return structuredClone(this.missions)
  }
  async getSubmissions() {
    return this.submissions.map(publicSubmission)
  }
  async getAdminSession(): Promise<AdminSession | null> {
    return this.sessionUntil > Date.now()
      ? { id: 'demo-admin', username: DEMO_ADMIN.username }
      : null
  }
  async loginAdmin(username: string, password: string) {
    if (Date.now() < this.loginBlockedUntil)
      throw new Error('로그인 시도가 많아요. 1분 후 다시 시도해 주세요.')
    if (username !== DEMO_ADMIN.username || password !== DEMO_ADMIN.password) {
      if (++this.loginFailures >= 5) {
        this.loginBlockedUntil = Date.now() + 60_000
        this.loginFailures = 0
      }
      throw new Error('아이디 또는 비밀번호가 올바르지 않습니다.')
    }
    this.loginFailures = 0
    this.sessionUntil = Date.now() + 30 * 60_000
    return (await this.getAdminSession())!
  }
  async logoutAdmin() {
    this.sessionUntil = 0
  }
  private async requireAdmin() {
    const session = await this.getAdminSession()
    if (!session) throw new Error('관리자 로그인이 필요합니다.')
    return session
  }
  async getReviewSubmissions() {
    await this.requireAdmin()
    return this.submissions
      .filter((s) => s.status === 'pending')
      .map(({ proofUrl, ...item }) => ({ ...structuredClone(item), hasProof: !!proofUrl }))
  }
  async getProofUrl(id: string) {
    await this.requireAdmin()
    const proof = this.submissions.find((s) => s.id === id)?.proofUrl
    if (!proof) throw new Error('인증 사진이 없습니다.')
    return proof
  }

  async createSubmission(input: CreateSubmissionInput): Promise<Submission> {
    if (!input.requestId.trim()) throw new Error('제출 요청 정보가 없습니다. 다시 시도해 주세요.')
    if (!this.teams.some((t) => t.id === input.teamId)) throw new Error('존재하지 않는 조입니다.')
    if (!this.missions.some((m) => m.id === input.missionId))
      throw new Error('존재하지 않는 미션입니다.')
    const proofError = validateProof(input.proof)
    if (proofError) throw new Error(proofError)
    const note = input.note?.trim()
    if (note && note.length > 1000) throw new Error('활동 설명은 1,000자 이내로 적어 주세요.')
    await validateProofContent(input.proof)
    const digest = await crypto.subtle.digest('SHA-256', await input.proof.arrayBuffer())
    const fingerprint = JSON.stringify([
      input.teamId,
      input.missionId,
      note,
      Array.from(new Uint8Array(digest)),
    ])
    // Re-check after asynchronous decoding/hashing; insertion below has no await.
    const existing = this.requests.get(input.requestId)
    if (existing) {
      if (existing.fingerprint !== fingerprint)
        throw new Error('같은 요청으로 다른 내용을 보낼 수 없습니다.')
      return publicSubmission(this.submissions.find((s) => s.id === existing.id)!)
    }
    const now = Date.now()
    const restriction = missionRestriction(
      this.missions.find((m) => m.id === input.missionId)!,
      input.teamId,
      this.submissions,
      this.missions,
    )
    if (restriction) throw new Error(restriction)
    this.createdAt = this.createdAt.filter((time) => now - time < 60_000)
    if (this.createdAt.length >= 10)
      throw new Error('잠시 제출이 많아요. 1분 후 다시 시도해 주세요.')
    if (this.requests.size >= 100 || this.proofBytes + input.proof.size > 50 * 1024 * 1024)
      throw new Error('시연 보관 한도에 도달했어요. 새로고침하면 초기화됩니다.')
    const proofUrl = URL.createObjectURL(input.proof)
    if (proofUrl) this.proofUrls.add(proofUrl)
    const submission: Submission = {
      id: crypto.randomUUID(),
      teamId: input.teamId,
      missionId: input.missionId,
      status: 'pending',
      submittedAt: new Date().toISOString(),
      ...(note ? { note } : {}),
      ...(proofUrl ? { proofUrl } : {}),
    }
    this.submissions.push(submission)
    this.requests.set(input.requestId, { id: submission.id, fingerprint })
    this.createdAt.push(now)
    this.proofBytes += input.proof.size
    return publicSubmission(submission)
  }

  async approveSubmission(submissionId: string): Promise<Submission> {
    const admin = await this.requireAdmin()
    const submission = this.getPending(submissionId)
    const mission = this.missions.find((m) => m.id === submission.missionId)
    if (!mission) throw new Error('미션 정보를 찾을 수 없습니다.')
    const restriction = missionRestriction(
      mission,
      submission.teamId,
      this.submissions,
      this.missions,
      { submittedAt: submission.submittedAt, excludeId: submission.id, approvedOnly: true },
    )
    if (restriction) throw new Error(restriction)
    const point = calculateNextAwardPoint(mission, submission.teamId, this.submissions)
    submission.status = 'approved'
    submission.awardedPoint = point
    submission.reviewedAt = new Date().toISOString()
    submission.reviewedBy = admin.id
    return publicSubmission(submission)
  }

  async rejectSubmission(submissionId: string, reason: string): Promise<Submission> {
    const admin = await this.requireAdmin()
    if (!reason?.trim() || reason.length > 300)
      throw new Error('반려 사유를 300자 이내로 남겨 주세요.')
    const submission = this.getPending(submissionId)
    submission.status = 'rejected'
    submission.reviewedAt = new Date().toISOString()
    submission.reviewedBy = admin.id
    submission.rejectionReason = reason.trim()
    delete submission.awardedPoint
    return publicSubmission(submission)
  }

  private getPending(id: string): Submission {
    const item = this.submissions.find((s) => s.id === id)
    if (!item) throw new Error('인증 기록을 찾을 수 없습니다.')
    if (item.status !== 'pending') throw new Error('이미 심사가 완료된 인증입니다.')
    return item
  }

  dispose() {
    this.proofUrls.forEach((url) => URL.revokeObjectURL(url))
    this.proofUrls.clear()
  }
}
