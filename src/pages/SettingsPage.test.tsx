import { act, cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, describe, expect, test, vi } from 'vitest'
import type { LoadedState, StudyRepository } from '../data/studyRepository'
import { createEmptyState } from '../domain/state'
import { StudyProvider, useStudy } from '../state/StudyProvider'
import HomePage from './HomePage'
import SettingsPage from './SettingsPage'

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

function createRepository(initial: LoadedState): StudyRepository {
  const repo: StudyRepository = {
    load: vi.fn().mockResolvedValue(initial),
    save: vi.fn(async (_current, next) => ({ state: next, version: initial.version + 1 })),
    mutate: vi.fn((current, recipe) => repo.save(current, recipe(current.state))),
    reset: vi.fn().mockResolvedValue({
      state: createEmptyState('2026-08-09T12:00:00.000Z'),
      version: initial.version + 1,
    }),
  }
  return repo
}

function renderSettings(repository: StudyRepository) {
  return render(
    <MemoryRouter initialEntries={['/settings']}>
      <StudyProvider repository={repository}>
        <Routes>
          <Route path="/settings" element={<SettingsPage />} />
          <Route path="/" element={<HomePage />} />
        </Routes>
      </StudyProvider>
    </MemoryRouter>,
  )
}

describe('settings and cloud state controls', () => {
  test('shows the fixed read-only sync code and latest cloud save time', async () => {
    const state = createEmptyState('2026-08-09T10:30:00.000Z')
    renderSettings(createRepository({ state, version: 7 }))

    expect(await screen.findByRole('heading', { name: '设置' })).toBeInTheDocument()
    expect(screen.getByText('YDC')).toBeInTheDocument()
    expect(screen.queryByRole('textbox', { name: /同步码/ })).not.toBeInTheDocument()
    expect(screen.getByText('最近保存时间').parentElement)
      .toHaveTextContent('2026年8月9日 18:30')
    expect(screen.getByText('2026年8月9日 18:30')).toHaveAttribute(
      'datetime',
      state.updatedAt,
    )
  })

  test('reloads cloud data immediately and renders its newer save time', async () => {
    const user = userEvent.setup()
    const initial = createEmptyState('2026-08-09T10:30:00.000Z')
    const refreshed = createEmptyState('2026-08-09T11:45:00.000Z')
    const repository = createRepository({ state: initial, version: 1 })
    vi.mocked(repository.load)
      .mockResolvedValueOnce({ state: initial, version: 1 })
      .mockResolvedValueOnce({ state: refreshed, version: 2 })
    renderSettings(repository)

    await user.click(await screen.findByRole('button', { name: '立即刷新云端数据' }))

    expect(repository.load).toHaveBeenCalledTimes(2)
    expect(await screen.findByText('2026年8月9日 19:45')).toBeInTheDocument()
  })

  test('requires confirmation and cancel preserves the current cloud state', async () => {
    const user = userEvent.setup()
    const state = createEmptyState('2026-08-09T10:30:00.000Z')
    state.questionProgress.q1 = {
      attempts: 1,
      correctAttempts: 0,
      lastAnswer: ['B'],
      lastWrongAnswer: ['B'],
      lastCorrect: false,
      lastPracticeAnswer: ['B'],
      lastPracticeCorrect: false,
      isWrong: true,
      correctStreak: 0,
      updatedAt: state.updatedAt,
    }
    const repository = createRepository({ state, version: 1 })
    renderSettings(repository)

    await user.click(await screen.findByRole('button', { name: '清空云端学习数据' }))
    expect(screen.getByRole('dialog', { name: '确认清空云端学习数据' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '取消' })).toHaveFocus()

    await user.click(screen.getByRole('button', { name: '取消' }))

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(repository.reset).not.toHaveBeenCalled()
    expect(screen.getByText('2026年8月9日 18:30')).toBeInTheDocument()
  })

  test('confirmed reset clears cloud data and returns to the empty home action', async () => {
    const user = userEvent.setup()
    const state = createEmptyState('2026-08-09T10:30:00.000Z')
    const repository = createRepository({ state, version: 1 })
    renderSettings(repository)

    await user.click(await screen.findByRole('button', { name: '清空云端学习数据' }))
    await user.click(screen.getByRole('button', { name: '确认清空' }))

    expect(repository.reset).toHaveBeenCalledOnce()
    expect(await screen.findByRole('link', { name: '开始第 1 套' })).toHaveAttribute(
      'href',
      '/practice/1',
    )
  })

  test('reset failure keeps the current state visible and allows retry', async () => {
    const user = userEvent.setup()
    const state = createEmptyState('2026-08-09T10:30:00.000Z')
    const repository = createRepository({ state, version: 1 })
    vi.mocked(repository.reset)
      .mockRejectedValueOnce(new Error('云端拒绝清空'))
      .mockResolvedValueOnce({ state: createEmptyState('2026-08-09T12:00:00.000Z'), version: 2 })
    renderSettings(repository)

    await user.click(await screen.findByRole('button', { name: '清空云端学习数据' }))
    await user.click(screen.getByRole('button', { name: '确认清空' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('云端拒绝清空')
    expect(screen.getByText('2026年8月9日 18:30')).toBeInTheDocument()
    expect(screen.getByRole('dialog', { name: '确认清空云端学习数据' })).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: '确认清空' }))
    expect(repository.reset).toHaveBeenCalledTimes(2)
    expect(await screen.findByRole('link', { name: '开始第 1 套' })).toBeInTheDocument()
  })

  test('disables refresh and reset while any cloud save is active', async () => {
    const state = createEmptyState('2026-08-09T10:30:00.000Z')
    const repository = createRepository({ state, version: 1 })
    const pending = deferred<LoadedState>()
    vi.mocked(repository.mutate).mockReturnValueOnce(pending.promise)
    let studyUpdate: (() => Promise<void>) | undefined

    render(
      <MemoryRouter>
        <StudyProvider repository={repository}>
          <CaptureUpdate onReady={(update) => { studyUpdate = update }} />
          <SettingsPage />
        </StudyProvider>
      </MemoryRouter>,
    )
    await screen.findByRole('heading', { name: '设置' })

    act(() => {
      void studyUpdate?.()
    })
    await waitFor(() => {
      expect(screen.getByRole('button', { name: '立即刷新云端数据' })).toBeDisabled()
      expect(screen.getByRole('button', { name: '清空云端学习数据' })).toBeDisabled()
    })

    await act(async () => pending.resolve({ state, version: 2 }))
    expect(screen.getByRole('button', { name: '立即刷新云端数据' })).toBeEnabled()
  })
})

function CaptureUpdate({ onReady }: { onReady: (update: () => Promise<void>) => void }) {
  const { update } = useStudy()
  onReady(() => update((state) => state))
  return null
}
