import { useEffect, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { blankDoc, db, isDuplicate, saveDraft } from '../lib/db'
import type { Company, Design, DocData } from '../lib/types'
import { DESIGNS } from '../lib/types'
import { calculate, formatMoney } from '../lib/calc'
import { toDocData, type Parsed } from '../lib/parse'
import { download, readRows, rowsToRecords, toCsv, zipBills } from '../lib/files'
import { validate, type Issue } from '../lib/validate'
import { DropFile, ErrorBox, Head, message } from '../ui'

interface Row { company: Company; data: DocData; issues: Issue[]; source: string; ok: boolean }

const SAMPLE = [
  ['Invoice No', 'Invoice Date', 'Customer', 'Address', 'Description', 'Quantity', 'Rate', 'Tax %'],
  ['INV-101', '2026-12-23', 'Customer A', '10 Example Street', 'Consulting', '2', '5000', '18'],
  ['INV-102', '2026-12-23', 'Customer B', '22 Sample Road', 'Design work', '3', '2500', '18'],
  ['INV-102', '2026-12-23', 'Customer B', '22 Sample Road', 'Printing', '1', '800', '18'],
]

export default function Bulk() {
  const passed = useLocation().state as { records?: Parsed[] } | null
  const companies = useLiveQuery(() => db.companies.toArray())
  const [records, setRecords] = useState<Parsed[]>(passed?.records ?? [])
  const [companyId, setCompanyId] = useState<number>()
  const [design, setDesign] = useState<Design>('Classic')
  const [rows, setRows] = useState<Row[]>([])
  const [error, setError] = useState('')
  const [busy, setBusy] = useState('')
  const [done, setDone] = useState<number[]>()
  const chosen = companies?.find((c) => c.id === companyId) ?? companies?.[0]

  useEffect(() => {
    if (!companies || !chosen || done) return
    let live = true
    void (async () => {
      const seen = new Set<string>()
      const out: Row[] = []
      for (const p of records) {
        const named = p.fields.company?.trim().toLowerCase()
        const match = named ? companies.find((c) => c.name.trim().toLowerCase() === named) : chosen
        const company = match ?? chosen
        const { data, review } = toDocData(p, { ...blankDoc(company), number: '', date: '', design })
        const key = `${company.id}|${data.number.trim().toLowerCase()}`
        const dup = !!data.number && (seen.has(key) || (await isDuplicate(company.id!, data.number)))
        seen.add(key)
        const issues = validate(data, company.name, dup)
        if (!match) issues.unshift({ level: 'error', message: `"${p.fields.company}" is not in your companies.` })
        issues.push(...review.map((m): Issue => ({ level: 'warning', message: m })))
        out.push({
          company, data, issues: issues.filter((i) => i.level !== 'passed'), ok: !issues.some((i) => i.level === 'error'),
          source: Object.entries(p.fields).map(([k, v]) => `${k}: ${v}`).join('\n') + p.items.map((i) => `\n${JSON.stringify(i)}`).join(''),
        })
      }
      if (live) setRows(out)
    })()
    return () => { live = false }
  }, [records, companies, chosen, design, done])

  if (!companies) return null
  if (!chosen) return <><Head title="Bulk import" /><div className="card"><p>Add your company first. Its details go on every document.</p>
    <Link className="btn primary" to="/companies">Add your company</Link></div></>

  const good = rows.filter((r) => r.ok)
  const bad = rows.filter((r) => !r.ok)

  const run = async () => {
    setError('')
    const ids: number[] = []
    try {
      setBusy('Saving…')
      for (const r of good) ids.push(await saveDraft(r.company, r.data, r.source, undefined, undefined, 'Imported'))
    } catch (e) { setError(`Stopped after ${ids.length} documents: ${message(e)}`) }
    setDone(ids)
    setBusy('')
  }
  const zip = async () => {
    try {
      const bills = (await db.bills.bulkGet(done!)).filter((b) => !!b)
      download(await zipBills(bills, (n) => setBusy(`PDF ${n} of ${bills.length}…`)), 'draft-documents.zip')
    } catch (e) { setError(message(e)) }
    setBusy('')
  }
  const report = () => download(toCsv([['Number', 'Customer', 'Level', 'Problem', 'Suggested fix'],
    ...rows.flatMap((r) => r.issues.map((i) => [r.data.number, r.data.customerName, i.level, i.message, i.fix ?? '']))]), 'import-report.csv')

  return (
    <>
      <Head title="Bulk import"><button onClick={() => download(toCsv(SAMPLE), 'sample-import.csv')}>Download sample CSV</button></Head>
      <ErrorBox text={error} />
      <div className="card">
        <div className="grid" style={{ marginBottom: 14 }}>
          <label>Company (when the file does not name one)<select value={chosen.id} disabled={!!done} onChange={(e) => setCompanyId(Number(e.target.value))}>
            {companies.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
          <label>Design<select value={design} disabled={!!done} onChange={(e) => setDesign(e.target.value as Design)}>{DESIGNS.map((d) => <option key={d}>{d}</option>)}</select></label>
        </div>
        <DropFile accept=".xlsx,.csv" onFile={async (f) => {
          setError(''); setDone(undefined); setRows([]); setRecords([])
          try { setRecords(rowsToRecords(await readRows(f))) } catch (e) { setError(message(e)) }
        }}>Drop an Excel or CSV file here. Rows with the same invoice number become lines of one document.</DropFile>
      </div>
      {rows.length > 0 && (
        <div className="card">
          <div className="head"><h2 style={{ margin: 0 }}>{done ? `${done.length} drafts saved` : `${good.length} ready, ${bad.length} with errors`}</h2>
            <div className="row">
              {rows.some((r) => r.issues.length) && <button onClick={report}>Download report</button>}
              {done
                ? <><button className="primary" disabled={!!busy || !done.length} onClick={zip}>{busy || 'Download draft PDFs (ZIP)'}</button><Link className="btn" to="/documents">Open documents</Link></>
                : <button className="primary" disabled={!!busy || !good.length} onClick={run}>{busy || `Save ${good.length} as drafts`}</button>}
            </div></div>
          <div className="scroll"><table><thead><tr><th>Number</th><th>Date</th><th>Customer</th><th className="num">Lines</th><th className="num">Total</th><th>Checks</th></tr></thead>
            <tbody>{rows.map((r, n) => (
              <tr key={n}><td>{r.data.number || '—'}</td><td>{r.data.date || '—'}</td><td>{r.data.customerName || '—'}</td>
                <td className="num">{r.data.items.length}</td><td className="num">{formatMoney(calculate(r.data).total, r.data.currency)}</td>
                <td>{r.issues.length ? r.issues.map((i, k) => <div key={k} className={`issue ${i.level}`}>{i.message}</div>) : 'Passed'}</td></tr>
            ))}</tbody></table></div>
        </div>
      )}
    </>
  )
}
