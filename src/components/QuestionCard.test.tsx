import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, test, vi } from 'vitest'
import type { Question } from '../domain/types'
import QuestionCard from './QuestionCard'

const singleQuestion: Question = {
  id: 'single-1',
  paper: 1,
  type: 'single',
  number: 1,
  stem: '单选题干',
  options: [
    { key: 'A', text: '答案甲' },
    { key: 'B', text: '答案乙' },
  ],
  answer: ['A'],
}

const multipleQuestion: Question = {
  ...singleQuestion,
  id: 'multiple-1',
  type: 'multiple',
  stem: '多选题干',
  answer: ['A', 'B'],
}

afterEach(cleanup)

describe('QuestionCard', () => {
  test('renders single-choice answers as a semantic radio group', async () => {
    const user = userEvent.setup()
    const onChange = vi.fn()
    render(
      <QuestionCard
        question={singleQuestion}
        selected={[]}
        locked={false}
        onChange={onChange}
      />,
    )

    expect(screen.getAllByRole('radio')).toHaveLength(2)
    await user.click(screen.getByRole('radio', { name: /A.*答案甲/ }))
    expect(onChange).toHaveBeenCalledWith(['A'])
  })

  test('renders multiple-choice answers as checkboxes and toggles selections', async () => {
    const user = userEvent.setup()
    const onChange = vi.fn()
    const { rerender } = render(
      <QuestionCard
        question={multipleQuestion}
        selected={['A']}
        locked={false}
        onChange={onChange}
      />,
    )

    expect(screen.getAllByRole('checkbox')).toHaveLength(2)
    await user.click(screen.getByRole('checkbox', { name: /B.*答案乙/ }))
    expect(onChange).toHaveBeenLastCalledWith(['A', 'B'])

    rerender(
      <QuestionCard
        question={multipleQuestion}
        selected={['A', 'B']}
        locked={false}
        onChange={onChange}
      />,
    )
    await user.click(screen.getByRole('checkbox', { name: /A.*答案甲/ }))
    expect(onChange).toHaveBeenLastCalledWith(['B'])
  })

  test('disables every control when locked', () => {
    render(
      <QuestionCard
        question={multipleQuestion}
        selected={['A']}
        locked
        onChange={vi.fn()}
      />,
    )

    for (const control of screen.getAllByRole('checkbox')) {
      expect(control).toBeDisabled()
    }
  })

  test('shows an accessible result with both user selection and correct answer only when provided', () => {
    const { rerender } = render(
      <QuestionCard
        question={singleQuestion}
        selected={['B']}
        locked
        onChange={vi.fn()}
      />,
    )

    expect(screen.queryByRole('status')).not.toBeInTheDocument()

    rerender(
      <QuestionCard
        question={singleQuestion}
        selected={['B']}
        locked
        onChange={vi.fn()}
        result={{ correct: false }}
      />,
    )

    expect(screen.getByRole('status')).toHaveTextContent('回答错误')
    expect(screen.getByRole('status')).toHaveTextContent('你的选择：B')
    expect(screen.getByRole('status')).toHaveTextContent('正确答案：A')
  })
})
