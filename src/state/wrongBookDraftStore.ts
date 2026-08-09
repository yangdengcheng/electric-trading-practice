export type WrongBookDraftStatus = 'editing' | 'pending' | 'failed'

export interface WrongBookDraft {
  selected: string[]
  status: WrongBookDraftStatus
  saveError: string | null
  baseProgressUpdatedAt: string
}

type Listener = () => void

const drafts = new Map<string, WrongBookDraft>()
const listeners = new Set<Listener>()
let revision = 0

export function getWrongBookDraft(questionId: string): WrongBookDraft | undefined {
  return drafts.get(questionId)
}

export function setWrongBookDraftSelection(questionId: string, selected: string[], baseProgressUpdatedAt: string): void {
  setDraft(questionId, createDraft(selected, 'editing', null, baseProgressUpdatedAt))
}

export function markWrongBookDraftPending(questionId: string): void {
  const previous = getWrongBookDraft(questionId)
  setDraft(questionId, createDraft(previous?.selected ?? [], 'pending', null, previous?.baseProgressUpdatedAt ?? ''))
}

export function markWrongBookDraftFailed(questionId: string, saveError: string): void {
  const previous = getWrongBookDraft(questionId)
  setDraft(questionId, createDraft(previous?.selected ?? [], 'failed', saveError, previous?.baseProgressUpdatedAt ?? ''))
}

export function clearWrongBookDraft(questionId: string): void {
  if (drafts.delete(questionId)) emitChange()
}

export function clearAllWrongBookDrafts(): void {
  if (drafts.size === 0) return
  drafts.clear()
  emitChange()
}

export function subscribeWrongBookDraftStore(listener: Listener): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function getWrongBookDraftStoreRevision(): number {
  return revision
}

export function hasPendingWrongBookDrafts(): boolean {
  return [...drafts.values()].some(({ status }) => status === 'pending')
}

export function getWrongBookDraftEntries(): ReadonlyArray<readonly [string, WrongBookDraft]> {
  return [...drafts.entries()]
}

export function resetWrongBookDraftStoreForTests(): void {
  clearAllWrongBookDrafts()
  listeners.clear()
}

function setDraft(questionId: string, draft: WrongBookDraft): void {
  drafts.set(questionId, draft)
  emitChange()
}

function createDraft(selected: string[], status: WrongBookDraftStatus, saveError: string | null, baseProgressUpdatedAt: string): WrongBookDraft {
  return Object.freeze({
    selected: Object.freeze([...selected]) as string[],
    status,
    saveError,
    baseProgressUpdatedAt,
  })
}

function emitChange(): void {
  revision += 1
  for (const listener of [...listeners]) listener()
}
