interface LoadingViewProps {
  message?: string
}

export default function LoadingView({
  message = '正在加载云端学习进度…',
}: LoadingViewProps) {
  return (
    <div className="state-view" role="status" aria-live="polite">
      <span className="loading-dot" aria-hidden="true" />
      <p>{message}</p>
    </div>
  )
}
