import { Link, Route, Routes } from 'react-router-dom'
import AppShell from './components/AppShell'
import type { StudyRepository } from './data/studyRepository'
import HomePage from './pages/HomePage'
import PracticePage from './pages/PracticePage'
import { StudyProvider } from './state/StudyProvider'

interface AppProps {
  repository?: StudyRepository
}

const placeholders = {
  exam: '模拟考试',
  examResult: '考试结果',
  wrongAnswers: '错题本',
  settings: '设置',
}

export default function App({ repository }: AppProps) {
  return (
    <StudyProvider repository={repository}>
      <AppShell>
        <Routes>
          <Route path="/" element={<HomePage />} />
          <Route path="/practice" element={<PracticePage />} />
          <Route path="/practice/:paperId" element={<PracticePage />} />
          <Route path="/exam" element={<PlaceholderPage title={placeholders.exam} />} />
          <Route path="/exam/:paperId" element={<PlaceholderPage title={placeholders.exam} />} />
          <Route
            path="/exam-result/:resultId"
            element={<PlaceholderPage title={placeholders.examResult} />}
          />
          <Route
            path="/wrong-answers"
            element={<PlaceholderPage title={placeholders.wrongAnswers} />}
          />
          <Route path="/settings" element={<PlaceholderPage title={placeholders.settings} />} />
          <Route path="*" element={<NotFoundPage />} />
        </Routes>
      </AppShell>
    </StudyProvider>
  )
}

function NotFoundPage() {
  return (
    <section className="placeholder-page">
      <p>404</p>
      <h2>页面未找到</h2>
      <p>你访问的页面不存在或已被移动。</p>
      <Link className="button button--secondary" to="/">
        返回首页
      </Link>
    </section>
  )
}

function PlaceholderPage({ title }: { title: string }) {
  return (
    <section className="placeholder-page">
      <p>功能建设中</p>
      <h2>{title}</h2>
      <p>此页面将在后续任务中接入正式功能。</p>
    </section>
  )
}
