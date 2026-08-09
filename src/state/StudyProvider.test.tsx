import { act, cleanup, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, test, vi } from 'vitest'
import type { LoadedState, StudyRepository } from '../data/studyRepository'
import { createEmptyState } from '../domain/state'
import type { StudyState } from '../domain/types'
import { StudyProvider, useStudy, type StudyContextValue } from './StudyProvider'
import { getExamAnswerDraft, setExamAnswerPending } from './examDraftStore'
import { getPracticeDraft, setPracticeDraftSelection } from './practiceDraftStore'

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
    save: vi.fn(async (_current: LoadedState, next: StudyState) =>
      loaded(next, initial.version + 1),
    ),
    mutate: vi.fn((current, recipe) => repo.save(current, recipe(current.state))),
    reset: vi.fn().mockResolvedValue(
      loaded(createEmptyState('2026-08-09T12:00:00.000Z'), initial.version + 1),
    ),
  }
  return repo
}

function advance(current: StudyState): StudyState {
  return {
    ...current,
    updatedAt: new Date(Date.parse(current.updatedAt) + 1_000).toISOString(),
  }
}

function renderProvider(repository: StudyRepository) {
  let context: StudyContextValue | undefined

  function CaptureContext() {
    context = useStudy()
    return (
      <div>
        <span>{context.state?.updatedAt}</span>
        <span>{context.saving ? '正在保存' : '保存空闲'}</span>
        {context.error ? <p role="alert">{context.error.message}</p> : null}
      </div>
    )
  }

  const rendered = render(
    <StudyProvider repository={repository}>
      <CaptureContext />
    </StudyProvider>,
  )
  return { ...rendered, getContext: () => context! }
}

describe('mutation contract', () => {
  test('rejects a failed update, preserves the snapshot, and heals the queue for retry', async () => {
    const initial = loaded(createEmptyState('2026-08-09T10:00:00.000Z'))
    const repository = createFakeRepository(initial)
    vi.mocked(repository.save)
      .mockRejectedValueOnce(new Error('保存失败，请重试'))
      .mockImplementationOnce(async (_current, next) => loaded(next, 2))
    const view = renderProvider(repository)
    await screen.findByText(initial.state.updatedAt)

    await act(async () => {
      await expect(view.getContext().update(advance)).rejects.toThrow('保存失败，请重试')
    })

    expect(screen.getByText(initial.state.updatedAt)).toBeInTheDocument()
    expect(screen.getByRole('alert')).toHaveTextContent('保存失败，请重试')

    await act(async () => {
      await expect(view.getContext().update(advance)).resolves.toBeUndefined()
    })

    expect(screen.getByText('2026-08-09T10:00:01.000Z')).toBeInTheDocument()
    expect(repository.save).toHaveBeenCalledTimes(2)
  })

  test('rejects reset failures without replacing the loaded snapshot', async () => {
    const initial = loaded(createEmptyState('2026-08-09T10:00:00.000Z'))
    const repository = createFakeRepository(initial)
    vi.mocked(repository.reset).mockRejectedValueOnce(new Error('清空失败'))
    const view = renderProvider(repository)
    await screen.findByText(initial.state.updatedAt)

    await act(async () => {
      await expect(view.getContext().reset()).rejects.toThrow('清空失败')
    })

    expect(screen.getByText(initial.state.updatedAt)).toBeInTheDocument()
    expect(screen.getByRole('alert')).toHaveTextContent('清空失败')
  })

  test('clears exam and practice ephemeral drafts only after a successful reset', async () => {
    const initial = loaded(createEmptyState('2026-08-09T10:00:00.000Z'))
    const repository = createFakeRepository(initial)
    const view = renderProvider(repository)
    await screen.findByText(initial.state.updatedAt)
    setExamAnswerPending(1, 'draft-1', 'q1', ['A'], vi.fn())
    setPracticeDraftSelection(1, 'q1', ['B'])

    await act(async () => {
      await view.getContext().reset()
    })

    expect(getExamAnswerDraft(1, 'draft-1', 'q1')).toBeUndefined()
    expect(getPracticeDraft(1, 'q1')).toBeUndefined()
  })

  test('rejects updates when cloud state is not loaded', async () => {
    const initial = loaded(createEmptyState('2026-08-09T10:00:00.000Z'))
    const repository = createFakeRepository(initial)
    vi.mocked(repository.load).mockRejectedValueOnce(new Error('加载失败'))
    const view = renderProvider(repository)
    await screen.findByRole('alert')

    await act(async () => {
      await expect(view.getContext().update(advance)).rejects.toThrow(
        '云端学习进度尚未加载',
      )
    })

    expect(repository.save).not.toHaveBeenCalled()
  })
})

describe('operation ordering', () => {
  test('serializes overlapping updates against the latest committed snapshot', async () => {
    const initial = loaded(createEmptyState('2026-08-09T10:00:00.000Z'))
    const firstSave = deferred<LoadedState>()
    const repository = createFakeRepository(initial)
    vi.mocked(repository.save)
      .mockReturnValueOnce(firstSave.promise)
      .mockImplementationOnce(async (_current, next) => loaded(next, 3))
    const view = renderProvider(repository)
    await screen.findByText(initial.state.updatedAt)

    const firstUpdate = view.getContext().update(advance)
    const secondUpdate = view.getContext().update(advance)
    await waitFor(() => expect(repository.save).toHaveBeenCalledTimes(1))
    expect(screen.getByText('正在保存')).toBeInTheDocument()

    firstSave.resolve(loaded(advance(initial.state), 2))
    await act(async () => {
      await Promise.all([firstUpdate, secondUpdate])
    })

    expect(repository.save).toHaveBeenCalledTimes(2)
    expect(screen.getByText('2026-08-09T10:00:02.000Z')).toBeInTheDocument()
    expect(screen.getByText('保存空闲')).toBeInTheDocument()
  })

  test('runs an update queued behind the initial reload only after loading completes', async () => {
    const initial = loaded(createEmptyState('2026-08-09T10:00:00.000Z'))
    const firstLoad = deferred<LoadedState>()
    const repository = createFakeRepository(initial)
    vi.mocked(repository.load).mockReturnValueOnce(firstLoad.promise)
    const view = renderProvider(repository)

    const updatePromise = view.getContext().update(advance)
    expect(repository.save).not.toHaveBeenCalled()

    firstLoad.resolve(initial)
    await act(async () => {
      await updatePromise
    })

    expect(repository.load).toHaveBeenCalledTimes(1)
    expect(repository.save).toHaveBeenCalledTimes(1)
    expect(vi.mocked(repository.load).mock.invocationCallOrder[0]).toBeLessThan(
      vi.mocked(repository.save).mock.invocationCallOrder[0]!,
    )
  })

  test('runs reload after a pending update so load cannot overwrite the later save', async () => {
    const initial = loaded(createEmptyState('2026-08-09T10:00:00.000Z'))
    const saved = loaded(advance(initial.state), 2)
    const reloaded = loaded(advance(saved.state), 2)
    const pendingSave = deferred<LoadedState>()
    const pendingReload = deferred<LoadedState>()
    const repository = createFakeRepository(initial)
    vi.mocked(repository.save).mockReturnValueOnce(pendingSave.promise)
    vi.mocked(repository.load)
      .mockResolvedValueOnce(initial)
      .mockReturnValueOnce(pendingReload.promise)
    const view = renderProvider(repository)
    await screen.findByText(initial.state.updatedAt)

    const updatePromise = view.getContext().update(advance)
    const reloadPromise = view.getContext().reload()
    await waitFor(() => expect(repository.save).toHaveBeenCalledTimes(1))
    expect(repository.load).toHaveBeenCalledTimes(1)

    pendingSave.resolve(saved)
    await act(async () => {
      await updatePromise
    })
    await waitFor(() => expect(repository.load).toHaveBeenCalledTimes(2))

    pendingReload.resolve(reloaded)
    await act(async () => {
      await reloadPromise
    })
    expect(screen.getByText(reloaded.state.updatedAt)).toBeInTheDocument()
  })

  test('serializes multiple reload calls', async () => {
    const initial = loaded(createEmptyState('2026-08-09T10:00:00.000Z'))
    const secondLoad = deferred<LoadedState>()
    const repository = createFakeRepository(initial)
    vi.mocked(repository.load)
      .mockResolvedValueOnce(initial)
      .mockReturnValueOnce(secondLoad.promise)
      .mockResolvedValueOnce(initial)
    const view = renderProvider(repository)
    await screen.findByText(initial.state.updatedAt)

    const firstReload = view.getContext().reload()
    const secondReload = view.getContext().reload()
    await waitFor(() => expect(repository.load).toHaveBeenCalledTimes(2))
    expect(repository.load).toHaveBeenCalledTimes(2)

    secondLoad.resolve(initial)
    await act(async () => {
      await Promise.all([firstReload, secondReload])
    })
    expect(repository.load).toHaveBeenCalledTimes(3)
  })

  test('does not update React state when an operation completes after unmount', async () => {
    const initial = loaded(createEmptyState('2026-08-09T10:00:00.000Z'))
    const lateLoad = deferred<LoadedState>()
    const repository = createFakeRepository(initial)
    vi.mocked(repository.load)
      .mockResolvedValueOnce(initial)
      .mockReturnValueOnce(lateLoad.promise)
    const view = renderProvider(repository)
    await screen.findByText(initial.state.updatedAt)
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined)

    const reloadPromise = view.getContext().reload()
    await waitFor(() => expect(repository.load).toHaveBeenCalledTimes(2))
    view.unmount()
    lateLoad.resolve(loaded(advance(initial.state), 2))
    await expect(reloadPromise).resolves.toBeUndefined()

    expect(consoleError).not.toHaveBeenCalled()
    consoleError.mockRestore()
  })
})
