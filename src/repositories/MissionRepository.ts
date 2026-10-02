import type { Mission } from '../domain/mission'
import type { Submission } from '../domain/submission'
import type { Team } from '../domain/team'
import type { AdminSession } from '../domain/admin'

export interface CreateSubmissionInput {
  teamId: string
  missionId: string
  proof: File
  note?: string
  /** A stable key for one submit attempt; retries reuse it, distinct activities do not. */
  requestId: string
  prepared?: boolean
  createdAt?: number
  receiptFingerprint?: string
  photoExpired?: boolean
}

export interface ReviewCursor {
  time: string
  id: string
}
export interface ReviewQuery {
  teamId?: string
  cursor?: ReviewCursor | null
  limit?: number
}
export interface ReviewPage {
  items: Submission[]
  total: number
  next: ReviewCursor | null
}

export interface MissionRepository {
  getTeams(): Promise<Team[]>
  getMissions(): Promise<Mission[]>
  getSubmissions(): Promise<Submission[]>
  getAdminSession(): Promise<AdminSession | null>
  loginAdmin(username: string, password: string, code?: string): Promise<AdminSession>
  touchAdmin?(): Promise<boolean>
  releaseProofs?(): void
  getMfaStatus?(): Promise<boolean>
  getPhotoSecurity?(): Promise<{ allowed: number; unavailable: number; retentionEnabled: boolean }>
  enrollMfa?(): Promise<{ id: string; qr: string; secret: string }>
  verifyMfa?(id: string, code: string): Promise<void>
  logoutAdmin(): Promise<void>
  getReviewSubmissions(): Promise<Submission[]>
  getReviewPage?(query: ReviewQuery): Promise<ReviewPage>
  getProofUrl(submissionId: string): Promise<string>
  createSubmission(input: CreateSubmissionInput): Promise<Submission>
  approveSubmission(submissionId: string): Promise<Submission>
  rejectSubmission(submissionId: string, reason: string): Promise<Submission>
}
