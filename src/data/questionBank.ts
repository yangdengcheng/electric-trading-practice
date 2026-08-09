import type { Question, QuestionOption, QuestionType } from '../domain/types'

interface QuestionBankResponse {
  ok: boolean
  status?: number
  json: () => Promise<unknown>
}

type QuestionBankFetcher = (url: string) => Promise<QuestionBankResponse>

const typeOrder: Record<QuestionType, number> = {
  single: 0,
  multiple: 1,
  judgment: 2,
}

const defaultFetcher: QuestionBankFetcher = (url) => fetch(url)

let questionBankPromise: Promise<Question[]> | null = null
let questionBankFetcher: QuestionBankFetcher = defaultFetcher

export function loadQuestionBank(): Promise<Question[]> {
  if (questionBankPromise !== null) {
    return questionBankPromise
  }

  const pending = questionBankFetcher('/data/questions.json')
    .then(async (response) => {
      if (!response.ok) {
        throw new Error(`题库加载失败（HTTP ${response.status ?? '未知'}）`)
      }
      return validateQuestionBank(await response.json())
    })
    .catch((reason: unknown) => {
      if (questionBankPromise === pending) {
        questionBankPromise = null
      }
      throw reason
    })

  questionBankPromise = pending
  return pending
}

export function getPaperQuestions(bank: Question[], paper: number): Question[] {
  return bank
    .filter((question) => question.paper === paper)
    .sort(
      (left, right) =>
        typeOrder[left.type] - typeOrder[right.type] || left.number - right.number,
    )
}

export function resetQuestionBankForTests(fetcher: QuestionBankFetcher = defaultFetcher) {
  questionBankPromise = null
  questionBankFetcher = fetcher
}

function validateQuestionBank(value: unknown): Question[] {
  if (!Array.isArray(value)) {
    throw new Error('题库格式错误：顶层数据必须是数组。')
  }

  const ids = new Set<string>()
  return value.map((entry, index) => validateQuestion(entry, index, ids))
}

function validateQuestion(value: unknown, index: number, ids: Set<string>): Question {
  if (!isRecord(value)) {
    throw new Error(`题库格式错误：第 ${index + 1} 项不是题目对象。`)
  }

  const id = requireNonEmptyString(value.id, `第 ${index + 1} 题的题目 ID`)
  if (ids.has(id)) {
    throw new Error(`题库格式错误：题目 ID “${id}” 重复。`)
  }
  ids.add(id)

  if (!Number.isInteger(value.paper) || (value.paper as number) < 1) {
    throw new Error(`题库格式错误：题目 ${id} 的套卷编号无效。`)
  }
  if (!isQuestionType(value.type)) {
    throw new Error(`题库格式错误：题目 ${id} 的题型无效。`)
  }
  if (!Number.isInteger(value.number) || (value.number as number) < 1) {
    throw new Error(`题库格式错误：题目 ${id} 的题号无效。`)
  }

  const stem = requireNonEmptyString(value.stem, `题目 ${id} 的题干`)
  const options = validateOptions(value.options, id)
  const optionKeys = new Set(options.map(({ key }) => key))
  if (
    !Array.isArray(value.answer) ||
    value.answer.length === 0 ||
    value.answer.some(
      (answer) => typeof answer !== 'string' || answer.length === 0 || !optionKeys.has(answer),
    )
  ) {
    throw new Error(`题库格式错误：题目 ${id} 的答案无效。`)
  }

  return {
    id,
    paper: value.paper as number,
    type: value.type,
    number: value.number as number,
    stem,
    options,
    answer: [...value.answer],
  }
}

function validateOptions(value: unknown, id: string): QuestionOption[] {
  if (!Array.isArray(value) || value.length === 0) {
    throw new Error(`题库格式错误：题目 ${id} 缺少选项。`)
  }

  const keys = new Set<string>()
  return value.map((option, index) => {
    if (!isRecord(option)) {
      throw new Error(`题库格式错误：题目 ${id} 的第 ${index + 1} 个选项无效。`)
    }
    const key = requireNonEmptyString(option.key, `题目 ${id} 的选项键`)
    const text = requireNonEmptyString(option.text, `题目 ${id} 的选项内容`)
    if (keys.has(key)) {
      throw new Error(`题库格式错误：题目 ${id} 的选项键 “${key}” 重复。`)
    }
    keys.add(key)
    return { key, text }
  })
}

function isQuestionType(value: unknown): value is QuestionType {
  return value === 'single' || value === 'multiple' || value === 'judgment'
}

function requireNonEmptyString(value: unknown, label: string): string {
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new Error(`题库格式错误：${label} 必须是非空字符串。`)
  }
  return value
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}
