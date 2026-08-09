import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, expect, test, vi } from 'vitest'
import App from './App'
import type { StudyRepository } from './data/studyRepository'
import { createEmptyState } from './domain/state'

afterEach(cleanup)

function createRepository(): StudyRepository {
  const state = createEmptyState('2026-08-09T10:00:00.000Z')
  return {
    load: vi.fn().mockResolvedValue({ state, version: 1 }),
    save: vi.fn(async (_current, next) => ({ state: next, version: 2 })),
    reset: vi.fn().mockResolvedValue({ state, version: 2 }),
  }
}

test('renders the study heading', () => {
  render(
    <MemoryRouter>
      <App />
    </MemoryRouter>,
  )

  expect(screen.getByRole('heading', { name: '电力交易员背题' })).toBeInTheDocument()
})

test('focuses the labelled main content after bottom navigation', async () => {
  const user = userEvent.setup()
  render(
    <MemoryRouter>
      <App repository={createRepository()} />
    </MemoryRouter>,
  )
  await screen.findByRole('link', { name: '开始第 1 套' })

  await user.click(screen.getByRole('link', { name: '设置' }))

  expect(await screen.findByRole('heading', { name: '设置' })).toBeInTheDocument()
  expect(screen.getByRole('main', { name: '学习内容' })).toHaveFocus()
})

test('shows a Chinese not-found page with a way home', () => {
  render(
    <MemoryRouter initialEntries={['/missing']}>
      <App repository={createRepository()} />
    </MemoryRouter>,
  )

  expect(screen.getByRole('heading', { name: '页面未找到' })).toBeInTheDocument()
  expect(screen.getByRole('link', { name: '返回首页' })).toHaveAttribute('href', '/')
})

test('routes practice URLs to the real paper-practice page', () => {
  render(
    <MemoryRouter initialEntries={['/practice/11']}>
      <App repository={createRepository()} />
    </MemoryRouter>,
  )

  expect(screen.getByRole('heading', { name: '套卷不存在' })).toBeInTheDocument()
})

test('turns missing production configuration into a recovery view', async () => {
  render(
    <MemoryRouter>
      <App />
    </MemoryRouter>,
  )

  expect(await screen.findByRole('alert')).toHaveTextContent(
    '请检查网络连接或云端配置后重试。',
  )
  expect(screen.getByText('技术详情')).toBeInTheDocument()
})
