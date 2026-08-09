import { act, cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, useNavigate, type NavigateFunction } from 'react-router-dom'
import { afterEach, expect, test, vi } from 'vitest'
import App from './App'
import { resetQuestionBankForTests } from './data/questionBank'
import type { StudyRepository } from './data/studyRepository'
import { createEmptyState } from './domain/state'
import type { Question } from './domain/types'
import { recordAttempt } from './domain/wrongAnswers'
import { resetPracticeDraftStoreForTests } from './state/practiceDraftStore'
import {
  getExamAnswerDraft,
  markExamAnswerFailed,
  resetExamDraftStoreForTests,
  setExamAnswerPending,
} from './state/examDraftStore'
import {
  markWrongBookDraftFailed,
  markWrongBookDraftPending,
  resetWrongBookDraftStoreForTests,
  setWrongBookDraftSelection,
} from './state/wrongBookDraftStore'

afterEach(() => {
  cleanup()
  resetQuestionBankForTests()
  resetPracticeDraftStoreForTests()
  resetExamDraftStoreForTests()
  resetWrongBookDraftStoreForTests()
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
  const repo: StudyRepository = {
    load: vi.fn().mockResolvedValue({ state, version: 1 }),
    save: vi.fn(async (_current, next) => ({ state: next, version: 2 })),
    mutate: vi.fn((current, recipe) => repo.save(current, recipe(current.state))),
    reset: vi.fn().mockResolvedValue({ state, version: 2 }),
  }
  return repo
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

test('routes wrong-answer URLs and query targets to the real wrong-book page', async () => {
  const state = createEmptyState('2026-08-09T10:00:00.000Z')
  const question: Question = {
    id: 'route-wrong', paper: 4, type: 'single', number: 3, stem: '路由定位错题',
    options: [{ key: 'A', text: '正确答案' }, { key: 'B', text: '错误答案' }], answer: ['A'],
  }
  state.questionProgress[question.id] = recordAttempt(undefined, ['B'], false, 'exam', state.updatedAt)
  resetQuestionBankForTests(vi.fn().mockResolvedValue({ ok: true, json: vi.fn().mockResolvedValue([question]) }))

  render(
    <MemoryRouter initialEntries={['/wrong-answers?questionId=route-wrong']}>
      <App repository={createRepository(state)} />
    </MemoryRouter>,
  )

  expect(await screen.findByRole('heading', { name: '路由定位错题' })).toBeInTheDocument()
  expect(screen.getByText('本人上次错误答案：B：错误答案')).toBeInTheDocument()
})

test.each(['resolve', 'reject'] as const)(
  'guards pending wrong-book history until the save settles: %s',
  async (outcome) => {
  const user = userEvent.setup()
  const state = createEmptyState('2026-08-09T10:00:00.000Z')
  const question: Question = {
    id: 'pending-wrong', paper: 1, type: 'single', number: 1, stem: '待保存错题',
    options: [{ key: 'A', text: '正确' }, { key: 'B', text: '错误' }], answer: ['A'],
  }
  state.questionProgress[question.id] = recordAttempt(undefined, ['B'], false, 'exam', state.updatedAt)
  const pendingSave = deferred<Awaited<ReturnType<StudyRepository['save']>>>()
  const repository = createRepository(state)
  vi.mocked(repository.save).mockReturnValueOnce(pendingSave.promise)
  resetQuestionBankForTests(vi.fn().mockResolvedValue({ ok: true, json: vi.fn().mockResolvedValue([question]) }))
  let navigateHistory!: NavigateFunction
  function WrongHistoryHarness() {
    navigateHistory = useNavigate()
    return <App repository={repository} />
  }
  render(
    <MemoryRouter initialEntries={['/', '/wrong-answers']} initialIndex={1}>
      <WrongHistoryHarness />
    </MemoryRouter>,
  )

  await user.click(await screen.findByRole('button', { name: '复习模式' }))
  await user.click(screen.getByRole('radio', { name: /B.*错误/ }))
  await user.click(screen.getByRole('button', { name: '确认答案' }))
  await waitFor(() => expect(repository.save).toHaveBeenCalledOnce())
  await act(async () => navigateHistory(-1))
  expect(await screen.findByRole('heading', { name: '正在保存错题' })).toBeInTheDocument()
  expect(screen.getByRole('heading', { name: '待保存错题' })).toBeInTheDocument()
  expect(screen.getByRole('button', { name: '继续等待' })).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: /放弃/ })).not.toBeInTheDocument()
  expect(screen.getByRole('button', { name: '复习模式' })).toBeDisabled()
  expect(screen.getByRole('combobox', { name: '按套卷筛选' })).toBeDisabled()
  expect(screen.getByRole('link', { name: '首页' })).toHaveAttribute('aria-disabled', 'true')
  const beforeUnload = new Event('beforeunload', { cancelable: true })
  window.dispatchEvent(beforeUnload)
  expect(beforeUnload.defaultPrevented).toBe(true)

  await act(async () => {
    if (outcome === 'resolve') {
      pendingSave.resolve({ state: vi.mocked(repository.save).mock.calls[0]![1], version: 2 })
    } else {
      pendingSave.reject(new Error('强制守卫后失败'))
    }
  })
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
  if (outcome === 'reject') {
    await user.click(screen.getByRole('button', { name: '复习模式' }))
    expect(screen.getByRole('radio', { name: /B.*错误/ })).toBeChecked()
    expect(await screen.findByRole('button', { name: '重新保存' })).toBeInTheDocument()
  } else {
    expect(screen.getByRole('button', { name: '查看模式' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.queryByRole('button', { name: '重新保存' })).not.toBeInTheDocument()
  }
  expect(screen.getByRole('link', { name: '首页' })).not.toHaveAttribute('aria-disabled', 'true')
  await user.click(screen.getByRole('link', { name: '首页' }))
  expect(await screen.findByRole('link', { name: /开始第 1 套/ })).toBeInTheDocument()
  },
)

test('gives a pending wrong-book save priority over a dirty exam draft', async () => {
  const state = createEmptyState('2026-08-09T10:00:00.000Z')
  const question: Question = {
    id: 'priority-wrong', paper: 1, type: 'single', number: 1, stem: '错题保存优先级',
    options: [{ key: 'A', text: '正确' }, { key: 'B', text: '错误' }], answer: ['A'],
  }
  state.questionProgress[question.id] = recordAttempt(undefined, ['B'], false, 'exam', state.updatedAt)
  resetQuestionBankForTests(vi.fn().mockResolvedValue({ ok: true, json: vi.fn().mockResolvedValue([question]) }))
  setExamAnswerPending(1, 'dirty-exam', 'exam-question', ['A'], vi.fn().mockResolvedValue(undefined))
  markExamAnswerFailed(1, 'dirty-exam', 'exam-question', '考试答案保存失败')
  setWrongBookDraftSelection(question.id, ['B'], state.questionProgress[question.id]!.updatedAt)
  markWrongBookDraftPending(question.id)
  const repository = createRepository(state)
  let navigateHistory!: NavigateFunction
  function PriorityHarness() {
    navigateHistory = useNavigate()
    return <App repository={repository} />
  }

  render(
    <MemoryRouter initialEntries={['/wrong-answers']}>
      <PriorityHarness />
    </MemoryRouter>,
  )

  expect(await screen.findByRole('heading', { name: '错题保存优先级' })).toBeInTheDocument()
  await act(async () => navigateHistory('/'))
  expect(await screen.findByRole('heading', { name: '正在保存错题' })).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: /放弃/ })).not.toBeInTheDocument()

  act(() => markWrongBookDraftFailed(question.id, '错题答案保存失败'))
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
  expect(screen.getByRole('heading', { name: '错题保存优先级' })).toBeInTheDocument()

  await act(async () => navigateHistory('/'))
  expect(await screen.findByRole('heading', { name: '有答案尚未保存' })).toBeInTheDocument()
  expect(screen.getByRole('button', { name: '放弃未保存答案' })).toBeInTheDocument()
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

test('blocks browser history and global links for a failed exam answer until the user explicitly abandons it', async () => {
  const user = userEvent.setup()
  const state = createEmptyState('2026-08-09T10:00:00.000Z')
  state.examDrafts['1'] = {
    id: 'guard-draft', paper: 1, questionIds: ['guard-q1'], answers: {}, answerMutations: {},
    startedAt: state.updatedAt, updatedAt: state.updatedAt,
  }
  const repo = createRepository(state)
  vi.mocked(repo.save).mockRejectedValueOnce(new Error('答案保存失败'))
  resetQuestionBankForTests(vi.fn().mockResolvedValue({ ok: true, json: async () => [{
    id: 'guard-q1', paper: 1, type: 'single', number: 1, stem: '离开保护题',
    options: [{ key: 'A', text: '保护选项 A' }, { key: 'B', text: '保护选项 B' }], answer: ['A'],
  } satisfies Question] }))
  let navigateHistory!: NavigateFunction
  function Harness() { navigateHistory = useNavigate(); return <App repository={repo} /> }
  render(<MemoryRouter initialEntries={['/', '/exam/1']} initialIndex={1}><Harness /></MemoryRouter>)

  await user.click(await screen.findByRole('radio', { name: /B.*保护选项 B/ }))
  expect(await screen.findByRole('button', { name: '重新保存' })).toBeInTheDocument()
  expect(screen.getByRole('link', { name: '首页' })).toHaveAttribute('aria-disabled', 'true')

  await act(async () => navigateHistory(-1))
  expect(await screen.findByRole('dialog', { name: '有答案尚未保存' })).toBeInTheDocument()
  expect(screen.getByRole('heading', { name: '离开保护题' })).toBeInTheDocument()

  await act(async () => navigateHistory(-1))
  expect(await screen.findByRole('dialog', { name: '有答案尚未保存' })).toBeInTheDocument()
  expect(screen.getByRole('heading', { name: '离开保护题' })).toBeInTheDocument()

  await user.click(screen.getByRole('button', { name: '继续保存' }))
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  expect(screen.getByRole('heading', { name: '离开保护题' })).toBeInTheDocument()

  await act(async () => navigateHistory(-1))
  await user.click(await screen.findByRole('button', { name: '放弃未保存答案' }))
  expect(await screen.findByRole('heading', { name: '今天继续稳稳进步' })).toBeInTheDocument()
})

test('does not allow an old result route to bypass a new exam draft with an unsaved answer', async () => {
  const user = userEvent.setup()
  const state = createEmptyState('2026-08-09T10:00:00.000Z')
  state.examHistory.push({
    id: 'old-result', paper: 1, total: 1, answered: 1, correct: 1, percentage: 100,
    perType: {
      single: { total: 1, answered: 1, correct: 1, percentage: 100 },
      multiple: { total: 0, answered: 0, correct: 0, percentage: 0 },
      judgment: { total: 0, answered: 0, correct: 0, percentage: 0 },
    },
    wrongQuestionIds: [], submittedAt: '2026-08-08T10:00:00.000Z',
  })
  state.examDrafts['1'] = {
    id: 'new-after-old-result', paper: 1, questionIds: ['old-result-guard-q1'], answers: {}, answerMutations: {},
    startedAt: state.updatedAt, updatedAt: state.updatedAt,
  }
  const repo = createRepository(state)
  vi.mocked(repo.save).mockRejectedValueOnce(new Error('新考试答案保存失败'))
  resetQuestionBankForTests(vi.fn().mockResolvedValue({ ok: true, json: async () => [{
    id: 'old-result-guard-q1', paper: 1, type: 'single', number: 1, stem: '旧成绩绕过保护题',
    options: [{ key: 'A', text: '旧成绩选项 A' }, { key: 'B', text: '旧成绩选项 B' }], answer: ['A'],
  } satisfies Question] }))
  let navigateHistory!: NavigateFunction
  function Harness() { navigateHistory = useNavigate(); return <App repository={repo} /> }
  render(
    <MemoryRouter initialEntries={['/exam-result/old-result', '/exam/1']} initialIndex={1}>
      <Harness />
    </MemoryRouter>,
  )

  await user.click(await screen.findByRole('radio', { name: /B.*旧成绩选项 B/ }))
  expect(await screen.findByRole('button', { name: '重新保存' })).toBeInTheDocument()
  await act(async () => navigateHistory(-1))

  expect(await screen.findByRole('dialog', { name: '有答案尚未保存' })).toBeInTheDocument()
  expect(screen.getByRole('heading', { name: '旧成绩绕过保护题' })).toBeInTheDocument()
  expect(screen.queryByRole('heading', { name: '考试结果' })).not.toBeInTheDocument()
})

test('waits for a pending exam save and compensates it before honoring explicit abandon navigation', async () => {
  const user = userEvent.setup()
  const state = createEmptyState('2026-08-09T10:00:00.000Z')
  state.examDrafts['1'] = {
    id: 'pending-draft', paper: 1, questionIds: ['pending-q1'], answers: {}, answerMutations: {},
    startedAt: state.updatedAt, updatedAt: state.updatedAt,
  }
  const repo = createRepository(state)
  const pendingSave = deferred<Awaited<ReturnType<StudyRepository['save']>>>()
  vi.mocked(repo.save).mockReturnValueOnce(pendingSave.promise)
  resetQuestionBankForTests(vi.fn().mockResolvedValue({ ok: true, json: async () => [{
    id: 'pending-q1', paper: 1, type: 'single', number: 1, stem: '待保存保护题',
    options: [{ key: 'A', text: '待保存选项 A' }, { key: 'B', text: '待保存选项 B' }], answer: ['A'],
  } satisfies Question] }))
  let navigateHistory!: NavigateFunction
  function Harness() { navigateHistory = useNavigate(); return <App repository={repo} /> }
  render(<MemoryRouter initialEntries={['/', '/exam/1']} initialIndex={1}><Harness /></MemoryRouter>)

  await user.click(await screen.findByRole('radio', { name: /A.*待保存选项 A/ }))
  await waitFor(() => expect(repo.save).toHaveBeenCalledOnce())
  await act(async () => navigateHistory(-1))
  await user.click(await screen.findByRole('button', { name: '放弃未保存答案' }))
  expect(screen.getByRole('button', { name: '正在放弃…' })).toBeDisabled()
  expect(screen.getByRole('heading', { name: '待保存保护题' })).toBeInTheDocument()

  const initiallySaved = vi.mocked(repo.save).mock.calls[0]![1]
  await act(async () => pendingSave.resolve({ state: initiallySaved, version: 2 }))
  await waitFor(() => expect(repo.save).toHaveBeenCalledTimes(2))
  expect(vi.mocked(repo.save).mock.calls[1]![1].examDrafts['1']?.answers['pending-q1']).toBeUndefined()
  expect(await screen.findByRole('heading', { name: '今天继续稳稳进步' })).toBeInTheDocument()
})

test('does not roll back a concurrent same-value answer owned by a different mutation token', async () => {
  const user = userEvent.setup()
  const state = createEmptyState('2026-08-09T10:00:00.000Z')
  state.examDrafts['1'] = {
    id: 'concurrent-draft', paper: 1, questionIds: ['concurrent-q1'], answers: {}, answerMutations: {},
    startedAt: state.updatedAt, updatedAt: state.updatedAt,
  }
  const repo = createRepository(state)
  const pendingSave = deferred<Awaited<ReturnType<StudyRepository['save']>>>()
  vi.mocked(repo.save).mockReturnValueOnce(pendingSave.promise)
  resetQuestionBankForTests(vi.fn().mockResolvedValue({ ok: true, json: async () => [{
    id: 'concurrent-q1', paper: 1, type: 'multiple', number: 1, stem: '并发保护题',
    options: [
      { key: 'A', text: '并发选项 A' },
      { key: 'B', text: '并发选项 B' },
      { key: 'C', text: '并发选项 C' },
    ],
    answer: ['A', 'B'],
  } satisfies Question] }))
  let navigateHistory!: NavigateFunction
  function Harness() { navigateHistory = useNavigate(); return <App repository={repo} /> }
  render(<MemoryRouter initialEntries={['/', '/exam/1']} initialIndex={1}><Harness /></MemoryRouter>)

  await user.click(await screen.findByRole('checkbox', { name: /A.*并发选项 A/ }))
  await waitFor(() => expect(repo.save).toHaveBeenCalledOnce())
  await act(async () => navigateHistory(-1))
  await user.click(await screen.findByRole('button', { name: '放弃未保存答案' }))

  const remoteChanged = structuredClone(vi.mocked(repo.save).mock.calls[0]![1])
  remoteChanged.examDrafts['1']!.answers['concurrent-q1'] = ['A']
  remoteChanged.examDrafts['1']!.answerMutations['concurrent-q1'] = {
    updatedAt: '2026-08-09T11:00:00.000Z',
    token: 'remote-same-value-token',
  }
  await act(async () => pendingSave.resolve({ state: remoteChanged, version: 2 }))

  await waitFor(() => expect(repo.save).toHaveBeenCalledTimes(2))
  expect(vi.mocked(repo.save).mock.calls[1]![1].examDrafts['1']?.answers['concurrent-q1']).toEqual(['A'])
  expect(vi.mocked(repo.save).mock.calls[1]![1].examDrafts['1']?.answerMutations['concurrent-q1']?.token)
    .toBe('remote-same-value-token')
  expect(await screen.findByRole('heading', { name: '今天继续稳稳进步' })).toBeInTheDocument()
})

test.each(['resolve', 'reject'] as const)(
  'explicitly abandons an orphan local answer and reloads a remote replacement: %s',
  async (outcome) => {
    const user = userEvent.setup()
    const initial = createEmptyState('2026-08-09T10:00:00.000Z')
    initial.examDrafts['1'] = {
      id: 'orphan-old', paper: 1, questionIds: ['orphan-q1'], answers: {}, answerMutations: {},
      startedAt: initial.updatedAt, updatedAt: initial.updatedAt,
    }
    const remote = createEmptyState('2026-08-09T11:00:00.000Z')
    remote.examDrafts['1'] = {
      id: 'orphan-remote', paper: 1, questionIds: ['orphan-q1'], answers: { 'orphan-q1': ['B'] },
      answerMutations: {
        'orphan-q1': { updatedAt: remote.updatedAt, token: 'remote-token' },
      },
      startedAt: initial.updatedAt, updatedAt: remote.updatedAt,
    }
    const repo = createRepository(initial)
    vi.mocked(repo.save).mockRejectedValueOnce(new Error('旧草稿保存冲突'))
    if (outcome === 'resolve') {
      vi.mocked(repo.load).mockResolvedValueOnce({ state: initial, version: 1 })
        .mockResolvedValueOnce({ state: remote, version: 2 })
    } else {
      vi.mocked(repo.load).mockResolvedValueOnce({ state: initial, version: 1 })
        .mockRejectedValueOnce(new Error('重新加载失败'))
    }
    resetQuestionBankForTests(vi.fn().mockResolvedValue({ ok: true, json: async () => [{
      id: 'orphan-q1', paper: 1, type: 'single', number: 1, stem: '孤儿草稿恢复题',
      options: [{ key: 'A', text: '本地选项 A' }, { key: 'B', text: '远端选项 B' }],
      answer: ['A'],
    } satisfies Question] }))
    render(<MemoryRouter initialEntries={['/exam/1']}><App repository={repo} /></MemoryRouter>)

    await user.click(await screen.findByRole('radio', { name: /A.*本地选项 A/ }))
    expect(await screen.findByRole('button', { name: '重新保存' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: '首页' })).toHaveAttribute('aria-disabled', 'true')

    await user.click(screen.getByRole('button', { name: '放弃未保存答案并加载云端' }))

    if (outcome === 'resolve') {
      expect(await screen.findByRole('radio', { name: /B.*远端选项 B/ })).toBeChecked()
      expect(getExamAnswerDraft(1, 'orphan-old', 'orphan-q1')).toBeUndefined()
      expect(screen.getByRole('link', { name: '首页' })).not.toHaveAttribute('aria-disabled')
    } else {
      expect(await screen.findByText('重新加载失败')).toBeInTheDocument()
      expect(screen.getByRole('radio', { name: /A.*本地选项 A/ })).toBeChecked()
      expect(getExamAnswerDraft(1, 'orphan-old', 'orphan-q1')).toMatchObject({ status: 'failed' })
      expect(screen.getByRole('link', { name: '首页' })).toHaveAttribute('aria-disabled', 'true')
    }
  },
)

test('keeps a pending exam submission on the safe route and reaches its result after success', async () => {
  const user = userEvent.setup()
  const state = createEmptyState('2026-08-09T10:00:00.000Z')
  state.examDrafts['1'] = {
    id: 'submit-success-draft', paper: 1, questionIds: ['submit-success-q1'],
    answers: { 'submit-success-q1': ['A'] }, answerMutations: {}, startedAt: state.updatedAt, updatedAt: state.updatedAt,
  }
  const repo = createRepository(state)
  const pendingSubmit = deferred<Awaited<ReturnType<StudyRepository['save']>>>()
  vi.mocked(repo.save).mockReturnValueOnce(pendingSubmit.promise)
  resetQuestionBankForTests(vi.fn().mockResolvedValue({ ok: true, json: async () => [{
    id: 'submit-success-q1', paper: 1, type: 'single', number: 1, stem: '交卷成功保护题',
    options: [{ key: 'A', text: '成功选项 A' }, { key: 'B', text: '成功选项 B' }], answer: ['A'],
  } satisfies Question] }))
  let navigateHistory!: NavigateFunction
  function Harness() { navigateHistory = useNavigate(); return <App repository={repo} /> }
  render(<MemoryRouter initialEntries={['/', '/exam/1']} initialIndex={1}><Harness /></MemoryRouter>)

  await user.click(await screen.findByRole('button', { name: '交卷' }))
  await waitFor(() => expect(repo.save).toHaveBeenCalledOnce())
  await act(async () => navigateHistory(-1))

  expect(await screen.findByRole('dialog', { name: '正在交卷' })).toBeInTheDocument()
  expect(screen.getByRole('heading', { name: '交卷成功保护题' })).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: '放弃未保存答案' })).not.toBeInTheDocument()

  const submitted = vi.mocked(repo.save).mock.calls[0]![1]
  await act(async () => pendingSubmit.resolve({ state: submitted, version: 2 }))
  expect(await screen.findByRole('heading', { name: '考试结果' })).toBeInTheDocument()
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
})

test('restores a pending exam submission after Back and shows retry in place after failure', async () => {
  const user = userEvent.setup()
  const state = createEmptyState('2026-08-09T10:00:00.000Z')
  state.examDrafts['1'] = {
    id: 'submit-failure-draft', paper: 1, questionIds: ['submit-failure-q1'],
    answers: { 'submit-failure-q1': ['A'] }, answerMutations: {}, startedAt: state.updatedAt, updatedAt: state.updatedAt,
  }
  const repo = createRepository(state)
  const pendingSubmit = deferred<Awaited<ReturnType<StudyRepository['save']>>>()
  vi.mocked(repo.save).mockReturnValueOnce(pendingSubmit.promise)
  resetQuestionBankForTests(vi.fn().mockResolvedValue({ ok: true, json: async () => [{
    id: 'submit-failure-q1', paper: 1, type: 'single', number: 1, stem: '交卷失败保护题',
    options: [{ key: 'A', text: '失败选项 A' }, { key: 'B', text: '失败选项 B' }], answer: ['A'],
  } satisfies Question] }))
  let navigateHistory!: NavigateFunction
  function Harness() { navigateHistory = useNavigate(); return <App repository={repo} /> }
  render(<MemoryRouter initialEntries={['/', '/exam/1']} initialIndex={1}><Harness /></MemoryRouter>)

  await user.click(await screen.findByRole('button', { name: '交卷' }))
  await waitFor(() => expect(repo.save).toHaveBeenCalledOnce())
  await act(async () => navigateHistory(-1))
  expect(await screen.findByRole('dialog', { name: '正在交卷' })).toBeInTheDocument()

  await act(async () => pendingSubmit.reject(new Error('交卷云端失败')))
  expect(await screen.findByRole('button', { name: '重新交卷' })).toBeInTheDocument()
  expect(screen.getByRole('heading', { name: '交卷失败保护题' })).toBeInTheDocument()
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
})

test('moves and traps focus inside the unsaved-answer dialog, then restores it on close', async () => {
  const user = userEvent.setup()
  const state = createEmptyState('2026-08-09T10:00:00.000Z')
  state.examDrafts['1'] = {
    id: 'keyboard-draft', paper: 1, questionIds: ['keyboard-q1'], answers: {}, answerMutations: {},
    startedAt: state.updatedAt, updatedAt: state.updatedAt,
  }
  const repo = createRepository(state)
  vi.mocked(repo.save).mockRejectedValueOnce(new Error('键盘测试保存失败'))
  resetQuestionBankForTests(vi.fn().mockResolvedValue({ ok: true, json: async () => [{
    id: 'keyboard-q1', paper: 1, type: 'single', number: 1, stem: '键盘保护题',
    options: [{ key: 'A', text: '键盘选项 A' }, { key: 'B', text: '键盘选项 B' }], answer: ['A'],
  } satisfies Question] }))
  let navigateHistory!: NavigateFunction
  function Harness() { navigateHistory = useNavigate(); return <App repository={repo} /> }
  render(<MemoryRouter initialEntries={['/', '/exam/1']} initialIndex={1}><Harness /></MemoryRouter>)

  await user.click(await screen.findByRole('radio', { name: /B.*键盘选项 B/ }))
  expect(await screen.findByRole('button', { name: '重新保存' })).toBeInTheDocument()
  await act(async () => navigateHistory(-1))

  const keepSaving = await screen.findByRole('button', { name: '继续保存' })
  const abandon = screen.getByRole('button', { name: '放弃未保存答案' })
  await waitFor(() => expect(keepSaving).toHaveFocus())
  await user.tab()
  expect(abandon).toHaveFocus()
  await user.tab()
  expect(keepSaving).toHaveFocus()
  await user.tab({ shift: true })
  expect(abandon).toHaveFocus()
  await user.click(keepSaving)
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  expect(screen.getByRole('main', { name: '学习内容' })).toHaveFocus()
})

test('closes a stale leave dialog after the answer saves and requires a fresh navigation attempt', async () => {
  const user = userEvent.setup()
  const state = createEmptyState('2026-08-09T10:00:00.000Z')
  state.examDrafts['1'] = {
    id: 'auto-close-draft', paper: 1, questionIds: ['auto-close-q1'], answers: {}, answerMutations: {},
    startedAt: state.updatedAt, updatedAt: state.updatedAt,
  }
  const repo = createRepository(state)
  const pendingSave = deferred<Awaited<ReturnType<StudyRepository['save']>>>()
  vi.mocked(repo.save).mockReturnValueOnce(pendingSave.promise)
  resetQuestionBankForTests(vi.fn().mockResolvedValue({ ok: true, json: async () => [{
    id: 'auto-close-q1', paper: 1, type: 'single', number: 1, stem: '自动关闭保护题',
    options: [{ key: 'A', text: '自动关闭选项 A' }, { key: 'B', text: '自动关闭选项 B' }], answer: ['A'],
  } satisfies Question] }))
  let navigateHistory!: NavigateFunction
  function Harness() { navigateHistory = useNavigate(); return <App repository={repo} /> }
  render(<MemoryRouter initialEntries={['/', '/exam/1']} initialIndex={1}><Harness /></MemoryRouter>)

  await user.click(await screen.findByRole('radio', { name: /A.*自动关闭选项 A/ }))
  await waitFor(() => expect(repo.save).toHaveBeenCalledOnce())
  await act(async () => navigateHistory(-1))
  expect(await screen.findByRole('dialog', { name: '有答案尚未保存' })).toBeInTheDocument()

  const saved = vi.mocked(repo.save).mock.calls[0]![1]
  await act(async () => pendingSave.resolve({ state: saved, version: 2 }))
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
  expect(screen.getByRole('heading', { name: '自动关闭保护题' })).toBeInTheDocument()

  await user.click(screen.getByRole('link', { name: '首页' }))
  expect(await screen.findByRole('heading', { name: '今天继续稳稳进步' })).toBeInTheDocument()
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
