import { afterEach, describe, expect, test, vi } from 'vitest'
import {
  clearAllExamDrafts,
  clearExamAnswerDraft,
  clearExamSubmissionResult,
  discardAllExamAnswerDrafts,
  getExamAnswerDraft,
  hasUnsavedExamAnswers,
  markExamAnswerFailed,
  getExamSubmissionDraft,
  markExamSubmissionFinished,
  resetExamDraftStoreForTests,
  setExamAnswerPending,
  setExamSubmissionPending,
} from './examDraftStore'

afterEach(resetExamDraftStoreForTests)

describe('examDraftStore', () => {
  test('isolates failed answers belonging to different draft instances of the same paper', () => {
    setExamAnswerPending(1, 'old-draft', 'q1', ['B'], vi.fn())
    markExamAnswerFailed(1, 'old-draft', 'q1', '旧草稿失败')
    setExamAnswerPending(1, 'new-draft', 'q1', ['A'], vi.fn())

    expect(getExamAnswerDraft(1, 'old-draft', 'q1')).toMatchObject({ answer: ['B'], status: 'failed' })
    expect(getExamAnswerDraft(1, 'new-draft', 'q1')).toMatchObject({ answer: ['A'], status: 'pending' })
    clearExamAnswerDraft(1, 'old-draft', 'q1')
    expect(getExamAnswerDraft(1, 'new-draft', 'q1')?.answer).toEqual(['A'])
  })

  test('awaits explicit discard handlers before clearing unsaved answers', async () => {
    let finishDiscard!: () => void
    const discard = vi.fn(() => new Promise<void>((resolve) => { finishDiscard = resolve }))
    setExamAnswerPending(1, 'draft-1', 'q1', ['B'], discard)

    const pending = discardAllExamAnswerDrafts()
    expect(hasUnsavedExamAnswers()).toBe(true)
    expect(getExamAnswerDraft(1, 'draft-1', 'q1')?.discardRequested).toBe(true)
    finishDiscard()
    await pending

    expect(discard).toHaveBeenCalledOnce()
    expect(hasUnsavedExamAnswers()).toBe(false)
  })

  test('retains the failed entry when abandoning it cannot be synchronized', async () => {
    setExamAnswerPending(1, 'draft-1', 'q1', ['B'], vi.fn().mockRejectedValue(new Error('补偿失败')))

    await expect(discardAllExamAnswerDrafts()).rejects.toThrow('补偿失败')

    expect(getExamAnswerDraft(1, 'draft-1', 'q1')).toMatchObject({
      status: 'failed',
      error: '补偿失败',
      discardRequested: false,
    })
  })

  test('exposes stable deeply frozen snapshots and replaces them on transitions', () => {
    const selected = ['B']
    setExamAnswerPending(1, 'draft-1', 'q1', selected, vi.fn())
    selected.push('A')
    const first = getExamAnswerDraft(1, 'draft-1', 'q1')!

    expect(first).toBe(getExamAnswerDraft(1, 'draft-1', 'q1'))
    expect(Object.isFrozen(first)).toBe(true)
    expect(Object.isFrozen(first.answer)).toBe(true)
    expect(first.answer).toEqual(['B'])

    markExamAnswerFailed(1, 'draft-1', 'q1', 'failed')
    const second = getExamAnswerDraft(1, 'draft-1', 'q1')!
    expect(second).not.toBe(first)
    expect(second).toMatchObject({ status: 'failed', error: 'failed' })

    setExamSubmissionPending(1, 'draft-1', 'result-1', '2026-08-09T00:00:00.000Z')
    const submission = getExamSubmissionDraft(1, 'draft-1')!
    expect(Object.isFrozen(submission)).toBe(true)
    markExamSubmissionFinished(1, 'draft-1', 'succeeded')
    expect(getExamSubmissionDraft(1, 'draft-1')).not.toBe(submission)
  })

  test('cleans succeeded result entries and all remaining ephemeral exam state', () => {
    setExamAnswerPending(1, 'draft-1', 'q1', ['A'], vi.fn())
    setExamSubmissionPending(1, 'draft-1', 'result-1', '2026-08-09T00:00:00.000Z')
    markExamSubmissionFinished(1, 'draft-1', 'succeeded')

    clearExamSubmissionResult('result-1')
    expect(getExamSubmissionDraft(1, 'draft-1')).toBeUndefined()
    expect(getExamAnswerDraft(1, 'draft-1', 'q1')).toBeDefined()

    clearAllExamDrafts()
    expect(getExamAnswerDraft(1, 'draft-1', 'q1')).toBeUndefined()
  })
})
