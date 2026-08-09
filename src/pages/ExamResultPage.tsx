import { useEffect } from 'react'
import { Link, useParams } from 'react-router-dom'
import ErrorView from '../components/ErrorView'
import LoadingView from '../components/LoadingView'
import type { QuestionType } from '../domain/types'
import { useStudy } from '../state/StudyProvider'
import { clearExamSubmissionResult } from '../state/examDraftStore'

const labels: Record<QuestionType, string> = { single: '单选题', multiple: '多选题', judgment: '判断题' }

export default function ExamResultPage() {
  const { resultId } = useParams()
  const { loaded, error, state, reload } = useStudy()
  const result = resultId === undefined
    ? undefined
    : state?.examHistory.find(({ id }) => id === resultId)
  useEffect(() => {
    if (result !== undefined) clearExamSubmissionResult(result.id)
  }, [result])
  if (!loaded) return error ? <ErrorView error={error} onRetry={reload} /> : <LoadingView />
  if (state === null) return <ErrorView error={new Error('云端学习进度为空，请重新加载。')} onRetry={reload} />
  if (result === undefined) return <section className="placeholder-page"><p>结果不可用</p><h2>未找到考试结果</h2><p>该结果不存在，或尚未成功保存到云端。</p><Link className="button button--secondary" to="/exam">返回模拟考试</Link></section>

  return (
    <div className="exam-result-page">
      <header className="exam-result-hero"><p>第 {result.paper} 套 · 已交卷</p><h1>考试结果</h1><strong>{result.percentage}%</strong><span>答对 {result.correct} / {result.total} 题，已作答 {result.answered} 题</span></header>
      <section className="exam-result-types" aria-labelledby="type-stats-heading"><h2 id="type-stats-heading">题型统计</h2>
        {(['single', 'multiple', 'judgment'] as const).map((type) => <div key={type}><strong>{labels[type]}</strong><span>{result.perType[type].correct}/{result.perType[type].total}</span><span>{result.perType[type].percentage}%</span></div>)}
      </section>
      <section className="exam-result-wrong" aria-labelledby="wrong-heading"><h2 id="wrong-heading">错题与未答题</h2>
        {result.wrongQuestionIds.length === 0 ? <p>本次全部答对。</p> : <ul>{result.wrongQuestionIds.map((id, index) => <li key={id}><Link to={`/wrong-answers?questionId=${encodeURIComponent(id)}`}>查看错题 {index + 1}</Link></li>)}</ul>}
      </section>
      <Link className="button button--primary" to="/exam">再考一套</Link>
    </div>
  )
}
