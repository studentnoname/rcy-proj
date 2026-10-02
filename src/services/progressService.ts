import type { Mission } from '../domain/mission'
import type { Submission } from '../domain/submission'
import type { Team } from '../domain/team'
import { calculateMissionEarnedPoint, calculateTeamScore } from './scoringService'
import { missionRestriction } from './missionRules'

export type MissionState = 'approved' | 'pending' | 'available'
export type MissionFilter = 'all' | MissionState

export function getMissionProgress(
  teamId: string,
  missionId: string,
  submissions: readonly Submission[],
) {
  const records = submissions.filter((s) => s.teamId === teamId && s.missionId === missionId)
  const approved = records
    .filter((s) => s.status === 'approved')
    .sort((a, b) => (a.reviewedAt ?? a.submittedAt).localeCompare(b.reviewedAt ?? b.submittedAt))
  const pendingCount = records.filter((s) => s.status === 'pending').length
  const rejectedCount = records.filter((s) => s.status === 'rejected').length
  const state: MissionState = approved.length ? 'approved' : pendingCount ? 'pending' : 'available'
  return {
    state,
    pendingCount,
    rejectedCount,
    completionCount: approved.length,
    repeatCount: Math.max(0, approved.length - 1),
    firstAwardPoint: approved[0]?.awardedPoint ?? 0,
    repeatEarnedPoint: approved.slice(1).reduce((sum, s) => sum + (s.awardedPoint ?? 0), 0),
    earnedPoint: calculateMissionEarnedPoint(teamId, missionId, submissions),
  }
}

export type MissionProgress = ReturnType<typeof getMissionProgress>

export function matchesMissionFilter(progress: MissionProgress, filter: MissionFilter): boolean {
  return (
    filter === 'all' ||
    (filter === 'pending' ? progress.pendingCount > 0 : progress.state === filter)
  )
}

export function getTeamSummary(
  teamId: string,
  missions: readonly Mission[],
  submissions: readonly Submission[],
) {
  const records = submissions.filter((s) => s.teamId === teamId)
  const approved = records.filter((s) => s.status === 'approved')
  return {
    score: calculateTeamScore(teamId, records),
    completed: new Set(approved.map((s) => s.missionId)).size,
    activities: approved.length,
    pending: records.filter((s) => s.status === 'pending').length,
    available: missions.filter(
      (m) =>
        getMissionProgress(teamId, m.id, records).state === 'available' &&
        !missionRestriction(m, teamId, records, missions),
    ).length,
  }
}

export function getRankedTeams(
  teams: readonly Team[],
  missions: readonly Mission[],
  submissions: readonly Submission[],
) {
  const summaries = teams
    .map((team) => ({ ...team, ...getTeamSummary(team.id, missions, submissions) }))
    .sort((a, b) => b.score - a.score || a.id.localeCompare(b.id))
  return summaries.map((team) => ({
    ...team,
    rank: 1 + summaries.filter((other) => other.score > team.score).length,
  }))
}
