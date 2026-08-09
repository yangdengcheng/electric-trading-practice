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
      lastCorrect: false,
      isWrong: true,
      correctStreak: 0,
      updatedAt: now,
    })
  })

  test('keeps a wrong-book question wrong after one correct answer', () => {
    const result = recordAttempt(wrongProgress(), ['A'], true, 'wrong-book', now)

    expect(result.isWrong).toBe(true)
    expect(result.correctStreak).toBe(1)
  })

  test('removes a wrong-book question after a second consecutive correct answer', () => {
    const result = recordAttempt({ ...wrongProgress(), correctStreak: 1 }, ['A'], true, 'wrong-book', now)

    expect(result.isWrong).toBe(false)
    expect(result.correctStreak).toBe(2)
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
    lastCorrect: false,
    isWrong: true,
    correctStreak: 0,
    updatedAt: '2026-08-08T00:00:00.000Z',
  }
}
