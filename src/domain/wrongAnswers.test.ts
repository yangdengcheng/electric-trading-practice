import { describe, expect, test } from 'vitest'
import type { QuestionProgress } from './types'
import { recordAttempt } from './wrongAnswers'

const now = '2026-08-09T00:00:00.000Z'
const later = '2026-08-09T00:01:00.000Z'

describe('recordAttempt', () => {
  test('marks a normal practice mistake as wrong with a reset streak', () => {
    const result = recordAttempt(undefined, ['B'], false, 'practice', now)

    expect(result).toEqual({
      attempts: 1,
      correctAttempts: 0,
      lastAnswer: ['B'],
      lastWrongAnswer: ['B'],
      lastCorrect: false,
      lastPracticeAnswer: ['B'],
      lastPracticeCorrect: false,
      isWrong: true,
      correctStreak: 0,
      updatedAt: now,
    })
  })

  test('leaves practice-specific history empty after an exam-only attempt', () => {
    const result = recordAttempt(undefined, ['A'], true, 'exam', now)

    expect(result.lastPracticeAnswer).toBeNull()
    expect(result.lastPracticeCorrect).toBeNull()
  })

  test('retains and clones practice-specific history through later non-practice attempts', () => {
    const practiced = recordAttempt(undefined, ['B'], false, 'practice', now)
    const result = recordAttempt(practiced, ['A'], true, 'wrong-book', later)

    expect(result.lastAnswer).toEqual(['A'])
    expect(result.lastPracticeAnswer).toEqual(['B'])
    expect(result.lastPracticeCorrect).toBe(false)
    expect(result.lastPracticeAnswer).not.toBe(practiced.lastPracticeAnswer)
  })

  test('retains the wrong answer after a correct wrong-book attempt', () => {
    const wrong = recordAttempt(undefined, ['B'], false, 'practice', now)
    const result = recordAttempt(wrong, ['A'], true, 'wrong-book', later)

    expect(result.isWrong).toBe(true)
    expect(result.correctStreak).toBe(1)
    expect(result.lastAnswer).toEqual(['A'])
    expect(result.lastWrongAnswer).toEqual(['B'])
    expect(result.lastWrongAnswer).not.toBe(wrong.lastWrongAnswer)
  })

  test('removes a question after two chained correct wrong-book attempts while retaining its last wrong answer', () => {
    const wrong = recordAttempt(undefined, ['B'], false, 'practice', now)
    const firstReview = recordAttempt(wrong, ['A'], true, 'wrong-book', later)
    const result = recordAttempt(firstReview, ['A'], true, 'wrong-book', '2026-08-09T00:02:00.000Z')

    expect(result.isWrong).toBe(false)
    expect(result.correctStreak).toBe(2)
    expect(result.lastWrongAnswer).toEqual(['B'])
  })

  test('resets the mastery streak and keeps the item wrong after an incorrect wrong-book answer', () => {
    const result = recordAttempt({ ...wrongProgress(), correctStreak: 1 }, ['B'], false, 'wrong-book', now)

    expect(result.isWrong).toBe(true)
    expect(result.correctStreak).toBe(0)
  })

  test('re-adds a previously mastered question after a later practice mistake', () => {
    const result = recordAttempt(
      { ...wrongProgress(), isWrong: false, correctStreak: 2 },
      ['B'],
      false,
      'practice',
      now,
    )

    expect(result.isWrong).toBe(true)
    expect(result.correctStreak).toBe(0)
  })

  test('retains the last wrong answer after correct practice and exam attempts', () => {
    const wrong = recordAttempt(undefined, ['B'], false, 'practice', now)
    const practice = recordAttempt(wrong, ['A'], true, 'practice', later)
    const exam = recordAttempt(wrong, ['A'], true, 'exam', later)

    expect(practice).toMatchObject({ isWrong: true, lastAnswer: ['A'], lastWrongAnswer: ['B'] })
    expect(exam).toMatchObject({ isWrong: true, lastAnswer: ['A'], lastWrongAnswer: ['B'] })
  })

  test('replaces the last wrong answer on a later incorrect attempt', () => {
    const wrong = recordAttempt(undefined, ['B'], false, 'practice', now)
    const result = recordAttempt(wrong, ['C'], false, 'exam', later)

    expect(result.lastWrongAnswer).toEqual(['C'])
    expect(result.lastWrongAnswer).not.toBe(result.lastAnswer)
    expect(wrong.lastWrongAnswer).toEqual(['B'])
  })

  test('starts with no last wrong answer after an initial correct attempt', () => {
    const result = recordAttempt(undefined, ['A'], true, 'practice', now)

    expect(result.lastWrongAnswer).toBeNull()
  })

  test('updates attempt metadata immutably without mutating inputs', () => {
    const previous = wrongProgress()
    const selected = ['B', 'A']
    const result = recordAttempt(previous, selected, true, 'wrong-book', later)

    expect(result).toMatchObject({
      attempts: 4,
      correctAttempts: 2,
      lastAnswer: ['B', 'A'],
      lastCorrect: true,
      updatedAt: later,
    })
    expect(result).not.toBe(previous)
    expect(result.lastAnswer).not.toBe(selected)
    expect(result.lastWrongAnswer).not.toBe(previous.lastWrongAnswer)
    expect(previous).toEqual(wrongProgress())
    expect(selected).toEqual(['B', 'A'])
  })

  test('does not advance or clear an existing wrong item for a correct practice or exam attempt', () => {
    const practice = recordAttempt(wrongProgress(), ['A'], true, 'practice', now)
    const exam = recordAttempt(wrongProgress(), ['A'], true, 'exam', now)

    expect(practice).toMatchObject({ isWrong: true, correctStreak: 0 })
    expect(exam).toMatchObject({ isWrong: true, correctStreak: 0 })
  })
})

function wrongProgress(): QuestionProgress {
  return {
    attempts: 3,
    correctAttempts: 1,
    lastAnswer: ['B'],
    lastWrongAnswer: ['B'],
    lastCorrect: false,
    lastPracticeAnswer: ['B'],
    lastPracticeCorrect: false,
    isWrong: true,
    correctStreak: 0,
    updatedAt: '2026-08-08T00:00:00.000Z',
  }
}
