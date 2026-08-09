import type {
  ExamDraft,
  ExamResult,
  PracticeCursor,
  QuestionProgress,
  StudyState,
} from './types'

export class IncompatibleStudyStateError extends Error {
  constructor(localVersion: number, remoteVersion: number) {
    super(`Cannot merge study state schema versions ${localVersion} and ${remoteVersion}`)
    this.name = 'IncompatibleStudyStateError'
  }
}

export function createEmptyState(now: string): StudyState {
  return {
    schemaVersion: 1,
    practiceByPaper: createSafeRecord(),
    questionProgress: createSafeRecord(),
    examDrafts: createSafeRecord(),
    examHistory: [],
    updatedAt: now,
  }
}

export function mergeStudyStates(local: StudyState, remote: StudyState): StudyState {
  if (local.schemaVersion !== remote.schemaVersion) {
    throw new IncompatibleStudyStateError(local.schemaVersion, remote.schemaVersion)
  }

  return {
    schemaVersion: local.schemaVersion,
    practiceByPaper: mergeTimestampedRecords(
      local.practiceByPaper,
      remote.practiceByPaper,
      clonePracticeCursor,
    ),
    questionProgress: mergeTimestampedRecords(
      local.questionProgress,
      remote.questionProgress,
      cloneQuestionProgress,
    ),
    examDrafts: mergeTimestampedRecords(
      local.examDrafts,
      remote.examDrafts,
      cloneExamDraft,
    ),
    examHistory: mergeExamHistory(local.examHistory, remote.examHistory),
    updatedAt: newestTimestamp(local.updatedAt, remote.updatedAt),
  }
}

export function mergeStudyStatesFromBase(
  base: StudyState,
  local: StudyState,
  remote: StudyState,
): StudyState {
  assertCompatibleVersions(base, local)
  assertCompatibleVersions(base, remote)

  return {
    schemaVersion: base.schemaVersion,
    practiceByPaper: mergeTimestampedRecordsFromBase(
      base.practiceByPaper,
      local.practiceByPaper,
      remote.practiceByPaper,
      local.updatedAt,
      remote.updatedAt,
      clonePracticeCursor,
    ),
    questionProgress: mergeTimestampedRecordsFromBase(
      base.questionProgress,
      local.questionProgress,
      remote.questionProgress,
      local.updatedAt,
      remote.updatedAt,
      cloneQuestionProgress,
    ),
    examDrafts: mergeExamDraftRecordsFromBase(
      base.examDrafts,
      local.examDrafts,
      remote.examDrafts,
      local.updatedAt,
      remote.updatedAt,
    ),
    examHistory: mergeExamHistory(local.examHistory, remote.examHistory),
    updatedAt: newestTimestamp(
      base.updatedAt,
      newestTimestamp(local.updatedAt, remote.updatedAt),
    ),
  }
}

function mergeExamDraftRecordsFromBase(
  base: Record<string, ExamDraft>,
  local: Record<string, ExamDraft>,
  remote: Record<string, ExamDraft>,
  localDeletionAt: string,
  remoteDeletionAt: string,
): Record<string, ExamDraft> {
  const merged = createSafeRecord<ExamDraft>()
  const keys = new Set([...Object.keys(base), ...Object.keys(local), ...Object.keys(remote)])

  for (const key of keys) {
    const baseValue = getOwn(base, key)
    const localValue = getOwn(local, key)
    const remoteValue = getOwn(remote, key)
    const localChanged = !valuesEqual(baseValue, localValue)
    const remoteChanged = !valuesEqual(baseValue, remoteValue)
    let selected: ExamDraft | undefined

    if (!localChanged && !remoteChanged) selected = baseValue
    else if (localChanged && !remoteChanged) selected = localValue
    else if (!localChanged && remoteChanged) selected = remoteValue
    else if (
      localValue !== undefined &&
      remoteValue !== undefined &&
      sameDraftStructure(localValue, remoteValue)
    ) {
      selected = mergeSameExamDraft(localValue, remoteValue)
    } else if (localValue !== undefined && remoteValue !== undefined) {
      selected = selectWholeDraft(localValue, remoteValue)
    } else {
      selected = resolveConcurrentRecordChange(
        localValue,
        remoteValue,
        localDeletionAt,
        remoteDeletionAt,
      )
    }

    if (selected !== undefined) merged[key] = cloneExamDraft(selected)
  }
  return merged
}

function sameDraftStructure(left: ExamDraft, right: ExamDraft): boolean {
  return left.id === right.id &&
    left.paper === right.paper &&
    left.questionIds.length === right.questionIds.length &&
    left.questionIds.every((questionId, index) => questionId === right.questionIds[index])
}

function mergeSameExamDraft(left: ExamDraft, right: ExamDraft): ExamDraft {
  const structure = selectWholeDraft(left, right)
  const answers = createSafeRecord<string[]>()
  const answerMutations = createSafeRecord<ExamDraft['answerMutations'][string]>()
  let updatedAt = newestTimestamp(left.updatedAt, right.updatedAt)
  const questionIds = new Set([
    ...Object.keys(left.answerMutations),
    ...Object.keys(right.answerMutations),
  ])

  for (const questionId of questionIds) {
    const source = selectQuestionMutationSource(left, right, questionId)
    if (source === undefined) continue
    const mutation = source.answerMutations[questionId]!
    answerMutations[questionId] = { ...mutation }
    updatedAt = newestTimestamp(updatedAt, mutation.updatedAt)
    if (Object.prototype.hasOwnProperty.call(source.answers, questionId)) {
      answers[questionId] = [...source.answers[questionId]!]
    }
  }

  return {
    id: structure.id,
    paper: structure.paper,
    questionIds: [...structure.questionIds],
    answers,
    answerMutations,
    startedAt: structure.startedAt,
    updatedAt,
  }
}

function selectQuestionMutationSource(
  left: ExamDraft,
  right: ExamDraft,
  questionId: string,
): ExamDraft | undefined {
  const leftMutation = getOwn(left.answerMutations, questionId)
  const rightMutation = getOwn(right.answerMutations, questionId)
  if (leftMutation === undefined) return rightMutation === undefined ? undefined : right
  if (rightMutation === undefined) return left
  const timestampDifference = timestampMillis(leftMutation.updatedAt) - timestampMillis(rightMutation.updatedAt)
  if (timestampDifference !== 0) return timestampDifference > 0 ? left : right
  if (leftMutation.token !== rightMutation.token) {
    return leftMutation.token > rightMutation.token ? left : right
  }
  return answerTieKey(left, questionId) >= answerTieKey(right, questionId) ? left : right
}

function answerTieKey(draft: ExamDraft, questionId: string): string {
  return Object.prototype.hasOwnProperty.call(draft.answers, questionId)
    ? `value:${JSON.stringify(draft.answers[questionId])}`
    : 'tombstone'
}

function selectWholeDraft(left: ExamDraft, right: ExamDraft): ExamDraft {
  const timestampDifference = timestampMillis(left.updatedAt) - timestampMillis(right.updatedAt)
  if (timestampDifference !== 0) return timestampDifference > 0 ? left : right
  return draftTieKey(left) >= draftTieKey(right) ? left : right
}

function draftTieKey(draft: ExamDraft): string {
  const answerEntries = Object.keys(draft.answers).sort().map((key) => [key, draft.answers[key]])
  const mutationEntries = Object.keys(draft.answerMutations).sort()
    .map((key) => [key, draft.answerMutations[key]])
  return JSON.stringify([
    draft.id,
    draft.paper,
    draft.questionIds,
    answerEntries,
    mutationEntries,
    draft.startedAt,
  ])
}

function mergeTimestampedRecords<T extends { updatedAt: string }>(
  local: Record<string, T>,
  remote: Record<string, T>,
  clone: (value: T) => T,
): Record<string, T> {
  const merged = createSafeRecord<T>()
  const keys = new Set([...Object.keys(local), ...Object.keys(remote)])

  for (const key of keys) {
    const localValue = getOwn(local, key)
    const remoteValue = getOwn(remote, key)
    const selected =
      remoteValue === undefined ||
      (localValue !== undefined && isAtLeastAsNew(localValue.updatedAt, remoteValue.updatedAt))
        ? localValue
        : remoteValue

    if (selected !== undefined) {
      merged[key] = clone(selected)
    }
  }

  return merged
}

function mergeTimestampedRecordsFromBase<T extends { updatedAt: string }>(
  base: Record<string, T>,
  local: Record<string, T>,
  remote: Record<string, T>,
  localDeletionAt: string,
  remoteDeletionAt: string,
  clone: (value: T) => T,
): Record<string, T> {
  const merged = createSafeRecord<T>()
  const keys = new Set([
    ...Object.keys(base),
    ...Object.keys(local),
    ...Object.keys(remote),
  ])

  for (const key of keys) {
    const baseValue = getOwn(base, key)
    const localValue = getOwn(local, key)
    const remoteValue = getOwn(remote, key)
    const localChanged = !valuesEqual(baseValue, localValue)
    const remoteChanged = !valuesEqual(baseValue, remoteValue)
    let selected: T | undefined

    if (!localChanged && !remoteChanged) {
      selected = baseValue
    } else if (localChanged && !remoteChanged) {
      selected = localValue
    } else if (!localChanged && remoteChanged) {
      selected = remoteValue
    } else {
      selected = resolveConcurrentRecordChange(
        localValue,
        remoteValue,
        localDeletionAt,
        remoteDeletionAt,
      )
    }

    if (selected !== undefined) {
      merged[key] = clone(selected)
    }
  }

  return merged
}

function resolveConcurrentRecordChange<T extends { updatedAt: string }>(
  local: T | undefined,
  remote: T | undefined,
  localDeletionAt: string,
  remoteDeletionAt: string,
): T | undefined {
  if (local === undefined) {
    if (remote === undefined) {
      return undefined
    }
    return isAtLeastAsNew(localDeletionAt, remote.updatedAt) ? undefined : remote
  }
  if (remote === undefined) {
    return isAtLeastAsNew(local.updatedAt, remoteDeletionAt) ? local : undefined
  }
  return isAtLeastAsNew(local.updatedAt, remote.updatedAt) ? local : remote
}

function mergeExamHistory(local: ExamResult[], remote: ExamResult[]): ExamResult[] {
  const byId = new Map<string, ExamResult>()

  for (const value of [...local, ...remote]) {
    const previous = byId.get(value.id)
    if (previous === undefined || isNewer(value.submittedAt, previous.submittedAt)) {
      byId.set(value.id, value)
    }
  }

  return [...byId.values()]
    .sort((left, right) => timestampMillis(right.submittedAt) - timestampMillis(left.submittedAt))
    .map(cloneExamResult)
}

function newestTimestamp(left: string, right: string): string {
  return isAtLeastAsNew(left, right) ? left : right
}

function isAtLeastAsNew(left: string, right: string): boolean {
  return timestampMillis(left) >= timestampMillis(right)
}

function isNewer(left: string, right: string): boolean {
  return timestampMillis(left) > timestampMillis(right)
}

function timestampMillis(value: string): number {
  return Date.parse(value)
}

function assertCompatibleVersions(left: StudyState, right: StudyState): void {
  if (left.schemaVersion !== right.schemaVersion) {
    throw new IncompatibleStudyStateError(left.schemaVersion, right.schemaVersion)
  }
}

function valuesEqual(left: unknown, right: unknown): boolean {
  if (Object.is(left, right)) {
    return true
  }
  if (Array.isArray(left) || Array.isArray(right)) {
    return (
      Array.isArray(left) &&
      Array.isArray(right) &&
      left.length === right.length &&
      left.every((value, index) => valuesEqual(value, right[index]))
    )
  }
  if (!isRecord(left) || !isRecord(right)) {
    return false
  }

  const leftKeys = Object.keys(left)
  const rightKeys = Object.keys(right)
  return (
    leftKeys.length === rightKeys.length &&
    leftKeys.every(
      (key) => Object.prototype.hasOwnProperty.call(right, key) && valuesEqual(left[key], right[key]),
    )
  )
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

function getOwn<T>(record: Record<string, T>, key: string): T | undefined {
  return Object.prototype.hasOwnProperty.call(record, key) ? record[key] : undefined
}

function clonePracticeCursor(value: PracticeCursor): PracticeCursor {
  return { ...value, questionIds: [...value.questionIds] }
}

function cloneQuestionProgress(value: QuestionProgress): QuestionProgress {
  return {
    ...value,
    lastAnswer: [...value.lastAnswer],
    lastWrongAnswer: value.lastWrongAnswer === null ? null : [...value.lastWrongAnswer],
    lastPracticeAnswer:
      value.lastPracticeAnswer === null ? null : [...value.lastPracticeAnswer],
  }
}

function cloneExamDraft(value: ExamDraft): ExamDraft {
  const answers = createSafeRecord<string[]>()
  const answerMutations = createSafeRecord<ExamDraft['answerMutations'][string]>()
  for (const [questionId, answer] of Object.entries(value.answers)) {
    answers[questionId] = [...answer]
  }
  for (const [questionId, mutation] of Object.entries(value.answerMutations)) {
    answerMutations[questionId] = { ...mutation }
  }
  return {
    ...value,
    questionIds: [...value.questionIds],
    answers,
    answerMutations,
  }
}

function createSafeRecord<T>(): Record<string, T> {
  return Object.create(null) as Record<string, T>
}

function cloneExamResult(value: ExamResult): ExamResult {
  return {
    ...value,
    perType: {
      single: { ...value.perType.single },
      multiple: { ...value.perType.multiple },
      judgment: { ...value.perType.judgment },
    },
    wrongQuestionIds: [...value.wrongQuestionIds],
  }
}
