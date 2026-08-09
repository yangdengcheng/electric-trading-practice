import { act, cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, test, vi } from 'vitest'
import type { LoadedState, StudyRepository } from '../data/studyRepository'
import { createEmptyState } from '../domain/state'
import type { StudyState } from '../domain/types'
import { StudyProvider } from '../state/StudyProvider'
import HomePage from './HomePage'

afterEach(cleanup)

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

function createFakeRepository(initial: LoadedState): StudyRepository {
  const repo: StudyRepository = {
    load: vi.fn().mockResolvedValue(initial),
    save: vi.fn(async (_current: LoadedState, next: StudyState) => ({
      state: next,
      version: initial.version + 1,
    })),
    mutate: vi.fn((current, recipe) => repo.save(current, recipe(current.state))),
    reset: vi.fn().mockResolvedValue(
      loaded(createEmptyState('2026-08-09T12:00:00.000Z'), initial.version + 1),
    ),
  }
  return repo
}

function renderHome(repository: StudyRepository) {
  return render(
    <MemoryRouter>
      <StudyProvider repository={repository}>
        <HomePage />
      </StudyProvider>
    </MemoryRouter>,
  )
}

describe('cloud-backed home page', () => {
  test('shows loading feedback until the cloud state resolves', async () => {
    const pending = deferred<LoadedState>()
    const repository = createFakeRepository(
      loaded(createEmptyState('2026-08-09T10:00:00.000Z')),
    )
    vi.mocked(repository.load).mockReturnValueOnce(pending.promise)

    renderHome(repository)

    expect(screen.getByRole('status')).toHaveTextContent('正在加载云端学习进度')

    await act(async () => {
      pending.resolve(loaded(createEmptyState('2026-08-09T10:00:00.000Z')))
    })

    expect(screen.getByRole('link', { name: '开始第 1 套' })).toBeInTheDocument()
  })

  test('shows a useful load error and retries when requested', async () => {
    const user = userEvent.setup()
    const repository = createFakeRepository(
      loaded(createEmptyState('2026-08-09T10:00:00.000Z')),
    )
    vi.mocked(repository.load)
      .mockRejectedValueOnce(new Error('云端暂时不可用'))
      .mockResolvedValueOnce(loaded(createEmptyState('2026-08-09T10:00:00.000Z')))

    renderHome(repository)

    expect(await screen.findByRole('alert')).toHaveTextContent('云端暂时不可用')
    await user.click(screen.getByRole('button', { name: '重新加载' }))

    expect(await screen.findByRole('link', { name: '开始第 1 套' })).toHaveAttribute(
      'href',
      '/practice/1',
    )
    expect(repository.load).toHaveBeenCalledTimes(2)
  })

  test('shows the four study entries and an empty-state first action', async () => {
    renderHome(
      createFakeRepository(loaded(createEmptyState('2026-08-09T10:00:00.000Z'))),
    )

    expect(await screen.findByRole('link', { name: '开始第 1 套' })).toHaveAttribute(
      'href',
      '/practice/1',
    )
    expect(screen.getByText('选择套卷练习')).toBeInTheDocument()
    expect(screen.getByText('模拟考试')).toBeInTheDocument()
    expect(screen.getByText('错题本')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /学习概览/ })).toBeInTheDocument()
  })

  test('continues a saved practice cursor using a one-based question label', async () => {
    const state = createEmptyState('2026-08-09T10:00:00.000Z')
    state.practiceByPaper['3'] = {
      paper: 3,
      questionIds: Array.from({ length: 100 }, (_, index) => `q${index + 1}`),
      currentQuestionIndex: 41,
      updatedAt: '2026-08-09T10:30:00.000Z',
    }

    renderHome(createFakeRepository(loaded(state)))

    expect(
      await screen.findByRole('link', { name: '继续第 3 套 · 第 42 题' }),
    ).toHaveAttribute('href', '/practice/3')
  })

  test('labels a one-past-the-end practice cursor as completed', async () => {
    const state = createEmptyState('2026-08-09T10:00:00.000Z')
    state.practiceByPaper['3'] = {
      paper: 3,
      questionIds: ['q1', 'q2'],
      currentQuestionIndex: 2,
      updatedAt: '2026-08-09T10:30:00.000Z',
    }

    renderHome(createFakeRepository(loaded(state)))

    expect(
      await screen.findByRole('link', { name: '查看第 3 套完成情况' }),
    ).toHaveAttribute('href', '/practice/3')
    expect(screen.queryByText(/第 3 题/)).not.toBeInTheDocument()
  })

  test('prefers a newer exam draft over an older practice cursor', async () => {
    const state = createEmptyState('2026-08-09T10:00:00.000Z')
    state.practiceByPaper['3'] = {
      paper: 3,
      questionIds: ['3-single-1'],
      currentQuestionIndex: 41,
      updatedAt: '2026-08-09T10:30:00.000Z',
    }
    state.examDrafts['exam-4'] = {
      id: 'exam-4',
      paper: 4,
      questionIds: ['q1', 'q2', 'q3'],
      answers: { q1: ['A'] },
      answerMutations: {},
      startedAt: '2026-08-09T10:00:00.000Z',
      updatedAt: '2026-08-09T11:30:00.000Z',
    }

    renderHome(createFakeRepository(loaded(state)))

    expect(
      await screen.findByRole('link', {
        name: '继续第 4 套模拟考试 · 已答 1/3 题',
      }),
    ).toHaveAttribute('href', '/exam/4')
  })

  test('derives the overview only from cloud question progress', async () => {
    const state = createEmptyState('2026-08-09T10:00:00.000Z')
    state.practiceByPaper['1'] = {
      paper: 1,
      questionIds: ['q1', 'q2', 'q3'],
      currentQuestionIndex: 2,
      updatedAt: '2026-08-09T10:30:00.000Z',
    }
    state.questionProgress.q1 = {
      attempts: 2,
      correctAttempts: 1,
      lastAnswer: ['A'],
      lastWrongAnswer: ['B'],
      lastCorrect: true,
      lastPracticeAnswer: ['A'],
      lastPracticeCorrect: true,
      isWrong: false,
      correctStreak: 1,
      updatedAt: '2026-08-09T10:10:00.000Z',
    }
    state.questionProgress.q2 = {
      attempts: 1,
      correctAttempts: 0,
      lastAnswer: ['C'],
      lastWrongAnswer: ['C'],
      lastCorrect: false,
      lastPracticeAnswer: ['C'],
      lastPracticeCorrect: false,
      isWrong: true,
      correctStreak: 0,
      updatedAt: '2026-08-09T10:20:00.000Z',
    }

    renderHome(createFakeRepository(loaded(state)))

    expect(await screen.findByText('已练 2 题')).toBeInTheDocument()
    expect(screen.getByText('累计作答 3 次')).toBeInTheDocument()
    expect(screen.getByText('正确率 33%')).toBeInTheDocument()
    expect(screen.getByText('错题 1 道')).toBeInTheDocument()
  })
})
