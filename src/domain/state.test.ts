import { describe, expect, test } from 'vitest'
import type {
  ExamDraft,
  ExamResult,
  PracticeCursor,
  QuestionProgress,
  StudyState,
} from './types'
import {
  IncompatibleStudyStateError,
  createEmptyState,
  mergeStudyStates,
  mergeStudyStatesFromBase,
} from './state'

const early = '2026-08-09T00:00:00.000Z'
const middle = '2026-08-09T01:00:00.000Z'
const late = '2026-08-09T02:00:00.000Z'

describe('createEmptyState', () => {
  test('creates a versioned empty state at the supplied time', () => {
    expect(createEmptyState(middle)).toEqual({
      schemaVersion: 1,
      practiceByPaper: {},
      questionProgress: {},
      examDrafts: {},
      examHistory: [],
      updatedAt: middle,
    })
  })
})

describe('mergeStudyStates', () => {
  test('selects the newest independently keyed values and top-level timestamp', () => {
    const local = state({
      updatedAt: middle,
      practiceByPaper: {
        shared: cursor(1, early),
        local: cursor(2, middle),
      },
      questionProgress: {
        shared: progress(late, ['A'], ['B']),
        local: progress(early, ['C'], null),
      },
      examDrafts: {
        shared: draft('shared', early, ['A']),
      },
    })
    const remote = state({
      updatedAt: late,
      practiceByPaper: {
        shared: cursor(1, late),
        remote: cursor(3, early),
      },
      questionProgress: {
        shared: progress(middle, ['D'], ['C']),
        remote: progress(late, ['B'], null),
      },
      examDrafts: {
        shared: draft('shared', late, ['B']),
        remote: draft('remote', middle, ['C']),
      },
    })

    const merged = mergeStudyStates(local, remote)

    expect(merged.updatedAt).toBe(late)
    expect(merged.practiceByPaper.shared?.updatedAt).toBe(late)
    expect(Object.keys(merged.practiceByPaper).sort()).toEqual(['local', 'remote', 'shared'])
    expect(merged.questionProgress.shared?.lastAnswer).toEqual(['A'])
    expect(Object.keys(merged.questionProgress).sort()).toEqual(['local', 'remote', 'shared'])
    expect(merged.examDrafts.shared?.answers.q1).toEqual(['B'])
    expect(Object.keys(merged.examDrafts).sort()).toEqual(['remote', 'shared'])
  })

  test('compares timestamp instants rather than their offset spelling', () => {
    const lexicallyLaterButEarlier = '2026-08-09T01:00:00+08:00'
    const lexicallyEarlierButLater = '2026-08-08T18:00:00.000Z'
    const local = state({
      updatedAt: lexicallyLaterButEarlier,
      practiceByPaper: { shared: cursor(1, lexicallyLaterButEarlier) },
    })
    const remote = state({
      updatedAt: lexicallyEarlierButLater,
      practiceByPaper: { shared: cursor(1, lexicallyEarlierButLater) },
    })

    const merged = mergeStudyStates(local, remote)

    expect(merged.updatedAt).toBe(lexicallyEarlierButLater)
    expect(merged.practiceByPaper.shared?.updatedAt).toBe(lexicallyEarlierButLater)
  })

  test('preserves dangerous map keys in null-prototype merge results', () => {
    const entries = ['__proto__', 'constructor', 'prototype'].map(
      (key) => [key, cursor(1, late)] as const,
    )
    const local = state({ practiceByPaper: Object.fromEntries(entries) })

    const merged = mergeStudyStates(local, state())

    expect(Object.getPrototypeOf(merged.practiceByPaper)).toBeNull()
    expect(Object.keys(merged.practiceByPaper).sort()).toEqual([
      '__proto__',
      'constructor',
      'prototype',
    ])
    expect(merged.practiceByPaper.__proto__?.paper).toBe(1)
    expect(({} as Record<string, unknown>).polluted).toBeUndefined()
  })

  test('unions exam history, keeps the newest duplicate, and sorts newest first', () => {
    const local = state({
      examHistory: [result('duplicate', early, 20), result('local', middle, 30)],
    })
    const remote = state({
      examHistory: [result('duplicate', late, 90), result('remote', early, 40)],
    })

    const merged = mergeStudyStates(local, remote)

    expect(merged.examHistory.map(({ id }) => id)).toEqual(['duplicate', 'local', 'remote'])
    expect(merged.examHistory[0]?.percentage).toBe(90)
  })

  test('does not mutate inputs or share nested mutable collections', () => {
    const local = state({
      practiceByPaper: { local: cursor(1, late) },
      questionProgress: { local: progress(late, ['A'], ['B']) },
      examDrafts: { local: draft('local', late, ['C']) },
      examHistory: [result('local', late, 80)],
    })
    const remote = state()
    const localSnapshot = structuredClone(local)
    const remoteSnapshot = structuredClone(remote)

    const merged = mergeStudyStates(local, remote)

    expect(local).toEqual(localSnapshot)
    expect(remote).toEqual(remoteSnapshot)
    expect(merged.practiceByPaper).not.toBe(local.practiceByPaper)
    expect(merged.practiceByPaper.local?.questionIds).not.toBe(
      local.practiceByPaper.local?.questionIds,
    )
    expect(merged.questionProgress.local?.lastAnswer).not.toBe(
      local.questionProgress.local?.lastAnswer,
    )
    expect(merged.questionProgress.local?.lastWrongAnswer).not.toBe(
      local.questionProgress.local?.lastWrongAnswer,
    )
    expect(merged.examDrafts.local?.answers).not.toBe(local.examDrafts.local?.answers)
    expect(merged.examDrafts.local?.answers.q1).not.toBe(local.examDrafts.local?.answers.q1)
    expect(merged.examHistory).not.toBe(local.examHistory)
    expect(merged.examHistory[0]?.perType).not.toBe(local.examHistory[0]?.perType)
    expect(merged.examHistory[0]?.wrongQuestionIds).not.toBe(
      local.examHistory[0]?.wrongQuestionIds,
    )
  })

  test('rejects incompatible schema versions with a specific error', () => {
    const incompatible = { ...state(), schemaVersion: 2 } as unknown as StudyState

    expect(() => mergeStudyStates(state(), incompatible)).toThrowError(
      IncompatibleStudyStateError,
    )
    expect(() => mergeStudyStates(state(), incompatible)).toThrow(
      'Cannot merge study state schema versions 1 and 2',
    )
  })
})

describe('mergeStudyStatesFromBase', () => {
  test('keeps a local draft deletion when remote only changes another key', () => {
    const baseDraft = draft('draft', early, ['A'])
    const base = state({ examDrafts: { draft: baseDraft }, updatedAt: early })
    const local = state({ examDrafts: {}, updatedAt: late })
    const remote = state({
      examDrafts: { draft: baseDraft },
      questionProgress: { remote: progress(middle, ['B'], ['B']) },
      updatedAt: middle,
    })

    const merged = mergeStudyStatesFromBase(base, local, remote)

    expect(merged.examDrafts).toEqual({})
    expect(merged.questionProgress.remote).toBeDefined()
  })

  test('keeps a concurrent changed draft when it is newer than a local deletion', () => {
    const base = state({ examDrafts: { draft: draft('draft', early, ['A']) } })
    const local = state({ examDrafts: {}, updatedAt: middle })
    const remote = state({
      examDrafts: { draft: draft('draft', late, ['B']) },
      updatedAt: late,
    })

    const merged = mergeStudyStatesFromBase(base, local, remote)

    expect(merged.examDrafts.draft?.answers.q1).toEqual(['B'])
    expect(merged.examDrafts.draft).not.toBe(remote.examDrafts.draft)
  })

  test('keeps a local deletion when it is newer than a concurrent changed draft', () => {
    const base = state({ examDrafts: { draft: draft('draft', early, ['A']) } })
    const local = state({ examDrafts: {}, updatedAt: late })
    const remote = state({
      examDrafts: { draft: draft('draft', middle, ['B']) },
      updatedAt: middle,
    })

    expect(mergeStudyStatesFromBase(base, local, remote).examDrafts).toEqual({})
  })

  test('keeps a remote deletion when local remains unchanged', () => {
    const baseDraft = draft('draft', early, ['A'])
    const base = state({ examDrafts: { draft: baseDraft } })
    const local = state({ examDrafts: { draft: baseDraft }, updatedAt: middle })
    const remote = state({ examDrafts: {}, updatedAt: late })

    expect(mergeStudyStatesFromBase(base, local, remote).examDrafts).toEqual({})
  })

  test('merges independent question mutations within the same draft instance', () => {
    const baseDraft = draftWithAnswers('shared', early, { q1: ['A'], q2: ['A'] })
    const localDraft = draftWithAnswers('shared', middle, { q1: ['B'], q2: ['A'] }, {
      q1: mutation(middle, 'local-q1'), q2: mutation(early, 'base-q2'),
    })
    const remoteDraft = draftWithAnswers('shared', late, { q1: ['A'], q2: ['B'] }, {
      q1: mutation(early, 'base-q1'), q2: mutation(late, 'remote-q2'),
    })

    const merged = mergeStudyStatesFromBase(
      state({ examDrafts: { '1': baseDraft } }),
      state({ examDrafts: { '1': localDraft }, updatedAt: middle }),
      state({ examDrafts: { '1': remoteDraft }, updatedAt: late }),
    ).examDrafts['1']!

    expect(merged.answers).toEqual({ q1: ['B'], q2: ['B'] })
    expect(merged.answerMutations).toMatchObject({
      q1: { token: 'local-q1' },
      q2: { token: 'remote-q2' },
    })
    expect(merged.updatedAt).toBe(late)
  })

  test('uses mutation timestamp then token as a deterministic same-question tie-break', () => {
    const baseDraft = draftWithAnswers('shared', early, { q1: ['A'] })
    const localDraft = draftWithAnswers('shared', middle, { q1: ['B'] }, {
      q1: mutation(middle, 'token-a'),
    })
    const remoteDraft = draftWithAnswers('shared', middle, { q1: ['C'] }, {
      q1: mutation(middle, 'token-z'),
    })

    const forward = mergeStudyStatesFromBase(
      state({ examDrafts: { '1': baseDraft } }),
      state({ examDrafts: { '1': localDraft } }),
      state({ examDrafts: { '1': remoteDraft } }),
    ).examDrafts['1']!
    const reversed = mergeStudyStatesFromBase(
      state({ examDrafts: { '1': baseDraft } }),
      state({ examDrafts: { '1': remoteDraft } }),
      state({ examDrafts: { '1': localDraft } }),
    ).examDrafts['1']!

    expect(forward.answers.q1).toEqual(['C'])
    expect(reversed.answers.q1).toEqual(['C'])
    expect(forward.answerMutations.q1?.token).toBe('token-z')
  })

  test('retains a newer cleared-answer tombstone while merging another device question', () => {
    const baseDraft = draftWithAnswers('shared', early, { q1: ['A'], q2: ['A'] })
    const localDraft = draftWithAnswers('shared', middle, { q2: ['A'] }, {
      q1: mutation(middle, 'clear-q1'), q2: mutation(early, 'base-q2'),
    })
    const remoteDraft = draftWithAnswers('shared', late, { q1: ['A'], q2: ['B'] }, {
      q1: mutation(early, 'base-q1'), q2: mutation(late, 'remote-q2'),
    })

    const merged = mergeStudyStatesFromBase(
      state({ examDrafts: { '1': baseDraft } }),
      state({ examDrafts: { '1': localDraft }, updatedAt: middle }),
      state({ examDrafts: { '1': remoteDraft }, updatedAt: late }),
    ).examDrafts['1']!

    expect(merged.answers.q1).toBeUndefined()
    expect(merged.answerMutations.q1?.token).toBe('clear-q1')
    expect(merged.answers.q2).toEqual(['B'])
  })

  test('does not splice answers when the same draft id has a different question structure', () => {
    const baseDraft = draftWithAnswers('shared', early, { q1: ['A'] })
    const localDraft = draftWithAnswers('shared', middle, { q1: ['B'] })
    const remoteDraft = {
      ...draftWithAnswers('shared', late, { q2: ['C'] }),
      questionIds: ['q2'],
    }

    const merged = mergeStudyStatesFromBase(
      state({ examDrafts: { '1': baseDraft } }),
      state({ examDrafts: { '1': localDraft }, updatedAt: middle }),
      state({ examDrafts: { '1': remoteDraft }, updatedAt: late }),
    ).examDrafts['1']!

    expect(merged.questionIds).toEqual(['q2'])
    expect(merged.answers).toEqual({ q2: ['C'] })
    expect(merged.answers.q1).toBeUndefined()
  })
})

function state(overrides: Partial<StudyState> = {}): StudyState {
  return {
    schemaVersion: 1,
    practiceByPaper: {},
    questionProgress: {},
    examDrafts: {},
    examHistory: [],
    updatedAt: early,
    ...overrides,
  }
}

function cursor(paper: number, updatedAt: string): PracticeCursor {
  return { paper, questionIds: [`paper-${paper}-q1`], currentQuestionIndex: 0, updatedAt }
}

function progress(
  updatedAt: string,
  lastAnswer: string[],
  lastWrongAnswer: string[] | null,
): QuestionProgress {
  return {
    attempts: 1,
    correctAttempts: 0,
    lastAnswer,
    lastWrongAnswer,
    lastCorrect: false,
    lastPracticeAnswer: [...lastAnswer],
    lastPracticeCorrect: false,
    isWrong: true,
    correctStreak: 0,
    updatedAt,
  }
}

function draft(id: string, updatedAt: string, answer: string[]): ExamDraft {
  return draftWithAnswers(id, updatedAt, { q1: answer })
}

function draftWithAnswers(
  id: string,
  updatedAt: string,
  answers: Record<string, string[]>,
  answerMutations = Object.fromEntries(
    Object.keys(answers).map((questionId) => [questionId, mutation(updatedAt, `${id}-${questionId}`)]),
  ),
): ExamDraft {
  return {
    id,
    paper: 1,
    questionIds: Object.keys(answerMutations),
    answers,
    answerMutations,
    startedAt: early,
    updatedAt,
  }
}

function mutation(updatedAt: string, token: string) {
  return { updatedAt, token }
}

function result(id: string, submittedAt: string, percentage: number): ExamResult {
  return {
    id,
    paper: 1,
    total: 1,
    answered: 1,
    correct: percentage === 100 ? 1 : 0,
    percentage,
    perType: {
      single: { total: 1, answered: 1, correct: 0, percentage },
      multiple: { total: 0, answered: 0, correct: 0, percentage: 0 },
      judgment: { total: 0, answered: 0, correct: 0, percentage: 0 },
    },
    wrongQuestionIds: ['q1'],
    submittedAt,
  }
}
