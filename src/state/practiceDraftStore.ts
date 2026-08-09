export type PracticeDraftStatus = 'editing' | 'pending' | 'failed'

export interface PracticeDraft {
  selected: string[]
  status: PracticeDraftStatus
  saveError: string | null
}

type Listener = () => void

const draftsByPaper = new Map<number, Map<string, PracticeDraft>>()
const listeners = new Set<Listener>()

export function getPracticeDraft(paper: number, questionId: string): PracticeDraft | undefined {
  return draftsByPaper.get(paper)?.get(questionId)
}

export function setPracticeDraftSelection(
  paper: number,
  questionId: string,
  selected: string[],
): void {
  setDraft(paper, questionId, createDraft(selected, 'editing', null))
}

export function markPracticeDraftPending(paper: number, questionId: string): void {
  const previous = getPracticeDraft(paper, questionId)
  setDraft(paper, questionId, createDraft(previous?.selected ?? [], 'pending', null))
}

export function markPracticeDraftFailed(
  paper: number,
  questionId: string,
  saveError: string,
): void {
  const previous = getPracticeDraft(paper, questionId)
  setDraft(paper, questionId, createDraft(previous?.selected ?? [], 'failed', saveError))
}

export function clearPracticeDraft(paper: number, questionId: string): void {
  const paperDrafts = draftsByPaper.get(paper)
  if (paperDrafts === undefined || !paperDrafts.delete(questionId)) {
    return
  }
  if (paperDrafts.size === 0) {
    draftsByPaper.delete(paper)
  }
  emitChange()
}

export function clearAllPracticeDrafts(): void {
  if (draftsByPaper.size === 0) return
  draftsByPaper.clear()
  emitChange()
}

export function subscribePracticeDraftStore(listener: Listener): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function resetPracticeDraftStoreForTests(): void {
  clearAllPracticeDrafts()
  listeners.clear()
}

function setDraft(paper: number, questionId: string, draft: PracticeDraft): void {
  let paperDrafts = draftsByPaper.get(paper)
  if (paperDrafts === undefined) {
    paperDrafts = new Map()
    draftsByPaper.set(paper, paperDrafts)
  }
  paperDrafts.set(questionId, draft)
  emitChange()
}

function createDraft(
  selected: string[],
  status: PracticeDraftStatus,
  saveError: string | null,
): PracticeDraft {
  const answer = Object.freeze([...selected]) as string[]
  return Object.freeze({ selected: answer, status, saveError })
}

function emitChange(): void {
  for (const listener of [...listeners]) {
    listener()
  }
}
