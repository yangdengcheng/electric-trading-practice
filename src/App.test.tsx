import { act, cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, useNavigate, type NavigateFunction } from 'react-router-dom'
import { afterEach, expect, test, vi } from 'vitest'
import App from './App'
import { resetQuestionBankForTests } from './data/questionBank'
import type { StudyRepository } from './data/studyRepository'
import { createEmptyState } from './domain/state'
import type { Question } from './domain/types'
import { resetPracticeDraftStoreForTests } from './state/practiceDraftStore'

afterEach(() => {
  cleanup()
  resetQuestionBankForTests()
  resetPracticeDraftStoreForTests()
})

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (reason?: unknown) => void
  const promise = new Promise<T>((resolvePromise, rejectPromise) => {
    resolve = resolvePromise
    reject = rejectPromise
  })
  return { promise, resolve, reject }
}

function createRepository(state = createEmptyState('2026-08-09T10:00:00.000Z')): StudyRepository {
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

test('shows a completed practice cursor as completed on the integrated home route', async () => {
  const state = createEmptyState('2026-08-09T10:00:00.000Z')
  state.practiceByPaper['3'] = {
    paper: 3,
    questionIds: ['q1'],
    currentQuestionIndex: 1,
    updatedAt: state.updatedAt,
  }

  render(
    <MemoryRouter>
      <App repository={createRepository(state)} />
    </MemoryRouter>,
  )

  expect(
    await screen.findByRole('link', { name: '查看第 3 套完成情况' }),
  ).toHaveAttribute('href', '/practice/3')
})

test('blocks practice and global navigation while an answer save is pending', async () => {
  const user = userEvent.setup()
  const pendingSave = deferred<Awaited<ReturnType<StudyRepository['save']>>>()
  const repository = createRepository()
  vi.mocked(repository.save)
    .mockReturnValueOnce(pendingSave.promise)
    .mockImplementationOnce(async (_current, next) => ({ state: next, version: 2 }))
  const question: Question = {
    id: 'q1',
    paper: 1,
    type: 'single',
    number: 1,
    stem: '保存导航测试题',
    options: [
      { key: 'A', text: '答案 A' },
      { key: 'B', text: '答案 B' },
    ],
    answer: ['A'],
  }
  resetQuestionBankForTests(
    vi.fn().mockResolvedValue({ ok: true, json: vi.fn().mockResolvedValue([question]) }),
  )

  render(
    <MemoryRouter initialEntries={['/practice/1']}>
      <App repository={repository} />
    </MemoryRouter>,
  )

  await user.click(await screen.findByRole('radio', { name: /A.*答案 A/ }))
  await user.click(screen.getByRole('button', { name: '确认答案' }))
  await waitFor(() => expect(repository.save).toHaveBeenCalledOnce())

  expect(screen.getByRole('combobox', { name: '切换套卷' })).toBeDisabled()
  const globalHome = screen.getByRole('link', { name: '首页' })
  expect(globalHome).toHaveAttribute('aria-disabled', 'true')
  const pageHome = screen.getByRole('link', { name: '返回首页' })
  expect(pageHome).toHaveAttribute('aria-disabled', 'true')
  await user.click(pageHome)
  expect(screen.getByRole('heading', { name: '保存导航测试题' })).toBeInTheDocument()

  const beforeUnload = new Event('beforeunload', { cancelable: true })
  window.dispatchEvent(beforeUnload)
  expect(beforeUnload.defaultPrevented).toBe(true)

  await act(async () => pendingSave.reject(new Error('导航测试保存失败')))
  expect(await screen.findByText('导航测试保存失败')).toBeInTheDocument()
  expect(screen.getByRole('radio', { name: /A.*答案 A/ })).toBeChecked()
  expect(screen.getByRole('button', { name: '重新保存' })).toBeInTheDocument()

  await user.click(screen.getByRole('button', { name: '重新保存' }))
  expect(await screen.findByRole('status')).toHaveTextContent('回答正确')
})

test('recovers a failed pending answer after browser history unmounts and restores practice', async () => {
  const user = userEvent.setup()
  const pendingSave = deferred<Awaited<ReturnType<StudyRepository['save']>>>()
  const repository = createRepository()
  vi.mocked(repository.save).mockReturnValueOnce(pendingSave.promise)
  const question: Question = {
    id: 'history-q1',
    paper: 1,
    type: 'single',
    number: 1,
    stem: '历史恢复测试题',
    options: [
      { key: 'A', text: '恢复答案 A' },
      { key: 'B', text: '恢复答案 B' },
    ],
    answer: ['A'],
  }
  resetQuestionBankForTests(
    vi.fn().mockResolvedValue({ ok: true, json: vi.fn().mockResolvedValue([question]) }),
  )
  let navigateHistory!: NavigateFunction
  function HistoryHarness() {
    navigateHistory = useNavigate()
    return <App repository={repository} />
  }
  render(
    <MemoryRouter initialEntries={['/', '/practice/1']} initialIndex={1}>
      <HistoryHarness />
    </MemoryRouter>,
  )

  const selected = await screen.findByRole('radio', { name: /B.*恢复答案 B/ })
  await user.click(selected)
  await user.click(screen.getByRole('button', { name: '确认答案' }))
  await waitFor(() => expect(repository.save).toHaveBeenCalledOnce())

  await act(async () => navigateHistory(-1))
  expect(await screen.findByRole('link', { name: /开始第 1 套/ })).toBeInTheDocument()

  await act(async () => {
    pendingSave.reject(new Error('历史返回后的保存失败'))
    await Promise.resolve()
  })
  await act(async () => navigateHistory(1))

  expect(await screen.findByRole('heading', { name: '历史恢复测试题' })).toBeInTheDocument()
  expect(screen.getByRole('radio', { name: /B.*恢复答案 B/ })).toBeChecked()
  expect(screen.getByRole('button', { name: '重新保存' })).toBeInTheDocument()
  expect(screen.queryByRole('status')).not.toBeInTheDocument()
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
