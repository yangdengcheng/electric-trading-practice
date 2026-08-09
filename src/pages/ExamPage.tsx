import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import ErrorView from '../components/ErrorView'
import LoadingView from '../components/LoadingView'
import ProgressBar from '../components/ProgressBar'
import QuestionCard from '../components/QuestionCard'
import { getPaperQuestions, loadQuestionBank } from '../data/questionBank'
import { finalizeExam, updateExamDraftAnswer } from '../domain/exam'
import type { Question } from '../domain/types'
import { useStudy } from '../state/StudyProvider'
import {
  clearExamAnswerDraft,
  clearExamDraftInstance,
  getExamAnswerDraft,
  getLatestExamSubmissionDraft,
  getExamSubmissionDraft,
  markExamAnswerFailed,
  markExamSubmissionFinished,
  setExamAnswerPending,
  setExamSubmissionPending,
  subscribeExamDraftStore,
} from '../state/examDraftStore'

export default function ExamPage() {
  const paperId = useParams().paperId
  const paper = paperId !== undefined && /^(?:[1-9]|10)$/.test(paperId) ? Number(paperId) : null
  if (paper === null) return <InvalidPaper />
  return <PaperExam key={paper} paper={paper} />
}

function PaperExam({ paper }: { paper: number }) {
  const navigate = useNavigate()
  const { loaded, saving, error, state, reload, update } = useStudy()
  const [questions, setQuestions] = useState<Question[] | null>(null)
  const [bankError, setBankError] = useState<Error | null>(null)
  const [index, setIndex] = useState(0)
  const questionHeadingRef = useRef<HTMLHeadingElement>(null)
  const previousIndexRef = useRef(0)
  const question = questions?.[index]
  const localDraft = useSyncExternalStore(
    subscribeExamDraftStore,
    () => {
      const currentDraft = state?.examDrafts[String(paper)]
      return question === undefined || currentDraft === undefined
        ? undefined
        : getExamAnswerDraft(paper, currentDraft.id, question.id)
    },
    () => undefined,
  )
  const examDraft = state?.examDrafts[String(paper)]
  const submission = useSyncExternalStore(
    subscribeExamDraftStore,
    () => examDraft === undefined
      ? getLatestExamSubmissionDraft(paper)
      : getExamSubmissionDraft(paper, examDraft.id),
    () => undefined,
  )
  const submitting = submission?.status === 'pending'

  useEffect(() => {
    if (submission?.status === 'succeeded'
      && state?.examHistory.some(({ id }) => id === submission.resultId)) {
      navigate(`/exam-result/${submission.resultId}`, { replace: true })
    }
  }, [navigate, state?.examHistory, submission])

  useEffect(() => {
    let active = true
    void loadQuestionBank().then((bank) => {
      if (active) setQuestions(getPaperQuestions(bank, paper))
    }).catch((reason: unknown) => { if (active) setBankError(asError(reason)) })
    return () => { active = false }
  }, [paper])

  useEffect(() => {
    if (previousIndexRef.current !== index) {
      previousIndexRef.current = index
      questionHeadingRef.current?.focus({ preventScroll: true })
    }
  }, [index])

  if (!loaded) return error ? <ErrorView error={error} onRetry={reload} /> : <LoadingView />
  if (state === null) return <ErrorView error={new Error('云端学习进度为空，请重新加载。')} onRetry={reload} />
  if (bankError !== null) return <ErrorView error={bankError} onRetry={() => window.location.reload()} />
  if (questions === null) return <LoadingView message="正在加载考试题目…" />
  const draft = state.examDrafts[String(paper)]
  if (draft === undefined) return <MissingDraft paper={paper} />
  if (questions.length === 0 || !sameIds(draft.questionIds, questions.map(({ id }) => id))) {
    return <ErrorView error={new Error('考试草稿与当前题库不匹配，请返回重新开始。')} onRetry={reload} />
  }

  const current = questions[index]!
  const answer = localDraft?.answer ?? draft.answers[current.id] ?? []
  const answerBlocked = localDraft !== undefined || submitting || saving
  const answered = draft.questionIds.filter((id) => (draft.answers[id]?.length ?? 0) > 0).length
  const unanswered = questions.length - answered

  const saveAnswer = async (selected: string[], retry = false) => {
    if ((!retry && answerBlocked) || submitting || saving) return
    const now = new Date().toISOString()
    const mutationToken = globalThis.crypto.randomUUID()
    const previousAnswer = draft.answers[current.id] ?? []
    const savePromise = update((currentState) => updateExamDraftAnswer(currentState, {
      paper,
      draftId: draft.id,
      expectedQuestionIds: draft.questionIds,
      questionId: current.id,
      answer: selected,
      mutation: { updatedAt: now, token: mutationToken },
    }))
    const discard = async () => {
      try {
        await savePromise
      } catch {
        return
      }
      const discardAt = new Date().toISOString()
      const discardToken = globalThis.crypto.randomUUID()
      await update((currentState) => {
        const latest = currentState.examDrafts[String(paper)]
        if (latest === undefined || latest.id !== draft.id) return currentState
        if (latest.answerMutations[current.id]?.token !== mutationToken) return currentState
        const answers = { ...latest.answers }
        if (previousAnswer.length === 0) delete answers[current.id]
        else answers[current.id] = [...previousAnswer]
        return {
          ...currentState,
          examDrafts: {
            ...currentState.examDrafts,
            [String(paper)]: {
              ...latest,
              answers,
              answerMutations: {
                ...latest.answerMutations,
                [current.id]: { updatedAt: discardAt, token: discardToken },
              },
              updatedAt: discardAt,
            },
          },
          updatedAt: discardAt,
        }
      })
    }
    setExamAnswerPending(paper, draft.id, current.id, selected, discard)
    try {
      await savePromise
      if (!getExamAnswerDraft(paper, draft.id, current.id)?.discardRequested) {
        clearExamAnswerDraft(paper, draft.id, current.id)
      }
    } catch (reason) {
      if (!getExamAnswerDraft(paper, draft.id, current.id)?.discardRequested) {
        markExamAnswerFailed(paper, draft.id, current.id, asError(reason).message)
      }
    }
  }

  const submit = async () => {
    if (answerBlocked) return
    if (unanswered > 0 && !window.confirm(`还有 ${unanswered} 题未作答，确定交卷吗？`)) return
    const currentSubmission = submission ?? {
      resultId: globalThis.crypto.randomUUID(),
      submittedAt: new Date().toISOString(),
    }
    const resultId = currentSubmission.resultId
    const now = currentSubmission.submittedAt
    setExamSubmissionPending(paper, draft.id, resultId, now)
    try {
      await update((currentState) => finalizeExam(currentState, {
        paper,
        draftId: draft.id,
        questions,
        resultId,
        submittedAt: now,
      }))
      markExamSubmissionFinished(paper, draft.id, 'succeeded')
    } catch (reason) {
      markExamSubmissionFinished(paper, draft.id, 'failed', asError(reason).message)
    }
  }

  const abandonLocalAnswerAndReload = async () => {
    const oldDraftId = draft.id
    try {
      await reload()
      clearExamDraftInstance(paper, oldDraftId)
    } catch {
      // StudyProvider keeps the previous snapshot and exposes the reload error.
      // The failed local answer remains the navigation lock until retry succeeds.
    }
  }

  return (
    <div className="exam-page">
      <header className="practice-header"><div><p>不限时模拟考试</p><h1>第 {paper} 套</h1></div><strong>已答 {answered} / {questions.length}</strong></header>
      <ProgressBar current={index + 1} total={questions.length} />
      {error ? <div className="practice-cloud-error" role="alert"><span>{error.message}</span><button className="button button--secondary" type="button" onClick={() => localDraft === undefined ? void reload().catch(() => undefined) : void abandonLocalAnswerAndReload()}>{localDraft === undefined ? '重新加载云端草稿' : '放弃未保存答案并加载云端'}</button></div> : null}
      {localDraft?.status === 'failed' ? <div className="practice-save-error" role="alert"><span>{localDraft.error}</span><button className="button button--secondary" type="button" onClick={() => void saveAnswer(localDraft.answer, true)}>重新保存</button></div> : null}
      {submission?.status === 'failed' ? <div className="practice-save-error" role="alert"><span>{submission.error}</span><button className="button button--secondary" type="button" onClick={() => void submit()}>重新交卷</button></div> : null}
      <QuestionCard question={current} selected={answer} locked={answerBlocked} onChange={(selected) => void saveAnswer(selected)} headingRef={questionHeadingRef} />
      <nav className="exam-question-nav" aria-label="题目导航">
        {questions.map((item, itemIndex) => <button className={(draft.answers[item.id]?.length ?? 0) > 0 ? 'answered' : ''} type="button" key={item.id} aria-label={`第 ${itemIndex + 1} 题${(draft.answers[item.id]?.length ?? 0) > 0 ? '，已答' : '，未答'}`} aria-current={itemIndex === index ? 'step' : undefined} disabled={answerBlocked} onClick={() => setIndex(itemIndex)}>{itemIndex + 1}</button>)}
      </nav>
      <div className="practice-actions">
        <button className="button button--secondary" type="button" disabled={index === 0 || answerBlocked} onClick={() => setIndex((value) => value - 1)}>上一题</button>
        <button className="button button--secondary" type="button" disabled={index >= questions.length - 1 || answerBlocked} onClick={() => setIndex((value) => value + 1)}>下一题</button>
      </div>
      <button className="button button--primary exam-submit" type="button" disabled={answerBlocked} onClick={() => void submit()}>{submitting ? '正在交卷…' : `交卷${unanswered > 0 ? `（${unanswered} 题未答）` : ''}`}</button>
    </div>
  )
}

function InvalidPaper() { return <section className="placeholder-page"><p>路由错误</p><h2>套卷不存在</h2><p>请选择第 1 至第 10 套试题。</p><Link className="button button--secondary" to="/exam">返回模拟考试</Link></section> }
function MissingDraft({ paper }: { paper: number }) { return <section className="placeholder-page"><p>没有进行中的考试</p><h2>未找到考试草稿</h2><p>第 {paper} 套尚未开始，或已经交卷。</p><Link className="button button--primary" to="/exam">选择套卷</Link></section> }
function sameIds(left: string[], right: string[]) { return left.length === right.length && left.every((id, index) => id === right[index]) }
function asError(reason: unknown) { return reason instanceof Error ? reason : new Error(String(reason)) }
