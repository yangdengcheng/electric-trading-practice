import { afterEach, expect, test, vi } from 'vitest'
import {
  clearWrongBookDraft,
  getWrongBookDraftStoreRevision,
  getWrongBookDraft,
  hasPendingWrongBookDrafts,
  markWrongBookDraftFailed,
  markWrongBookDraftPending,
  resetWrongBookDraftStoreForTests,
  setWrongBookDraftSelection,
  subscribeWrongBookDraftStore,
} from './wrongBookDraftStore'

afterEach(resetWrongBookDraftStoreForTests)

test('keeps one question selection through pending and failed saves', () => {
  const selected = ['B']
  setWrongBookDraftSelection('q1', selected, 'progress-v1')
  selected.push('A')
  expect(getWrongBookDraft('q1')).toEqual({
    selected: ['B'], status: 'editing', saveError: null, baseProgressUpdatedAt: 'progress-v1',
  })

  markWrongBookDraftPending('q1')
  expect(getWrongBookDraft('q1')).toMatchObject({ selected: ['B'], status: 'pending' })

  markWrongBookDraftFailed('q1', '保存失败')
  expect(getWrongBookDraft('q1')).toEqual({
    selected: ['B'], status: 'failed', saveError: '保存失败', baseProgressUpdatedAt: 'progress-v1',
  })
})

test('notifies subscribers and clears a saved question draft', () => {
  const listener = vi.fn()
  const unsubscribe = subscribeWrongBookDraftStore(listener)
  setWrongBookDraftSelection('q1', ['A'], 'progress-v1')
  clearWrongBookDraft('q1')
  unsubscribe()
  setWrongBookDraftSelection('q2', ['B'], 'progress-v2')

  expect(listener).toHaveBeenCalledTimes(2)
  expect(getWrongBookDraft('q1')).toBeUndefined()
})

test('exposes a stable revision and locks globally for pending drafts only', () => {
  const initialRevision = getWrongBookDraftStoreRevision()
  setWrongBookDraftSelection('q1', ['A'], 'progress-v1')
  expect(hasPendingWrongBookDrafts()).toBe(false)
  expect(getWrongBookDraftStoreRevision()).toBeGreaterThan(initialRevision)

  markWrongBookDraftPending('q1')
  expect(hasPendingWrongBookDrafts()).toBe(true)

  markWrongBookDraftFailed('q1', '保存失败')
  expect(hasPendingWrongBookDrafts()).toBe(false)
})
