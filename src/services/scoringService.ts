import type { Mission } from '../domain/mission'
import type { Submission } from '../domain/submission'

export function calculateTeamScore(teamId: string, submissions: readonly Submission[]): number {
  return submissions
    .filter((s) => s.teamId === teamId && s.status === 'approved')
    .reduce((sum, s) => sum + (s.awardedPoint ?? 0), 0)
}

export function calculateMissionEarnedPoint(
  teamId: string,
  missionId: string,
  submissions: readonly Submission[],
): number {
  return calculateTeamScore(
    teamId,
    submissions.filter((s) => s.missionId === missionId),
  )
}

export function calculateNextAwardPoint(
  mission: Mission,
  teamId: string,
  submissions: readonly Submission[],
): number {
  if (mission.basePoint === null) throw new Error('미션 점수가 아직 확정되지 않았습니다.')
  return submissions.some(
    (s) => s.teamId === teamId && s.missionId === mission.id && s.status === 'approved',
  )
    ? mission.repeatPoint
    : mission.basePoint
}
