import { act, cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes, useNavigate, type NavigateFunction } from 'react-router-dom'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { resetQuestionBankForTests } from '../data/questionBank'
import type { LoadedState, StudyRepository } from '../data/studyRepository'
import { createEmptyState } from '../domain/state'
import type { ExamDraft, Question } from '../domain/types'
import { StudyProvider } from '../state/StudyProvider'
import { getExamAnswerDraft, resetExamDraftStoreForTests, setExamAnswerPending } from '../state/examDraftStore'
import ExamPage from './ExamPage'
import ExamResultPage from './ExamResultPage'
import ExamSetupPage from './ExamSetupPage'

const questions: Question[] = [
  { id: 'q1', paper: 1, type: 'single', number: 1, stem: '模拟第一题', options: [{ key: 'A', text: '正确项' }, { key: 'B', text: '错误项' }], answer: ['A'] },
  { id: 'q2', paper: 1, type: 'multiple', number: 1, stem: '模拟第二题', options: [{ key: 'A', text: '选项甲' }, { key: 'B', text: '选项乙' }], answer: ['A', 'B'] },
]

afterEach(() => {
  cleanup()
  resetQuestionBankForTests()
  resetExamDraftStoreForTests()
  vi.restoreAllMocks()
})

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (reason?: unknown) => void
  const promise = new Promise<T>((r, j) => { resolve = r; reject = j })
  return { promise, resolve, reject }
}

function repository(state = createEmptyState('2026-08-09T10:00:00.000Z')): StudyRepository {
  const repo: StudyRepository = {
    load: vi.fn().mockResolvedValue({ state, version: 1 }),
    save: vi.fn(async (_current, next) => ({ state: next, version: 2 })),
    mutate: vi.fn((current, recipe) => repo.save(current, recipe(current.state))),
    reset: vi.fn().mockResolvedValue({ state, version: 2 }),
  }
  return repo
}

function supplyQuestions() {
  resetQuestionBankForTests(vi.fn().mockResolvedValue({ ok: true, json: async () => questions }))
}

function draft(answers: Record<string, string[]> = {}): ExamDraft {
  return {
    id: 'draft-1', paper: 1, questionIds: ['q1', 'q2'], answers,
    answerMutations: Object.fromEntries(Object.keys(answers).map((questionId) => [
      questionId,
      { updatedAt: '2026-08-09T10:00:00.000Z', token: `fixture-${questionId}` },
    ])),
    startedAt: '2026-08-09T10:00:00.000Z', updatedAt: '2026-08-09T10:00:00.000Z',
  }
}

function renderExam(route: string, repo: StudyRepository) {
  return render(
    <MemoryRouter initialEntries={[route]}>
      <StudyProvider repository={repo}>
        <Routes>
          <Route path="/exam" element={<ExamSetupPage />} />
          <Route path="/exam/:paperId" element={<ExamPage />} />
          <Route path="/exam-result/:resultId" element={<ExamResultPage />} />
        </Routes>
      </StudyProvider>
    </MemoryRouter>,
  )
}

describe('exam setup', () => {
  test('selects a paper and starts a cloud draft', async () => {
    const user = userEvent.setup()
    supplyQuestions()
    const repo = repository()
    const view = renderExam('/exam', repo)
    await user.selectOptions(await screen.findByRole('combobox', { name: '选择套卷' }), '1')
    await user.click(screen.getByRole('button', { name: '开始模拟考试' }))
    expect(await screen.findByRole('heading', { name: '模拟第一题' })).toBeInTheDocument()
    expect(vi.mocked(repo.save).mock.calls[0]?.[1].examDrafts['1']).toMatchObject({ paper: 1, questionIds: ['q1', 'q2'] })

    view.unmount()
  })

  test('defaults to continuing an existing paper and only replaces it after explicit confirmation', async () => {
    const user = userEvent.setup()
    supplyQuestions()
    const state = createEmptyState('2026-08-09T10:00:00.000Z')
    state.examDrafts['1'] = draft({ q1: ['B'] })
    const repo = repository(state)
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false)
    setExamAnswerPending(1, 'draft-1', 'q1', ['A'], vi.fn().mockResolvedValue(undefined))
    renderExam('/exam', repo)

    expect(await screen.findByRole('link', { name: '继续第 1 套考试' })).toHaveAttribute('href', '/exam/1')
    await user.click(screen.getByRole('button', { name: '重新开始第 1 套' }))
    expect(confirm).toHaveBeenCalled()
    expect(repo.save).not.toHaveBeenCalled()
    expect(state.examDrafts['1']?.answers.q1).toEqual(['B'])

    confirm.mockReturnValue(true)
    await user.click(screen.getByRole('button', { name: '重新开始第 1 套' }))
    await waitFor(() => expect(repo.save).toHaveBeenCalledOnce())
    const replacement = vi.mocked(repo.save).mock.calls[0]![1].examDrafts['1']!
    expect(replacement.id).not.toBe('draft-1')
    expect(replacement.answers).toEqual({})
    expect(getExamAnswerDraft(1, 'draft-1', 'q1')).toBeUndefined()
  })

  test.each(['resolve', 'reject'] as const)(
    'does not update or navigate after a pending draft creation %s following browser back',
    async (outcome) => {
      const user = userEvent.setup()
      supplyQuestions()
      const initial = createEmptyState('2026-08-09T10:00:00.000Z')
      const repo = repository(initial)
      const pending = deferred<LoadedState>()
      vi.mocked(repo.save).mockReturnValueOnce(pending.promise)
      const unhandled = vi.fn()
      window.addEventListener('unhandledrejection', unhandled)
      let historyNavigate!: NavigateFunction
      function Harness() {
        historyNavigate = useNavigate()
        return (
          <StudyProvider repository={repo}>
            <Routes>
              <Route path="/" element={<h1>离开后的首页</h1>} />
              <Route path="/exam" element={<ExamSetupPage />} />
              <Route path="/exam/:paperId" element={<ExamPage />} />
            </Routes>
          </StudyProvider>
        )
      }
      render(
        <MemoryRouter initialEntries={['/', '/exam']} initialIndex={1}>
          <Harness />
        </MemoryRouter>,
      )

      await user.click(await screen.findByRole('button', { name: '开始模拟考试' }))
      await waitFor(() => expect(repo.save).toHaveBeenCalledOnce())
      await act(async () => historyNavigate(-1))
      expect(await screen.findByRole('heading', { name: '离开后的首页' })).toBeInTheDocument()

      const created = vi.mocked(repo.save).mock.calls[0]![1]
      await act(async () => {
        if (outcome === 'resolve') pending.resolve({ state: created, version: 2 })
        else pending.reject(new Error('离开后创建失败'))
        await Promise.resolve()
      })

      expect(screen.getByRole('heading', { name: '离开后的首页' })).toBeInTheDocument()
      expect(screen.queryByRole('heading', { name: '模拟第一题' })).not.toBeInTheDocument()
      expect(unhandled).not.toHaveBeenCalled()
      window.removeEventListener('unhandledrejection', unhandled)
    },
  )

  test('offers a cloud reload after the expected setup slot changes', async () => {
    const user = userEvent.setup()
    supplyQuestions()
    const repo = repository()
    vi.mocked(repo.save).mockRejectedValueOnce(
      new Error('云端考试草稿已变更，请重新加载后确认'),
    )
    renderExam('/exam', repo)

    await user.click(await screen.findByRole('button', { name: '开始模拟考试' }))
    expect(await screen.findAllByText('云端考试草稿已变更，请重新加载后确认'))
      .not.toHaveLength(0)
    await user.click(screen.getByRole('button', { name: '重新加载云端草稿' }))

    await waitFor(() => expect(repo.load).toHaveBeenCalledTimes(2))
    expect(screen.queryByText('云端考试草稿已变更，请重新加载后确认')).not.toBeInTheDocument()
  })
})

test('restores answers without a timer or revealing correctness before submission', async () => {
  supplyQuestions()
  const state = createEmptyState('2026-08-09T10:00:00.000Z')
  state.examDrafts['1'] = draft({ q1: ['B'] })
  renderExam('/exam/1', repository(state))

  expect(await screen.findByRole('radio', { name: /B.*错误项/ })).toBeChecked()
  expect(screen.queryByText(/剩余时间|倒计时/)).not.toBeInTheDocument()
  expect(screen.queryByText('正确答案：A')).not.toBeInTheDocument()
  expect(screen.queryByRole('status')).not.toBeInTheDocument()
})

test('does not leak a failed answer from an older draft instance into a new exam on the same paper', async () => {
  supplyQuestions()
  const state = createEmptyState('2026-08-09T10:00:00.000Z')
  state.examDrafts['1'] = { ...draft(), id: 'new-draft' }
  setExamAnswerPending(1, 'old-draft', 'q1', ['B'], vi.fn().mockResolvedValue(undefined))
  renderExam('/exam/1', repository(state))

  expect(await screen.findByRole('radio', { name: /B.*错误项/ })).not.toBeChecked()
})

test('saves each changed answer before enabling question navigation and retries a failure', async () => {
  const user = userEvent.setup()
  supplyQuestions()
  const state = createEmptyState('2026-08-09T10:00:00.000Z')
  state.examDrafts['1'] = draft()
  const repo = repository(state)
  const pending = deferred<LoadedState>()
  vi.mocked(repo.save).mockReturnValueOnce(pending.promise).mockRejectedValueOnce(new Error('草稿保存失败')).mockImplementation(async (_current, next) => ({ state: next, version: 3 }))
  renderExam('/exam/1', repo)

  await user.click(await screen.findByRole('radio', { name: /A.*正确项/ }))
  await waitFor(() => expect(repo.save).toHaveBeenCalledOnce())
  expect(screen.getByRole('button', { name: '下一题' })).toBeDisabled()
  expect(vi.mocked(repo.save).mock.calls[0]?.[1].examDrafts['1']?.answers.q1).toEqual(['A'])
  await act(async () => pending.reject(new Error('草稿保存失败')))
  expect(await screen.findByRole('button', { name: '重新保存' })).toBeInTheDocument()
  expect(screen.getByRole('radio', { name: /A.*正确项/ })).toBeChecked()
  await user.click(screen.getByRole('button', { name: '重新保存' }))
  await user.click(await screen.findByRole('button', { name: '重新保存' }))
  expect(await screen.findByRole('button', { name: '下一题' })).toBeEnabled()
})

test('shows answered navigation state and asks before submitting unanswered questions', async () => {
  const user = userEvent.setup()
  supplyQuestions()
  const state = createEmptyState('2026-08-09T10:00:00.000Z')
  state.examDrafts['1'] = draft({ q1: ['A'] })
  const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false)
  const repo = repository(state)
  renderExam('/exam/1', repo)

  expect(await screen.findByText('已答 1 / 2')).toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: /交卷/ }))
  expect(confirm).toHaveBeenCalledWith(expect.stringContaining('还有 1 题未作答'))
  expect(repo.save).not.toHaveBeenCalled()
})

test('moves focus to the next question heading after question navigation', async () => {
  const user = userEvent.setup()
  supplyQuestions()
  const state = createEmptyState('2026-08-09T10:00:00.000Z')
  state.examDrafts['1'] = draft()
  renderExam('/exam/1', repository(state))

  await screen.findByRole('heading', { name: '模拟第一题' })
  await user.click(screen.getByRole('button', { name: '下一题' }))

  expect(screen.getByRole('heading', { name: '模拟第二题' })).toHaveFocus()
})

test('submits result, progress, draft deletion, and history in one mutation, then routes to result', async () => {
  const user = userEvent.setup()
  supplyQuestions()
  const state = createEmptyState('2026-08-09T10:00:00.000Z')
  state.examDrafts['1'] = draft({ q1: ['A'], q2: ['A', 'B'] })
  const repo = repository(state)
  vi.spyOn(globalThis.crypto, 'randomUUID').mockReturnValue('11111111-1111-4111-8111-111111111111')
  renderExam('/exam/1', repo)

  await user.click(await screen.findByRole('button', { name: /交卷/ }))
  expect(await screen.findByRole('heading', { name: '考试结果' })).toBeInTheDocument()
  expect(repo.save).toHaveBeenCalledOnce()
  const saved = vi.mocked(repo.save).mock.calls[0]![1]
  expect(saved.examDrafts['1']).toBeUndefined()
  expect(saved.examHistory).toHaveLength(1)
  expect(saved.questionProgress.q1).toMatchObject({ attempts: 1, lastCorrect: true, lastPracticeAnswer: null })
  expect(saved.questionProgress.q2).toMatchObject({ attempts: 1, lastCorrect: true })
  expect(screen.getAllByText('100%').length).toBeGreaterThan(0)
})

test('keeps the draft and allows retry when submission fails', async () => {
  const user = userEvent.setup()
  supplyQuestions()
  const state = createEmptyState('2026-08-09T10:00:00.000Z')
  state.examDrafts['1'] = draft({ q1: ['A'], q2: ['A', 'B'] })
  const repo = repository(state)
  vi.mocked(repo.save).mockRejectedValueOnce(new Error('交卷失败')).mockImplementation(async (_current, next) => ({ state: next, version: 2 }))
  renderExam('/exam/1', repo)
  await user.click(await screen.findByRole('button', { name: /交卷/ }))
  expect(await screen.findByRole('button', { name: '重新交卷' })).toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: '重新加载云端草稿' }))
  await waitFor(() => expect(repo.load).toHaveBeenCalledTimes(2))
  expect(screen.getByRole('heading', { name: '模拟第一题' })).toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: '重新交卷' }))
  expect(await screen.findByRole('heading', { name: '考试结果' })).toBeInTheDocument()
})

test('recovers a failed answer save after browser history temporarily unmounts the exam', async () => {
  const user = userEvent.setup()
  supplyQuestions()
  const state = createEmptyState('2026-08-09T10:00:00.000Z')
  state.examDrafts['1'] = draft()
  const repo = repository(state)
  const pending = deferred<LoadedState>()
  vi.mocked(repo.save).mockReturnValueOnce(pending.promise)
  let historyNavigate!: NavigateFunction
  function Harness() {
    historyNavigate = useNavigate()
    return (
      <StudyProvider repository={repo}>
        <Routes>
          <Route path="/" element={<h2>首页测试</h2>} />
          <Route path="/exam/:paperId" element={<ExamPage />} />
        </Routes>
      </StudyProvider>
    )
  }
  render(<MemoryRouter initialEntries={['/', '/exam/1']} initialIndex={1}><Harness /></MemoryRouter>)

  await user.click(await screen.findByRole('radio', { name: /B.*错误项/ }))
  await waitFor(() => expect(repo.save).toHaveBeenCalledOnce())
  await act(async () => historyNavigate(-1))
  expect(await screen.findByRole('heading', { name: '首页测试' })).toBeInTheDocument()
  await act(async () => pending.reject(new Error('离开页面后保存失败')))
  await act(async () => historyNavigate(1))

  expect(await screen.findByRole('radio', { name: /B.*错误项/ })).toBeChecked()
  expect(screen.getByRole('button', { name: '重新保存' })).toBeInTheDocument()
})

test('confirmed unanswered submission marks the omitted question wrong and links it from results', async () => {
  const user = userEvent.setup()
  supplyQuestions()
  const state = createEmptyState('2026-08-09T10:00:00.000Z')
  state.examDrafts['1'] = draft({ q1: ['A'] })
  const repo = repository(state)
  vi.spyOn(window, 'confirm').mockReturnValue(true)
  renderExam('/exam/1', repo)

  await user.click(await screen.findByRole('button', { name: /交卷/ }))
  expect(await screen.findByRole('heading', { name: '考试结果' })).toBeInTheDocument()
  const saved = vi.mocked(repo.save).mock.calls[0]![1]
  expect(saved.questionProgress.q2).toMatchObject({ lastAnswer: [], lastCorrect: false, isWrong: true })
  expect(saved.examHistory[0]?.wrongQuestionIds).toEqual(['q2'])
  expect(screen.getByRole('link', { name: '查看错题 1' })).toHaveAttribute('href', '/wrong-answers?questionId=q2')
})

test('shows stable error states for invalid paper and missing result ids', async () => {
  renderExam('/exam/11', repository())
  expect(screen.getByRole('heading', { name: '套卷不存在' })).toBeInTheDocument()
  cleanup()
  renderExam('/exam-result/missing', repository())
  expect(await screen.findByRole('heading', { name: '未找到考试结果' })).toBeInTheDocument()
})
