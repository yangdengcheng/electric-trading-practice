import { act, cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, test, vi } from 'vitest'
import type { LoadedState, StudyRepository } from '../data/studyRepository'
import { createEmptyState } from '../domain/state'
import type { StudyState } from '../domain/types'
import { StudyProvider, useStudy } from '../state/StudyProvider'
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
  return {
    load: vi.fn().mockResolvedValue(initial),
    save: vi.fn(async (_current: LoadedState, next: StudyState) => ({
      state: next,
      version: initial.version + 1,
    })),
    reset: vi.fn().mockResolvedValue(
      loaded(createEmptyState('2026-08-09T12:00:00.000Z'), initial.version + 1),
    ),
  }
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
      questionIds: ['3-single-1'],
      currentQuestionIndex: 41,
      updatedAt: '2026-08-09T10:30:00.000Z',
    }

    renderHome(createFakeRepository(loaded(state)))

    expect(
      await screen.findByRole('link', { name: '继续第 3 套 · 第 42 题' }),
    ).toHaveAttribute('href', '/practice/3')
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

function MutationHarness() {
  const study = useStudy()
  const increment = () =>
    study.update((current) => ({
      ...current,
      updatedAt: new Date(Date.parse(current.updatedAt) + 1_000).toISOString(),
    }))

  return (
    <div>
      <span>{study.state?.updatedAt}</span>
      <span>{study.saving ? '正在保存' : '保存空闲'}</span>
      {study.error ? <p role="alert">{study.error.message}</p> : null}
      <button type="button" onClick={() => void increment()}>
        更新
      </button>
    </div>
  )
}

describe('StudyProvider mutations', () => {
  test('keeps the loaded state when save fails and allows retry', async () => {
    const user = userEvent.setup()
    const initial = loaded(createEmptyState('2026-08-09T10:00:00.000Z'))
    const repository = createFakeRepository(initial)
    vi.mocked(repository.save)
      .mockRejectedValueOnce(new Error('保存失败，请重试'))
      .mockImplementationOnce(async (_current, next) => loaded(next, 2))

    render(
      <StudyProvider repository={repository}>
        <MutationHarness />
      </StudyProvider>,
    )
    await screen.findByText(initial.state.updatedAt)

    await user.click(screen.getByRole('button', { name: '更新' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('保存失败，请重试')
    expect(screen.getByText(initial.state.updatedAt)).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: '更新' }))

    expect(await screen.findByText('2026-08-09T10:00:01.000Z')).toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  test('serializes overlapping updates and applies each recipe to the latest state', async () => {
    const initial = loaded(createEmptyState('2026-08-09T10:00:00.000Z'))
    const firstSave = deferred<LoadedState>()
    const repository = createFakeRepository(initial)
    vi.mocked(repository.save)
      .mockReturnValueOnce(firstSave.promise)
      .mockImplementationOnce(async (_current, next) => loaded(next, 3))
    let context: ReturnType<typeof useStudy> | undefined

    function CaptureContext() {
      context = useStudy()
      return <span>{context.state?.updatedAt}</span>
    }

    render(
      <StudyProvider repository={repository}>
        <CaptureContext />
      </StudyProvider>,
    )
    await screen.findByText(initial.state.updatedAt)

    const advance = (current: StudyState) => ({
      ...current,
      updatedAt: new Date(Date.parse(current.updatedAt) + 1_000).toISOString(),
    })
    let firstUpdate!: Promise<void>
    let secondUpdate!: Promise<void>
    act(() => {
      firstUpdate = context!.update(advance)
      secondUpdate = context!.update(advance)
    })

    await waitFor(() => expect(repository.save).toHaveBeenCalledTimes(1))
    firstSave.resolve(
      loaded(
        {
          ...initial.state,
          updatedAt: '2026-08-09T10:00:01.000Z',
        },
        2,
      ),
    )

    await act(async () => {
      await Promise.all([firstUpdate, secondUpdate])
    })

    expect(repository.save).toHaveBeenCalledTimes(2)
    expect(screen.getByText('2026-08-09T10:00:02.000Z')).toBeInTheDocument()
  })
})
