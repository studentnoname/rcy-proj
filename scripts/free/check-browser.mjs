import assert from 'node:assert/strict'
import { readFile, writeFile } from 'node:fs/promises'
import { chromium, expect } from '@playwright/test'
import { createClient } from '@supabase/supabase-js'
import { apiKeys, assertFreeProject, projectUrl, query } from './management.mjs'
import { projectPath } from '../shared/paths.mjs'

await assertFreeProject()
const { service } = await apiKeys()
const privileged = createClient(projectUrl, service, {
  auth: { persistSession: false, autoRefreshToken: false },
})
const credentials = JSON.parse(
  await readFile(projectPath('artifacts/free-deployment/admin.local.json'), 'utf8'),
)
const browser = await chromium.launch({ channel: 'msedge', headless: true })
const userContext = await browser.newContext({
  viewport: { width: 390, height: 844 },
  isMobile: true,
  hasTouch: true,
})
const adminContext = await browser.newContext({ viewport: { width: 1440, height: 1000 } })
const user = await userContext.newPage()
const admin = await adminContext.newPage()
const errors = []
const ids = []
for (const page of [user, admin]) page.on('pageerror', (error) => errors.push(error.message))
const site = 'https://rcy-proj.web.app'
const note = 'RCY_BROWSER_DEPLOYMENT_CHECK'
const png = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAACXBIWXMAAAPoAAAD6AG1e1JrAAAAEklEQVQImWNIm+mSNtOFAUIBACPqBQ2ZFLWXAAAAAElFTkSuQmCC',
  'base64',
)
try {
  const response = await user.goto(site)
  assert.ok(response.ok())
  assert.ok(response.headers()['content-security-policy'].includes(projectUrl))
  await expect(user.getByRole('heading', { name: '우리 조는 어디쯤?' })).toBeVisible()
  await expect(user.locator('.team-card')).toHaveCount(12)
  await expect(user.locator('.team-card .team-avatar svg')).toHaveCount(12)
  assert.equal(await user.locator('.demo-banner').count(), 0)
  await user.screenshot({
    path: projectPath('artifacts/free-deployment/mobile.png'),
    fullPage: true,
  })
  await admin.goto(`${site}/#/admin`)
  await expect(admin.getByRole('heading', { name: '관리자 로그인' })).toBeVisible()
  await admin.getByLabel('아이디', { exact: true }).fill(credentials.username)
  await admin.getByLabel('비밀번호', { exact: true }).fill(credentials.password)
  await admin.getByRole('button', { name: '로그인', exact: true }).click()
  await expect(admin.getByRole('heading', { name: '인증 관리', exact: true })).toBeVisible()
  await admin.getByRole('button', { name: '관리자 보안 설정', exact: true }).click()
  await expect(admin.getByText('최근 24시간 사진 접근 허용', { exact: false })).toBeVisible()
  await expect(admin.getByRole('button', { name: '인증 앱 등록', exact: true })).toBeVisible()
  await admin.getByRole('button', { name: '관리자 보안 설정', exact: true }).click()
  for (const [index, action] of ['승인', '승인', '반려'].entries()) {
    await user.goto(`${site}/#/submit/portrait?teamId=team12`)
    await expect(user.getByRole('heading', { name: '함께한 순간을 남겨요.' })).toBeVisible()
    await user
      .getByLabel('인증 사진', { exact: true })
      .setInputFiles({ name: 'proof.png', mimeType: 'image/png', buffer: png })
    await expect(user.getByAltText('선택한 인증 사진 미리보기')).toBeVisible()
    await user.getByLabel('어떤 순간이었나요?').fill(`${note}_${index}`)
    const submitted = user.waitForResponse(
      (response) =>
        response.url().endsWith('/functions/v1/rcy-submit') &&
        response.request().method() === 'POST',
    )
    await user.getByRole('button', { name: '인증 요청', exact: true }).click()
    const result = await submitted
    assert.ok(result.ok(), `Browser submission failed: ${result.status()}`)
    ids.push((await result.json()).id)
    await expect(user).toHaveURL(/#\/teams\/team12\?mission=portrait$/)
    await admin.reload()
    const card = admin
      .getByRole('article', { name: '친바 12조 조원 서로 얼굴 그려주기 인증', exact: true })
      .filter({ hasText: `${note}_${index}` })
    await card.getByRole('button', { name: '심사하기', exact: true }).click()
    await expect(card.locator('.proof-enlarge img')).toBeVisible()
    assert.ok(
      await card
        .locator('.proof-enlarge img')
        .evaluate((image) => image.complete && image.naturalWidth > 0),
    )
    await card.locator('.proof-enlarge').click()
    await expect(card.getByRole('dialog')).toBeVisible()
    await expect(card.getByAltText('확대한 인증 사진')).toBeVisible()
    await card.getByRole('button', { name: '사진 닫기', exact: true }).click()
    await expect(card.getByRole('dialog')).not.toBeVisible()
    if (index === 0)
      await admin.screenshot({
        path: projectPath('artifacts/free-deployment/admin-review.png'),
        fullPage: true,
      })
    if (action === '반려') await card.locator('textarea').fill('배포 검증용 반려')
    await card.getByRole('button', { name: action, exact: true }).click()
    await expect(card).toHaveCount(0)
    await user.reload()
    await expect(user.locator('.detail-score .team-score strong')).toHaveText(
      index === 0 ? '5' : '6',
    )
  }
  await admin.getByRole('button', { name: '로그아웃', exact: true }).click()
  await expect(admin.getByRole('heading', { name: '관리자 로그인' })).toBeVisible()
  for (const width of [360, 390, 768, 1440]) {
    await user.setViewportSize({ width, height: 900 })
    for (const path of [
      '/',
      '/#/teams/team12',
      '/#/submit/escape?teamId=team12',
      '/#/admin/login',
    ]) {
      await user.goto(site + path)
      await expect(user.locator('h1')).toBeVisible()
      assert.ok(
        await user.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
        `${width}px overflow on ${path}`,
      )
    }
  }
  await user.setViewportSize({ width: 1440, height: 1000 })
  await user.goto(site)
  await expect(user.locator('.team-card')).toHaveCount(12)
  await user.screenshot({
    path: projectPath('artifacts/free-deployment/desktop.png'),
    fullPage: true,
  })
  assert.deepEqual(errors, [])
  const report = {
    checkedAt: new Date().toISOString(),
    site,
    scenarios:
      'anonymous mobile photo → separate desktop admin approval → repeat +1 → reject 0 → logout',
    viewports: [360, 390, 768, 1440],
    consoleErrors: errors.length,
  }
  await writeFile(
    projectPath('artifacts/free-deployment/browser-check.json'),
    JSON.stringify(report, null, 2),
  )
  console.log(JSON.stringify(report, null, 2))
} finally {
  // Retain a failed screenshot without saving password fields or session storage.
  if (ids.length) {
    assert.ok(ids.every((id) => /^[0-9a-f-]{36}$/.test(id)))
    const list = ids.map((id) => `'${id}'::uuid`).join(',')
    const records = await query(
      `select proof_path from rcy.submissions where id in (${list}) and note like '${note}_%'`,
    )
    assert.equal(records.length, ids.length, 'Cleanup owner mismatch')
    const result = await privileged.storage
      .from('rcy-proofs')
      .remove(records.map((row) => row.proof_path))
    if (result.error) throw new Error('Cannot remove test photos')
    await query(
      `begin; delete from rcy.proof_access where submission_id in (${list}); delete from rcy.review_audit where submission_id in (${list}); delete from rcy.upload_requests where submission_id in (${list}); delete from rcy.submissions where id in (${list}) and note like '${note}_%'; commit;`,
    )
  }
  await browser.close()
}
