import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, expect, test } from 'vitest'
import ProgressBar from './ProgressBar'

afterEach(cleanup)

test('announces one-based practice progress', () => {
  render(<ProgressBar current={3} total={10} />)

  const progress = screen.getByRole('progressbar', { name: '练习进度：第 3 题，共 10 题' })
  expect(progress).toHaveAttribute('aria-valuemin', '1')
  expect(progress).toHaveAttribute('aria-valuemax', '10')
  expect(progress).toHaveAttribute('aria-valuenow', '3')
  expect(screen.getByText('3 / 10')).toBeInTheDocument()
})

test('uses a valid zero range when there are no questions', () => {
  render(<ProgressBar current={0} total={0} />)

  const progress = screen.getByRole('progressbar', { name: '练习进度：暂无题目' })
  expect(progress).toHaveAttribute('aria-valuemin', '0')
  expect(progress).toHaveAttribute('aria-valuemax', '0')
  expect(progress).toHaveAttribute('aria-valuenow', '0')
})
