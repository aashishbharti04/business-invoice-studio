import { StrictMode, Component, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import { HashRouter, NavLink, Navigate, Route, Routes, useLocation } from 'react-router-dom'
import { Building2, FilePlus2, Files, History, LayoutDashboard, Settings as Cog } from 'lucide-react'
import './styles.css'
import Dashboard from './pages/Dashboard'
import Editor from './pages/Editor'
import Bulk from './pages/Bulk'
import Documents from './pages/Documents'
import DocumentView from './pages/DocumentView'
import Companies from './pages/Companies'
import Settings from './pages/Settings'
import { preloadPdf } from './lib/files'

class Boundary extends Component<{ children: ReactNode }, { error?: Error }> {
  state: { error?: Error } = {}
  static getDerivedStateFromError(error: Error) { return { error } }
  render() {
    if (!this.state.error) return this.props.children
    return (
      <div className="card"><h2>This page hit a problem</h2><p>{this.state.error.message}</p>
        <button onClick={() => location.reload()}>Reload</button></div>
    )
  }
}

const NAV = [
  ['/', 'Dashboard', LayoutDashboard], ['/create', 'Create document', FilePlus2], ['/bulk', 'Bulk import', Files],
  ['/documents', 'Documents', History], ['/companies', 'Companies', Building2], ['/settings', 'Backup & activity', Cog],
] as const

function App() {
  const loc = useLocation()
  return (
    <div className="shell">
      <nav className="side" aria-label="Main">
        <div className="brand">Invoice Studio</div>
        {NAV.map(([to, label, Icon]) => (
          <NavLink key={to} to={to} end={to === '/'}><Icon size={18} aria-hidden /><span>{label}</span></NavLink>
        ))}
      </nav>
      <main>
        <Boundary key={loc.pathname}>
          <Routes>
            <Route path="/" element={<Dashboard />} />
            <Route path="/create" element={<Editor key={loc.search} />} />
            <Route path="/bulk" element={<Bulk />} />
            <Route path="/documents" element={<Documents />} />
            <Route path="/documents/:id" element={<DocumentView />} />
            <Route path="/companies" element={<Companies />} />
            <Route path="/settings" element={<Settings />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </Boundary>
      </main>
    </div>
  )
}

setTimeout(preloadPdf, 1500)

createRoot(document.getElementById('root')!).render(<StrictMode><HashRouter><App /></HashRouter></StrictMode>)
