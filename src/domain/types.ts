export type QuestionType = 'single' | 'multiple' | 'judgment'

export interface QuestionOption {
  key: string
  text: string
}

export interface Question {
  id: string
  paper: string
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
  lastCorrect: boolean
  isWrong: boolean
  correctStreak: number
  updatedAt: string
}

export interface PracticeCursor {
  paper: string
  questionIds: string[]
  currentQuestionIndex: number
  updatedAt: string
}

export interface ExamDraft {
  id: string
  paper: string
  questionIds: string[]
  answers: Record<string, string[]>
  startedAt: string
  updatedAt: string
}

export interface ExamTypeStats {
  total: number
  answered: number
  correct: number
  percentage: number
}

export interface ExamResult {
  id: string
  paper: string
  total: number
  answered: number
  correct: number
  percentage: number
  perType: Record<QuestionType, ExamTypeStats>
  wrongQuestionIds: string[]
  completedAt: string
}

export interface StudyState {
  schemaVersion: 1
  practiceByPaper: Record<string, PracticeCursor>
  questionProgress: Record<string, QuestionProgress>
  examDrafts: Record<string, ExamDraft>
  examHistory: ExamResult[]
  updatedAt: string
}
