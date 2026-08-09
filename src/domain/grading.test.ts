import { describe, expect, test } from 'vitest'
import { isCorrect, normalizeAnswer } from './grading'

describe('grading', () => {
  test('accepts an exact single-choice answer', () => {
    expect(isCorrect(['A'], ['A'])).toBe(true)
  })

  test('rejects a wrong single-choice answer', () => {
    expect(isCorrect(['B'], ['A'])).toBe(false)
  })

  test('accepts multiple-choice answers in any order', () => {
    expect(isCorrect(['C', 'A', 'B'], ['A', 'B', 'C'])).toBe(true)
  })

  test('rejects a multiple-choice answer with a missing option', () => {
    expect(isCorrect(['A', 'B'], ['A', 'B', 'C'])).toBe(false)
  })

  test('rejects a multiple-choice answer with an extra option', () => {
    expect(isCorrect(['A', 'B', 'C'], ['A', 'B'])).toBe(false)
  })

  test('grades judgment answers using the same exact rule', () => {
    expect(isCorrect(['true'], ['true'])).toBe(true)
    expect(isCorrect(['false'], ['true'])).toBe(false)
  })

  test('normalizes duplicate selected option letters without double-counting', () => {
    expect(normalizeAnswer(['B', 'A', 'B'])).toEqual(['A', 'B'])
    expect(isCorrect(['B', 'A', 'B'], ['A', 'B'])).toBe(true)
  })

  test('normalizes without mutating the input answer', () => {
    const answer = ['B', 'A', 'B']

    expect(normalizeAnswer(answer)).toEqual(['A', 'B'])
    expect(answer).toEqual(['B', 'A', 'B'])
  })
})
