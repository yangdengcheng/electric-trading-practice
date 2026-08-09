import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import ErrorView from '../components/ErrorView'
import LoadingView from '../components/LoadingView'
import { getPaperQuestions, loadQuestionBank } from '../data/questionBank'
import { createExamDraftInExpectedSlot } from '../domain/exam'
import { useStudy } from '../state/StudyProvider'
import { clearExamPaperEphemeral } from '../state/examDraftStore'

export default function ExamSetupPage() {
  const navigate = useNavigate()
  const { loaded, saving, error, state, reload, update } = useStudy()
  const [paper, setPaper] = useState(1)
  const [starting, setStarting] = useState(false)
  const [startError, setStartError] = useState<string | null>(null)
  const mountedRef = useRef(true)
  const requestGenerationRef = useRef(0)

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      requestGenerationRef.current += 1
    }
  }, [])

  if (!loaded) return error ? <ErrorView error={error} onRetry={reload} /> : <LoadingView />
  if (state === null) return <ErrorView error={new Error('云端学习进度为空，请重新加载。')} onRetry={reload} />

  const selectedDraft = state.examDrafts[String(paper)]

  const begin = async (replacing = false) => {
    if (selectedDraft !== undefined && !replacing) {
      navigate(`/exam/${paper}`)
      return
    }
    if (
      selectedDraft !== undefined &&
      !window.confirm(`重新开始第 ${paper} 套将放弃原有答题进度，确定继续吗？`)
    ) {
      return
    }
    const requestGeneration = ++requestGenerationRef.current
    const expectedDraftId = selectedDraft?.id ?? null
    const isCurrentRequest = () => (
      mountedRef.current && requestGenerationRef.current === requestGeneration
    )
    setStarting(true)
    setStartError(null)
    try {
      const questions = getPaperQuestions(await loadQuestionBank(), paper)
      if (questions.length === 0) throw new Error(`第 ${paper} 套没有可考试的题目。`)
      const now = new Date().toISOString()
      const id = globalThis.crypto.randomUUID()
      const nextDraft = {
        id,
        paper,
        questionIds: questions.map(({ id: questionId }) => questionId),
        answers: {},
        answerMutations: {},
        startedAt: now,
        updatedAt: now,
      }
      await update((current) => createExamDraftInExpectedSlot(current, {
        paper,
        expectedDraftId,
        draft: nextDraft,
      }))
      if (!isCurrentRequest()) return
      clearExamPaperEphemeral(paper)
      navigate(`/exam/${paper}`)
    } catch (reason) {
      if (isCurrentRequest()) setStartError(asError(reason).message)
    } finally {
      if (isCurrentRequest()) setStarting(false)
    }
  }

  const reloadCloudDrafts = async () => {
    try {
      await reload()
      if (mountedRef.current) setStartError(null)
    } catch {
      // StudyProvider exposes the reload error and keeps the previous snapshot.
    }
  }

  return (
    <div className="exam-setup-page">
      <header className="practice-header"><div><p>不限时 · 整套作答</p><h1>模拟考试</h1></div></header>
      {error ? <div className="practice-cloud-error" role="alert"><span>{error.message}</span><button className="button button--secondary" type="button" onClick={() => void reloadCloudDrafts()}>重新加载云端草稿</button></div> : null}
      <section className="exam-setup-card" aria-labelledby="exam-paper-heading">
        <h2 id="exam-paper-heading">选择一套样题</h2>
        <label className="paper-switcher exam-paper-select"><span>选择套卷</span>
          <select aria-label="选择套卷" value={paper} disabled={starting || saving} onChange={(event) => setPaper(Number(event.target.value))}>
            {Array.from({ length: 10 }, (_, index) => index + 1).map((value) => <option key={value} value={value}>第 {value} 套</option>)}
          </select>
        </label>
        {startError ? <p className="practice-save-error" role="alert">{startError}</p> : null}
        {selectedDraft === undefined ? (
          <button className="button button--primary" type="button" disabled={starting || saving} onClick={() => void begin()}>{starting ? '正在创建…' : '开始模拟考试'}</button>
        ) : (
          <div className="exam-setup-actions">
            <Link className="button button--primary" to={`/exam/${paper}`}>继续第 {paper} 套考试</Link>
            <button className="button button--secondary" type="button" disabled={starting || saving} onClick={() => void begin(true)}>{starting ? '正在重新创建…' : `重新开始第 ${paper} 套`}</button>
          </div>
        )}
      </section>
      {Object.values(state.examDrafts).length > 0 ? (
        <section className="exam-drafts" aria-labelledby="drafts-heading"><h2 id="drafts-heading">未完成的考试</h2>
          {Object.values(state.examDrafts).sort((a, b) => a.paper - b.paper).map((draft) => {
            const answered = Object.values(draft.answers).filter((answer) => answer.length > 0).length
            return <Link className="entry-card" key={draft.id} to={`/exam/${draft.paper}`}>继续第 {draft.paper} 套（已答 {answered}/{draft.questionIds.length}）</Link>
          })}
        </section>
      ) : null}
    </div>
  )
}

function asError(reason: unknown) { return reason instanceof Error ? reason : new Error(String(reason)) }
