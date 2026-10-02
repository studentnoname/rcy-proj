import { describe, expect, it } from 'vitest'
import { koreaDay, missionRestriction } from './missionRules'
import type { Mission } from '../domain/mission'
import type { Submission } from '../domain/submission'

const sports: Mission = {
  id: 'sports',
  title: '스포츠',
  description: '',
  basePoint: 1,
  repeatPoint: 1,
  category: '활동형',
  categoryDailyLimit: 3,
}
const escape: Mission = { ...sports, id: 'escape', title: '방탈출', basePoint: 10, oneTime: true }
const at = '2026-09-18T00:00:00Z'
const record = (
  id: string,
  missionId = 'sports',
  status: Submission['status'] = 'pending',
): Submission => ({ id, teamId: 'team01', missionId, status, submittedAt: at })

describe('조별 참여 제한', () => {
  it('한국 시간 자정과 조·분야별 일일 제한을 적용한다', () => {
    expect(koreaDay('2026-09-17T14:59:59Z')).toBe('2026-09-17')
    expect(koreaDay('2026-09-17T15:00:00Z')).toBe('2026-09-18')
    const records = [record('1'), record('2'), record('3', 'escape')]
    expect(
      missionRestriction(sports, 'team01', records, [sports, escape], { submittedAt: at }),
    ).toContain('3건')
    expect(
      missionRestriction(sports, 'team02', records, [sports, escape], { submittedAt: at }),
    ).toBeNull()
    expect(
      missionRestriction(sports, 'team01', records, [sports, escape], {
        submittedAt: '2026-09-19T00:00:00Z',
      }),
    ).toBeNull()
  })
  it('1회성 미션은 대기·승인이 있으면 막고 반려 뒤에는 다시 허용한다', () => {
    expect(missionRestriction(escape, 'team01', [record('1', 'escape')], [escape])).toContain('1회')
    expect(
      missionRestriction(escape, 'team01', [record('1', 'escape', 'rejected')], [escape]),
    ).toBeNull()
    expect(
      missionRestriction(escape, 'team01', [record('1', 'escape')], [escape], {
        excludeId: '1',
        approvedOnly: true,
      }),
    ).toBeNull()
  })
})
