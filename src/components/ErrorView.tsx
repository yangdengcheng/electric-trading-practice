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
  const retry = () => {
    void Promise.resolve()
      .then(onRetry)
      .catch(() => undefined)
  }

  return (
    <div className={compact ? 'error-view error-view--compact' : 'state-view error-view'} role="alert">
      <div>
        <h2>{compact ? '云端同步未完成' : '暂时无法读取学习进度'}</h2>
        <p>请检查网络连接或云端配置后重试。</p>
        <details>
          <summary>技术详情</summary>
          <p>{error.message}</p>
        </details>
      </div>
      <button className="button button--secondary" type="button" onClick={retry}>
        {retryLabel}
      </button>
    </div>
  )
}
