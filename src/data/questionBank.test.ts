import { afterEach, describe, expect, test, vi } from 'vitest'
import {
  getPaperQuestions,
  loadQuestionBank,
  resetQuestionBankForTests,
} from './questionBank'
import type { Question } from '../domain/types'

const question = (
  id: string,
  type: Question['type'],
  number: number,
  paper = 1,
): Question => ({
  id,
  paper,
  type,
  number,
  stem: `题干 ${id}`,
  options: [
    { key: 'A', text: '选项 A' },
    { key: 'B', text: '选项 B' },
  ],
  answer: ['A'],
})

afterEach(() => resetQuestionBankForTests())

describe('loadQuestionBank', () => {
  test('loads a validated bank once and reuses the resolved promise', async () => {
    const fetcher = vi.fn().mockResolvedValue({
      ok: true,
      json: vi.fn().mockResolvedValue([question('q1', 'single', 1)]),
    })
    resetQuestionBankForTests(fetcher)

    const first = await loadQuestionBank()
    const second = await loadQuestionBank()

    expect(first).toEqual([question('q1', 'single', 1)])
    expect(second).toBe(first)
    expect(fetcher).toHaveBeenCalledOnce()
    expect(fetcher).toHaveBeenCalledWith('/data/questions.json')
  })

  test('clears a failed request from the cache so a later retry can succeed', async () => {
    const fetcher = vi
      .fn()
      .mockRejectedValueOnce(new Error('网络中断'))
      .mockResolvedValueOnce({
        ok: true,
        json: vi.fn().mockResolvedValue([question('q1', 'single', 1)]),
      })
    resetQuestionBankForTests(fetcher)

    await expect(loadQuestionBank()).rejects.toThrow('网络中断')
    await expect(loadQuestionBank()).resolves.toHaveLength(1)
    expect(fetcher).toHaveBeenCalledTimes(2)
  })

  test('rejects duplicate or malformed question ids', async () => {
    const duplicate = [question('q1', 'single', 1), question('q1', 'multiple', 2)]
    resetQuestionBankForTests(
      vi.fn().mockResolvedValue({
        ok: true,
        json: vi.fn().mockResolvedValue(duplicate),
      }),
    )

    await expect(loadQuestionBank()).rejects.toThrow('题目 ID')
  })
})

test('filters a paper and explicitly orders single, multiple, judgment then number', () => {
  const bank = [
    question('j2', 'judgment', 2),
    question('m2', 'multiple', 2),
    question('s3', 'single', 3),
    question('other', 'single', 1, 2),
    question('j1', 'judgment', 1),
    question('s1', 'single', 1),
    question('m1', 'multiple', 1),
  ]

  expect(getPaperQuestions(bank, 1).map(({ id }) => id)).toEqual([
    's1',
    's3',
    'm1',
    'm2',
    'j1',
    'j2',
  ])
  expect(bank.map(({ id }) => id)).toEqual([
    'j2',
    'm2',
    's3',
    'other',
    'j1',
    's1',
    'm1',
  ])
})
