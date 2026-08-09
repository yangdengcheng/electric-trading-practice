interface ProgressBarProps {
  current: number
  total: number
}

export default function ProgressBar({ current, total }: ProgressBarProps) {
  const empty = total <= 0
  const normalizedTotal = empty ? 0 : total
  const normalizedCurrent = empty ? 0 : Math.min(total, Math.max(1, current))
  const percentage = empty ? 0 : Math.min(100, Math.max(0, (normalizedCurrent / total) * 100))
  const label = empty
    ? '练习进度：暂无题目'
    : `练习进度：第 ${normalizedCurrent} 题，共 ${normalizedTotal} 题`

  return (
    <div className="practice-progress">
      <div className="practice-progress__label">
        <span>练习进度</span>
        <strong>{normalizedCurrent} / {normalizedTotal}</strong>
      </div>
      <div
        className="practice-progress__track"
        role="progressbar"
        aria-label={label}
        aria-valuemin={empty ? 0 : 1}
        aria-valuemax={normalizedTotal}
        aria-valuenow={normalizedCurrent}
      >
        <span style={{ width: `${percentage}%` }} />
      </div>
    </div>
  )
}
