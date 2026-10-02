import type { Submission } from '../domain/submission'

export function publicSubmission(item: Submission): Submission {
  const { id, teamId, missionId, status, submittedAt, reviewedAt, awardedPoint } = item
  return {
    id,
    teamId,
    missionId,
    status,
    submittedAt,
    ...(reviewedAt ? { reviewedAt } : {}),
    ...(status === 'approved' && awardedPoint !== undefined ? { awardedPoint } : {}),
  }
}
