import type {
  ExamDraft,
  ExamResult,
  ExamTypeStats,
  PracticeCursor,
  QuestionProgress,
  StudyState,
} from './types'

const isoTimestampPattern =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/

export class InvalidStudyStateError extends Error {
  constructor(path: string, detail: string) {
    super(`Invalid study state at ${path}: ${detail}`)
    this.name = 'InvalidStudyStateError'
  }
}

export function decodeStudyState(value: unknown): StudyState {
  const root = requirePlainObject(value, '$')
  requireExactKeys(
    root,
    [
      'schemaVersion',
      'practiceByPaper',
      'questionProgress',
      'examDrafts',
      'examHistory',
      'updatedAt',
    ],
    '$',
  )

  if (root.schemaVersion !== 1) {
    invalid('$.schemaVersion', 'expected the number 1')
  }

  return {
    schemaVersion: 1,
    practiceByPaper: decodeRecord(root.practiceByPaper, '$.practiceByPaper', decodePracticeCursor),
    questionProgress: decodeRecord(
      root.questionProgress,
      '$.questionProgress',
      decodeQuestionProgress,
    ),
    examDrafts: decodeRecord(root.examDrafts, '$.examDrafts', decodeExamDraft),
    examHistory: decodeArray(root.examHistory, '$.examHistory', decodeExamResult),
    updatedAt: decodeTimestamp(root.updatedAt, '$.updatedAt'),
  }
}

function decodePracticeCursor(value: unknown, path: string): PracticeCursor {
  const cursor = requirePlainObject(value, path)
  requireExactKeys(cursor, ['paper', 'questionIds', 'currentQuestionIndex', 'updatedAt'], path)
  return {
    paper: decodePaper(cursor.paper, `${path}.paper`),
    questionIds: decodeStringArray(cursor.questionIds, `${path}.questionIds`),
    currentQuestionIndex: decodeCounter(cursor.currentQuestionIndex, `${path}.currentQuestionIndex`),
    updatedAt: decodeTimestamp(cursor.updatedAt, `${path}.updatedAt`),
  }
}

function decodeQuestionProgress(value: unknown, path: string): QuestionProgress {
  const progress = requirePlainObject(value, path)
  const baseKeys = [
    'attempts',
    'correctAttempts',
    'lastAnswer',
    'lastWrongAnswer',
    'lastCorrect',
    'isWrong',
    'correctStreak',
    'updatedAt',
  ]
  const hasPracticeAnswer = Object.prototype.hasOwnProperty.call(
    progress,
    'lastPracticeAnswer',
  )
  const hasPracticeCorrect = Object.prototype.hasOwnProperty.call(
    progress,
    'lastPracticeCorrect',
  )
  if (hasPracticeAnswer !== hasPracticeCorrect) {
    invalid(path, 'lastPracticeAnswer and lastPracticeCorrect must both be present or both be absent')
  }
  requireExactKeys(
    progress,
    hasPracticeAnswer
      ? [...baseKeys, 'lastPracticeAnswer', 'lastPracticeCorrect']
      : baseKeys,
    path,
  )

  const practiceAnswerIsNull = !hasPracticeAnswer || progress.lastPracticeAnswer === null
  const practiceCorrectIsNull = !hasPracticeCorrect || progress.lastPracticeCorrect === null
  if (practiceAnswerIsNull !== practiceCorrectIsNull) {
    invalid(path, 'practice snapshot answer and correctness must both be null or both be non-null')
  }

  return {
    attempts: decodeCounter(progress.attempts, `${path}.attempts`),
    correctAttempts: decodeCounter(progress.correctAttempts, `${path}.correctAttempts`),
    lastAnswer: decodeStringArray(progress.lastAnswer, `${path}.lastAnswer`),
    lastWrongAnswer:
      progress.lastWrongAnswer === null
        ? null
        : decodeStringArray(progress.lastWrongAnswer, `${path}.lastWrongAnswer`),
    lastCorrect: decodeBoolean(progress.lastCorrect, `${path}.lastCorrect`),
    lastPracticeAnswer:
      practiceAnswerIsNull
        ? null
        : decodeStringArray(progress.lastPracticeAnswer, `${path}.lastPracticeAnswer`),
    lastPracticeCorrect:
      practiceCorrectIsNull
        ? null
        : decodeBoolean(progress.lastPracticeCorrect, `${path}.lastPracticeCorrect`),
    isWrong: decodeBoolean(progress.isWrong, `${path}.isWrong`),
    correctStreak: decodeCounter(progress.correctStreak, `${path}.correctStreak`),
    updatedAt: decodeTimestamp(progress.updatedAt, `${path}.updatedAt`),
  }
}

function decodeExamDraft(value: unknown, path: string): ExamDraft {
  const draft = requirePlainObject(value, path)
  const hasAnswerMutations = Object.prototype.hasOwnProperty.call(draft, 'answerMutations')
  requireExactKeys(
    draft,
    hasAnswerMutations
      ? ['id', 'paper', 'questionIds', 'answers', 'answerMutations', 'startedAt', 'updatedAt']
      : ['id', 'paper', 'questionIds', 'answers', 'startedAt', 'updatedAt'],
    path,
  )

  const questionIds = decodeStringArray(draft.questionIds, `${path}.questionIds`)
  if (new Set(questionIds).size !== questionIds.length) {
    invalid(`${path}.questionIds`, 'expected unique question ids')
  }
  const questionIdSet = new Set(questionIds)
  const answers = decodeRecord(draft.answers, `${path}.answers`, decodeStringArray)
  const updatedAt = decodeTimestamp(draft.updatedAt, `${path}.updatedAt`)
  const answerMutations = hasAnswerMutations
    ? decodeRecord(draft.answerMutations, `${path}.answerMutations`, decodeExamAnswerMutation)
    : legacyAnswerMutations(answers, updatedAt)
  const effectiveUpdatedAt = Object.values(answerMutations).reduce(
    (latest, mutation) => Date.parse(mutation.updatedAt) > Date.parse(latest)
      ? mutation.updatedAt
      : latest,
    updatedAt,
  )

  for (const questionId of Object.keys(answerMutations)) {
    if (!questionIdSet.has(questionId)) {
      invalid(`${path}.answerMutations.${questionId}`, 'question is not part of this draft')
    }
  }
  for (const questionId of Object.keys(answers)) {
    if (!questionIdSet.has(questionId)) {
      invalid(`${path}.answers.${questionId}`, 'question is not part of this draft')
    }
    if (!Object.prototype.hasOwnProperty.call(answerMutations, questionId)) {
      invalid(`${path}.answers.${questionId}`, 'missing answer mutation metadata')
    }
  }

  return {
    id: decodeString(draft.id, `${path}.id`),
    paper: decodePaper(draft.paper, `${path}.paper`),
    questionIds,
    answers,
    answerMutations,
    startedAt: decodeTimestamp(draft.startedAt, `${path}.startedAt`),
    updatedAt: effectiveUpdatedAt,
  }
}

function decodeExamAnswerMutation(value: unknown, path: string) {
  const mutation = requirePlainObject(value, path)
  requireExactKeys(mutation, ['updatedAt', 'token'], path)
  const token = decodeString(mutation.token, `${path}.token`)
  if (token.length === 0) invalid(`${path}.token`, 'expected a nonempty string')
  return {
    updatedAt: decodeTimestamp(mutation.updatedAt, `${path}.updatedAt`),
    token,
  }
}

function legacyAnswerMutations(
  answers: Record<string, string[]>,
  updatedAt: string,
): Record<string, { updatedAt: string; token: string }> {
  const mutations = createSafeRecord<{ updatedAt: string; token: string }>()
  for (const questionId of Object.keys(answers)) {
    mutations[questionId] = {
      updatedAt,
      token: `legacy:${questionId}:${updatedAt}`,
    }
  }
  return mutations
}

function decodeExamResult(value: unknown, path: string): ExamResult {
  const result = requirePlainObject(value, path)
  requireExactKeys(
    result,
    [
      'id',
      'paper',
      'total',
      'answered',
      'correct',
      'percentage',
      'perType',
      'wrongQuestionIds',
      'submittedAt',
    ],
    path,
  )
  const perType = requirePlainObject(result.perType, `${path}.perType`)
  requireExactKeys(perType, ['single', 'multiple', 'judgment'], `${path}.perType`)

  return {
    id: decodeString(result.id, `${path}.id`),
    paper: decodePaper(result.paper, `${path}.paper`),
    total: decodeCounter(result.total, `${path}.total`),
    answered: decodeCounter(result.answered, `${path}.answered`),
    correct: decodeCounter(result.correct, `${path}.correct`),
    percentage: decodePercentage(result.percentage, `${path}.percentage`),
    perType: {
      single: decodeExamTypeStats(perType.single, `${path}.perType.single`),
      multiple: decodeExamTypeStats(perType.multiple, `${path}.perType.multiple`),
      judgment: decodeExamTypeStats(perType.judgment, `${path}.perType.judgment`),
    },
    wrongQuestionIds: decodeStringArray(result.wrongQuestionIds, `${path}.wrongQuestionIds`),
    submittedAt: decodeTimestamp(result.submittedAt, `${path}.submittedAt`),
  }
}

function decodeExamTypeStats(value: unknown, path: string): ExamTypeStats {
  const stats = requirePlainObject(value, path)
  requireExactKeys(stats, ['total', 'answered', 'correct', 'percentage'], path)
  return {
    total: decodeCounter(stats.total, `${path}.total`),
    answered: decodeCounter(stats.answered, `${path}.answered`),
    correct: decodeCounter(stats.correct, `${path}.correct`),
    percentage: decodePercentage(stats.percentage, `${path}.percentage`),
  }
}

function decodeRecord<T>(
  value: unknown,
  path: string,
  decodeValue: (item: unknown, itemPath: string) => T,
): Record<string, T> {
  const input = requirePlainObject(value, path)
  const decoded = createSafeRecord<T>()
  for (const [key, item] of Object.entries(input)) {
    decoded[key] = decodeValue(item, `${path}.${key}`)
  }
  return decoded
}

function decodeArray<T>(
  value: unknown,
  path: string,
  decodeValue: (item: unknown, itemPath: string) => T,
): T[] {
  if (!Array.isArray(value)) {
    invalid(path, 'expected an array')
  }
  return value.map((item, index) => decodeValue(item, `${path}[${index}]`))
}

function decodeStringArray(value: unknown, path: string): string[] {
  return decodeArray(value, path, decodeString)
}

function decodeString(value: unknown, path: string): string {
  if (typeof value !== 'string') {
    invalid(path, 'expected a string')
  }
  return value
}

function decodeBoolean(value: unknown, path: string): boolean {
  if (typeof value !== 'boolean') {
    invalid(path, 'expected a boolean')
  }
  return value
}

function decodeCounter(value: unknown, path: string): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) {
    invalid(path, 'expected a nonnegative safe integer')
  }
  return value
}

function decodePaper(value: unknown, path: string): number {
  const paper = decodeCounter(value, path)
  if (paper < 1 || paper > 10) {
    invalid(path, 'expected a paper number from 1 through 10')
  }
  return paper
}

function decodePercentage(value: unknown, path: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > 100) {
    invalid(path, 'expected a finite percentage from 0 through 100')
  }
  return value
}

function decodeTimestamp(value: unknown, path: string): string {
  if (
    typeof value !== 'string' ||
    !isoTimestampPattern.test(value) ||
    !Number.isFinite(Date.parse(value))
  ) {
    invalid(path, 'expected a valid ISO timestamp')
  }
  return new Date(value).toISOString()
}

function createSafeRecord<T>(): Record<string, T> {
  return Object.create(null) as Record<string, T>
}

function requirePlainObject(value: unknown, path: string): Record<string, unknown> {
  if (!isPlainObject(value)) {
    invalid(path, 'expected a plain object')
  }
  return value
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return false
  }
  const prototype = Object.getPrototypeOf(value)
  return prototype === Object.prototype || prototype === null
}

function requireExactKeys(
  value: Record<string, unknown>,
  expectedKeys: string[],
  path: string,
): void {
  const actualKeys = Object.keys(value)
  if (
    actualKeys.length !== expectedKeys.length ||
    expectedKeys.some((key) => !Object.prototype.hasOwnProperty.call(value, key))
  ) {
    invalid(path, `expected exactly these fields: ${expectedKeys.join(', ')}`)
  }
}

function invalid(path: string, detail: string): never {
  throw new InvalidStudyStateError(path, detail)
}
