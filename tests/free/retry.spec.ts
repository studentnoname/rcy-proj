import { test, expect, type Page } from '@playwright/test'
import jpeg from 'jpeg-js'

const proof = Buffer.from(
  jpeg.encode({ width: 2, height: 2, data: Buffer.alloc(16, 180) }, 70).data,
)
async function setup(page: Page) {
  await page.route('https://ycvjhfmoqmxutjnwazgu.supabase.co/rest/v1/rpc/*', async (route) => {
    const catalog = route.request().url().endsWith('/rcy_catalog')
    await route.fulfill({
      json: catalog
        ? {
            teams: [{ id: 'team01', name: '친바 1조' }],
            missions: [
              {
                id: 'sports',
                title: '스포츠 활동하기',
                description: '',
                basePoint: 1,
                repeatPoint: 1,
                category: '활동형',
              },
            ],
          }
        : { version: 'fixture:0', reset: true, changes: [], deletedIds: [] },
      headers: { 'Access-Control-Allow-Origin': '*' },
    })
  })
  await page.goto('/#/submit/sports?teamId=team01')
  await page
    .getByLabel('인증 사진', { exact: true })
    .setInputFiles({ name: 'proof.jpg', mimeType: 'image/jpeg', buffer: proof })
  await expect(page.getByAltText('선택한 인증 사진 미리보기')).toBeVisible()
}

test('응답 유실·새로고침·요청 제한 뒤에도 같은 사진·설명·요청 ID로 복구한다', async ({ page }) => {
  const requests: Record<string, unknown>[] = []
  await page.route('**/functions/v1/rcy-submit', async (route) => {
    requests.push(route.request().postDataJSON())
    if (requests.length === 1) return route.abort('connectionfailed')
    if (requests.length === 2)
      return route.fulfill({
        status: 429,
        json: { error: '잠시 후 다시 시도해 주세요.', restartAllowed: false },
        headers: { 'Access-Control-Allow-Origin': '*' },
      })
    await route.fulfill({
      status: 200,
      json: {
        id: 'saved',
        teamId: 'team01',
        missionId: 'sports',
        status: 'pending',
        submittedAt: new Date().toISOString(),
      },
      headers: { 'Access-Control-Allow-Origin': '*' },
    })
  })
  await setup(page)
  await page.getByLabel('어떤 순간이었나요?').fill('응답이 유실된 원래 활동')
  await page.getByRole('button', { name: '인증 요청', exact: true }).click()
  await expect(page.getByRole('button', { name: '이전 인증 다시 확인' })).toBeEnabled()
  await page.reload()
  await page.getByRole('button', { name: '이전 인증 다시 확인' }).click()
  await expect.poll(() => requests.length).toBe(2)
  await expect(page.getByRole('button', { name: '이전 인증 다시 확인' })).toBeEnabled()
  await expect(page.getByLabel('인증 사진', { exact: true })).toHaveCount(0)
  await page.reload()
  await page.getByRole('button', { name: '이전 인증 다시 확인' }).click()
  await expect(page).toHaveURL(/teams\/team01/)
  expect(requests).toHaveLength(3)
  expect(requests[1]).toEqual(requests[0])
  expect(requests[2]).toEqual(requests[0])
})

test('서버가 저장 실패를 확정한 뒤에는 수정한 내용을 새 요청으로 제출한다', async ({ page }) => {
  const requests: Record<string, unknown>[] = []
  await page.route('**/functions/v1/rcy-submit', async (route) => {
    requests.push(route.request().postDataJSON())
    await route.fulfill({
      status: 503,
      json: { error: '저장 실패', restartAllowed: true },
      headers: { 'Access-Control-Allow-Origin': '*' },
    })
  })
  await setup(page)
  await page.getByRole('button', { name: '인증 요청', exact: true }).click()
  await expect(page.getByRole('button', { name: '인증 요청', exact: true })).toBeEnabled()
  await page
    .getByLabel('인증 사진', { exact: true })
    .setInputFiles({ name: 'proof.jpg', mimeType: 'image/jpeg', buffer: proof })
  await page.getByLabel('어떤 순간이었나요?').fill('수정한 활동 설명')
  await page.getByRole('button', { name: '인증 요청', exact: true }).click()
  await expect.poll(() => requests.length).toBe(2)
  expect(requests[1]?.requestId).not.toEqual(requests[0]?.requestId)
  expect(requests[1]?.note).toBe('수정한 활동 설명')
})

test('임시 사진 만료 후 원본 없이 결과를 확인하고 중복 제출을 막는다', async ({ page }) => {
  let uploads = 0
  let receipt: Record<string, unknown> | undefined
  await page.route('**/functions/v1/rcy-submit', async (route) => {
    uploads++
    await route.abort('connectionfailed')
  })
  await page.route('**/functions/v1/rcy-submit/receipt', async (route) => {
    receipt = route.request().postDataJSON()
    await route.fulfill({
      json: {
        status: 'completed',
        submission: {
          id: 'saved',
          teamId: 'team01',
          missionId: 'sports',
          status: 'pending',
          submittedAt: new Date().toISOString(),
        },
      },
      headers: { 'Access-Control-Allow-Origin': '*' },
    })
  })
  await setup(page)
  await page.getByLabel('어떤 순간이었나요?').fill('임시 설명')
  await page.getByRole('button', { name: '인증 요청', exact: true }).click()
  await expect(page.getByRole('button', { name: '이전 인증 다시 확인' })).toBeEnabled()
  const prior = await page.evaluate(
    async () =>
      new Promise<{ name: string; prepared: boolean; fingerprint: string }>((resolve, reject) => {
        const open = indexedDB.open('rcy-pending-submissions')
        open.onsuccess = () => {
          const tx = open.result.transaction('drafts', 'readwrite'),
            store = tx.objectStore('drafts')
          const get = store.get('supabase:team01:sports')
          get.onsuccess = () => {
            const draft = get.result
            draft.createdAt = Date.now() - 73 * 3600_000
            store.put(draft, 'supabase:team01:sports')
            tx.oncomplete = () => {
              open.result.close()
              resolve({
                name: draft.proof.name,
                prepared: draft.prepared,
                fingerprint: draft.receiptFingerprint,
              })
            }
          }
          tx.onerror = () => reject(tx.error)
        }
      }),
  )
  expect(prior.name).toBe('proof.jpg')
  expect(prior.prepared).toBe(true)
  await page.reload()
  await expect(
    page.getByText('기기에 임시 보관한 사진은 만료되어 삭제했어요.', { exact: false }),
  ).toBeVisible()
  const stored = await page.evaluate(
    async () =>
      new Promise<{ size: number; note?: string }>((resolve) => {
        const open = indexedDB.open('rcy-pending-submissions')
        open.onsuccess = () => {
          const get = open.result
            .transaction('drafts')
            .objectStore('drafts')
            .get('supabase:team01:sports')
          get.onsuccess = () => {
            open.result.close()
            resolve({ size: get.result.proof.size, note: get.result.note })
          }
        }
      }),
  )
  expect(stored.size).toBe(0)
  expect(stored.note).toBeUndefined()
  await page.getByRole('button', { name: '이전 인증 다시 확인' }).click()
  await expect(page).toHaveURL(/teams\/team01/)
  expect(uploads).toBe(1)
  expect(receipt?.fingerprint).toBe(prior.fingerprint)
  expect(Object.keys(receipt!)).toEqual(['requestId', 'fingerprint'])
})
