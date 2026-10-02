import { test, expect, type Page } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'
import catalog from '../../src/data/missions.json' with { type: 'json' }

const png = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAACXBIWXMAAAPoAAAD6AG1e1JrAAAAEklEQVQImWNIm+mSNtOFAUIBACPqBQ2ZFLWXAAAAAElFTkSuQmCC',
  'base64',
)
const title = '조원 서로 얼굴 그려주기'
const card = (page: Page, name: string) => page.getByRole('article', { name, exact: true })
const score = async (page: Page) =>
  Number(await page.locator('.detail-score .team-score strong').innerText())
async function photo(page: Page) {
  await page
    .getByLabel('인증 사진', { exact: true })
    .setInputFiles({ name: 'proof.png', mimeType: 'image/png', buffer: png })
  await expect(page.getByAltText('선택한 인증 사진 미리보기')).toBeVisible()
}
async function team(page: Page) {
  await page.getByRole('link', { name: '전체 조 현황', exact: true }).click()
  await page.getByRole('link', { name: '친바 1조 현황 보기', exact: true }).click()
}
async function submit(page: Page, note: string, name = title) {
  await page.getByPlaceholder('미션 검색').fill(name)
  await card(page, name).getByRole('link').click()
  await photo(page)
  await page.getByLabel('어떤 순간이었나요?').fill(note)
  await page.getByRole('button', { name: '인증 요청', exact: true }).click()
  await expect(page).toHaveURL(/teams\/team01\?mission=/)
}
async function admin(page: Page) {
  await page.getByRole('heading', { name: /^(관리자 로그인|인증 관리)$/ }).waitFor()
  if (await page.getByLabel('아이디', { exact: true }).isVisible()) {
    await page.getByLabel('아이디', { exact: true }).fill('admin')
    await page.getByLabel('비밀번호', { exact: true }).fill('RcyDemo!2026')
    await page.getByRole('button', { name: '로그인', exact: true }).click()
  }
  await expect(page.getByRole('heading', { name: '인증 관리', exact: true })).toBeVisible()
  await expect(page.getByText('인증을 불러오고 있어요')).toHaveCount(0)
}
async function review(page: Page, note: string, action: '승인' | '반려') {
  await page.getByRole('link', { name: '관리자', exact: true }).click()
  await admin(page)
  const item = page.locator('.review-card').filter({ hasText: note })
  await item.getByRole('button', { name: '심사하기', exact: true }).click()
  await expect(item.getByRole('img')).toBeVisible()
  if (action === '반려') await item.locator('textarea').fill('검증용 반려 사유')
  await item.getByRole('button', { name: action, exact: true }).click()
  await expect(item).toHaveCount(0)
  await team(page)
}

test('새 목록은 모든 조 0점, 기존 미션 제거', async ({ page }) => {
  await page.goto('/')
  await expect(page.locator('.team-card')).toHaveCount(12)
  expect(await page.locator('.team-card .team-score strong').allTextContents()).toEqual(
    Array(12).fill('0'),
  )
  await team(page)
  await expect(page.getByRole('button', { name: '도전 가능 22', exact: true })).toBeVisible()
  while (await page.getByRole('button', { name: '미션 더 보기', exact: true }).count())
    await page.getByRole('button', { name: '미션 더 보기', exact: true }).click()
  await expect(page.locator('.mission-card')).toHaveCount(catalog.length)
  await expect(card(page, '맛집 가기')).toHaveCount(0)
  await expect(card(page, '연합회식')).toHaveCount(0)
  await expect(card(page, '방탈출 하기')).toContainText('10')
  await expect(card(page, '전주동물원 가기')).toContainText('10')
})

test('A~E: 제출 0점, 승인 5점, 반복 1점, 반려 점수 유지', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto('/#/teams/team01')
  await submit(page, '첫 인증')
  expect(await score(page)).toBe(0)
  await expect(card(page, title)).toContainText('승인 대기')
  await review(page, '첫 인증', '승인')
  expect(await score(page)).toBe(5)
  await submit(page, '반복 인증')
  await expect(card(page, title)).toContainText('반복 인증 1건 승인 대기')
  await review(page, '반복 인증', '승인')
  expect(await score(page)).toBe(6)
  await submit(page, '반려 대상')
  await review(page, '반려 대상', '반려')
  expect(await score(page)).toBe(6)
  await page.locator('.history-panel summary').click()
  await expect(page.locator('.history-list li').first()).toContainText('반려')
  expect(errors).toEqual([])
})

test('같은 미션 두 대기 인증 승인 순서 반영', async ({ page }) => {
  await page.goto('/#/teams/team01')
  await submit(page, '먼저 처리')
  await submit(page, '다음 건')
  await review(page, '먼저 처리', '승인')
  await page.getByRole('link', { name: '관리자', exact: true }).click()
  await admin(page)
  const item = page.locator('.review-card')
  await expect(item).toHaveCount(1)
  await expect(item).toContainText('승인 시 +1점')
  await item.getByRole('button', { name: '심사하기', exact: true }).click()
  await item.getByRole('button', { name: '승인', exact: true }).click()
  await team(page)
  expect(await score(page)).toBe(6)
})

test('방탈출은 1회성 10점, 대기 중과 승인 후 중복 차단', async ({ page }) => {
  await page.goto('/#/teams/team01')
  await submit(page, '방탈출 검증', '방탈출 하기')
  await expect(card(page, '방탈출 하기').getByRole('link')).toHaveCount(0)
  await review(page, '방탈출 검증', '승인')
  expect(await score(page)).toBe(10)
  await page.getByPlaceholder('미션 검색').fill('방탈출 하기')
  await expect(card(page, '방탈출 하기')).toContainText('조별 1회')
  await expect(card(page, '방탈출 하기').getByRole('link')).toHaveCount(0)
})

test('활동형 하루 3건, RCY 하루 택1, 반려 후 슬롯 반환', async ({ page }) => {
  await page.goto('/#/teams/team01')
  for (const name of ['스포츠 활동하기', '노래방 가기', '보드게임 하기'])
    await submit(page, name, name)
  await page.getByPlaceholder('미션 검색').fill('영화 보러 가기')
  await expect(card(page, '영화 보러 가기')).toContainText('하루 3건')
  await review(page, '보드게임 하기', '반려')
  await page.getByPlaceholder('미션 검색').fill('영화 보러 가기')
  await expect(card(page, '영화 보러 가기').getByRole('link')).toBeVisible()
  await submit(page, '회장님 인증', '회장님과 사진 찍기')
  await page.getByPlaceholder('미션 검색').fill('지나가는 RCY')
  await expect(page.locator('.mission-card')).toContainText('하루 1건')
})

test('미정 점수 미션은 표시하되 인증 잠금', async ({ page }) => {
  await page.goto('/#/teams/team01')
  await page.getByPlaceholder('미션 검색').fill('롤링페이퍼')
  await expect(page.locator('.mission-card')).toContainText('점수 미정')
  await expect(page.locator('.mission-card').getByRole('link')).toHaveCount(0)
  await page.getByRole('button', { name: '도전 가능 22', exact: true }).click()
  await expect(page.locator('.mission-card')).toHaveCount(0)
  await page.goto('/#/submit/letter?teamId=team01')
  await expect(page.getByRole('button', { name: '인증 요청', exact: true })).toHaveCount(0)
})

test('관리자 6건씩 보기, 조별 필터, 더 보기와 심사 후 초점', async ({ page }) => {
  await page.goto('/#/teams/team01')
  for (let i = 0; i < 7; i++) await submit(page, '페이지 검증 ' + i)
  await page.getByRole('link', { name: '관리자', exact: true }).click()
  await admin(page)
  await expect(page.locator('.review-card')).toHaveCount(6)
  await expect(page.locator('.count-bubble')).toHaveText('7')
  await page.getByRole('button', { name: '인증 더 보기', exact: true }).click()
  await expect(page.locator('.review-card')).toHaveCount(7)
  await expect(
    page.locator('.review-card').nth(6).getByRole('button', { name: '심사하기', exact: true }),
  ).toBeFocused()
  const first = page.locator('.review-card').first()
  await first.getByRole('button', { name: '심사하기', exact: true }).click()
  await expect(first.getByRole('img')).toBeVisible()
  await first.getByRole('button', { name: '승인', exact: true }).click()
  await expect(page.locator('.review-card')).toHaveCount(6)
  await expect(
    page.locator('.review-card').first().getByRole('button', { name: '심사하기', exact: true }),
  ).toBeFocused()
  await page.getByLabel('심사할 조 필터').selectOption('team02')
  await expect(page.getByRole('heading', { name: '대기 중인 인증이 없어요' })).toBeVisible()
  await page.getByLabel('심사할 조 필터').selectOption('all')
  await expect(page.locator('.review-card')).toHaveCount(6)
})

test('잘못된 사진 거절과 직접 링크 오류', async ({ page }) => {
  await page.goto('/#/submit/sports?teamId=team01')
  await page.getByRole('button', { name: '인증 요청', exact: true }).click()
  await expect(page.locator('#form-error')).toContainText('인증 사진')
  await page
    .getByLabel('인증 사진', { exact: true })
    .setInputFiles({ name: 'bad.txt', mimeType: 'text/plain', buffer: Buffer.from('bad') })
  await expect(page.locator('#proof-error')).toBeVisible()
  await page.getByRole('button', { name: '다른 사진 선택하기' }).click()
  await photo(page)
  await page.getByRole('button', { name: '인증 요청', exact: true }).click()
  await expect(card(page, '스포츠 활동하기')).toContainText('승인 대기')
  for (const [path, heading] of [
    ['teams/missing', '조를 찾을 수 없어요'],
    ['submit/missing?teamId=team01', '미션을 찾을 수 없어요'],
    ['missing', '길을 조금 벗어났네요'],
  ]) {
    await page.goto('/#/' + path)
    await expect(page.getByRole('heading', { name: heading, exact: true })).toBeVisible()
  }
})

test('모바일 페이지 나누기와 검색, 제출 승인', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/#/teams/team01')
  await expect(page.locator('.mission-card')).toHaveCount(6)
  await page.getByRole('button', { name: '미션 더 보기', exact: true }).click()
  await expect(page.locator('.mission-card')).toHaveCount(12)
  await expect(page.locator('.mission-card').nth(6).getByRole('heading')).toBeFocused()
  await page.getByLabel('미션 분류').selectOption('봉사형')
  await expect(page.locator('.mission-card')).toHaveCount(3)
  await page.getByPlaceholder('미션 검색').fill('없는미션')
  await expect(page.getByRole('heading', { name: '조건에 맞는 미션이 없어요' })).toBeVisible()
  await page.getByRole('button', { name: '필터 초기화' }).click()
  await submit(page, '모바일 검증')
  await review(page, '모바일 검증', '승인')
  expect(await score(page)).toBe(5)
})

for (const width of [360, 390, 768, 1440])
  test(width + 'px 반응형과 접근성', async ({ page }) => {
    await page.setViewportSize({ width, height: 900 })
    for (const path of ['/', '/#/teams/team01', '/#/submit/sports?teamId=team01', '/#/admin']) {
      await page.goto(path)
      if (path === '/#/admin') await admin(page)
      await expect(page.locator('h1').first()).toBeVisible()
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
        true,
      )
      if (width === 390)
        expect(
          (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze())
            .violations,
        ).toEqual([])
    }
  })

test('인증 사진 펼친 관리자 접근성', async ({ page }) => {
  await page.goto('/#/teams/team01')
  await submit(page, '접근성 검증')
  await page.getByRole('link', { name: '관리자', exact: true }).click()
  await admin(page)
  await page.locator('.review-card').getByRole('button', { name: '심사하기', exact: true }).click()
  expect(
    (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze())
      .violations,
  ).toEqual([])
})

test('관리자 로그인 오류와 로그아웃 후 접근 차단', async ({ page }) => {
  await page.goto('/#/admin')
  await page.getByLabel('아이디', { exact: true }).fill('admin')
  await page.getByLabel('비밀번호', { exact: true }).fill('wrong')
  await page.getByRole('button', { name: '로그인', exact: true }).click()
  await expect(page.getByRole('alert')).toContainText('비밀번호')
  await admin(page)
  await expect(page.getByRole('heading', { name: '대기 중인 인증이 없어요' })).toBeVisible()
  await page.getByRole('button', { name: '로그아웃', exact: true }).click()
  await expect(page.getByRole('heading', { name: '관리자 로그인' })).toBeVisible()
})

test('정적 배포 하위 경로 새로고침과 404', async ({ page, request }) => {
  const base = 'http://127.0.0.1:4174/rcy-demo/'
  const failures: string[] = []
  page.on('response', (r) => {
    if (r.status() >= 400) failures.push(r.url())
  })
  for (const hash of ['', '#/teams/team01', '#/submit/sports?teamId=team01', '#/admin']) {
    await page.goto(base + hash)
    await expect(page.locator('h1').first()).toBeVisible()
    await page.reload()
    await expect(page.locator('h1').first()).toBeVisible()
  }
  expect(failures).toEqual([])
  for (const path of ['assets/missing.js', 'teams/team01', '../favicon.svg'])
    expect((await request.get(base + path)).status()).toBe(404)
  expect((await request.get(base.slice(0, -1), { maxRedirects: 0 })).status()).toBe(301)
})
