import { Link } from 'react-router-dom'
import ErrorView from '../components/ErrorView'
import LoadingView from '../components/LoadingView'
import type { ExamDraft, PracticeCursor, StudyState } from '../domain/types'
import { useStudy } from '../state/StudyProvider'

interface ContinueAction {
  label: string
  to: string
  eyebrow: string
}

export default function HomePage() {
  const { loaded, error, state, reload } = useStudy()

  if (!loaded) {
    return error ? <ErrorView error={error} onRetry={reload} /> : <LoadingView />
  }

  if (state === null) {
    return (
      <ErrorView
        error={new Error('云端学习进度为空，请重新加载。')}
        onRetry={reload}
      />
    )
  }

  const action = getContinueAction(state)
  const summary = getProgressSummary(state)

  return (
    <div className="home-page">
      {error ? (
        <ErrorView error={error} onRetry={reload} retryLabel="重新同步" compact />
      ) : null}

      <section className="hero-card" aria-labelledby="continue-heading">
        <p>{action.eyebrow}</p>
        <h2 id="continue-heading">今天继续稳稳进步</h2>
        <Link className="button button--primary" to={action.to}>
          {action.label}
        </Link>
      </section>

      <section aria-labelledby="study-entries-heading">
        <div className="section-heading">
          <div>
            <p>快速开始</p>
            <h2 id="study-entries-heading">学习入口</h2>
          </div>
        </div>
        <div className="entry-grid">
          <Link className="entry-card" to="/practice/1">
            <strong>选择套卷练习</strong>
            <span>按自己的节奏逐题巩固</span>
          </Link>
          <Link className="entry-card" to="/exam">
            <strong>模拟考试</strong>
            <span>完成整套无计时测试</span>
          </Link>
          <Link className="entry-card" to="/wrong-answers">
            <strong>错题本</strong>
            <span>集中处理尚未掌握的题目</span>
          </Link>
          <a className="entry-card" href="#overview">
            <strong>学习概览</strong>
            <span>查看云端累计学习记录</span>
          </a>
        </div>
      </section>

      <section className="overview-card" id="overview" aria-labelledby="overview-heading">
        <div className="section-heading">
          <div>
            <p>云端进度</p>
            <h2 id="overview-heading">学习概览</h2>
          </div>
        </div>
        <dl className="progress-grid">
          <div>
            <dt>已练习</dt>
            <dd>已练 {summary.studied} 题</dd>
          </div>
          <div>
            <dt>作答次数</dt>
            <dd>累计作答 {summary.attempts} 次</dd>
          </div>
          <div>
            <dt>累计正确率</dt>
            <dd>正确率 {summary.correctRate}%</dd>
          </div>
          <div>
            <dt>待巩固</dt>
            <dd>错题 {summary.wrong} 道</dd>
          </div>
        </dl>
      </section>
    </div>
  )
}

function getContinueAction(state: StudyState): ContinueAction {
  const practice = newestValue(Object.values(state.practiceByPaper))
  const exam = newestValue(Object.values(state.examDrafts))

  if (exam !== undefined && (practice === undefined || isAtLeastAsNew(exam, practice))) {
    return examAction(exam)
  }
  if (practice !== undefined) {
    return practiceAction(practice)
  }
  return {
    label: '开始第 1 套',
    to: '/practice/1',
    eyebrow: '还没有学习记录，从第一套开始吧',
  }
}

function practiceAction(cursor: PracticeCursor): ContinueAction {
  if (cursor.currentQuestionIndex >= cursor.questionIds.length) {
    return {
      label: `查看第 ${cursor.paper} 套完成情况`,
      to: `/practice/${cursor.paper}`,
      eyebrow: `第 ${cursor.paper} 套已完成`,
    }
  }
  return {
    label: `继续第 ${cursor.paper} 套 · 第 ${cursor.currentQuestionIndex + 1} 题`,
    to: `/practice/${cursor.paper}`,
    eyebrow: '继续上次练习',
  }
}

function examAction(draft: ExamDraft): ContinueAction {
  const answered = Object.values(draft.answers).filter((answer) => answer.length > 0).length
  return {
    label: `继续第 ${draft.paper} 套模拟考试 · 已答 ${answered}/${draft.questionIds.length} 题`,
    to: `/exam/${draft.paper}`,
    eyebrow: '有一场模拟考试还未交卷',
  }
}

function newestValue<T extends { updatedAt: string }>(values: T[]): T | undefined {
  return values.reduce<T | undefined>((newest, value) => {
    if (newest === undefined || isAtLeastAsNew(value, newest)) {
      return value
    }
    return newest
  }, undefined)
}

function isAtLeastAsNew(left: { updatedAt: string }, right: { updatedAt: string }) {
  return Date.parse(left.updatedAt) >= Date.parse(right.updatedAt)
}

function getProgressSummary(state: StudyState) {
  const progress = Object.values(state.questionProgress).filter((item) => item.attempts > 0)
  const attempts = progress.reduce((total, item) => total + item.attempts, 0)
  const correct = progress.reduce((total, item) => total + item.correctAttempts, 0)

  return {
    studied: progress.length,
    attempts,
    correctRate: attempts === 0 ? 0 : Math.round((correct / attempts) * 100),
    wrong: progress.filter((item) => item.isWrong).length,
  }
}
