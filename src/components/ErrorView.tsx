interface ErrorViewProps {
  error: Error
  onRetry: () => void | Promise<void>
  retryLabel?: string
  compact?: boolean
}

export default function ErrorView({
  error,
  onRetry,
  retryLabel = '重新加载',
  compact = false,
}: ErrorViewProps) {
  return (
    <div className={compact ? 'error-view error-view--compact' : 'state-view error-view'} role="alert">
      <div>
        <h2>{compact ? '云端同步未完成' : '暂时无法读取学习进度'}</h2>
        <p>{error.message}</p>
      </div>
      <button className="button button--secondary" type="button" onClick={() => void onRetry()}>
        {retryLabel}
      </button>
    </div>
  )
}
