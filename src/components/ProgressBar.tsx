interface ProgressBarProps {
  current: number
  total: number
}

export default function ProgressBar({ current, total }: ProgressBarProps) {
  const percentage = total === 0 ? 0 : Math.min(100, Math.max(0, (current / total) * 100))
  const label = `练习进度：第 ${current} 题，共 ${total} 题`

  return (
    <div className="practice-progress">
      <div className="practice-progress__label">
        <span>练习进度</span>
        <strong>{current} / {total}</strong>
      </div>
      <div
        className="practice-progress__track"
        role="progressbar"
        aria-label={label}
        aria-valuemin={1}
        aria-valuemax={total}
        aria-valuenow={current}
      >
        <span style={{ width: `${percentage}%` }} />
      </div>
    </div>
  )
}
