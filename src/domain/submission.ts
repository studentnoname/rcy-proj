export type SubmissionStatus = 'pending' | 'approved' | 'rejected'

export interface Submission {
  id: string
  teamId: string
  missionId: string
  status: SubmissionStatus
  proofUrl?: string
  note?: string
  submittedAt: string
  reviewedAt?: string
  awardedPoint?: number
  hasProof?: boolean
  reviewedBy?: string
  rejectionReason?: string
}
