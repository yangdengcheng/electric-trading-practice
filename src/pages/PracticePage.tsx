import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import ProgressBar from '../components/ProgressBar'
import QuestionCard, { type QuestionResult } from '../components/QuestionCard'
import ErrorView from '../components/ErrorView'
import LoadingView from '../components/LoadingView'
import { getPaperQuestions, loadQuestionBank } from '../data/questionBank'
import { isCorrect } from '../domain/grading'
import type { Question } from '../domain/types'
import { recordAttempt } from '../domain/wrongAnswers'
import { useStudy } from '../state/StudyProvider'
import {
  clearPracticeDraft,
  getPracticeDraft,
  markPracticeDraftFailed,
  markPracticeDraftPending,
  setPracticeDraftSelection,
  subscribePracticeDraftStore,
} from '../state/practiceDraftStore'

interface SavedLocalResult extends QuestionResult {
  selected: string[]
}

export default function PracticePage() {
  const { paperId } = useParams()
  const paper = parsePaperId(paperId)

  if (paper === null) {
    return <InvalidPaperView />
  }

  return <PaperPractice key={paper} paper={paper} />
}

function PaperPractice({ paper }: { paper: number }) {
  const navigate = useNavigate()
  const { loaded, saving, error, state, reload, update } = useStudy()
  const [questions, setQuestions] = useState<Question[] | null>(null)
  const [questionError, setQuestionError] = useState<Error | null>(null)
  const [loadAttempt, setLoadAttempt] = useState(0)
  const [visibleIndex, setVisibleIndex] = useState<number | null>(null)
  const [localResults, setLocalResults] = useState<Record<string, SavedLocalResult>>({})
  const [submitting, setSubmitting] = useState(false)
  const mountedRef = useRef(false)
  const draftQuestionId =
    questions !== null && visibleIndex !== null && visibleIndex < questions.length
      ? questions[visibleIndex]?.id
      : undefined
  const practiceDraft = useSyncExternalStore(
    subscribePracticeDraftStore,
    () => draftQuestionId === undefined ? undefined : getPracticeDraft(paper, draftQuestionId),
    () => undefined,
  )

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
    }
  }, [])

  useEffect(() => {
    let active = true
    setQuestions(null)
    setQuestionError(null)

    void loadQuestionBank()
      .then((bank) => {
        if (!active) {
          return
        }
        const paperQuestions = getPaperQuestions(bank, paper)
        if (paperQuestions.length === 0) {
          throw new Error(`第 ${paper} 套暂时没有可练习的题目。`)
        }
        setQuestions(paperQuestions)
      })
      .catch((reason: unknown) => {
        if (active) {
          setQuestionError(asError(reason))
        }
      })

    return () => {
      active = false
    }
  }, [loadAttempt, paper])

  useEffect(() => {
    if (visibleIndex !== null || !loaded || state === null || questions === null) {
      return
    }
    const cursor = state.practiceByPaper[String(paper)]
    const resumeIndex = cursor?.paper === paper ? cursor.currentQuestionIndex : 0
    setVisibleIndex(Math.min(questions.length, Math.max(0, resumeIndex)))
  }, [loaded, paper, questions, state, visibleIndex])

  useEffect(() => {
    if (state === null || questions === null || visibleIndex === null) {
      return
    }
    const question = questions[visibleIndex]
    if (question === undefined) {
      return
    }
    const cursor = state.practiceByPaper[String(paper)]
    const progress = state.questionProgress[question.id]
    if (
      cursor?.questionIds[visibleIndex] === question.id &&
      visibleIndex < cursor.currentQuestionIndex &&
      hasPracticeSnapshot(progress)
    ) {
      clearPracticeDraft(paper, question.id)
    }
  }, [paper, questions, state, visibleIndex])

  const retryQuestionBank = () => setLoadAttempt((attempt) => attempt + 1)

  if (!loaded) {
    return error ? <ErrorView error={error} onRetry={reload} /> : <LoadingView />
  }
  if (state === null) {
    return <ErrorView error={new Error('云端学习进度为空，请重新加载。')} onRetry={reload} />
  }
  if (questionError !== null) {
    return (
      <section className="state-view error-view" role="alert">
        <div>
          <h2>题库加载失败</h2>
          <p>{questionError.message}</p>
        </div>
        <button className="button button--secondary" type="button" onClick={retryQuestionBank}>
          重新加载题库
        </button>
      </section>
    )
  }
  if (questions === null || visibleIndex === null) {
    return <LoadingView message="正在加载本套题目…" />
  }

  const navigationLocked = submitting || saving
  const cloudErrorBanner = error === null ? null : (
    <div className="practice-cloud-error" role="alert">
      <strong>云端同步未完成</strong>
      <span>{error.message}</span>
    </div>
  )

  const paperHeader = (
    <header className="practice-header">
      <div>
        <p>即时反馈练习</p>
        <h1>第 {paper} 套</h1>
      </div>
      <label className="paper-switcher">
        <span>切换套卷</span>
        <select
          aria-label="切换套卷"
          value={paper}
          disabled={navigationLocked}
          onChange={(event) => navigate(`/practice/${event.target.value}`)}
        >
          {Array.from({ length: 10 }, (_, index) => index + 1).map((value) => (
            <option key={value} value={value}>第 {value} 套</option>
          ))}
        </select>
      </label>
    </header>
  )

  if (visibleIndex >= questions.length) {
    return (
      <div className="practice-page">
        {paperHeader}
        {cloudErrorBanner}
        <section className="practice-complete">
          <p>已完成 {questions.length} 题</p>
          <h2>本套练习已完成</h2>
          <p>所有答案已保存到云端，可以返回首页或切换另一套继续练习。</p>
          <div className="practice-actions">
            <button
              className="button button--secondary"
              type="button"
              onClick={() => setVisibleIndex(questions.length - 1)}
            >
              查看上一题
            </button>
            <PracticeHomeLink disabled={navigationLocked} button />
          </div>
        </section>
      </div>
    )
  }

  const question = questions[visibleIndex]!
  const progress = state.questionProgress[question.id]
  const cursor = state.practiceByPaper[String(paper)]
  const practiceHistory =
    cursor?.questionIds[visibleIndex] === question.id &&
    visibleIndex < cursor.currentQuestionIndex &&
    hasPracticeSnapshot(progress)
      ? {
          selected: progress.lastPracticeAnswer,
          correct: progress.lastPracticeCorrect,
        }
      : undefined
  const localResult = localResults[question.id]
  const selected =
    localResult?.selected ??
    practiceHistory?.selected ??
    practiceDraft?.selected ??
    []
  const result = localResult ?? practiceHistory
  const savePending = practiceDraft?.status === 'pending'
  const saveError = practiceDraft?.status === 'failed' ? practiceDraft.saveError : null
  const locked =
    practiceHistory !== undefined || localResult !== undefined || submitting || savePending
  const nextIndex = Math.min(visibleIndex + 1, questions.length)

  const submitAnswer = async () => {
    if (selected.length === 0 || locked) {
      return
    }

    const submittedAnswer = [...selected]
    const correct = isCorrect(submittedAnswer, question.answer)
    const now = new Date().toISOString()
    const questionIds = questions.map(({ id }) => id)
    setSubmitting(true)
    markPracticeDraftPending(paper, question.id)

    try {
      await update((current) => ({
        ...current,
        practiceByPaper: {
          ...current.practiceByPaper,
          [String(paper)]: {
            paper,
            questionIds,
            currentQuestionIndex: nextIndex,
            updatedAt: now,
          },
        },
        questionProgress: {
          ...current.questionProgress,
          [question.id]: recordAttempt(
            current.questionProgress[question.id],
            submittedAnswer,
            correct,
            'practice',
            now,
          ),
        },
        updatedAt: now,
      }))
      clearPracticeDraft(paper, question.id)
      if (mountedRef.current) {
        setLocalResults((results) => ({
          ...results,
          [question.id]: { correct, selected: submittedAnswer },
        }))
      }
    } catch {
      markPracticeDraftFailed(
        paper,
        question.id,
        '本题保存失败，请检查网络后重试。',
      )
    } finally {
      if (mountedRef.current) {
        setSubmitting(false)
      }
    }
  }

  return (
    <div className="practice-page">
      {paperHeader}
      {cloudErrorBanner}
      <ProgressBar current={visibleIndex + 1} total={questions.length} />
      <QuestionCard
        question={question}
        selected={selected}
        locked={locked}
        onChange={(answer) => {
          setPracticeDraftSelection(paper, question.id, answer)
        }}
        result={result}
      />

      {saveError !== null ? (
        <p className="practice-save-error" role="alert">{saveError}</p>
      ) : null}

      <div className="practice-actions">
        <button
          className="button button--secondary"
          type="button"
          disabled={visibleIndex === 0 || navigationLocked}
          onClick={() => {
            setVisibleIndex((index) => Math.max(0, (index ?? 1) - 1))
          }}
        >
          上一题
        </button>

        {result !== undefined ? (
          <button
            className="button button--primary"
            type="button"
            onClick={() => {
              setVisibleIndex(nextIndex)
            }}
          >
            {nextIndex === questions.length ? '完成本套' : '下一题'}
          </button>
        ) : (
          <button
            className="button button--primary"
            type="button"
            disabled={selected.length === 0 || navigationLocked || savePending}
            onClick={() => void submitAnswer()}
          >
            {submitting || savePending
              ? '正在保存…'
              : saveError === null
                ? '确认答案'
                : '重新保存'}
          </button>
        )}
      </div>

      <PracticeHomeLink disabled={navigationLocked} />
    </div>
  )
}

function InvalidPaperView() {
  return (
    <section className="placeholder-page">
      <p>套卷范围为 1–10</p>
      <h2>套卷不存在</h2>
      <p>请返回首页，或从练习页选择第 1 至第 10 套。</p>
      <Link className="button button--secondary" to="/">返回首页</Link>
    </section>
  )
}

function PracticeHomeLink({ disabled, button = false }: { disabled: boolean; button?: boolean }) {
  const className = button ? 'button button--primary' : 'practice-home-link'
  if (disabled) {
    return (
      <span className={`${className} navigation-link--disabled`} role="link" aria-disabled="true">
        返回首页
      </span>
    )
  }
  return <Link className={className} to="/">返回首页</Link>
}

function parsePaperId(paperId: string | undefined): number | null {
  if (paperId === undefined || !/^(?:[1-9]|10)$/.test(paperId)) {
    return null
  }
  return Number(paperId)
}

function asError(reason: unknown): Error {
  return reason instanceof Error ? reason : new Error(String(reason))
}

function hasPracticeSnapshot(
  progress: ReturnType<typeof recordAttempt> | undefined,
): progress is ReturnType<typeof recordAttempt> & {
  lastPracticeAnswer: string[]
  lastPracticeCorrect: boolean
} {
  return (
    progress !== undefined &&
    progress.lastPracticeAnswer !== null &&
    progress.lastPracticeCorrect !== null
  )
}
