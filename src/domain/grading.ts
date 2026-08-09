export const normalizeAnswer = (answer: string[]) => [...new Set(answer)].sort()

export const isCorrect = (selected: string[], expected: string[]) =>
  JSON.stringify(normalizeAnswer(selected)) === JSON.stringify(normalizeAnswer(expected))
