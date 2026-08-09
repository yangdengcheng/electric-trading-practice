import { isCorrect } from './grading'
import type {
  ExamAnswerMutation,
  ExamDraft,
  ExamResult,
  ExamTypeStats,
  Question,
  QuestionType,
  StudyState,
} from './types'
import { recordAttempt } from './wrongAnswers'

export type ExamScore = Omit<ExamResult, 'id' | 'paper' | 'submittedAt'>

const questionTypes: QuestionType[] = ['single', 'multiple', 'judgment']

export function scoreExam(
  questions: Question[],
  answers: Record<string, string[]>,
): ExamScore {
  const perType = Object.fromEntries(
    questionTypes.map((type) => [type, emptyStats()]),
  ) as Record<QuestionType, ExamTypeStats>
  let answered = 0
  let correct = 0
  const wrongQuestionIds: string[] = []

  for (const question of questions) {
    const selected = answers[question.id] ?? []
    const hasAnswer = selected.length > 0
    const answerCorrect = hasAnswer && isCorrect(selected, question.answer)
    const stats = perType[question.type]
    stats.total += 1
    if (hasAnswer) {
      answered += 1
      stats.answered += 1
    }
    if (answerCorrect) {
      correct += 1
      stats.correct += 1
    } else {
      wrongQuestionIds.push(question.id)
    }
  }

  for (const stats of Object.values(perType)) {
    stats.percentage = percentage(stats.correct, stats.total)
  }

  return {
    total: questions.length,
    answered,
    correct,
    percentage: percentage(correct, questions.length),
    perType,
    wrongQuestionIds,
  }
}

export function buildExamResult(
  id: string,
  paper: number,
  score: ExamScore,
  submittedAt: string,
): ExamResult {
  return { id, paper, ...score, submittedAt }
}

interface CreateExamDraftInput {
  paper: number
  expectedDraftId: string | null
  draft: ExamDraft
}

export function createExamDraftInExpectedSlot(
  state: StudyState,
  input: CreateExamDraftInput,
): StudyState {
  const current = state.examDrafts[String(input.paper)]
  const slotMatches = input.expectedDraftId === null
    ? current === undefined
    : current?.id === input.expectedDraftId
  if (!slotMatches) {
    throw new Error('云端考试草稿已变更，请重新加载后确认')
  }
  return {
    ...state,
    examDrafts: { ...state.examDrafts, [String(input.paper)]: input.draft },
    updatedAt: input.draft.updatedAt,
  }
}

interface UpdateExamDraftAnswerInput {
  paper: number
  draftId: string
  expectedQuestionIds: string[]
  questionId: string
  answer: string[]
  mutation: ExamAnswerMutation
}

export function updateExamDraftAnswer(
  state: StudyState,
  input: UpdateExamDraftAnswerInput,
): StudyState {
  const draft = state.examDrafts[String(input.paper)]
  if (draft === undefined || draft.id !== input.draftId) {
    throw new Error('考试草稿已变更，请重新进入。')
  }
  assertSameQuestionIds(draft.questionIds, input.expectedQuestionIds)
  return {
    ...state,
    examDrafts: {
      ...state.examDrafts,
      [String(input.paper)]: {
        ...draft,
        answers: { ...draft.answers, [input.questionId]: [...input.answer] },
        answerMutations: {
          ...draft.answerMutations,
          [input.questionId]: { ...input.mutation },
        },
        updatedAt: input.mutation.updatedAt,
      },
    },
    updatedAt: input.mutation.updatedAt,
  }
}

interface FinalizeExamInput {
  paper: number
  draftId: string
  questions: Question[]
  resultId: string
  submittedAt: string
}

export function finalizeExam(state: StudyState, input: FinalizeExamInput): StudyState {
  const draft = state.examDrafts[String(input.paper)]
  if (draft === undefined || draft.id !== input.draftId) {
    if (state.examHistory.some(({ id }) => id === input.resultId)) return state
    throw new Error('考试草稿已变更，请重新进入。')
  }
  assertSameQuestionIds(draft.questionIds, input.questions.map(({ id }) => id))

  const result = buildExamResult(
    input.resultId,
    input.paper,
    scoreExam(input.questions, draft.answers),
    input.submittedAt,
  )
  const questionProgress = { ...state.questionProgress }
  for (const question of input.questions) {
    const selected = draft.answers[question.id] ?? []
    questionProgress[question.id] = recordAttempt(
      questionProgress[question.id],
      selected,
      isCorrect(selected, question.answer),
      'exam',
      input.submittedAt,
    )
  }
  const examDrafts = { ...state.examDrafts }
  delete examDrafts[String(input.paper)]

  return {
    ...state,
    questionProgress,
    examDrafts,
    examHistory: [
      result,
      ...state.examHistory.filter(({ id }) => id !== result.id),
    ],
    updatedAt: input.submittedAt,
  }
}

function assertSameQuestionIds(actual: string[], expected: string[]): void {
  if (
    actual.length !== expected.length ||
    actual.some((questionId, index) => questionId !== expected[index])
  ) {
    throw new Error('考试草稿题目已变更，请重新加载')
  }
}

function emptyStats(): ExamTypeStats {
  return { total: 0, answered: 0, correct: 0, percentage: 0 }
}

function percentage(correct: number, total: number): number {
  return total === 0 ? 0 : Math.round((correct / total) * 1000) / 10
}
