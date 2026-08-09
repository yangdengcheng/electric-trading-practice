import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type Ref } from 'react'
import { useSearchParams } from 'react-router-dom'
import ErrorView from '../components/ErrorView'
import LoadingView from '../components/LoadingView'
import QuestionCard from '../components/QuestionCard'
import { loadQuestionBank } from '../data/questionBank'
import { isCorrect } from '../domain/grading'
import type { Question, QuestionProgress, QuestionType } from '../domain/types'
import { recordAttempt } from '../domain/wrongAnswers'
import { useStudy } from '../state/StudyProvider'
import {
  clearWrongBookDraft,
  getWrongBookDraftEntries,
  getWrongBookDraftStoreRevision,
  getWrongBookDraft,
  hasPendingWrongBookDrafts,
  markWrongBookDraftFailed,
  markWrongBookDraftPending,
  setWrongBookDraftSelection,
  subscribeWrongBookDraftStore,
} from '../state/wrongBookDraftStore'

type PageMode = 'view' | 'review'
type TypeFilter = 'all' | QuestionType

interface SavedReviewResult {
  questionId: string
  selected: string[]
  correct: boolean
  progress: QuestionProgress
}

const typeLabels: Record<QuestionType, string> = {
  single: '单选题',
  multiple: '多选题',
  judgment: '判断题',
}

export default function WrongAnswersPage() {
  const { loaded, saving, error, state, reload, update } = useStudy()
  const [questions, setQuestions] = useState<Question[] | null>(null)
  const [questionError, setQuestionError] = useState<Error | null>(null)
  const [loadAttempt, setLoadAttempt] = useState(0)
  const [paperFilter, setPaperFilter] = useState('all')
  const [typeFilter, setTypeFilter] = useState<TypeFilter>('all')
  const [mode, setMode] = useState<PageMode>('view')
  const [activeId, setActiveId] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const [result, setResult] = useState<SavedReviewResult | null>(null)
  const mountedRef = useRef(false)
  const questionHeadingRef = useRef<HTMLHeadingElement>(null)
  const previousResolvedIdRef = useRef<string | null>(null)
  const lastRequestedQuestionIdRef = useRef<string | null | undefined>(undefined)
  const [searchParams, setSearchParams] = useSearchParams()
  const requestedQuestionId = searchParams.get('questionId')
  const wrongBookDraftRevision = useSyncExternalStore(
    subscribeWrongBookDraftStore,
    getWrongBookDraftStoreRevision,
    getWrongBookDraftStoreRevision,
  )
  const anyWrongBookPending = hasPendingWrongBookDrafts()
  const pageLocked = submitting || saving || anyWrongBookPending

  useEffect(() => {
    mountedRef.current = true
    return () => { mountedRef.current = false }
  }, [])

  useEffect(() => {
    let active = true
    setQuestions(null)
    setQuestionError(null)
    void loadQuestionBank()
      .then((bank) => { if (active) setQuestions(bank) })
      .catch((reason: unknown) => { if (active) setQuestionError(asError(reason)) })
    return () => { active = false }
  }, [loadAttempt])

  const wrongQuestions = useMemo(() => {
    if (questions === null || state === null) return []
    return questions.filter(({ id }) => state.questionProgress[id]?.isWrong === true)
  }, [questions, state])
  const unavailableWrongCount = state === null ? 0 : Math.max(
    0,
    Object.values(state.questionProgress).filter(({ isWrong }) => isWrong).length
      - wrongQuestions.length,
  )

  const filteredQuestions = useMemo(
    () => wrongQuestions.filter((question) => (
      (paperFilter === 'all' || question.paper === Number(paperFilter))
      && (typeFilter === 'all' || question.type === typeFilter)
    )),
    [paperFilter, typeFilter, wrongQuestions],
  )
  const resolvedActiveQuestion = filteredQuestions.find(({ id }) => id === activeId)
    ?? filteredQuestions[0]
  const resolvedActiveId = resolvedActiveQuestion?.id ?? null
  const draft = useSyncExternalStore(
    subscribeWrongBookDraftStore,
    () => resolvedActiveId === null ? undefined : getWrongBookDraft(resolvedActiveId),
    () => undefined,
  )
  const currentSelected = draft?.selected ?? []
  const currentSaveError = draft?.status === 'failed' ? draft.saveError : null

  useEffect(() => {
    if (questions === null || state === null) return
    const availableQuestionIds = new Set(questions.map(({ id }) => id))
    for (const [questionId, candidate] of getWrongBookDraftEntries()) {
      if (candidate.status === 'pending') continue
      const progress = state.questionProgress[questionId]
      if (
        !availableQuestionIds.has(questionId)
        || progress?.isWrong !== true
        || progress.updatedAt !== candidate.baseProgressUpdatedAt
      ) clearWrongBookDraft(questionId)
    }
  }, [questions, state, wrongBookDraftRevision])

  useEffect(() => {
    if (questions === null || state === null) return
    if (lastRequestedQuestionIdRef.current !== requestedQuestionId) {
      lastRequestedQuestionIdRef.current = requestedQuestionId
      setResult(null)
      if (requestedQuestionId !== null) {
        const requested = wrongQuestions.find(({ id }) => id === requestedQuestionId)
        if (requested !== undefined) {
          setActiveId(requested.id)
          setPaperFilter('all')
          setTypeFilter('all')
        }
        return
      }
    }
    if (!filteredQuestions.some(({ id }) => id === activeId)) {
      setActiveId(filteredQuestions[0]?.id ?? null)
    }
  }, [activeId, filteredQuestions, questions, requestedQuestionId, state, wrongQuestions])

  useEffect(() => {
    if (resolvedActiveId !== null && previousResolvedIdRef.current !== resolvedActiveId) {
      previousResolvedIdRef.current = resolvedActiveId
      questionHeadingRef.current?.focus({ preventScroll: true })
    }
  }, [resolvedActiveId])

  if (!loaded) return error ? <ErrorView error={error} onRetry={reload} /> : <LoadingView />
  if (state === null) return <ErrorView error={new Error('云端学习进度为空，请重新加载。')} onRetry={reload} />
  if (questionError !== null) {
    return (
      <section className="state-view error-view" role="alert">
        <div><h2>题库加载失败</h2><p>{questionError.message}</p></div>
        <button className="button button--secondary" type="button" onClick={() => setLoadAttempt((value) => value + 1)}>
          重新加载题库
        </button>
      </section>
    )
  }
  if (questions === null) return <LoadingView message="正在加载错题…" />

  const masteredResult = result?.progress.isWrong === false ? result : null
  if (masteredResult !== null) {
    return (
      <section className="wrong-book-mastered">
        <p>复习完成</p>
        <h1>已掌握这道错题</h1>
        <strong>连续答对 2/2</strong>
        <p>题目已根据学习进度自动移出错题集。</p>
        <button className="button button--primary" type="button" onClick={() => {
          setSearchParams({}, { replace: true })
          setResult(null)
          setActiveId(filteredQuestions[0]?.id ?? null)
        }}>继续复习错题</button>
      </section>
    )
  }

  if (requestedQuestionId !== null && !wrongQuestions.some(({ id }) => id === requestedQuestionId)) {
    return (
      <section className="placeholder-page">
        <p>定位结果</p>
        <h2>该错题已掌握或不存在</h2>
        <p>题目可能已经移出错题集，或链接中的题目编号无效。</p>
      </section>
    )
  }

  return (
    <div className="wrong-book-page">
      <header className="wrong-book-header">
        <div><p>薄弱项巩固</p><h1>错题集</h1></div>
        <strong>共 {filteredQuestions.length} 道错题</strong>
      </header>

      {unavailableWrongCount > 0 ? (
        <p className="practice-cloud-error" role="status">
          有 {unavailableWrongCount} 道错题暂无法从当前题库显示
        </p>
      ) : null}

      <section className="wrong-book-filters" aria-label="错题筛选">
        <label><span>套卷</span><select aria-label="按套卷筛选" value={paperFilter} disabled={pageLocked} onChange={(event) => {
          clearLocalQuestionState()
          setPaperFilter(event.target.value)
        }}>
          <option value="all">全部套卷</option>
          {Array.from({ length: 10 }, (_, index) => index + 1).map((paper) => <option key={paper} value={paper}>第 {paper} 套</option>)}
        </select></label>
        <label><span>题型</span><select aria-label="按题型筛选" value={typeFilter} disabled={pageLocked} onChange={(event) => {
          clearLocalQuestionState()
          setTypeFilter(event.target.value as TypeFilter)
        }}>
          <option value="all">全部题型</option>
          {Object.entries(typeLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select></label>
      </section>

      <div className="wrong-book-mode" role="group" aria-label="学习模式">
        <button type="button" aria-pressed={mode === 'view'} disabled={pageLocked} onClick={() => changeMode('view')}>查看模式</button>
        <button type="button" aria-pressed={mode === 'review'} disabled={pageLocked} onClick={() => changeMode('review')}>复习模式</button>
      </div>

      {wrongQuestions.length === 0 && unavailableWrongCount === 0 ? (
        <section className="wrong-book-empty"><h2>暂无错题</h2><p>新的错题会根据练习和模考进度自动出现在这里。</p></section>
      ) : wrongQuestions.length === 0 ? null : filteredQuestions.length === 0 ? (
        <p className="wrong-book-filter-empty" role="status">当前筛选下没有错题</p>
      ) : resolvedActiveQuestion === undefined || resolvedActiveId === null ? <LoadingView message="正在定位错题…" /> : (
        <WrongQuestion
          question={resolvedActiveQuestion}
          progress={state.questionProgress[resolvedActiveId]!}
          mode={mode}
          selected={currentSelected}
          result={result?.questionId === resolvedActiveId ? result : null}
          locked={pageLocked}
          saveError={currentSaveError}
          onSelection={(answer) => {
            setWrongBookDraftSelection(
              resolvedActiveId,
              answer,
              state.questionProgress[resolvedActiveId]!.updatedAt,
            )
          }}
          onSubmit={() => void submitAnswer(resolvedActiveQuestion)}
          onRetry={() => void submitAnswer(resolvedActiveQuestion)}
          onRepeat={() => setResult(null)}
          headingRef={questionHeadingRef}
        />
      )}

      {filteredQuestions.length > 0 ? (
        <WrongBookNavigation
          activeIndex={Math.max(0, filteredQuestions.findIndex(({ id }) => id === resolvedActiveId))}
          count={filteredQuestions.length}
          locked={pageLocked}
          onNavigate={(index) => {
            setActiveId(filteredQuestions[index]?.id ?? filteredQuestions[0]?.id ?? null)
            setResult(null)
          }}
        />
      ) : null}
    </div>
  )

  function changeMode(nextMode: PageMode) {
    setMode(nextMode)
    clearLocalQuestionState()
  }

  function clearLocalQuestionState() {
    setResult(null)
  }

  async function submitAnswer(question: Question) {
    if (currentSelected.length === 0 || pageLocked || result !== null) return
    const submitted = [...currentSelected]
    const correct = isCorrect(submitted, question.answer)
    const now = new Date().toISOString()
    let savedProgress: QuestionProgress | undefined
    setSubmitting(true)
    markWrongBookDraftPending(question.id)
    try {
      await update((current) => {
        savedProgress = recordAttempt(current.questionProgress[question.id], submitted, correct, 'wrong-book', now)
        return {
          ...current,
          questionProgress: { ...current.questionProgress, [question.id]: savedProgress },
          updatedAt: now,
        }
      })
      if (savedProgress !== undefined) {
        clearWrongBookDraft(question.id)
        if (mountedRef.current) {
          setResult({ questionId: question.id, selected: submitted, correct, progress: savedProgress })
        }
      }
    } catch {
      const message = '本题保存失败，请检查网络后重试。'
      markWrongBookDraftFailed(question.id, message)
    } finally {
      if (mountedRef.current) setSubmitting(false)
    }
  }
}

interface WrongQuestionProps {
  question: Question
  progress: QuestionProgress
  mode: PageMode
  selected: string[]
  result: SavedReviewResult | null
  locked: boolean
  saveError: string | null
  onSelection: (selected: string[]) => void
  onSubmit: () => void
  onRetry: () => void
  onRepeat: () => void
  headingRef: Ref<HTMLHeadingElement>
}

function WrongQuestion({ question, progress, mode, selected, result, locked, saveError, onSelection, onSubmit, onRetry, onRepeat, headingRef }: WrongQuestionProps) {
  const viewing = mode === 'view'
  const shownSelected = viewing ? progress.lastWrongAnswer ?? [] : result?.selected ?? selected
  const shownProgress = result?.progress ?? progress
  return (
    <section className="wrong-book-question">
      <div className="wrong-book-question__context"><span>第 {question.paper} 套</span><strong>连续答对 {Math.min(2, shownProgress.correctStreak)}/2</strong></div>
      <QuestionCard question={question} selected={shownSelected} locked={viewing || locked || result !== null} onChange={onSelection} result={result === null ? undefined : { correct: result.correct }} headingRef={headingRef} />
      {viewing ? <div className="wrong-book-answer-summary"><span>本人上次错误答案：{formatAnswer(question, progress.lastWrongAnswer)}</span><span>正确答案：{formatAnswer(question, question.answer)}</span></div> : null}
      {saveError !== null ? <p className="practice-save-error" role="alert">{saveError}</p> : null}
      {!viewing ? (
        result !== null ? <button className="button button--primary wrong-book-submit" type="button" onClick={onRepeat}>再答一次</button> :
          <button className="button button--primary wrong-book-submit" type="button" disabled={selected.length === 0 || locked} onClick={saveError === null ? onSubmit : onRetry}>{locked ? '正在保存…' : saveError === null ? '确认答案' : '重新保存'}</button>
      ) : null}
    </section>
  )
}

function WrongBookNavigation({ activeIndex, count, locked, onNavigate }: {
  activeIndex: number
  count: number
  locked: boolean
  onNavigate: (index: number) => void
}) {
  return (
    <nav className="practice-actions" aria-label="错题导航">
      <button className="button button--secondary" type="button" disabled={locked || activeIndex === 0} onClick={() => onNavigate(activeIndex - 1)}>上一题</button>
      <button className="button button--secondary" type="button" disabled={locked || activeIndex >= count - 1} onClick={() => onNavigate(activeIndex + 1)}>下一题</button>
    </nav>
  )
}

function formatAnswer(question: Question, answer: string[] | null) {
  if (answer === null || answer.length === 0) return '未作答'
  return answer.map((key) => {
    const option = question.options.find((candidate) => candidate.key === key)
    return option === undefined ? key : `${key}：${option.text}`
  }).join('；')
}

function asError(reason: unknown) {
  return reason instanceof Error ? reason : new Error(String(reason))
}
