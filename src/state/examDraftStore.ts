export interface ExamAnswerDraft {
  answer: string[]
  status: 'pending' | 'failed'
  error: string | null
  discardRequested: boolean
}

interface StoredExamAnswerDraft {
  snapshot: ExamAnswerDraft
  discard: () => Promise<void>
}

const drafts = new Map<string, StoredExamAnswerDraft>()
export interface ExamSubmissionDraft {
  resultId: string
  submittedAt: string
  status: 'pending' | 'failed' | 'succeeded'
  error: string | null
}

const submissions = new Map<string, ExamSubmissionDraft>()
const latestSubmissionKeys = new Map<number, string>()
const listeners = new Set<() => void>()
let revision = 0

const keyFor = (paper: number, draftId: string, questionId: string) =>
  `${paper}\u0000${draftId}\u0000${questionId}`
const submissionKeyFor = (paper: number, draftId: string) => `${paper}\u0000${draftId}`

export function getExamSubmissionDraft(paper: number, draftId: string) {
  return submissions.get(submissionKeyFor(paper, draftId))
}

export function getLatestExamSubmissionDraft(paper: number) {
  const key = latestSubmissionKeys.get(paper)
  return key === undefined ? undefined : submissions.get(key)
}

export function setExamSubmissionPending(
  paper: number,
  draftId: string,
  resultId: string,
  submittedAt: string,
) {
  const key = submissionKeyFor(paper, draftId)
  submissions.set(key, Object.freeze({
    resultId,
    submittedAt,
    status: 'pending',
    error: null,
  }))
  latestSubmissionKeys.set(paper, key)
  emit()
}

export function markExamSubmissionFinished(
  paper: number,
  draftId: string,
  status: 'failed' | 'succeeded',
  error: string | null = null,
) {
  const key = submissionKeyFor(paper, draftId)
  const current = submissions.get(key)
  if (current !== undefined) {
    submissions.set(key, Object.freeze({ ...current, status, error }))
    emit()
  }
}

export function getExamAnswerDraft(paper: number, draftId: string, questionId: string) {
  return drafts.get(keyFor(paper, draftId, questionId))?.snapshot
}

export function setExamAnswerPending(
  paper: number,
  draftId: string,
  questionId: string,
  answer: string[],
  discard: () => Promise<void>,
) {
  drafts.set(keyFor(paper, draftId, questionId), createStoredAnswerDraft({
    answer,
    status: 'pending',
    error: null,
    discardRequested: false,
  }, discard))
  emit()
}

export function markExamAnswerFailed(
  paper: number,
  draftId: string,
  questionId: string,
  error: string,
) {
  const key = keyFor(paper, draftId, questionId)
  const current = drafts.get(key)
  if (current !== undefined) {
    drafts.set(key, createStoredAnswerDraft({
      ...current.snapshot,
      status: 'failed',
      error,
      discardRequested: false,
    }, current.discard))
    emit()
  }
}

export function clearExamAnswerDraft(paper: number, draftId: string, questionId: string) {
  if (drafts.delete(keyFor(paper, draftId, questionId))) emit()
}

export function clearExamDraftInstance(paper: number, draftId: string) {
  const prefix = `${paper}\u0000${draftId}\u0000`
  let changed = false
  for (const key of drafts.keys()) {
    if (key.startsWith(prefix)) {
      drafts.delete(key)
      changed = true
    }
  }
  if (changed) emit()
}

export function clearExamPaperEphemeral(paper: number) {
  const prefix = `${paper}\u0000`
  let changed = false
  for (const key of drafts.keys()) {
    if (key.startsWith(prefix)) {
      drafts.delete(key)
      changed = true
    }
  }
  for (const key of submissions.keys()) {
    if (key.startsWith(prefix)) {
      submissions.delete(key)
      changed = true
    }
  }
  if (latestSubmissionKeys.delete(paper)) changed = true
  if (changed) emit()
}

export function clearExamSubmissionResult(resultId: string) {
  let changed = false
  for (const [key, submission] of submissions) {
    if (submission.resultId !== resultId) continue
    submissions.delete(key)
    for (const [paper, latestKey] of latestSubmissionKeys) {
      if (latestKey === key) latestSubmissionKeys.delete(paper)
    }
    changed = true
  }
  if (changed) emit()
}

export function clearAllExamDrafts() {
  if (drafts.size === 0 && submissions.size === 0 && latestSubmissionKeys.size === 0) return
  drafts.clear()
  submissions.clear()
  latestSubmissionKeys.clear()
  emit()
}

export function hasUnsavedExamAnswers() {
  return drafts.size > 0
}

export function getExamDraftStoreRevision() {
  return revision
}

export async function discardAllExamAnswerDrafts() {
  const requestedEntries: Array<[string, StoredExamAnswerDraft]> = []
  for (const [key, entry] of drafts) {
    if (drafts.get(key) === entry) {
      const requested = createStoredAnswerDraft(
        { ...entry.snapshot, discardRequested: true },
        entry.discard,
      )
      drafts.set(key, requested)
      requestedEntries.push([key, requested])
    }
  }
  emit()

  await Promise.all(requestedEntries.map(async ([key, entry]) => {
    try {
      await entry.discard()
      if (drafts.get(key) === entry) drafts.delete(key)
    } catch (reason) {
      if (drafts.get(key) === entry) {
        drafts.set(key, createStoredAnswerDraft({
          ...entry.snapshot,
          status: 'failed',
          error: asError(reason).message,
          discardRequested: false,
        }, entry.discard))
      }
      throw reason
    } finally {
      emit()
    }
  }))
}

export function subscribeExamDraftStore(listener: () => void) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function resetExamDraftStoreForTests() {
  clearAllExamDrafts()
  listeners.clear()
}

function createStoredAnswerDraft(
  snapshot: ExamAnswerDraft,
  discard: () => Promise<void>,
): StoredExamAnswerDraft {
  const answer = Object.freeze([...snapshot.answer]) as string[]
  return Object.freeze({
    snapshot: Object.freeze({ ...snapshot, answer }),
    discard,
  })
}

function emit() {
  revision += 1
  listeners.forEach((listener) => listener())
}

function asError(reason: unknown) {
  return reason instanceof Error ? reason : new Error(String(reason))
}
