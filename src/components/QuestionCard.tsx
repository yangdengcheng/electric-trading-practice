import type { Ref } from 'react'
import type { Question } from '../domain/types'

export interface QuestionResult {
  correct: boolean
}

interface QuestionCardProps {
  question: Question
  selected: string[]
  locked: boolean
  onChange: (answer: string[]) => void
  result?: QuestionResult
  headingRef?: Ref<HTMLHeadingElement>
}

const typeLabels: Record<Question['type'], string> = {
  single: '单选题',
  multiple: '多选题',
  judgment: '判断题',
}

export default function QuestionCard({
  question,
  selected,
  locked,
  onChange,
  result,
  headingRef,
}: QuestionCardProps) {
  const multiple = question.type === 'multiple'

  const changeSelection = (key: string) => {
    if (locked) {
      return
    }
    if (!multiple) {
      onChange([key])
      return
    }

    onChange(
      selected.includes(key)
        ? selected.filter((selectedKey) => selectedKey !== key)
        : [...selected, key],
    )
  }

  return (
    <article className="question-card" aria-labelledby={`question-${question.id}`}>
      <div className="question-card__meta">
        <span>{typeLabels[question.type]}</span>
        <span>第 {question.number} 题</span>
      </div>
      <h2
        id={`question-${question.id}`}
        ref={headingRef}
        tabIndex={headingRef === undefined ? undefined : -1}
      >
        {question.stem}
      </h2>

      <fieldset className="question-options" disabled={locked}>
        <legend className="visually-hidden">请选择答案</legend>
        {question.options.map((option) => {
          const checked = selected.includes(option.key)
          const isCorrectOption = result !== undefined && question.answer.includes(option.key)
          const isWrongSelection = result !== undefined && checked && !isCorrectOption
          return (
            <label
              className={[
                'question-option',
                checked ? 'question-option--selected' : '',
                isCorrectOption ? 'question-option--correct' : '',
                isWrongSelection ? 'question-option--wrong' : '',
              ]
                .filter(Boolean)
                .join(' ')}
              key={option.key}
            >
              <input
                type={multiple ? 'checkbox' : 'radio'}
                name={`answer-${question.id}`}
                value={option.key}
                checked={checked}
                onChange={() => changeSelection(option.key)}
              />
              <span className="question-option__key">
                {option.key}
              </span>
              <span>{option.text}</span>
            </label>
          )
        })}
      </fieldset>

      {result !== undefined ? (
        <div
          className={`question-result question-result--${result.correct ? 'correct' : 'wrong'}`}
          role="status"
        >
          <strong>{result.correct ? '回答正确' : '回答错误'}</strong>
          <span>你的选择：{formatAnswer(selected)}</span>
          <span>正确答案：{formatAnswer(question.answer)}</span>
        </div>
      ) : null}
    </article>
  )
}

function formatAnswer(answer: string[]) {
  return answer.length === 0 ? '未作答' : answer.join('、')
}
