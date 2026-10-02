import { describe, expect, it } from 'vitest'
import type { Mission } from '../domain/mission'
import type { Submission } from '../domain/submission'
import {
  calculateMissionEarnedPoint,
  calculateNextAwardPoint,
  calculateTeamScore,
} from './scoringService'
import {
  getMissionProgress,
  getRankedTeams,
  getTeamSummary,
  matchesMissionFilter,
} from './progressService'

const mission: Mission = {
  id: 'escape',
  title: '방탈출',
  description: '',
  category: '활동형',
  basePoint: 4,
  repeatPoint: 1,
}
const record = (
  id: string,
  status: Submission['status'],
  point?: number,
  teamId = 'team01',
): Submission => ({
  id,
  teamId,
  missionId: 'escape',
  status,
  submittedAt: `2026-09-0${id}T00:00:00Z`,
  awardedPoint: point,
})

describe('점수와 진행 상태', () => {
  it('승인만 합산하고 다른 조와 pending/rejected 점수는 제외한다', () => {
    const records = [
      record('1', 'approved', 4),
      record('2', 'approved', 1),
      record('3', 'pending', 99),
      record('4', 'rejected', 99),
      record('5', 'approved', 4, 'team02'),
    ]
    expect(calculateTeamScore('team01', records)).toBe(5)
    expect(calculateMissionEarnedPoint('team01', 'escape', records)).toBe(5)
    expect(calculateTeamScore('unknown', records)).toBe(0)
  })
  it('다른 조 승인과 반려가 있어도 최초 점수, 같은 조 승인 후에는 반복 1점이다', () => {
    const records = [record('1', 'approved', 4, 'team02'), record('2', 'rejected')]
    expect(calculateNextAwardPoint(mission, 'team01', records)).toBe(4)
    records.push(record('3', 'approved', 4))
    expect(calculateNextAwardPoint(mission, 'team01', records)).toBe(1)
  })
  it('클리어와 반복 대기를 함께 보여주고 두 필터에 포함한다', () => {
    const progress = getMissionProgress('team01', 'escape', [
      record('1', 'approved', 4),
      record('2', 'pending'),
    ])
    expect(progress).toMatchObject({
      state: 'approved',
      pendingCount: 1,
      completionCount: 1,
      repeatCount: 0,
      earnedPoint: 4,
    })
    expect(matchesMissionFilter(progress, 'approved')).toBe(true)
    expect(matchesMissionFilter(progress, 'pending')).toBe(true)
    expect(matchesMissionFilter(progress, 'available')).toBe(false)
  })
  it('반려만 있으면 다시 도전 가능하다', () => {
    expect(getMissionProgress('team01', 'escape', [record('1', 'rejected')]).state).toBe(
      'available',
    )
    expect(getMissionProgress('team01', 'escape', [record('1', 'pending')]).state).toBe('pending')
  })
  it('완료 미션 수와 활동 횟수 및 반복 획득 점수를 구분한다', () => {
    const records = [
      record('1', 'approved', 4),
      record('2', 'approved', 1),
      record('3', 'approved', 1),
    ]
    expect(getTeamSummary('team01', [mission], records)).toMatchObject({
      completed: 1,
      activities: 3,
      score: 6,
      available: 0,
    })
    expect(getMissionProgress('team01', 'escape', records)).toMatchObject({
      firstAwardPoint: 4,
      repeatCount: 2,
      repeatEarnedPoint: 2,
    })
  })
  it('동점에는 공동 순위를 부여한다', () => {
    const teams = [
      { id: 'team01', name: '1조' },
      { id: 'team02', name: '2조' },
      { id: 'team03', name: '3조' },
    ]
    expect(
      getRankedTeams(
        teams,
        [mission],
        [record('1', 'approved', 4), record('2', 'approved', 4, 'team02')],
      ).map((t) => t.rank),
    ).toEqual([1, 1, 3])
  })
})
