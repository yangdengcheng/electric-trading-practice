import { describe, expect, test } from 'vitest'
import { createEmptyState } from '../domain/state'
import type { StudyState } from '../domain/types'
import {
  SYNC_CODE,
  SyncConflictError,
  SyncError,
  createStudyRepository,
  type StoredStudyState,
  type StudyStateDataSource,
} from './studyRepository'

const now = '2026-08-09T03:00:00.000Z'

describe('study repository', () => {
  test('initial load creates and returns an empty YDC row', async () => {
    const source = new FakeDataSource()
    const repository = createStudyRepository(source, () => now)

    await expect(repository.load()).resolves.toEqual({
      state: createEmptyState(now),
      version: 1,
    })
    expect(source.calls).toEqual([
      ['read', SYNC_CODE],
      ['save', SYNC_CODE, 0],
    ])
  })

  test('ordinary save uses YDC and returns the incremented server version and state', async () => {
    const current = stored(state({ updatedAt: '2026-08-09T00:00:00.000Z' }), 1)
    const next = state({ updatedAt: '2026-08-09T01:00:00.000Z' })
    const source = new FakeDataSource(current)
    const repository = createStudyRepository(source, () => now)

    await expect(repository.save(current, next)).resolves.toEqual({ state: next, version: 2 })
    expect(source.calls).toEqual([['save', SYNC_CODE, 1]])
  })

  test('reloads, merges, and retries after a 40001 conflict', async () => {
    const current = stored(state({ updatedAt: '2026-08-09T00:00:00.000Z' }), 1)
    const next = state({
      updatedAt: '2026-08-09T02:00:00.000Z',
      questionProgress: { local: progress('2026-08-09T02:00:00.000Z') },
    })
    const remote = stored(
      state({
        updatedAt: '2026-08-09T01:00:00.000Z',
        questionProgress: { remote: progress('2026-08-09T01:00:00.000Z') },
      }),
      2,
    )
    const source = new FakeDataSource(remote)
    const repository = createStudyRepository(source, () => now)

    const saved = await repository.save(current, next)

    expect(saved.version).toBe(3)
    expect(Object.keys(saved.state.questionProgress).sort()).toEqual(['local', 'remote'])
    expect(source.calls).toEqual([
      ['save', SYNC_CODE, 1],
      ['read', SYNC_CODE],
      ['save', SYNC_CODE, 2],
    ])
  })

  test('does not resurrect a locally deleted draft after a remote-only conflict', async () => {
    const baseDraft = {
      id: 'draft',
      paper: 1,
      questionIds: ['q1'],
      answers: { q1: ['A'] },
      startedAt: '2026-08-09T00:00:00.000Z',
      updatedAt: '2026-08-09T00:00:00.000Z',
    }
    const current = stored(
      state({ examDrafts: { draft: baseDraft }, updatedAt: '2026-08-09T00:00:00.000Z' }),
      1,
    )
    const next = state({ examDrafts: {}, updatedAt: '2026-08-09T02:00:00.000Z' })
    const remote = stored(
      state({
        examDrafts: { draft: baseDraft },
        questionProgress: { remote: progress('2026-08-09T01:00:00.000Z') },
        updatedAt: '2026-08-09T01:00:00.000Z',
      }),
      2,
    )
    const source = new FakeDataSource(remote)

    const saved = await createStudyRepository(source, () => now).save(current, next)

    expect(saved.state.examDrafts).toEqual({})
    expect(saved.state.questionProgress.remote).toBeDefined()
  })

  test('advances the merge base across two conflicts before succeeding on the third write', async () => {
    const draft = {
      id: 'draft',
      paper: 1,
      questionIds: ['q1'],
      answers: { q1: ['A'] },
      startedAt: '2026-08-09T00:00:00.000Z',
      updatedAt: '2026-08-09T00:00:00.000Z',
    }
    const base = state({ examDrafts: { draft }, updatedAt: '2026-08-09T00:00:00.000Z' })
    const local = state({
      examDrafts: {},
      questionProgress: { local: progress('2026-08-09T03:00:00.000Z') },
      updatedAt: '2026-08-09T03:00:00.000Z',
    })
    const remote1 = stored(
      state({
        examDrafts: { draft },
        questionProgress: { transient: progress('2026-08-09T01:00:00.000Z') },
        updatedAt: '2026-08-09T01:00:00.000Z',
      }),
      2,
    )
    const remote2 = stored(
      state({
        examDrafts: { draft },
        questionProgress: { remote2: progress('2026-08-09T02:00:00.000Z') },
        updatedAt: '2026-08-09T02:00:00.000Z',
      }),
      3,
    )
    const source = new FakeDataSource(remote1)
    source.conflicts = [remote1, remote2]

    const saved = await createStudyRepository(source, () => now).save(stored(base, 1), local)

    expect(saved.version).toBe(4)
    expect(saved.state.examDrafts).toEqual({})
    expect(Object.keys(saved.state.questionProgress).sort()).toEqual(['local', 'remote2'])
    expect(source.calls.filter(([operation]) => operation === 'save')).toHaveLength(3)
  })

  test('rejects an invalid current version before reaching the data source', async () => {
    const source = new FakeDataSource(stored(state(), 1))

    await expect(
      createStudyRepository(source, () => now).save(stored(state(), -1), state()),
    ).rejects.toThrow('Invalid expected version')
    expect(source.calls).toEqual([])
  })

  test('throws SyncConflictError after exactly three consecutive conflicts', async () => {
    const source = new FakeDataSource(stored(state(), 2))
    source.alwaysConflict = true
    const repository = createStudyRepository(source, () => now)

    await expect(repository.save(stored(state(), 1), state())).rejects.toBeInstanceOf(
      SyncConflictError,
    )
    expect(source.calls.filter(([operation]) => operation === 'save')).toHaveLength(3)
  })

  test('reset retries conflicts but deliberately replaces rather than merges old state', async () => {
    const oldState = state({
      updatedAt: '2026-08-09T01:00:00.000Z',
      questionProgress: { old: progress('2026-08-09T01:00:00.000Z') },
    })
    const source = new FakeDataSource(stored(oldState, 3))
    source.conflictOnceWith = stored(
      state({
        updatedAt: '2026-08-09T02:00:00.000Z',
        questionProgress: { concurrent: progress('2026-08-09T02:00:00.000Z') },
      }),
      4,
    )
    const repository = createStudyRepository(source, () => now)

    await expect(repository.reset()).resolves.toEqual({
      state: createEmptyState(now),
      version: 5,
    })
    expect(source.calls).toEqual([
      ['read', SYNC_CODE],
      ['save', SYNC_CODE, 3],
      ['read', SYNC_CODE],
      ['save', SYNC_CODE, 4],
    ])
  })

  test('wraps non-conflict failures once and retains their useful message', async () => {
    const source = new FakeDataSource(stored(state(), 1))
    source.nextError = { code: '42501', message: 'permission denied for study_states' }
    const repository = createStudyRepository(source, () => now)

    const saving = repository.save(stored(state(), 1), state())

    await expect(saving).rejects.toBeInstanceOf(SyncError)
    await expect(saving).rejects.toThrow('permission denied for study_states')
    expect(source.calls.filter(([operation]) => operation === 'save')).toHaveLength(1)
  })
})

class FakeDataSource implements StudyStateDataSource {
  row: StoredStudyState | null
  calls: Array<[operation: 'read', syncCode: string] | [operation: 'save', syncCode: string, version: number]> = []
  alwaysConflict = false
  conflictOnceWith: StoredStudyState | null = null
  conflicts: StoredStudyState[] = []
  nextError: unknown = null

  constructor(row: StoredStudyState | null = null) {
    this.row = row
  }

  async read(syncCode: string): Promise<StoredStudyState | null> {
    this.calls.push(['read', syncCode])
    return this.row === null ? null : structuredClone(this.row)
  }

  async save(
    syncCode: string,
    expectedVersion: number,
    nextState: StudyState,
  ): Promise<StoredStudyState> {
    this.calls.push(['save', syncCode, expectedVersion])

    if (this.nextError !== null) {
      const error = this.nextError
      this.nextError = null
      throw error
    }
    if (this.alwaysConflict) {
      this.row = stored(this.row?.state ?? state(), (this.row?.version ?? 0) + 1)
      throw conflict()
    }
    const scriptedConflict = this.conflicts.shift()
    if (scriptedConflict !== undefined) {
      this.row = scriptedConflict
      throw conflict()
    }
    if (this.conflictOnceWith !== null) {
      this.row = this.conflictOnceWith
      this.conflictOnceWith = null
      throw conflict()
    }
    if ((this.row?.version ?? 0) !== expectedVersion) {
      throw conflict()
    }

    this.row = stored(structuredClone(nextState), expectedVersion + 1)
    return structuredClone(this.row)
  }
}

function stored(value: StudyState, version: number): StoredStudyState {
  return { state: value, version }
}

function state(overrides: Partial<StudyState> = {}): StudyState {
  return { ...createEmptyState('2026-08-09T00:00:00.000Z'), ...overrides }
}

function progress(updatedAt: string) {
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
    updatedAt,
  }
}

function conflict() {
  return { code: '40001', message: 'VERSION_CONFLICT' }
}
