import type { QuestionProgress } from './types'

type AttemptSource = 'practice' | 'exam' | 'wrong-book'

const initialProgress = (): QuestionProgress => ({
  attempts: 0,
  correctAttempts: 0,
  lastAnswer: [],
  lastWrongAnswer: null,
  lastCorrect: false,
  lastPracticeAnswer: null,
  lastPracticeCorrect: null,
  isWrong: false,
  correctStreak: 0,
  updatedAt: '',
})

export function recordAttempt(
  progress: QuestionProgress | undefined,
  selected: string[],
  correct: boolean,
  source: AttemptSource,
  now: string,
): QuestionProgress {
  const previous = progress ?? initialProgress()
  const next: QuestionProgress = {
    ...previous,
    attempts: previous.attempts + 1,
    correctAttempts: previous.correctAttempts + (correct ? 1 : 0),
    lastAnswer: [...selected],
    lastWrongAnswer:
      previous.lastWrongAnswer === null ? null : [...previous.lastWrongAnswer],
    lastCorrect: correct,
    lastPracticeAnswer:
      source === 'practice'
        ? [...selected]
        : previous.lastPracticeAnswer === null
          ? null
          : [...previous.lastPracticeAnswer],
    lastPracticeCorrect:
      source === 'practice' ? correct : previous.lastPracticeCorrect,
    updatedAt: now,
  }

  if (!correct) {
    return {
      ...next,
      lastWrongAnswer: [...selected],
      isWrong: true,
      correctStreak: 0,
    }
  }

  if (source === 'wrong-book' && previous.isWrong) {
    const correctStreak = previous.correctStreak + 1
    return { ...next, isWrong: correctStreak < 2, correctStreak }
  }

  return next
}
