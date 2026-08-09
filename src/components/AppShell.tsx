import {
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type KeyboardEvent,
  type ReactNode,
} from 'react'
import { NavLink, useLocation, useNavigate, useNavigationType } from 'react-router-dom'
import { useStudy } from '../state/StudyProvider'
import {
  discardAllExamAnswerDrafts,
  getExamDraftStoreRevision,
  getExamSubmissionDraft,
  getLatestExamSubmissionDraft,
  hasUnsavedExamAnswers,
  subscribeExamDraftStore,
} from '../state/examDraftStore'
import {
  getWrongBookDraftStoreRevision,
  hasPendingWrongBookDrafts,
  subscribeWrongBookDraftStore,
} from '../state/wrongBookDraftStore'

interface AppShellProps {
  children: ReactNode | ((location?: string) => ReactNode)
}

const navItems = [
  { to: '/', label: '首页', end: true },
  { to: '/practice/1', label: '练习', end: false },
  { to: '/exam', label: '模考', end: false },
  { to: '/wrong-answers', label: '错题', end: false },
  { to: '/settings', label: '设置', end: false },
]

export default function AppShell({ children }: AppShellProps) {
  const { pathname, search } = useLocation()
  const navigate = useNavigate()
  const navigationType = useNavigationType()
  const { saving, state } = useStudy()
  const mainRef = useRef<HTMLElement>(null)
  const continueButtonRef = useRef<HTMLButtonElement>(null)
  const abandonButtonRef = useRef<HTMLButtonElement>(null)
  const restoreFocusRef = useRef<HTMLElement | null>(null)
  const dialogWasOpenRef = useRef(false)
  const safeLocationRef = useRef(`${pathname}${search}`)
  const [blockedLocation, setBlockedLocation] = useState<string | null>(null)
  const [blockedByWrongBook, setBlockedByWrongBook] = useState(false)
  const [discarding, setDiscarding] = useState(false)
  const [discardError, setDiscardError] = useState<string | null>(null)
  useSyncExternalStore(
    subscribeExamDraftStore,
    getExamDraftStoreRevision,
    getExamDraftStoreRevision,
  )
  useSyncExternalStore(
    subscribeWrongBookDraftStore,
    getWrongBookDraftStoreRevision,
    getWrongBookDraftStoreRevision,
  )
  const hasUnsavedExamDraft = hasUnsavedExamAnswers()
  const wrongBookPending = hasPendingWrongBookDrafts()
  const navigationLocked = saving || hasUnsavedExamDraft || wrongBookPending
  const savingExam = saving && /^\/exam\/(?:[1-9]|10)(?:[/?]|$)/.test(safeLocationRef.current)
  const spaNavigationLocked = wrongBookPending || savingExam || hasUnsavedExamDraft
  const currentLocation = `${pathname}${search}`
  const safePaperMatch = safeLocationRef.current.match(/^\/exam\/([1-9]|10)(?:[/?]|$)/)
  const safePaper = safePaperMatch === null ? null : Number(safePaperMatch[1])
  const safeDraft = safePaper === null ? undefined : state?.examDrafts[String(safePaper)]
  const safeSubmission = safePaper === null
    ? undefined
    : safeDraft === undefined
      ? getLatestExamSubmissionDraft(safePaper)
      : getExamSubmissionDraft(safePaper, safeDraft.id)
  const isAllowedCommittedExamResult = safeSubmission?.status === 'succeeded'
    && pathname === `/exam-result/${encodeURIComponent(safeSubmission.resultId)}`
    && (state?.examHistory.some(({ id }) => id === safeSubmission.resultId) ?? false)
  const allowedCommittedExamNavigation = !wrongBookPending && isAllowedCommittedExamResult

  useEffect(() => {
    mainRef.current?.focus({ preventScroll: true })
  }, [pathname])

  useEffect(() => {
    if (blockedByWrongBook && !wrongBookPending) {
      setBlockedLocation(null)
      setBlockedByWrongBook(false)
      setDiscardError(null)
      return
    }
    if (!spaNavigationLocked || allowedCommittedExamNavigation) {
      safeLocationRef.current = currentLocation
      if (blockedLocation !== null) {
        setBlockedLocation(null)
        setBlockedByWrongBook(false)
        setDiscardError(null)
      }
      return
    }
    if (currentLocation !== safeLocationRef.current) {
      if (blockedLocation === null) {
        setBlockedLocation(currentLocation)
        setBlockedByWrongBook(wrongBookPending)
        setDiscardError(null)
      }
      navigate(safeLocationRef.current, { replace: navigationType !== 'POP' })
    }
  }, [allowedCommittedExamNavigation, blockedByWrongBook, blockedLocation, currentLocation, navigate, navigationType, spaNavigationLocked, wrongBookPending])

  useEffect(() => {
    if (blockedLocation !== null) {
      if (!dialogWasOpenRef.current) {
        restoreFocusRef.current = document.activeElement instanceof HTMLElement
          ? document.activeElement
          : null
        dialogWasOpenRef.current = true
      }
      continueButtonRef.current?.focus()
      return
    }
    if (dialogWasOpenRef.current) {
      dialogWasOpenRef.current = false
      const target = restoreFocusRef.current
      restoreFocusRef.current = null
      if (target?.isConnected) target.focus({ preventScroll: true })
      else mainRef.current?.focus({ preventScroll: true })
    }
  }, [blockedLocation, currentLocation])

  useEffect(() => {
    if (!navigationLocked) {
      return
    }
    const preventUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault()
      event.returnValue = ''
    }
    window.addEventListener('beforeunload', preventUnload)
    return () => window.removeEventListener('beforeunload', preventUnload)
  }, [navigationLocked])

  const abandonAndLeave = async () => {
    if (blockedLocation === null || discarding) return
    setDiscarding(true)
    setDiscardError(null)
    try {
      await discardAllExamAnswerDrafts()
      const destination = blockedLocation
      setBlockedLocation(null)
      safeLocationRef.current = destination
      navigate(destination, { replace: true })
    } catch (reason) {
      setDiscardError(asError(reason).message)
    } finally {
      setDiscarding(false)
    }
  }

  const trapDialogFocus = (event: KeyboardEvent<HTMLElement>) => {
    if (event.key !== 'Tab') return
    const controls = [continueButtonRef.current, abandonButtonRef.current]
      .filter((control): control is HTMLButtonElement => control !== null && !control.disabled)
    if (controls.length === 0) {
      event.preventDefault()
      return
    }
    const currentIndex = controls.indexOf(document.activeElement as HTMLButtonElement)
    const nextIndex = event.shiftKey
      ? (currentIndex <= 0 ? controls.length - 1 : currentIndex - 1)
      : (currentIndex < 0 || currentIndex === controls.length - 1 ? 0 : currentIndex + 1)
    event.preventDefault()
    controls[nextIndex]?.focus()
  }

  const submissionOnly = blockedLocation !== null && savingExam && !hasUnsavedExamDraft
  const wrongBookWaitOnly = blockedLocation !== null && blockedByWrongBook
  const guardedContentLocation = spaNavigationLocked
    && !allowedCommittedExamNavigation
    && currentLocation !== safeLocationRef.current
    ? safeLocationRef.current
    : undefined

  return (
    <div className="app-shell">
      <a className="skip-link" href="#main-content">
        跳到学习内容
      </a>
      <header className="product-header">
        <div>
          <p className="product-kicker">高级工 · 云端同步</p>
          <h1>电力交易员背题</h1>
        </div>
        <span className="sync-badge" aria-label="同步码 YDC">
          YDC
        </span>
      </header>

      <main
        ref={mainRef}
        className="app-content"
        id="main-content"
        aria-label="学习内容"
        tabIndex={-1}
      >
        {typeof children === 'function' ? children(guardedContentLocation) : children}
      </main>

      <nav className="bottom-nav" aria-label="主要导航">
        {navItems.map((item) => (
          navigationLocked ? (
            <span key={item.to} role="link" aria-disabled="true" aria-label={item.label}>
              {item.label}
            </span>
          ) : (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              className={({ isActive }) => (isActive ? 'active' : undefined)}
            >
              {item.label}
            </NavLink>
          )
        ))}
      </nav>

      {blockedLocation !== null ? (
        <div className="navigation-guard-backdrop">
          <section
            className="navigation-guard-dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="navigation-guard-heading"
            onKeyDown={trapDialogFocus}
          >
            <h2 id="navigation-guard-heading">{wrongBookWaitOnly ? '正在保存错题' : submissionOnly ? '正在交卷' : '有答案尚未保存'}</h2>
            <p>{wrongBookWaitOnly
              ? '错题答案正在同步到云端，请等待完成。'
              : submissionOnly
              ? '交卷正在同步到云端，请等待完成。'
              : '请继续保存，或明确放弃这次未保存的答案后再离开。'}</p>
            {discardError ? <p className="practice-save-error" role="alert">{discardError}</p> : null}
            <div className="practice-actions">
              <button ref={continueButtonRef} className="button button--secondary" type="button" disabled={discarding} onClick={() => { setBlockedLocation(null); setBlockedByWrongBook(false) }}>{wrongBookWaitOnly || submissionOnly ? '继续等待' : '继续保存'}</button>
              {!wrongBookWaitOnly && !submissionOnly ? <button ref={abandonButtonRef} className="button button--primary" type="button" disabled={discarding} onClick={() => void abandonAndLeave()}>{discarding ? '正在放弃…' : '放弃未保存答案'}</button> : null}
            </div>
          </section>
        </div>
      ) : null}
    </div>
  )
}

function asError(reason: unknown) {
  return reason instanceof Error ? reason : new Error(String(reason))
}
