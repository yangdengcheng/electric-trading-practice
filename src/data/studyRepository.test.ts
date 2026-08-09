import { describe, expect, test, vi } from 'vitest'
import { createEmptyState } from '../domain/state'
import {
  createExamDraftInExpectedSlot,
  finalizeExam,
  updateExamDraftAnswer,
} from '../domain/exam'
import type { Question, StudyState } from '../domain/types'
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

  test('replays a pure mutation recipe against the latest remote snapshot after a conflict', async () => {
    const base = state({ updatedAt: '2026-08-09T00:00:00.000Z' })
    const remote = stored(state({
      updatedAt: '2026-08-09T01:00:00.000Z',
      questionProgress: { remote: progress('2026-08-09T01:00:00.000Z') },
    }), 2)
    const source = new FakeDataSource(remote)
    const recipe = vi.fn((current: StudyState) => ({
      ...current,
      examDrafts: {
        ...current.examDrafts,
        '1': examDraft('fixed-draft', ['A'], '2026-08-09T02:00:00.000Z', 'fixed-token'),
      },
      updatedAt: '2026-08-09T02:00:00.000Z',
    }))

    const saved = await createStudyRepository(source, () => now).mutate(stored(base, 1), recipe)

    expect(recipe).toHaveBeenCalledTimes(2)
    expect(saved.state.questionProgress.remote).toBeDefined()
    expect(saved.state.examDrafts['1']?.answerMutations.q1?.token).toBe('fixed-token')
    expect(source.savedStates.map((value) => value.examDrafts['1']?.answerMutations.q1?.token))
      .toEqual(['fixed-token', 'fixed-token'])
  })

  test.each([
    ['another question', { q1: ['A'], q2: ['B'] }, { q1: 'base-q1', q2: 'remote-q2' }],
    ['the same question', { q1: ['B'], q2: ['A'] }, { q1: 'remote-q1', q2: 'base-q2' }],
  ] as const)(
    'recomputes an exam submission from latest answers when remote changes %s',
    async (_label, remoteAnswers, remoteTokens) => {
      const baseDraft = examDraftWithAnswers(
        'submit-draft',
        { q1: ['A'], q2: ['A'] },
        { q1: 'base-q1', q2: 'base-q2' },
        '2026-08-09T00:00:00.000Z',
      )
      const base = state({ examDrafts: { '1': baseDraft } })
      const remoteDraft = examDraftWithAnswers(
        'submit-draft',
        remoteAnswers,
        remoteTokens,
        '2026-08-09T01:00:00.000Z',
      )
      const remote = stored(state({ examDrafts: { '1': remoteDraft }, updatedAt: remoteDraft.updatedAt }), 2)
      const source = new FakeDataSource(remote)
      const recipe = vi.fn((current: StudyState) => finalizeExam(current, {
        paper: 1,
        draftId: 'submit-draft',
        questions: examQuestions,
        resultId: 'fixed-result',
        submittedAt: '2026-08-09T02:00:00.000Z',
      }))

      const saved = await createStudyRepository(source, () => now).mutate(stored(base, 1), recipe)

      expect(recipe).toHaveBeenCalledTimes(2)
      expect(saved.state.examDrafts['1']).toBeUndefined()
      expect(saved.state.examHistory).toHaveLength(1)
      expect(saved.state.examHistory[0]).toMatchObject({
        id: 'fixed-result',
        correct: _label === 'another question' ? 1 : 1,
      })
      expect(saved.state.questionProgress.q1?.lastAnswer).toEqual(remoteAnswers.q1)
      expect(saved.state.questionProgress.q2?.lastAnswer).toEqual(remoteAnswers.q2)
    },
  )

  test('does not write a stale result or delete a remotely replaced draft', async () => {
    const baseDraft = examDraft('submit-draft', ['A'])
    const base = state({ examDrafts: { '1': baseDraft } })
    const replacement = examDraft('replacement-draft', ['B'], '2026-08-09T01:00:00.000Z', 'replacement-token')
    const remote = stored(state({ examDrafts: { '1': replacement }, updatedAt: replacement.updatedAt }), 2)
    const source = new FakeDataSource(remote)
    const recipe = (current: StudyState) => finalizeExam(current, {
      paper: 1,
      draftId: 'submit-draft',
      questions: [examQuestions[0]!],
      resultId: 'must-not-exist',
      submittedAt: '2026-08-09T02:00:00.000Z',
    })

    await expect(
      createStudyRepository(source, () => now).mutate(stored(base, 1), recipe),
    ).rejects.toThrow('考试草稿已变更')

    expect(source.calls.filter(([operation]) => operation === 'save')).toHaveLength(1)
    expect(source.row?.state.examDrafts['1']?.id).toBe('replacement-draft')
    expect(source.row?.state.examHistory).toEqual([])
  })

  test.each([
    ['empty slot becomes remotely created', null, undefined, 'remote-created'],
    ['draft A is remotely replaced by draft B', 'draft-a', 'draft-a', 'draft-b'],
  ] as const)(
    'does not overwrite setup slot when %s',
    async (_label, expectedDraftId, baseDraftId, remoteDraftId) => {
      const base = state({
        examDrafts: baseDraftId === undefined ? {} : { '1': examDraft(baseDraftId, ['A']) },
      })
      const remoteDraft = examDraft(remoteDraftId, ['B'], '2026-08-09T01:00:00.000Z', 'remote-token')
      const remote = stored(state({ examDrafts: { '1': remoteDraft }, updatedAt: remoteDraft.updatedAt }), 2)
      const source = new FakeDataSource(remote)
      const localDraft = examDraft('local-new', [], '2026-08-09T02:00:00.000Z', 'local-token')

      await expect(createStudyRepository(source, () => now).mutate(
        stored(base, 1),
        (current) => createExamDraftInExpectedSlot(current, {
          paper: 1,
          expectedDraftId,
          draft: localDraft,
        }),
      )).rejects.toThrow('云端考试草稿已变更，请重新加载后确认')

      expect(source.calls.filter(([operation]) => operation === 'save')).toHaveLength(1)
      expect(source.row?.state.examDrafts['1']?.id).toBe(remoteDraftId)
      expect(source.row?.state.examDrafts['1']?.answers.q1).toEqual(['B'])
      expect(source.row?.state.examHistory).toEqual([])
    },
  )

  test.each(['finalize', 'answer'] as const)(
    'stops a replayed %s mutation when the remote same-id draft changes question structure',
    async (operation) => {
      const baseDraft = examDraft('same-id', ['A'])
      const base = state({ examDrafts: { '1': baseDraft } })
      const remoteDraft = {
        ...examDraft('same-id', ['B'], '2026-08-09T01:00:00.000Z', 'remote-token'),
        questionIds: ['remote-q'],
        answers: { 'remote-q': ['B'] },
        answerMutations: {
          'remote-q': { updatedAt: '2026-08-09T01:00:00.000Z', token: 'remote-token' },
        },
      }
      const source = new FakeDataSource(stored(
        state({ examDrafts: { '1': remoteDraft }, updatedAt: remoteDraft.updatedAt }),
        2,
      ))
      const recipe = operation === 'finalize'
        ? (current: StudyState) => finalizeExam(current, {
          paper: 1,
          draftId: 'same-id',
          questions: [examQuestions[0]!],
          resultId: 'must-not-exist',
          submittedAt: '2026-08-09T02:00:00.000Z',
        })
        : (current: StudyState) => updateExamDraftAnswer(current, {
          paper: 1,
          draftId: 'same-id',
          expectedQuestionIds: ['q1'],
          questionId: 'q1',
          answer: ['A'],
          mutation: { updatedAt: '2026-08-09T02:00:00.000Z', token: 'fixed-token' },
        })

      await expect(
        createStudyRepository(source, () => now).mutate(stored(base, 1), recipe),
      ).rejects.toThrow('考试草稿题目已变更，请重新加载')
      expect(source.calls.filter(([operation]) => operation === 'save')).toHaveLength(1)
      expect(source.row?.state.examDrafts['1']?.questionIds).toEqual(['remote-q'])
      expect(source.row?.state.examHistory).toEqual([])
    },
  )

  test('does not resurrect a locally deleted draft after a remote-only conflict', async () => {
    const baseDraft = {
      id: 'draft',
      paper: 1,
      questionIds: ['q1'],
      answers: { q1: ['A'] },
      answerMutations: {},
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
      answerMutations: {},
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
  savedStates: StudyState[] = []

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
    this.savedStates.push(structuredClone(nextState))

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

const examQuestions: Question[] = [
  { id: 'q1', paper: 1, type: 'single', number: 1, stem: 'q1', options: [], answer: ['A'] },
  { id: 'q2', paper: 1, type: 'single', number: 2, stem: 'q2', options: [], answer: ['A'] },
]

function examDraft(id: string, answer: string[], updatedAt = '2026-08-09T00:00:00.000Z', token = 'base-q1') {
  return examDraftWithAnswers(id, { q1: answer }, { q1: token }, updatedAt)
}

function examDraftWithAnswers(
  id: string,
  answers: Readonly<Record<string, readonly string[]>>,
  tokens: Readonly<Record<string, string>>,
  updatedAt: string,
) {
  return {
    id,
    paper: 1,
    questionIds: Object.keys(tokens),
    answers: Object.fromEntries(
      Object.entries(answers).map(([questionId, answer]) => [questionId, [...answer]]),
    ),
    answerMutations: Object.fromEntries(
      Object.entries(tokens).map(([questionId, token]) => [questionId, { updatedAt, token }]),
    ),
    startedAt: '2026-08-09T00:00:00.000Z',
    updatedAt,
  }
}
