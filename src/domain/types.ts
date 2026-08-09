export type QuestionType = 'single' | 'multiple' | 'judgment'

export interface QuestionOption {
  key: string
  text: string
}

export interface Question {
  id: string
  paper: number
  type: QuestionType
  number: number
  stem: string
  options: QuestionOption[]
  answer: string[]
}

export interface QuestionProgress {
  attempts: number
  correctAttempts: number
  lastAnswer: string[]
  lastWrongAnswer: string[] | null
  lastCorrect: boolean
  lastPracticeAnswer: string[] | null
  lastPracticeCorrect: boolean | null
  isWrong: boolean
  correctStreak: number
  updatedAt: string
}

export interface PracticeCursor {
  paper: number
  questionIds: string[]
  currentQuestionIndex: number
  updatedAt: string
}

export interface ExamDraft {
  id: string
  paper: number
  questionIds: string[]
  answers: Record<string, string[]>
  answerMutations: Record<string, ExamAnswerMutation>
  startedAt: string
  updatedAt: string
}

export interface ExamAnswerMutation {
  updatedAt: string
  token: string
}

export interface ExamTypeStats {
  total: number
  answered: number
  correct: number
  percentage: number
}

export interface ExamResult {
  id: string
  paper: number
  total: number
  answered: number
  correct: number
  percentage: number
  perType: Record<QuestionType, ExamTypeStats>
  wrongQuestionIds: string[]
  submittedAt: string
}

export interface StudyState {
  schemaVersion: 1
  practiceByPaper: Record<string, PracticeCursor>
  questionProgress: Record<string, QuestionProgress>
  examDrafts: Record<string, ExamDraft>
  examHistory: ExamResult[]
  updatedAt: string
}
