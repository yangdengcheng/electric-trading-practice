import { act, cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { resetQuestionBankForTests } from '../data/questionBank'
import type { LoadedState, StudyRepository } from '../data/studyRepository'
import { createEmptyState } from '../domain/state'
import type { Question, StudyState } from '../domain/types'
import { recordAttempt } from '../domain/wrongAnswers'
import { StudyProvider } from '../state/StudyProvider'
import { resetPracticeDraftStoreForTests } from '../state/practiceDraftStore'
import PracticePage from './PracticePage'

const questions: Question[] = [
  {
    id: 'q1',
    paper: 1,
    type: 'single',
    number: 1,
    stem: '第一题题干',
    options: [
      { key: 'A', text: '第一题正确项' },
      { key: 'B', text: '第一题错误项' },
    ],
    answer: ['A'],
  },
  {
    id: 'q2',
    paper: 1,
    type: 'single',
    number: 2,
    stem: '第二题题干',
    options: [
      { key: 'A', text: '第二题错误项' },
      { key: 'B', text: '第二题正确项' },
    ],
    answer: ['B'],
  },
]

afterEach(() => {
  cleanup()
  resetQuestionBankForTests()
  resetPracticeDraftStoreForTests()
  vi.restoreAllMocks()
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

function loaded(state: StudyState, version = 1): LoadedState {
  return { state, version }
}

function createRepository(state = createEmptyState('2026-08-09T10:00:00.000Z')): StudyRepository {
  const repo: StudyRepository = {
    load: vi.fn().mockResolvedValue(loaded(state)),
    save: vi.fn(async (_current, next) => loaded(next, 2)),
    mutate: vi.fn((current, recipe) => repo.save(current, recipe(current.state))),
    reset: vi.fn().mockResolvedValue(loaded(state, 2)),
  }
  return repo
}

function supplyQuestions(bank = questions) {
  resetQuestionBankForTests(
    vi.fn().mockResolvedValue({
      ok: true,
      json: vi.fn().mockResolvedValue(bank),
    }),
  )
}

function renderPractice(route: string, repository: StudyRepository) {
  return render(
    <MemoryRouter initialEntries={[route]}>
      <StudyProvider repository={repository}>
        <Routes>
          <Route path="/practice" element={<PracticePage />} />
          <Route path="/practice/:paperId" element={<PracticePage />} />
        </Routes>
      </StudyProvider>
    </MemoryRouter>,
  )
}

describe('paper routing and loading', () => {
  test.each(['/practice', '/practice/0', '/practice/11', '/practice/not-a-paper'])(
    'shows a useful invalid-paper view for %s',
    (route) => {
      renderPractice(route, createRepository())

      expect(screen.getByRole('heading', { name: '套卷不存在' })).toBeInTheDocument()
      expect(screen.getByRole('link', { name: '返回首页' })).toHaveAttribute('href', '/')
    },
  )

  test('shows a question-bank error and retries the failed load', async () => {
    const user = userEvent.setup()
    const fetcher = vi
      .fn()
      .mockRejectedValueOnce(new Error('题库网络中断'))
      .mockResolvedValueOnce({
        ok: true,
        json: vi.fn().mockResolvedValue(questions),
      })
    resetQuestionBankForTests(fetcher)
    renderPractice('/practice/1', createRepository())

    expect(await screen.findByRole('alert')).toHaveTextContent('题库网络中断')
    await user.click(screen.getByRole('button', { name: '重新加载题库' }))

    expect(await screen.findByRole('heading', { name: '第一题题干' })).toBeInTheDocument()
    expect(fetcher).toHaveBeenCalledTimes(2)
  })

  test('uses the correct paper-loading message while the question bank is pending', async () => {
    const pending = deferred<{ ok: boolean; json: () => Promise<Question[]> }>()
    resetQuestionBankForTests(vi.fn().mockReturnValue(pending.promise))
    renderPractice('/practice/1', createRepository())

    expect(await screen.findByText('正在加载本套题目…')).toBeInTheDocument()

    await act(async () => {
      pending.resolve({ ok: true, json: async () => questions })
    })
  })
})

test('resumes at the one-based question indicated by the cloud cursor', async () => {
  supplyQuestions()
  const state = createEmptyState('2026-08-09T10:00:00.000Z')
  state.practiceByPaper['1'] = {
    paper: 1,
    questionIds: ['q1', 'q2'],
    currentQuestionIndex: 1,
    updatedAt: state.updatedAt,
  }

  renderPractice('/practice/1', createRepository(state))

  expect(await screen.findByRole('heading', { name: '第二题题干' })).toBeInTheDocument()
  expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '2')
})

test('keeps an exam-only current question interactive without revealing its global answer', async () => {
  supplyQuestions()
  const state = createEmptyState('2026-08-09T10:00:00.000Z')
  state.practiceByPaper['1'] = {
    paper: 1,
    questionIds: ['q1', 'q2'],
    currentQuestionIndex: 0,
    updatedAt: state.updatedAt,
  }
  state.questionProgress.q1 = recordAttempt(
    undefined,
    ['B'],
    false,
    'exam',
    state.updatedAt,
  )

  renderPractice('/practice/1', createRepository(state))

  const answer = await screen.findByRole('radio', { name: /B.*第一题错误项/ })
  expect(answer).toBeEnabled()
  expect(answer).not.toBeChecked()
  expect(screen.getByRole('button', { name: '确认答案' })).toBeDisabled()
  expect(screen.queryByRole('status')).not.toBeInTheDocument()
})

test('shows the practice snapshot for submitted history after a later exam changes global progress', async () => {
  const user = userEvent.setup()
  supplyQuestions()
  const state = createEmptyState('2026-08-09T10:00:00.000Z')
  state.practiceByPaper['1'] = {
    paper: 1,
    questionIds: ['q1', 'q2'],
    currentQuestionIndex: 1,
    updatedAt: state.updatedAt,
  }
  const practiced = recordAttempt(undefined, ['A'], true, 'practice', state.updatedAt)
  state.questionProgress.q1 = recordAttempt(
    practiced,
    ['B'],
    false,
    'exam',
    '2026-08-09T10:05:00.000Z',
  )

  renderPractice('/practice/1', createRepository(state))
  await screen.findByRole('heading', { name: '第二题题干' })
  await user.click(screen.getByRole('button', { name: '上一题' }))

  expect(screen.getByRole('radio', { name: /A.*第一题正确项/ })).toBeChecked()
  expect(screen.getByRole('radio', { name: /A.*第一题正确项/ })).toBeDisabled()
  expect(screen.getByRole('status')).toHaveTextContent('回答正确')
  expect(screen.getByRole('status')).toHaveTextContent('你的选择：A')
})

test('keeps confirmation disabled without an answer and reveals the result only after save succeeds', async () => {
  const user = userEvent.setup()
  supplyQuestions()
  const repository = createRepository()
  const pendingSave = deferred<LoadedState>()
  vi.mocked(repository.save).mockReturnValueOnce(pendingSave.promise)
  renderPractice('/practice/1', repository)

  const confirm = await screen.findByRole('button', { name: '确认答案' })
  expect(confirm).toBeDisabled()
  await user.click(screen.getByRole('radio', { name: /A.*第一题正确项/ }))
  expect(confirm).toBeEnabled()

  await user.click(confirm)
  await waitFor(() => expect(repository.save).toHaveBeenCalledOnce())
  expect(screen.queryByRole('status')).not.toBeInTheDocument()
  expect(screen.getByRole('button', { name: '正在保存…' })).toBeDisabled()

  const next = vi.mocked(repository.save).mock.calls[0]?.[1]
  await act(async () => pendingSave.resolve(loaded(next!, 2)))

  expect(await screen.findByRole('status')).toHaveTextContent('回答正确')
  expect(screen.getByRole('button', { name: '下一题' })).toBeEnabled()
})

test('retains the selected answer after a rejected save and retries without an unhandled rejection', async () => {
  const user = userEvent.setup()
  supplyQuestions()
  const repository = createRepository()
  vi.mocked(repository.save)
    .mockRejectedValueOnce(new Error('云端写入失败'))
    .mockImplementationOnce(async (_current, next) => loaded(next, 2))
  const unhandled = vi.fn()
  window.addEventListener('unhandledrejection', unhandled)
  renderPractice('/practice/1', repository)

  const answer = await screen.findByRole('radio', { name: /B.*第一题错误项/ })
  await user.click(answer)
  await user.click(screen.getByRole('button', { name: '确认答案' }))

  expect(await screen.findByText('本题保存失败，请检查网络后重试。')).toBeInTheDocument()
  expect(answer).toBeChecked()
  expect(screen.getByRole('heading', { name: '第一题题干' })).toBeInTheDocument()
  expect(screen.queryByRole('status')).not.toBeInTheDocument()

  await user.click(screen.getByRole('button', { name: '重新保存' }))

  expect(await screen.findByRole('status')).toHaveTextContent('回答错误')
  expect(repository.save).toHaveBeenCalledTimes(2)
  expect(unhandled).not.toHaveBeenCalled()
  window.removeEventListener('unhandledrejection', unhandled)
})

test('saves progress and the next cursor atomically, then keeps submitted history read-only', async () => {
  const user = userEvent.setup()
  supplyQuestions()
  const repository = createRepository()
  renderPractice('/practice/1', repository)

  await user.click(await screen.findByRole('radio', { name: /A.*第一题正确项/ }))
  await user.click(screen.getByRole('button', { name: '确认答案' }))
  expect(await screen.findByRole('status')).toHaveTextContent('回答正确')

  const saved = vi.mocked(repository.save).mock.calls[0]?.[1]
  expect(saved?.questionProgress.q1).toMatchObject({
    attempts: 1,
    lastAnswer: ['A'],
    lastCorrect: true,
  })
  expect(saved?.practiceByPaper['1']).toMatchObject({
    paper: 1,
    questionIds: ['q1', 'q2'],
    currentQuestionIndex: 1,
  })
  expect(saved?.questionProgress.q1?.updatedAt).toBe(saved?.practiceByPaper['1']?.updatedAt)
  expect(saved?.updatedAt).toBe(saved?.practiceByPaper['1']?.updatedAt)

  await user.click(screen.getByRole('button', { name: '下一题' }))
  expect(screen.getByRole('heading', { name: '第二题题干' })).toBeInTheDocument()
  expect(screen.getByRole('radio', { name: /B.*第二题正确项/ })).toBeEnabled()

  await user.click(screen.getByRole('button', { name: '上一题' }))
  expect(screen.getByRole('heading', { name: '第一题题干' })).toBeInTheDocument()
  expect(screen.getByRole('radio', { name: /A.*第一题正确项/ })).toBeDisabled()
  expect(screen.getByRole('status')).toHaveTextContent('回答正确')
  expect(repository.save).toHaveBeenCalledOnce()

  await user.click(screen.getByRole('button', { name: '下一题' }))
  expect(screen.getByRole('heading', { name: '第二题题干' })).toBeInTheDocument()
  expect(repository.save).toHaveBeenCalledOnce()
})

test('uses a one-past-the-end cursor to represent a completed paper', async () => {
  const user = userEvent.setup()
  supplyQuestions([questions[0]!])
  const repository = createRepository()
  renderPractice('/practice/1', repository)

  await user.click(await screen.findByRole('radio', { name: /A.*第一题正确项/ }))
  await user.click(screen.getByRole('button', { name: '确认答案' }))
  await screen.findByRole('status')

  const saved = vi.mocked(repository.save).mock.calls[0]?.[1]
  expect(saved?.practiceByPaper['1']?.currentQuestionIndex).toBe(1)

  await user.click(screen.getByRole('button', { name: '完成本套' }))
  expect(screen.getByRole('heading', { name: '本套练习已完成' })).toBeInTheDocument()
  expect(screen.getByRole('link', { name: '返回首页' })).toHaveAttribute('href', '/')
})
