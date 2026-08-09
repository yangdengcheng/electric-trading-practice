import { act, cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes, useNavigate, type NavigateFunction } from 'react-router-dom'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { resetQuestionBankForTests } from '../data/questionBank'
import type { LoadedState, StudyRepository } from '../data/studyRepository'
import { createEmptyState } from '../domain/state'
import type { Question, QuestionProgress, StudyState } from '../domain/types'
import { StudyProvider } from '../state/StudyProvider'
import { useStudy } from '../state/StudyProvider'
import {
  markWrongBookDraftPending,
  markWrongBookDraftFailed,
  getWrongBookDraft,
  resetWrongBookDraftStoreForTests,
  setWrongBookDraftSelection,
} from '../state/wrongBookDraftStore'
import WrongAnswersPage from './WrongAnswersPage'

const questions: Question[] = [
  {
    id: 'paper-1-single', paper: 1, type: 'single', number: 1, stem: '第一套单选错题',
    options: [{ key: 'A', text: '正确选项' }, { key: 'B', text: '错误选项' }], answer: ['A'],
  },
  {
    id: 'paper-2-multiple', paper: 2, type: 'multiple', number: 1, stem: '第二套多选错题',
    options: [{ key: 'A', text: '正确项一' }, { key: 'B', text: '正确项二' }, { key: 'C', text: '错误项' }], answer: ['A', 'B'],
  },
  {
    id: 'paper-1-judgment', paper: 1, type: 'judgment', number: 1, stem: '第一套判断错题',
    options: [{ key: 'A', text: '正确' }, { key: 'B', text: '错误' }], answer: ['A'],
  },
  {
    id: 'not-wrong', paper: 1, type: 'single', number: 2, stem: '不应出现在错题集',
    options: [{ key: 'A', text: '答案' }, { key: 'B', text: '干扰项' }], answer: ['A'],
  },
]

afterEach(() => {
  cleanup()
  resetQuestionBankForTests()
  resetWrongBookDraftStoreForTests()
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

function wrongProgress(overrides: Partial<QuestionProgress> = {}): QuestionProgress {
  return {
    attempts: 1,
    correctAttempts: 0,
    lastAnswer: ['B'],
    lastWrongAnswer: ['B'],
    lastCorrect: false,
    lastPracticeAnswer: ['B'],
    lastPracticeCorrect: false,
    isWrong: true,
    correctStreak: 0,
    updatedAt: '2026-08-09T10:00:00.000Z',
    ...overrides,
  }
}

function wrongState(ids = ['paper-1-single', 'paper-2-multiple', 'paper-1-judgment']) {
  const state = createEmptyState('2026-08-09T10:00:00.000Z')
  for (const id of ids) state.questionProgress[id] = wrongProgress()
  state.questionProgress['not-wrong'] = wrongProgress({ isWrong: false })
  return state
}

function loaded(state: StudyState, version = 1): LoadedState {
  return { state, version }
}

function createRepository(state = wrongState()): StudyRepository {
  const repo: StudyRepository = {
    load: vi.fn().mockResolvedValue(loaded(state)),
    save: vi.fn(async (_current, next) => loaded(next, 2)),
    mutate: vi.fn((current, recipe) => repo.save(current, recipe(current.state))),
    reset: vi.fn().mockResolvedValue(loaded(state, 2)),
  }
  return repo
}

function supplyQuestions(bank = questions) {
  resetQuestionBankForTests(vi.fn().mockResolvedValue({
    ok: true,
    json: vi.fn().mockResolvedValue(bank),
  }))
}

function renderPage(repository = createRepository(), route = '/wrong-answers') {
  return render(
    <MemoryRouter initialEntries={[route]}>
      <StudyProvider repository={repository}>
        <Routes><Route path="/wrong-answers" element={<WrongAnswersPage />} /></Routes>
      </StudyProvider>
    </MemoryRouter>,
  )
}

describe('wrong-answer projection and viewing', () => {
  test('derives the list from isWrong and filters by paper and question type', async () => {
    const user = userEvent.setup()
    supplyQuestions()
    renderPage()

    expect(await screen.findByRole('heading', { name: '第一套单选错题' })).toBeInTheDocument()
    expect(screen.queryByText('不应出现在错题集')).not.toBeInTheDocument()

    await user.selectOptions(screen.getByRole('combobox', { name: '按套卷筛选' }), '2')
    expect(screen.getByRole('heading', { name: '第二套多选错题' })).toBeInTheDocument()
    expect(screen.getByText('共 1 道错题')).toBeInTheDocument()

    await user.selectOptions(screen.getByRole('combobox', { name: '按题型筛选' }), 'judgment')
    expect(screen.getByText('当前筛选下没有错题')).toBeInTheDocument()

    await user.selectOptions(screen.getByRole('combobox', { name: '按套卷筛选' }), '1')
    expect(screen.getByRole('heading', { name: '第一套判断错题' })).toBeInTheDocument()
  })

  test('shows the latest wrong answer and correct answer read-only with streak progress', async () => {
    supplyQuestions()
    const state = wrongState(['paper-1-single'])
    state.questionProgress['paper-1-single'] = wrongProgress({ correctStreak: 1, lastWrongAnswer: ['B'] })
    renderPage(createRepository(state))

    expect(await screen.findByText('本人上次错误答案：B：错误选项')).toBeInTheDocument()
    expect(screen.getByText('正确答案：A：正确选项')).toBeInTheDocument()
    expect(screen.getByText('连续答对 1/2')).toBeInTheDocument()
    expect(screen.getByRole('radio', { name: /B.*错误选项/ })).toBeDisabled()
  })

  test('falls back to the answer key when a saved option no longer exists', async () => {
    supplyQuestions()
    const state = wrongState(['paper-1-single'])
    state.questionProgress['paper-1-single'] = wrongProgress({ lastWrongAnswer: ['Z'] })
    renderPage(createRepository(state))

    expect(await screen.findByText('本人上次错误答案：Z')).toBeInTheDocument()
  })

  test('targets a valid query question and gives stable states for invalid or mastered targets', async () => {
    supplyQuestions()
    renderPage(createRepository(), '/wrong-answers?questionId=paper-2-multiple')
    expect(await screen.findByRole('heading', { name: '第二套多选错题' })).toBeInTheDocument()
    cleanup()

    renderPage(createRepository(), '/wrong-answers?questionId=not-wrong')
    expect(await screen.findByRole('heading', { name: '该错题已掌握或不存在' })).toBeInTheDocument()
  })

  test('responds when questionId changes without remounting the page', async () => {
    const user = userEvent.setup()
    supplyQuestions()
    const repository = createRepository()
    let navigate!: NavigateFunction
    function QueryController() {
      navigate = useNavigate()
      return <WrongAnswersPage />
    }
    render(
      <MemoryRouter initialEntries={['/wrong-answers?questionId=paper-1-single']}>
        <StudyProvider repository={repository}>
          <Routes><Route path="/wrong-answers" element={<QueryController />} /></Routes>
        </StudyProvider>
      </MemoryRouter>,
    )
    expect(await screen.findByRole('heading', { name: '第一套单选错题' })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: '复习模式' }))
    await user.click(screen.getByRole('radio', { name: /B.*错误选项/ }))
    await user.click(screen.getByRole('button', { name: '确认答案' }))
    expect(await screen.findByRole('status')).toHaveTextContent('回答错误')

    await act(async () => navigate('/wrong-answers?questionId=paper-2-multiple'))
    expect(screen.getByRole('heading', { name: '第二套多选错题' })).toBeInTheDocument()
    expect(screen.queryByRole('status')).not.toBeInTheDocument()
    for (const input of screen.getAllByRole('checkbox')) expect(input).not.toBeChecked()
    await user.click(screen.getByRole('checkbox', { name: /A.*正确项一/ }))
    await user.click(screen.getByRole('checkbox', { name: /B.*正确项二/ }))
    await user.click(screen.getByRole('button', { name: '确认答案' }))
    expect(await screen.findByRole('status')).toHaveTextContent('回答正确')
    expect(repository.save).toHaveBeenCalledTimes(2)
  })

  test('shows empty states for no wrong answers and for an empty filter result', async () => {
    const user = userEvent.setup()
    supplyQuestions()
    renderPage(createRepository(wrongState([])))
    expect(await screen.findByRole('heading', { name: '暂无错题' })).toBeInTheDocument()
    cleanup()

    renderPage()
    await screen.findByRole('heading', { name: '第一套单选错题' })
    await user.selectOptions(screen.getByRole('combobox', { name: '按套卷筛选' }), '10')
    expect(screen.getByText('当前筛选下没有错题')).toBeInTheDocument()
  })

  test('reports wrong progress IDs that are missing from the current question bank', async () => {
    supplyQuestions()
    const state = wrongState([])
    state.questionProgress['missing-question'] = wrongProgress()
    renderPage(createRepository(state))

    expect(await screen.findByText('有 1 道错题暂无法从当前题库显示')).toHaveAttribute('role', 'status')
    expect(screen.queryByRole('heading', { name: '暂无错题' })).not.toBeInTheDocument()
  })

  test('retries question-bank loading errors', async () => {
    const user = userEvent.setup()
    const fetcher = vi.fn()
      .mockRejectedValueOnce(new Error('题库暂时不可用'))
      .mockResolvedValueOnce({ ok: true, json: vi.fn().mockResolvedValue(questions) })
    resetQuestionBankForTests(fetcher)
    renderPage()

    expect(await screen.findByRole('alert')).toHaveTextContent('题库暂时不可用')
    await user.click(screen.getByRole('button', { name: '重新加载题库' }))
    expect(await screen.findByRole('heading', { name: '第一套单选错题' })).toBeInTheDocument()
    expect(fetcher).toHaveBeenCalledTimes(2)
  })
})

describe('wrong-answer review', () => {
  test('does not reveal the correct answer before submit, then shows 0/2 after a wrong saved answer', async () => {
    const user = userEvent.setup()
    supplyQuestions()
    const repository = createRepository(wrongState(['paper-1-single']))
    renderPage(repository)

    await user.click(await screen.findByRole('button', { name: '复习模式' }))
    expect(screen.queryByText(/正确答案/)).not.toBeInTheDocument()
    expect(document.querySelector('.question-option--correct')).toBeNull()
    await user.click(screen.getByRole('radio', { name: /B.*错误选项/ }))
    await user.click(screen.getByRole('button', { name: '确认答案' }))

    expect(await screen.findByRole('status')).toHaveTextContent('回答错误')
    expect(screen.getByText('连续答对 0/2')).toBeInTheDocument()
    expect(vi.mocked(repository.save).mock.calls[0]?.[1].questionProgress['paper-1-single']).toMatchObject({
      isWrong: true, correctStreak: 0, lastWrongAnswer: ['B'],
    })
  })

  test('keeps the first correct review at 1/2 and removes it only after the second correct save', async () => {
    const user = userEvent.setup()
    supplyQuestions()
    const repository = createRepository(wrongState(['paper-1-single']))
    renderPage(repository)

    await user.click(await screen.findByRole('button', { name: '复习模式' }))
    await user.click(screen.getByRole('radio', { name: /A.*正确选项/ }))
    await user.click(screen.getByRole('button', { name: '确认答案' }))
    expect(await screen.findByText('连续答对 1/2')).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: '第一套单选错题' })).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: '再答一次' }))
    await user.click(screen.getByRole('radio', { name: /A.*正确选项/ }))
    await user.click(screen.getByRole('button', { name: '确认答案' }))

    expect(await screen.findByRole('heading', { name: '已掌握这道错题' })).toBeInTheDocument()
    expect(screen.getByText('连续答对 2/2')).toBeInTheDocument()
    const saves = vi.mocked(repository.save).mock.calls
    expect(saves).toHaveLength(2)
    expect(saves[1]?.[1].questionProgress['paper-1-single']?.isWrong).toBe(false)
  })

  test('clears a mastered query before continuing to the remaining wrong question', async () => {
    const user = userEvent.setup()
    supplyQuestions()
    const state = wrongState(['paper-1-single', 'paper-2-multiple'])
    state.questionProgress['paper-1-single'] = wrongProgress({ correctStreak: 1 })
    renderPage(createRepository(state), '/wrong-answers?questionId=paper-1-single')

    await user.click(await screen.findByRole('button', { name: '复习模式' }))
    await user.click(screen.getByRole('radio', { name: /A.*正确选项/ }))
    await user.click(screen.getByRole('button', { name: '确认答案' }))
    await screen.findByRole('heading', { name: '已掌握这道错题' })
    await user.click(screen.getByRole('button', { name: '继续复习错题' }))

    expect(screen.getByRole('heading', { name: '第二套多选错题' })).toBeInTheDocument()
  })

  test('waits for cloud success, locks controls while saving, and keeps a failed selection retryable', async () => {
    const user = userEvent.setup()
    supplyQuestions()
    const repository = createRepository(wrongState(['paper-1-single', 'paper-2-multiple']))
    const pending = deferred<LoadedState>()
    vi.mocked(repository.save)
      .mockReturnValueOnce(pending.promise)
      .mockImplementationOnce(async (_current, next) => loaded(next, 2))
    const unhandled = vi.fn()
    window.addEventListener('unhandledrejection', unhandled)
    renderPage(repository)

    await user.click(await screen.findByRole('button', { name: '复习模式' }))
    const answer = screen.getByRole('radio', { name: /B.*错误选项/ })
    await user.click(answer)
    await user.click(screen.getByRole('button', { name: '确认答案' }))
    await waitFor(() => expect(repository.save).toHaveBeenCalledOnce())

    expect(screen.queryByRole('status')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: '正在保存…' })).toBeDisabled()
    expect(screen.getByRole('combobox', { name: '按套卷筛选' })).toBeDisabled()
    expect(screen.getByRole('button', { name: '下一题' })).toBeDisabled()

    await act(async () => pending.reject(new Error('云端写入失败')))
    expect(await screen.findByRole('alert')).toHaveTextContent('本题保存失败')
    expect(answer).toBeChecked()
    expect(screen.queryByRole('status')).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: '重新保存' }))
    expect(await screen.findByRole('status')).toHaveTextContent('回答错误')
    expect(repository.save).toHaveBeenCalledTimes(2)
    expect(unhandled).not.toHaveBeenCalled()
    window.removeEventListener('unhandledrejection', unhandled)
  })

  test('locks every question control while another wrong-book draft is pending', async () => {
    supplyQuestions()
    setWrongBookDraftSelection('paper-2-multiple', ['A'], '2026-08-09T10:00:00.000Z')
    markWrongBookDraftPending('paper-2-multiple')
    renderPage(createRepository(wrongState(['paper-1-single', 'paper-2-multiple'])))

    expect(await screen.findByRole('heading', { name: '第一套单选错题' })).toBeInTheDocument()
    expect(screen.getByRole('combobox', { name: '按套卷筛选' })).toBeDisabled()
    expect(screen.getByRole('button', { name: '复习模式' })).toBeDisabled()
    expect(screen.getByRole('button', { name: '下一题' })).toBeDisabled()
  })

  test('restores a pending selection after unmount when its cloud save later fails', async () => {
    const user = userEvent.setup()
    supplyQuestions()
    const repository = createRepository(wrongState(['paper-1-single']))
    const pending = deferred<LoadedState>()
    vi.mocked(repository.save)
      .mockReturnValueOnce(pending.promise)
      .mockImplementationOnce(async (_current, next) => loaded(next, 2))
    const first = renderPage(repository)

    await user.click(await screen.findByRole('button', { name: '复习模式' }))
    await user.click(screen.getByRole('radio', { name: /B.*错误选项/ }))
    await user.click(screen.getByRole('button', { name: '确认答案' }))
    await waitFor(() => expect(repository.save).toHaveBeenCalledOnce())
    first.unmount()
    await act(async () => {
      pending.reject(new Error('返回后保存失败'))
      await Promise.resolve()
    })

    renderPage(repository)
    await user.click(await screen.findByRole('button', { name: '复习模式' }))
    expect(screen.getByRole('radio', { name: /B.*错误选项/ })).toBeChecked()
    expect(screen.getByRole('button', { name: '重新保存' })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: '重新保存' }))
    expect(await screen.findByRole('status')).toHaveTextContent('回答错误')
  })

  test.each(['editing', 'failed'] as const)(
    'clears a stale %s draft when remote progress has changed',
    async (status) => {
      supplyQuestions()
      setWrongBookDraftSelection('paper-1-single', ['B'], '2026-08-08T00:00:00.000Z')
      if (status === 'failed') markWrongBookDraftFailed('paper-1-single', '旧保存失败')
      const state = wrongState(['paper-1-single'])
      state.questionProgress['paper-1-single'] = wrongProgress({
        updatedAt: '2026-08-09T11:00:00.000Z',
      })
      renderPage(createRepository(state))

      await screen.findByRole('heading', { name: '第一套单选错题' })
      expect(getWrongBookDraft('paper-1-single')).toBeUndefined()
      expect(screen.queryByText('旧保存失败')).not.toBeInTheDocument()
    },
  )

  test('does not fall back to local selection or error after remote progress invalidates a draft', async () => {
    const user = userEvent.setup()
    supplyQuestions()
    function RemoteUpdate() {
      const { update } = useStudy()
      return <button type="button" onClick={() => void update((current) => ({
        ...current,
        questionProgress: {
          ...current.questionProgress,
          'paper-1-single': {
            ...current.questionProgress['paper-1-single']!,
            updatedAt: '2026-08-09T12:00:00.000Z',
          },
        },
        updatedAt: '2026-08-09T12:00:00.000Z',
      }))}>模拟远端更新</button>
    }
    render(
      <MemoryRouter initialEntries={['/wrong-answers']}>
        <StudyProvider repository={createRepository(wrongState(['paper-1-single']))}>
          <RemoteUpdate />
          <Routes><Route path="/wrong-answers" element={<WrongAnswersPage />} /></Routes>
        </StudyProvider>
      </MemoryRouter>,
    )

    await user.click(await screen.findByRole('button', { name: '复习模式' }))
    await user.click(screen.getByRole('radio', { name: /B.*错误选项/ }))
    act(() => markWrongBookDraftFailed('paper-1-single', '旧保存失败'))
    expect(screen.getByRole('button', { name: '重新保存' })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: '模拟远端更新' }))

    await waitFor(() => expect(getWrongBookDraft('paper-1-single')).toBeUndefined())
    expect(screen.getByRole('radio', { name: /B.*错误选项/ })).not.toBeChecked()
    expect(screen.queryByRole('button', { name: '重新保存' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: '确认答案' })).toBeDisabled()
  })

  test('keeps navigation stable when changing questions and filters', async () => {
    const user = userEvent.setup()
    supplyQuestions()
    renderPage()
    await screen.findByRole('heading', { name: '第一套单选错题' })

    await user.click(screen.getByRole('button', { name: '下一题' }))
    expect(screen.getByRole('heading', { name: '第二套多选错题' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: '第二套多选错题' })).toHaveFocus()
    await user.selectOptions(screen.getByRole('combobox', { name: '按套卷筛选' }), '1')
    expect(screen.getByRole('heading', { name: '第一套单选错题' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '上一题' })).toBeDisabled()
  })

  test('clears saved feedback when a filter moves to another question', async () => {
    const user = userEvent.setup()
    supplyQuestions()
    const repository = createRepository(wrongState(['paper-1-single', 'paper-2-multiple']))
    renderPage(repository)

    await user.click(await screen.findByRole('button', { name: '复习模式' }))
    await user.click(screen.getByRole('radio', { name: /B.*错误选项/ }))
    await user.click(screen.getByRole('button', { name: '确认答案' }))
    expect(await screen.findByRole('status')).toHaveTextContent('回答错误')

    await user.selectOptions(screen.getByRole('combobox', { name: '按套卷筛选' }), '2')
    expect(screen.getByRole('heading', { name: '第二套多选错题' })).toBeInTheDocument()
    expect(screen.queryByRole('status')).not.toBeInTheDocument()
    await user.click(screen.getByRole('checkbox', { name: /A.*正确项一/ }))
    await user.click(screen.getByRole('checkbox', { name: /B.*正确项二/ }))
    await user.click(screen.getByRole('button', { name: '确认答案' }))

    expect(await screen.findByRole('status')).toHaveTextContent('回答正确')
    expect(repository.save).toHaveBeenCalledTimes(2)
  })
})
