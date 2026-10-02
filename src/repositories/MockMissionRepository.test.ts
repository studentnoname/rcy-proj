import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Mission } from '../domain/mission'
import { MockMissionRepository } from './MockMissionRepository'
import type { CreateSubmissionInput } from './MissionRepository'

const mission: Mission = {
  id: 'escape',
  title: '방탈출',
  description: '',
  category: '활동형',
  basePoint: 4,
  repeatPoint: 1,
}
const repos: MockMissionRepository[] = []
const photo = () =>
  new File(
    [
      Buffer.from(
        'iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAACXBIWXMAAAPoAAAD6AG1e1JrAAAAEklEQVQImWNIm+mSNtOFAUIBACPqBQ2ZFLWXAAAAAElFTkSuQmCC',
        'base64',
      ),
    ],
    'proof.png',
    { type: 'image/png' },
  )
beforeEach(() =>
  vi.stubGlobal('createImageBitmap', async () => ({ width: 2, height: 2, close() {} })),
)
async function setup(authenticated = true) {
  const repo = new MockMissionRepository({
    teams: [{ id: 'team01', name: '친바 1조' }],
    missions: [mission],
    submissions: [],
  })
  repos.push(repo)
  if (authenticated) await repo.loginAdmin('admin', 'RcyDemo!2026')
  return repo
}
const input = (requestId = crypto.randomUUID()): CreateSubmissionInput => ({
  teamId: 'team01',
  missionId: 'escape',
  requestId,
  note: '조원들과 방탈출을 했어요.',
  proof: photo(),
})
afterEach(() => {
  vi.unstubAllGlobals()
  repos.splice(0).forEach((repo) => repo.dispose())
})

describe('Mock 승인과 제출 경계', () => {
  it('제출은 pending이며 클라이언트가 보낸 점수와 상태를 신뢰하지 않는다', async () => {
    const repo = await setup()
    const forged = { ...input(), status: 'approved', awardedPoint: 100 }
    const submission = await repo.createSubmission(forged)
    expect(submission.status).toBe('pending')
    expect(submission).not.toHaveProperty('awardedPoint')
    expect((await repo.approveSubmission(submission.id)).awardedPoint).toBe(4)
  })
  it('같은 요청은 하나만 생성하고 서로 다른 활동 요청은 허용한다', async () => {
    const repo = await setup()
    const request = input()
    const [first, duplicate] = await Promise.all([
      repo.createSubmission(request),
      repo.createSubmission(request),
    ])
    expect(first.id).toBe(duplicate.id)
    await repo.createSubmission(input())
    expect(await repo.getSubmissions()).toHaveLength(2)
  })
  it('대기 두 건을 함께 승인해도 기본 점수는 한 번만 지급한다', async () => {
    const repo = await setup()
    const first = await repo.createSubmission(input())
    const second = await repo.createSubmission(input())
    const approvals = await Promise.all([
      repo.approveSubmission(first.id),
      repo.approveSubmission(second.id),
    ])
    expect(approvals.map((s) => s.awardedPoint)).toEqual([4, 1])
  })
  it('승인된 인증의 재승인과 반려를 차단한다', async () => {
    const repo = await setup()
    const submission = await repo.createSubmission(input())
    const results = await Promise.allSettled([
      repo.approveSubmission(submission.id),
      repo.approveSubmission(submission.id),
    ])
    expect(results.map((result) => result.status)).toEqual(['fulfilled', 'rejected'])
    await expect(repo.rejectSubmission(submission.id, '사진 확인 필요')).rejects.toThrow(
      '이미 심사',
    )
  })
  it('반려 기록을 유지하고 새 인증의 최초 점수는 그대로다', async () => {
    const repo = await setup()
    const first = await repo.createSubmission(input())
    expect(await repo.rejectSubmission(first.id, '사진 확인 필요')).not.toHaveProperty(
      'awardedPoint',
    )
    await expect(repo.approveSubmission(first.id)).rejects.toThrow('이미 심사')
    const second = await repo.createSubmission(input())
    expect((await repo.approveSubmission(second.id)).awardedPoint).toBe(4)
    expect((await repo.getSubmissions()).find((s) => s.id === first.id)?.status).toBe('rejected')
  })
  it('조회 결과를 수정해 Repository 원본을 바꿀 수 없다', async () => {
    const repo = await setup()
    const submission = await repo.createSubmission(input())
    submission.status = 'approved'
    const missions = await repo.getMissions()
    missions[0]!.basePoint = 5
    expect((await repo.getSubmissions())[0]!.status).toBe('pending')
    expect((await repo.getMissions())[0]!.basePoint).toBe(4)
  })
  it('조·미션·설명·파일 입력을 검증한다', async () => {
    const repo = await setup()
    await expect(repo.createSubmission({ ...input(), teamId: 'missing' })).rejects.toThrow('조')
    await expect(repo.createSubmission({ ...input(), missionId: 'missing' })).rejects.toThrow(
      '미션',
    )
    await expect(
      repo.createSubmission({ ...input(), proof: undefined as unknown as File }),
    ).rejects.toThrow('인증 사진')
    await expect(repo.createSubmission({ ...input(), note: 'a'.repeat(1001) })).rejects.toThrow(
      '1,000자',
    )
    await expect(
      repo.createSubmission({
        ...input(),
        proof: new File(['bad'], 'x.txt', { type: 'text/plain' }),
      }),
    ).rejects.toThrow('이미지')
    await expect(
      repo.createSubmission({
        ...input(),
        proof: new File([new Uint8Array(10 * 1024 * 1024 + 1)], 'x.png', { type: 'image/png' }),
      }),
    ).rejects.toThrow('10MB')
    expect(await repo.getSubmissions()).toHaveLength(0)
  })
  it('사진만으로 제출할 수 있으며 미리보기 URL을 반환한다', async () => {
    const repo = await setup()
    const submission = await repo.createSubmission({
      ...input(),
      note: '',
      proof: photo(),
    })
    expect(submission).not.toHaveProperty('proofUrl')
    expect(await repo.getProofUrl(submission.id)).toMatch(/^blob:/)
    expect(submission.status).toBe('pending')
  })
})

it('로그인 전 승인·사진 조회를 차단하고 공개 응답에서 설명을 제거한다', async () => {
  const repo = await setup(false)
  const submission = await repo.createSubmission(input())
  await expect(repo.approveSubmission(submission.id)).rejects.toThrow('로그인')
  await expect(repo.getReviewSubmissions()).rejects.toThrow('로그인')
  await expect(repo.getProofUrl(submission.id)).rejects.toThrow('로그인')
  expect((await repo.getSubmissions())[0]).not.toHaveProperty('note')
  await expect(repo.loginAdmin('admin', 'wrong')).rejects.toThrow('올바르지')
  await repo.loginAdmin('admin', 'RcyDemo!2026')
  expect((await repo.getReviewSubmissions())[0]?.note).toBe(input().note)
  await repo.logoutAdmin()
  await expect(repo.approveSubmission(submission.id)).rejects.toThrow('로그인')
})

it('MIME 위조·요청 ID 재사용 변조·제출 폭주를 거절한다', async () => {
  const repo = await setup()
  await expect(
    repo.createSubmission({
      ...input(),
      proof: new File(['text'], 'fake.png', { type: 'image/png' }),
    }),
  ).rejects.toThrow('실제 파일')
  const first = input()
  await repo.createSubmission(first)
  await expect(repo.createSubmission({ ...first, note: '변경한 내용' })).rejects.toThrow(
    '다른 내용',
  )
  for (let i = 0; i < 9; i++) await repo.createSubmission(input())
  await expect(repo.createSubmission(input())).rejects.toThrow('1분')
})
