import { expect, test } from '@playwright/test'
import { installMockCloud, mobileQuestions } from './mockCloud'

test('mobile practice creates a wrong answer and two correct reviews master it', async ({ page }) => {
  const cloud = await installMockCloud(page, [mobileQuestions[0]!])
  await page.goto('/')

  await page.getByRole('link', { name: '开始第 1 套' }).click()
  await page.getByRole('radio', { name: /B.*错误选项 B/ }).check()
  await page.getByRole('button', { name: '确认答案' }).click()
  await expect(page.getByRole('status')).toContainText('回答错误')

  await page.getByRole('link', { name: '错题' }).click()
  await expect(page.getByRole('heading', { name: '错题集' })).toBeVisible()
  await page.getByRole('button', { name: '复习模式' }).click()

  await answerReview(page, 'A', '正确选项 A', '1/2')
  await answerReview(page, 'B', '错误选项 B', '0/2')
  await answerReview(page, 'A', '正确选项 A', '1/2')

  await page.getByRole('radio', { name: /A.*正确选项 A/ }).check()
  await page.getByRole('button', { name: '确认答案' }).click()
  await expect(page.getByRole('heading', { name: '已掌握这道错题' })).toBeVisible()
  await expect(page.getByText('连续答对 2/2')).toBeVisible()
  await page.getByRole('button', { name: '继续复习错题' }).click()
  await expect(page.getByRole('heading', { name: '暂无错题' })).toBeVisible()

  expect(cloud.read().questionProgress['e2e-single-1']).toMatchObject({
    isWrong: false,
    correctStreak: 2,
  })
  expect(cloud.consoleErrors).toEqual([])
  await expectNoHorizontalOverflow(page)
})

async function answerReview(
  page: import('@playwright/test').Page,
  key: string,
  text: string,
  streak: string,
) {
  await page.getByRole('radio', { name: new RegExp(`${key}.*${text}`) }).check()
  await page.getByRole('button', { name: '确认答案' }).click()
  await expect(page.getByText(`连续答对 ${streak}`)).toBeVisible()
  await page.getByRole('button', { name: '再答一次' }).click()
}

async function expectNoHorizontalOverflow(page: import('@playwright/test').Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
}
