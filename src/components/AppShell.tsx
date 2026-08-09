import { useEffect, useRef, type ReactNode } from 'react'
import { NavLink, useLocation } from 'react-router-dom'

interface AppShellProps {
  children: ReactNode
}

const navItems = [
  { to: '/', label: '首页', end: true },
  { to: '/practice/1', label: '练习', end: false },
  { to: '/exam', label: '模考', end: false },
  { to: '/wrong-answers', label: '错题', end: false },
  { to: '/settings', label: '设置', end: false },
]

export default function AppShell({ children }: AppShellProps) {
  const { pathname } = useLocation()
  const mainRef = useRef<HTMLElement>(null)

  useEffect(() => {
    mainRef.current?.focus({ preventScroll: true })
  }, [pathname])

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
        {children}
      </main>

      <nav className="bottom-nav" aria-label="主要导航">
        {navItems.map((item) => (
          <NavLink
            key={item.to}
            to={item.to}
            end={item.end}
            className={({ isActive }) => (isActive ? 'active' : undefined)}
          >
            {item.label}
          </NavLink>
        ))}
      </nav>
    </div>
  )
}
