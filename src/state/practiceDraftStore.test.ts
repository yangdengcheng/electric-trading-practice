import { afterEach, describe, expect, test, vi } from 'vitest'
import {
  clearAllPracticeDrafts,
  clearPracticeDraft,
  getPracticeDraft,
  markPracticeDraftFailed,
  markPracticeDraftPending,
  resetPracticeDraftStoreForTests,
  setPracticeDraftSelection,
  subscribePracticeDraftStore,
} from './practiceDraftStore'

afterEach(resetPracticeDraftStoreForTests)

describe('practiceDraftStore', () => {
  test('keeps a paper/question draft through pending and failed save states', () => {
    const selected = ['B']
    setPracticeDraftSelection(3, 'q7', selected)
    selected.push('A')

    expect(getPracticeDraft(3, 'q7')).toEqual({
      selected: ['B'],
      status: 'editing',
      saveError: null,
    })

    markPracticeDraftPending(3, 'q7')
    expect(getPracticeDraft(3, 'q7')).toMatchObject({ status: 'pending', selected: ['B'] })

    markPracticeDraftFailed(3, 'q7', '云端保存失败')
    expect(getPracticeDraft(3, 'q7')).toEqual({
      selected: ['B'],
      status: 'failed',
      saveError: '云端保存失败',
    })
  })

  test('notifies subscribers and can clear a saved or stale question draft', () => {
    const listener = vi.fn()
    const unsubscribe = subscribePracticeDraftStore(listener)

    setPracticeDraftSelection(1, 'q1', ['A'])
    clearPracticeDraft(1, 'q1')
    unsubscribe()
    setPracticeDraftSelection(1, 'q2', ['B'])

    expect(listener).toHaveBeenCalledTimes(2)
    expect(getPracticeDraft(1, 'q1')).toBeUndefined()
  })

  test('clears every practice draft through the production lifecycle API', () => {
    setPracticeDraftSelection(1, 'q1', ['A'])
    setPracticeDraftSelection(2, 'q2', ['B'])

    clearAllPracticeDrafts()

    expect(getPracticeDraft(1, 'q1')).toBeUndefined()
    expect(getPracticeDraft(2, 'q2')).toBeUndefined()
  })
})
