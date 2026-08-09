import type { Page } from '@playwright/test'
import { createEmptyState } from '../src/domain/state'
import type { Question, StudyState } from '../src/domain/types'

interface CloudFixture {
  read: () => StudyState
  consoleErrors: string[]
}

export async function installMockCloud(
  page: Page,
  questions: Question[],
): Promise<CloudFixture> {
  let state = createEmptyState('2026-08-09T10:00:00.000Z')
  let version = 1
  const consoleErrors: string[] = []

  page.on('console', (message) => {
    if (message.type() === 'error') consoleErrors.push(message.text())
  })
  page.on('pageerror', (error) => consoleErrors.push(error.message))

  await page.route('**/data/questions.json', (route) => route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify(questions),
  }))
  await page.route('**/fake-supabase/rest/v1/study_states**', (route) => route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify({ state, version }),
  }))
  await page.route('**/fake-supabase/rest/v1/rpc/save_study_state', async (route) => {
    const payload = route.request().postDataJSON() as {
      expected_version: number
      next_state: StudyState
    }
    if (payload.expected_version !== version) {
      await route.fulfill({
        status: 409,
        contentType: 'application/json',
        body: JSON.stringify({ code: '40001', message: 'VERSION_CONFLICT' }),
      })
      return
    }
    state = structuredClone(payload.next_state)
    version += 1
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ state, version }),
    })
  })

  return {
    read: () => structuredClone(state),
    consoleErrors,
  }
}

export const mobileQuestions: Question[] = [
  {
    id: 'e2e-single-1',
    paper: 1,
    type: 'single',
    number: 1,
    stem: '移动端单选测试题',
    options: [
      { key: 'A', text: '正确选项 A' },
      { key: 'B', text: '错误选项 B' },
    ],
    answer: ['A'],
  },
  {
    id: 'e2e-multiple-1',
    paper: 1,
    type: 'multiple',
    number: 1,
    stem: '移动端多选测试题',
    options: [
      { key: 'A', text: '多选正确 A' },
      { key: 'B', text: '多选正确 B' },
      { key: 'C', text: '多选干扰 C' },
    ],
    answer: ['A', 'B'],
  },
  {
    id: 'e2e-judgment-1',
    paper: 1,
    type: 'judgment',
    number: 1,
    stem: '移动端判断测试题',
    options: [
      { key: 'A', text: '正确' },
      { key: 'B', text: '错误' },
    ],
    answer: ['A'],
  },
]
