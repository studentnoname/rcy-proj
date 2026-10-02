import { describe, expect, it, vi } from 'vitest'
import { PublicSubmissionCache, type PublicSnapshot } from './PublicSubmissionCache'
import type { Submission } from '../domain/submission'

const pending: Submission = {
  id: 'one',
  teamId: 'team01',
  missionId: 'escape',
  status: 'pending',
  submittedAt: '2026-09-16T00:00:00Z',
}
describe('공개 현황 버전 조회', () => {
  it('변경분과 삭제를 합치고 전체 초기화 시 이전 기록을 지운다', async () => {
    const fetch = vi
      .fn()
      .mockResolvedValueOnce({ version: 'e:1', reset: true, changes: [pending], deletedIds: [] })
      .mockResolvedValueOnce({
        version: 'e:2',
        changes: [{ ...pending, status: 'approved', awardedPoint: 3 }],
        deletedIds: [],
      })
      .mockResolvedValueOnce({ version: 'e:3', changes: [], deletedIds: ['one'] })
      .mockResolvedValueOnce({ version: 'f:0', reset: true, changes: [], deletedIds: [] })
    const cache = new PublicSubmissionCache(fetch)
    await cache.read()
    cache.invalidate()
    expect((await cache.read())[0]?.awardedPoint).toBe(3)
    expect(fetch).toHaveBeenLastCalledWith('e:1')
    expect(await cache.read()).toEqual([])
    expect(await cache.read()).toEqual([])
  })
  it('동시 조회는 공유하고 변경 없는 응답은 기존 배열을 유지한다', async () => {
    const fetch = vi
      .fn()
      .mockResolvedValueOnce({ version: 'v1', submissions: [pending] })
      .mockResolvedValueOnce({ version: 'v1' })
    const cache = new PublicSubmissionCache(fetch)
    const [first, concurrent] = await Promise.all([cache.read(), cache.read()])
    expect(fetch).toHaveBeenCalledTimes(1)
    expect(concurrent).toBe(first)
    expect(await cache.read()).toBe(first)
    expect(fetch).toHaveBeenLastCalledWith('v1')
  })
  it('조회 중 승인되면 이전 응답을 버리고 새 점수로 다시 조회한다', async () => {
    let finish!: (value: PublicSnapshot) => void
    const fetch = vi
      .fn()
      .mockImplementationOnce(
        () =>
          new Promise<PublicSnapshot>((resolve) => {
            finish = resolve
          }),
      )
      .mockResolvedValueOnce({
        version: 'v2',
        submissions: [{ ...pending, status: 'approved', awardedPoint: 4 }],
      })
    const cache = new PublicSubmissionCache(fetch)
    const reading = cache.read()
    cache.invalidate()
    finish({ version: 'v1', submissions: [pending] })
    expect((await reading)[0]?.awardedPoint).toBe(4)
    expect(fetch).toHaveBeenCalledTimes(2)
    expect(fetch).toHaveBeenLastCalledWith(null)
  })
  it('일시적 실패 뒤 재시도하며 알 수 없는 버전의 빈 응답을 수락하지 않는다', async () => {
    const fetch = vi
      .fn()
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce({ version: 'v1' })
      .mockResolvedValueOnce({ version: 'v1', submissions: [] })
    const cache = new PublicSubmissionCache(fetch)
    await expect(cache.read()).rejects.toThrow('offline')
    await expect(cache.read()).rejects.toThrow('기록을 다시 불러와 주세요.')
    expect(await cache.read()).toEqual([])
  })
})
