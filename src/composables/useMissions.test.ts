import { describe, expect, it, vi } from 'vitest'
import { createMissionStore } from './useMissions'
import { MockMissionRepository } from '../repositories/MockMissionRepository'
import { mockMissions, mockTeams } from '../data/mockData'

describe('화면 데이터의 실패 및 재시도', () => {
  it('조회 실패를 표시하고 재시도하면 데이터를 복구한다', async () => {
    const repository = new MockMissionRepository()
    const getMissions = vi
      .spyOn(repository, 'getMissions')
      .mockRejectedValueOnce(new Error('조회 연결 실패'))
    const store = createMissionStore(repository)
    await store.load()
    expect(store.loading.value).toBe(false)
    expect(store.error.value).toBe('조회 연결 실패')
    expect(store.teams.value).toHaveLength(0)
    await store.load()
    expect(store.error.value).toBe('')
    expect(store.teams.value).toHaveLength(12)
    expect(store.missions.value).toHaveLength(24)
    expect(getMissions).toHaveBeenCalledTimes(2)
  })

  it('심사 저장에 실패하면 화면 점수와 상태를 먼저 바꾸지 않는다', async () => {
    const repository = new MockMissionRepository({
      teams: mockTeams,
      missions: mockMissions,
      submissions: [
        {
          id: 'review-failure',
          teamId: 'team01',
          missionId: 'portrait',
          status: 'pending',
          submittedAt: new Date().toISOString(),
        },
      ],
    })
    const store = createMissionStore(repository)
    await store.load()
    const pending = store.submissions.value.find((s) => s.status === 'pending')!
    await repository.loginAdmin('admin', 'RcyDemo!2026')
    vi.spyOn(repository, 'approveSubmission').mockRejectedValueOnce(new Error('저장 실패'))
    await expect(store.reviewSubmission(pending.id, 'approve')).rejects.toThrow('저장 실패')
    expect(store.submissions.value.find((s) => s.id === pending.id)?.status).toBe('pending')
    expect(store.notice.value).toBe('')
    await store.reviewSubmission(pending.id, 'approve')
    expect(store.submissions.value.find((s) => s.id === pending.id)?.status).toBe('approved')
  })
})
