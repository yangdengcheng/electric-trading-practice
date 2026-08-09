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
    practiceByPaper: {},
    questionProgress: {},
    examDrafts: {},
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

function mergeTimestampedRecords<T extends { updatedAt: string }>(
  local: Record<string, T>,
  remote: Record<string, T>,
  clone: (value: T) => T,
): Record<string, T> {
  const merged: Record<string, T> = {}
  const keys = new Set([...Object.keys(local), ...Object.keys(remote)])

  for (const key of keys) {
    const localValue = local[key]
    const remoteValue = remote[key]
    const selected =
      remoteValue === undefined ||
      (localValue !== undefined && localValue.updatedAt >= remoteValue.updatedAt)
        ? localValue
        : remoteValue

    if (selected !== undefined) {
      merged[key] = clone(selected)
    }
  }

  return merged
}

function mergeExamHistory(local: ExamResult[], remote: ExamResult[]): ExamResult[] {
  const byId = new Map<string, ExamResult>()

  for (const value of [...local, ...remote]) {
    const previous = byId.get(value.id)
    if (previous === undefined || value.submittedAt > previous.submittedAt) {
      byId.set(value.id, value)
    }
  }

  return [...byId.values()]
    .sort((left, right) => right.submittedAt.localeCompare(left.submittedAt))
    .map(cloneExamResult)
}

function newestTimestamp(left: string, right: string): string {
  return left >= right ? left : right
}

function clonePracticeCursor(value: PracticeCursor): PracticeCursor {
  return { ...value, questionIds: [...value.questionIds] }
}

function cloneQuestionProgress(value: QuestionProgress): QuestionProgress {
  return {
    ...value,
    lastAnswer: [...value.lastAnswer],
    lastWrongAnswer: value.lastWrongAnswer === null ? null : [...value.lastWrongAnswer],
  }
}

function cloneExamDraft(value: ExamDraft): ExamDraft {
  return {
    ...value,
    questionIds: [...value.questionIds],
    answers: Object.fromEntries(
      Object.entries(value.answers).map(([questionId, answer]) => [questionId, [...answer]]),
    ),
  }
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
