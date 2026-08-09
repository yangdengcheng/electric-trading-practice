import { expect, test } from '@playwright/test'
import { installMockCloud, mobileQuestions } from './mockCloud'

test('mobile untimed exam restores its draft and submits with unanswered questions', async ({ page }) => {
  const cloud = await installMockCloud(page, mobileQuestions)
  await page.goto('/exam')

  await expect(page.getByRole('heading', { name: '模拟考试' })).toBeVisible()
  await expect(page.getByText('不限时 · 整套作答')).toBeVisible()
  await expect(page.getByText(/剩余时间|倒计时/)).toHaveCount(0)
  await page.getByRole('button', { name: '开始模拟考试' }).click()

  await page.getByRole('radio', { name: /A.*正确选项 A/ }).check()
  await expect(page.getByRole('button', { name: '第 1 题，已答' })).toBeEnabled()
  await page.reload()
  await expect(page.getByRole('radio', { name: /A.*正确选项 A/ })).toBeChecked()

  await page.getByRole('button', { name: '第 2 题，未答' }).click()
  await page.getByRole('checkbox', { name: /A.*多选正确 A/ }).check()
  await page.getByRole('checkbox', { name: /B.*多选正确 B/ }).check()
  await expect(page.getByRole('button', { name: '第 2 题，已答' })).toBeEnabled()

  page.once('dialog', (dialog) => dialog.accept())
  await page.getByRole('button', { name: '交卷（1 题未答）' }).click()

  await expect(page.getByRole('heading', { name: '考试结果' })).toBeVisible()
  await expect(page.getByText('答对 2 / 3 题，已作答 2 题')).toBeVisible()
  await expect(page.getByRole('link', { name: '查看错题 1' })).toBeVisible()
  expect(cloud.read().examHistory).toHaveLength(1)
  expect(cloud.read().examDrafts['1']).toBeUndefined()
  expect(cloud.consoleErrors).toEqual([])
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
})
