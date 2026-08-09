import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import LoadingView from '../components/LoadingView'
import { SYNC_CODE } from '../data/studyRepository'
import { useStudy } from '../state/StudyProvider'

const cloudTimeFormatter = new Intl.DateTimeFormat('zh-CN', {
  timeZone: 'Asia/Shanghai',
  year: 'numeric',
  month: 'long',
  day: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
})

export default function SettingsPage() {
  const { loaded, saving, state, reload, reset } = useStudy()
  const navigate = useNavigate()
  const cancelButtonRef = useRef<HTMLButtonElement>(null)
  const [confirmingReset, setConfirmingReset] = useState(false)
  const [actionPending, setActionPending] = useState(false)
  const [actionError, setActionError] = useState<string | null>(null)
  const busy = saving || actionPending

  useEffect(() => {
    if (confirmingReset) cancelButtonRef.current?.focus()
  }, [confirmingReset])

  if (!loaded || state === null) {
    return <LoadingView message="正在读取同步设置…" />
  }

  const refreshCloudState = async () => {
    if (busy) return
    setActionPending(true)
    setActionError(null)
    try {
      await reload()
    } catch (reason) {
      setActionError(asError(reason).message)
    } finally {
      setActionPending(false)
    }
  }

  const confirmReset = async () => {
    if (busy) return
    setActionPending(true)
    setActionError(null)
    try {
      await reset()
      setConfirmingReset(false)
      navigate('/', { replace: true })
    } catch (reason) {
      setActionError(asError(reason).message)
    } finally {
      setActionPending(false)
    }
  }

  return (
    <section className="settings-page" aria-labelledby="settings-heading">
      <header className="page-heading">
        <p className="page-eyebrow">云端同步</p>
        <h2 id="settings-heading">设置</h2>
        <p>手机与浏览器使用同一份 Supabase 学习进度。</p>
      </header>

      <section className="settings-card" aria-labelledby="sync-settings-heading">
        <div>
          <p className="settings-label" id="sync-settings-heading">固定同步码</p>
          <p className="settings-code" aria-label={`同步码 ${SYNC_CODE}`}>{SYNC_CODE}</p>
          <p className="settings-help">同步码由应用固定使用，不需要输入或修改。</p>
        </div>
        <dl className="settings-details">
          <div>
            <dt>最近保存时间</dt>
            <dd>
              <time dateTime={state.updatedAt}>{cloudTimeFormatter.format(new Date(state.updatedAt))}</time>
            </dd>
          </div>
        </dl>
        <button
          className="button button--secondary"
          type="button"
          disabled={busy}
          onClick={() => void refreshCloudState()}
        >
          {actionPending && !confirmingReset ? '正在刷新…' : '立即刷新云端数据'}
        </button>
      </section>

      <section className="settings-card settings-card--danger" aria-labelledby="reset-settings-heading">
        <div>
          <h3 id="reset-settings-heading">清空学习数据</h3>
          <p>将永久清空练习进度、考试草稿、考试记录和错题状态，所有设备都会同步。</p>
        </div>
        <button
          className="button button--danger"
          type="button"
          disabled={busy}
          onClick={() => {
            setActionError(null)
            setConfirmingReset(true)
          }}
        >
          清空云端学习数据
        </button>
      </section>

      {actionError && !confirmingReset
        ? <p className="settings-error" role="alert">{actionError}</p>
        : null}

      {confirmingReset ? (
        <div className="navigation-guard-backdrop">
          <section
            className="navigation-guard-dialog settings-reset-dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="reset-confirm-heading"
          >
            <h2 id="reset-confirm-heading">确认清空云端学习数据</h2>
            <p>此操作无法撤销，并会影响所有使用同步码 {SYNC_CODE} 的设备。</p>
            {actionError ? <p className="settings-error" role="alert">{actionError}</p> : null}
            <div className="practice-actions">
              <button
                ref={cancelButtonRef}
                className="button button--secondary"
                type="button"
                disabled={busy}
                onClick={() => {
                  setConfirmingReset(false)
                  setActionError(null)
                }}
              >
                取消
              </button>
              <button
                className="button button--danger"
                type="button"
                disabled={busy}
                onClick={() => void confirmReset()}
              >
                {actionPending ? '正在清空…' : '确认清空'}
              </button>
            </div>
          </section>
        </div>
      ) : null}
    </section>
  )
}

function asError(reason: unknown): Error {
  return reason instanceof Error ? reason : new Error(String(reason))
}
