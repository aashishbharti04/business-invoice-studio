import { useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '../lib/db'
import type { Bill, Status } from '../lib/types'
import { formatMoney } from '../lib/calc'
import { download, toCsv, zipBills } from '../lib/files'
import { ErrorBox, Head, Pill, message } from '../ui'

export const BillTable = ({ bills }: { bills: Bill[] }) => (
  <div className="scroll"><table><thead><tr><th>Number</th><th>Type</th><th>Customer</th><th>Company</th><th>Date</th><th className="num">Total</th><th>Status</th></tr></thead>
    <tbody>{bills.map((b) => (
      <tr key={b.id}><td><Link to={`/documents/${b.id}`}>{b.data.number}</Link></td><td>{b.data.docType[0] + b.data.docType.slice(1).toLowerCase()}</td>
        <td>{b.data.customerName || '—'}</td><td>{b.company.name}</td><td>{b.data.date || '—'}</td>
        <td className="num">{formatMoney(b.total, b.data.currency)}</td><td><Pill status={b.status} /></td></tr>
    ))}</tbody></table></div>
)

export default function Documents() {
  const [params, setParams] = useSearchParams()
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const bills = useLiveQuery(() => db.bills.reverse().toArray())
  if (!bills) return null
  const f = (k: string) => params.get(k) ?? ''
  const setF = (k: string, v: string) => setParams((p) => { if (v) p.set(k, v); else p.delete(k); return p }, { replace: true })
  const q = f('q').toLowerCase()
  const shown = bills.filter((b) =>
    (!q || `${b.data.number} ${b.data.customerName}`.toLowerCase().includes(q)) &&
    (!f('status') || b.status === f('status')) && (!f('company') || b.company.name === f('company')) &&
    (!f('from') || b.data.date >= f('from')) && (!f('to') || b.data.date <= f('to')))
  const names = [...new Set(bills.map((b) => b.company.name))]

  const zip = async () => {
    setError('')
    try { download(await zipBills(shown, (n) => setBusy(`PDF ${n} of ${shown.length}…`)), 'documents.zip') } catch (e) { setError(message(e)) }
    setBusy('')
  }
  const csv = () => download(toCsv([['Number', 'Type', 'Customer', 'Company', 'Date', 'Currency', 'Total', 'Status'],
    ...shown.map((b) => [b.data.number, b.data.docType, b.data.customerName, b.company.name, b.data.date, b.data.currency, b.total, b.status])]), 'documents.csv')

  return (
    <>
      <Head title="Documents">
        <button disabled={!shown.length} onClick={csv}>Export list (CSV)</button>
        <button disabled={!shown.length || !!busy} onClick={zip}>{busy || 'Download PDFs (ZIP)'}</button>
        <Link className="btn primary" to="/create">Create document</Link>
      </Head>
      <ErrorBox text={error} />
      <div className="card"><div className="grid">
        <label>Search<input value={f('q')} placeholder="Number or customer" onChange={(e) => setF('q', e.target.value)} /></label>
        <label>Status<select value={f('status')} onChange={(e) => setF('status', e.target.value)}><option value="">All</option>
          {(['draft', 'submitted', 'approved', 'rejected', 'void'] as Status[]).map((s) => <option key={s} value={s}>{s[0].toUpperCase() + s.slice(1)}</option>)}</select></label>
        <label>Company<select value={f('company')} onChange={(e) => setF('company', e.target.value)}><option value="">All</option>{names.map((n) => <option key={n}>{n}</option>)}</select></label>
        <label>From<input type="date" value={f('from')} onChange={(e) => setF('from', e.target.value)} /></label>
        <label>To<input type="date" value={f('to')} onChange={(e) => setF('to', e.target.value)} /></label>
      </div></div>
      <div className="card">{shown.length ? <BillTable bills={shown} /> : <p className="muted">{bills.length ? 'No documents match these filters.' : 'No documents yet.'}</p>}</div>
    </>
  )
}
