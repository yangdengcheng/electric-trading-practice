import { NavLink } from 'react-router-dom'
import type { ReactNode } from 'react'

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
  return (
    <div className="app-shell">
      <header className="product-header">
        <div>
          <p className="product-kicker">高级工 · 云端同步</p>
          <h1>电力交易员背题</h1>
        </div>
        <span className="sync-badge" aria-label="同步码 YDC">
          YDC
        </span>
      </header>

      <main className="app-content">{children}</main>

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
