import { describe, expect, test } from 'vitest'
import type { StudyState } from './types'
import { InvalidStudyStateError, decodeStudyState } from './studyStateCodec'

const timestamp = '2026-08-09T00:00:00.000Z'

describe('decodeStudyState', () => {
  test('decodes and clones a complete valid study state', () => {
    const input = validState()

    const decoded = decodeStudyState(input)

    expect(decoded).toEqual(input)
    expect(decoded).not.toBe(input)
    expect(decoded.questionProgress.q1?.lastWrongAnswer).not.toBe(
      input.questionProgress.q1?.lastWrongAnswer,
    )
    expect(decoded.questionProgress.q1?.lastPracticeAnswer).not.toBe(
      input.questionProgress.q1?.lastPracticeAnswer,
    )
    expect(decoded.examDrafts.draft?.answers.q1).not.toBe(
      input.examDrafts.draft?.answers.q1,
    )
  })

  test('normalizes offset ISO timestamps to canonical UTC', () => {
    const input = { ...validState(), updatedAt: '2026-08-09T08:00:00+08:00' }

    expect(decodeStudyState(input).updatedAt).toBe('2026-08-09T00:00:00.000Z')
  })

  test('decodes a schemaVersion 1 progress payload from before practice snapshots existed', () => {
    const input = validState() as unknown as Record<string, unknown>
    const questionProgress = (input.questionProgress as Record<string, Record<string, unknown>>)
    delete questionProgress.q1?.lastPracticeAnswer
    delete questionProgress.q1?.lastPracticeCorrect

    const decoded = decodeStudyState(input)

    expect(decoded.questionProgress.q1?.lastPracticeAnswer).toBeNull()
    expect(decoded.questionProgress.q1?.lastPracticeCorrect).toBeNull()
    expect(decoded.questionProgress.q1).toHaveProperty('lastPracticeAnswer')
    expect(decoded.questionProgress.q1).toHaveProperty('lastPracticeCorrect')
  })

  test.each(['lastPracticeAnswer', 'lastPracticeCorrect'])(
    'rejects a legacy progress payload with only %s present',
    (presentField) => {
      const input = validState() as unknown as Record<string, unknown>
      const progress = (input.questionProgress as Record<string, Record<string, unknown>>).q1!
      const missingField = presentField === 'lastPracticeAnswer'
        ? 'lastPracticeCorrect'
        : 'lastPracticeAnswer'
      delete progress[missingField]

      expect(() => decodeStudyState(input)).toThrowError(InvalidStudyStateError)
    },
  )

  test.each([
    { lastPracticeAnswer: null, lastPracticeCorrect: false },
    { lastPracticeAnswer: ['B'], lastPracticeCorrect: null },
  ])('rejects inconsistent practice snapshot pair %#', (snapshot) => {
    const input = validState() as unknown as Record<string, unknown>
    const progress = (input.questionProgress as Record<string, Record<string, unknown>>).q1!
    Object.assign(progress, snapshot)

    expect(() => decodeStudyState(input)).toThrowError(InvalidStudyStateError)
  })

  test('preserves dangerous own map keys without mutating prototypes', () => {
    const cursor = validState().practiceByPaper.paper1
    const dangerousMap = JSON.parse(
      `{"__proto__":${JSON.stringify(cursor)},"constructor":${JSON.stringify(cursor)},"prototype":${JSON.stringify(cursor)}}`,
    )
    const input = { ...validState(), practiceByPaper: dangerousMap }

    const decoded = decodeStudyState(input)

    expect(Object.getPrototypeOf(decoded.practiceByPaper)).toBeNull()
    expect(Object.keys(decoded.practiceByPaper).sort()).toEqual([
      '__proto__',
      'constructor',
      'prototype',
    ])
    expect(Object.prototype.hasOwnProperty.call(decoded.practiceByPaper, '__proto__')).toBe(true)
    expect(decoded.practiceByPaper.__proto__?.paper).toBe(1)
    expect(({} as Record<string, unknown>).polluted).toBeUndefined()
  })

  test.each([
    ['an array root', []],
    ['an incompatible schema version', { ...validState(), schemaVersion: 2 }],
    ['a missing root field', without(validState(), 'examDrafts')],
    ['an extra root field', { ...validState(), unexpected: true }],
    ['a malformed root timestamp', { ...validState(), updatedAt: 'yesterday' }],
    [
      'an out-of-range practice paper',
      { ...validState(), practiceByPaper: { paper1: { ...validState().practiceByPaper.paper1, paper: 11 } } },
    ],
    [
      'a negative cursor index',
      {
        ...validState(),
        practiceByPaper: {
          paper1: { ...validState().practiceByPaper.paper1, currentQuestionIndex: -1 },
        },
      },
    ],
    [
      'a non-string question id',
      {
        ...validState(),
        practiceByPaper: {
          paper1: { ...validState().practiceByPaper.paper1, questionIds: [1] },
        },
      },
    ],
    [
      'a fractional progress counter',
      {
        ...validState(),
        questionProgress: { q1: { ...validState().questionProgress.q1, attempts: 1.5 } },
      },
    ],
    [
      'a malformed lastWrongAnswer',
      {
        ...validState(),
        questionProgress: { q1: { ...validState().questionProgress.q1, lastWrongAnswer: 'B' } },
      },
    ],
    [
      'a malformed lastPracticeAnswer',
      {
        ...validState(),
        questionProgress: { q1: { ...validState().questionProgress.q1, lastPracticeAnswer: 'B' } },
      },
    ],
    [
      'a malformed lastPracticeCorrect',
      {
        ...validState(),
        questionProgress: { q1: { ...validState().questionProgress.q1, lastPracticeCorrect: 'false' } },
      },
    ],
    [
      'a malformed draft answer',
      {
        ...validState(),
        examDrafts: { draft: { ...validState().examDrafts.draft, answers: { q1: [1] } } },
      },
    ],
    [
      'a malformed exam type map',
      {
        ...validState(),
        examHistory: [
          {
            ...validState().examHistory[0],
            perType: { single: validState().examHistory[0]?.perType.single },
          },
        ],
      },
    ],
    [
      'an unsafe result counter',
      {
        ...validState(),
        examHistory: [{ ...validState().examHistory[0], total: Number.MAX_SAFE_INTEGER + 1 }],
      },
    ],
  ])('rejects %s with InvalidStudyStateError', (_label, input) => {
    expect(() => decodeStudyState(input)).toThrowError(InvalidStudyStateError)
  })
})

function validState(): StudyState {
  return {
    schemaVersion: 1,
    practiceByPaper: {
      paper1: {
        paper: 1,
        questionIds: ['q1'],
        currentQuestionIndex: 0,
        updatedAt: timestamp,
      },
    },
    questionProgress: {
      q1: {
        attempts: 1,
        correctAttempts: 0,
        lastAnswer: ['B'],
        lastWrongAnswer: ['B'],
        lastCorrect: false,
        lastPracticeAnswer: ['B'],
        lastPracticeCorrect: false,
        isWrong: true,
        correctStreak: 0,
        updatedAt: timestamp,
      },
    },
    examDrafts: {
      draft: {
        id: 'draft',
        paper: 1,
        questionIds: ['q1'],
        answers: { q1: ['B'] },
        startedAt: timestamp,
        updatedAt: timestamp,
      },
    },
    examHistory: [
      {
        id: 'result',
        paper: 1,
        total: 1,
        answered: 1,
        correct: 0,
        percentage: 0,
        perType: {
          single: { total: 1, answered: 1, correct: 0, percentage: 0 },
          multiple: { total: 0, answered: 0, correct: 0, percentage: 0 },
          judgment: { total: 0, answered: 0, correct: 0, percentage: 0 },
        },
        wrongQuestionIds: ['q1'],
        submittedAt: timestamp,
      },
    ],
    updatedAt: timestamp,
  }
}

function without<T extends object, K extends keyof T>(value: T, key: K): Omit<T, K> {
  const copy = { ...value }
  delete copy[key]
  return copy
}
