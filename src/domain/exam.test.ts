import { describe, expect, test } from 'vitest'
import type { Question } from './types'
import { createEmptyState } from './state'
import {
  buildExamResult,
  createExamDraftInExpectedSlot,
  finalizeExam,
  scoreExam,
  updateExamDraftAnswer,
} from './exam'

const questions: Question[] = [
  { id: 's1', paper: 2, type: 'single', number: 1, stem: 's1', options: [{ key: 'A', text: 'A' }, { key: 'B', text: 'B' }], answer: ['A'] },
  { id: 'm1', paper: 2, type: 'multiple', number: 1, stem: 'm1', options: [{ key: 'A', text: 'A' }, { key: 'B', text: 'B' }], answer: ['A', 'B'] },
  { id: 'j1', paper: 2, type: 'judgment', number: 1, stem: 'j1', options: [{ key: 'A', text: '正确' }, { key: 'B', text: '错误' }], answer: ['A'] },
]

describe('scoreExam', () => {
  test('scores all types, rounds percentage to one decimal, and counts unanswered as wrong', () => {
    const score = scoreExam(questions, { s1: ['A'], m1: ['B', 'A'] })

    expect(score).toEqual({
      total: 3,
      answered: 2,
      correct: 2,
      percentage: 66.7,
      perType: {
        single: { total: 1, answered: 1, correct: 1, percentage: 100 },
        multiple: { total: 1, answered: 1, correct: 1, percentage: 100 },
        judgment: { total: 1, answered: 0, correct: 0, percentage: 0 },
      },
      wrongQuestionIds: ['j1'],
    })
  })

  test('builds the persisted result from an externally generated id and timestamp', () => {
    const result = buildExamResult(
      'result-id',
      2,
      scoreExam(questions, {}),
      '2026-08-09T11:00:00.000Z',
    )

    expect(result.id).toBe('result-id')
    expect(result.paper).toBe(2)
    expect(result.submittedAt).toBe('2026-08-09T11:00:00.000Z')
  })

  test('scores result and progress from the same latest draft snapshot', () => {
    const state = createEmptyState('2026-08-09T10:00:00.000Z')
    state.examDrafts['2'] = {
      id: 'latest-draft',
      paper: 2,
      questionIds: questions.map(({ id }) => id),
      answers: { s1: ['B'], m1: ['A', 'B'], j1: ['A'] },
      answerMutations: {},
      startedAt: state.updatedAt,
      updatedAt: '2026-08-09T10:05:00.000Z',
    }

    const next = finalizeExam(state, {
      paper: 2,
      draftId: 'latest-draft',
      questions,
      resultId: 'fixed-result',
      submittedAt: '2026-08-09T11:00:00.000Z',
    })

    expect(next.examHistory[0]).toMatchObject({
      id: 'fixed-result',
      correct: 2,
      wrongQuestionIds: ['s1'],
    })
    expect(next.questionProgress.s1).toMatchObject({
      lastAnswer: ['B'],
      lastCorrect: false,
      isWrong: true,
    })
    expect(next.examDrafts['2']).toBeUndefined()
  })

  test('rejects a changed setup slot instead of overwriting a remote draft', () => {
    const state = createEmptyState('2026-08-09T10:00:00.000Z')
    state.examDrafts['2'] = draft('remote-draft', questions.map(({ id }) => id))

    expect(() => createExamDraftInExpectedSlot(state, {
      paper: 2,
      expectedDraftId: null,
      draft: draft('local-draft', questions.map(({ id }) => id)),
    })).toThrow('云端考试草稿已变更，请重新加载后确认')
    expect(state.examDrafts['2']?.id).toBe('remote-draft')
  })

  test.each(['finalize', 'answer'] as const)(
    'rejects a same-id question structure change before %s writes anything',
    (operation) => {
      const state = createEmptyState('2026-08-09T10:00:00.000Z')
      state.examDrafts['2'] = draft('same-id', ['remote-question'])

      const run = operation === 'finalize'
        ? () => finalizeExam(state, {
          paper: 2,
          draftId: 'same-id',
          questions,
          resultId: 'must-not-exist',
          submittedAt: '2026-08-09T11:00:00.000Z',
        })
        : () => updateExamDraftAnswer(state, {
          paper: 2,
          draftId: 'same-id',
          expectedQuestionIds: questions.map(({ id }) => id),
          questionId: 's1',
          answer: ['A'],
          mutation: { updatedAt: '2026-08-09T11:00:00.000Z', token: 'fixed-token' },
        })

      expect(run).toThrow('考试草稿题目已变更，请重新加载')
      expect(state.examDrafts['2']?.questionIds).toEqual(['remote-question'])
      expect(state.examHistory).toEqual([])
    },
  )
})

function draft(id: string, questionIds: string[]) {
  return {
    id,
    paper: 2,
    questionIds,
    answers: {},
    answerMutations: {},
    startedAt: '2026-08-09T10:00:00.000Z',
    updatedAt: '2026-08-09T10:00:00.000Z',
  }
}
