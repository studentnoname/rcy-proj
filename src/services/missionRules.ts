import type { Mission } from '../domain/mission'
import type { Submission } from '../domain/submission'

export function koreaDay(value: string | Date = new Date()): string {
  return new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Seoul' }).format(new Date(value))
}

export function missionRestriction(
  mission: Mission,
  teamId: string,
  submissions: readonly Submission[],
  missions: readonly Mission[],
  options: { submittedAt?: string; excludeId?: string; approvedOnly?: boolean } = {},
): string | null {
  if (mission.enabled === false || mission.basePoint === null)
    return '점수 확정 후 인증할 수 있는 미션이에요.'
  const active = submissions.filter(
    (s) =>
      s.teamId === teamId &&
      s.id !== options.excludeId &&
      (s.status === 'approved' || (!options.approvedOnly && s.status === 'pending')),
  )
  const own = active.filter((s) => s.missionId === mission.id)
  if (mission.oneTime && own.length) return '조별 1회만 참여할 수 있는 미션이에요.'
  const day = koreaDay(options.submittedAt ?? new Date().toISOString())
  const onDay = (s: Submission) => koreaDay(s.submittedAt) === day
  if (mission.dailyLimit && own.filter(onDay).length >= mission.dailyLimit)
    return `이 미션은 조별 하루 ${mission.dailyLimit}회까지 참여할 수 있어요.`
  if (
    mission.categoryDailyLimit &&
    active.filter(
      (s) => onDay(s) && missions.find((m) => m.id === s.missionId)?.category === mission.category,
    ).length >= mission.categoryDailyLimit
  )
    return `${mission.category}은 조별 하루 ${mission.categoryDailyLimit}건까지 참여할 수 있어요.`
  return null
}
