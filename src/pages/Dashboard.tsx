import { Link } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '../lib/db'
import { Head } from '../ui'
import { BillTable } from './Documents'

export default function Dashboard() {
  const d = useLiveQuery(async () => {
    const [bills, companies] = await Promise.all([db.bills.toArray(), db.companies.count()])
    return { bills, companies }
  })
  if (!d) return null
  const start = new Date().setHours(0, 0, 0, 0)
  const count = (s: string) => d.bills.filter((b) => b.status === s).length
  const stats: [string, number, string][] = [
    ['All documents', d.bills.length, '/documents'],
    ['Created today', d.bills.filter((b) => +new Date(b.createdAt) >= start).length, '/documents'],
    ['Drafts', count('draft'), '/documents?status=draft'],
    ['Waiting for approval', count('submitted'), '/documents?status=submitted'],
    ['Approved', count('approved'), '/documents?status=approved'],
    ['Need correction', count('rejected'), '/documents?status=rejected'],
  ]
  return (
    <>
      <Head title="Dashboard">
        <Link className="btn" to="/bulk">Import data</Link>
        <Link className="btn primary" to="/create">Create document</Link>
      </Head>
      {!d.companies && (
        <div className="card"><h2>Start with your business</h2>
          <p>Add your business name, address, logo and tax settings. They go on every document you create.</p>
          <Link className="btn primary" to="/companies">Add your company</Link></div>
      )}
      <div className="stats">{stats.map(([l, n, to]) => <Link key={l} className="stat" to={to}><b>{n}</b><span>{l}</span></Link>)}</div>
      <div className="card"><h2>Recent documents</h2>
        {d.bills.length
          ? <BillTable bills={d.bills.toSorted((a, b) => b.updatedAt.localeCompare(a.updatedAt)).slice(0, 8)} />
          : <p className="muted">Documents you create will appear here.</p>}
      </div>
    </>
  )
}
