import { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { createRevision, db, deleteDraft, setStatus } from '../lib/db'
import type { Status } from '../lib/types'
import { billPdf, download, pdfName } from '../lib/files'
import { validate } from '../lib/validate'
import { ErrorBox, Head, Issues, PdfPreview, Pill, message } from '../ui'

export default function DocumentView() {
  const id = Number(useParams().id)
  const nav = useNavigate()
  const [error, setError] = useState('')
  const [asking, setAsking] = useState<'rejected' | 'void' | 'delete'>()
  const [note, setNote] = useState('')
  const res = useLiveQuery(async () => {
    const bill = await db.bills.get(id)
    return {
      bill, original: bill?.revisionOf ? await db.bills.get(bill.revisionOf) : undefined,
      revisions: await db.bills.filter((b) => b.revisionOf === id).toArray(),
    }
  }, [id])
  if (!res) return null
  const b = res.bill
  if (!b) return <div className="card"><p>This document does not exist.</p><Link className="btn" to="/documents">Back to documents</Link></div>

  const run = async (fn: () => Promise<unknown>) => {
    setError('')
    try { await fn() } catch (e) { setError(message(e)) }
  }
  const move = (s: Status, n?: string) => run(async () => { await setStatus(id, s, n); setAsking(undefined); setNote('') })
  const open = b.status === 'draft' || b.status === 'rejected'

  return (
    <>
      <Head title={b.data.number}>
        <Pill status={b.status} />
        {open && <Link className="btn" to={`/create?edit=${id}`}>Edit</Link>}
        {b.status === 'draft' && <button className="primary" onClick={() => move('submitted')}>Submit for approval</button>}
        {b.status === 'submitted' && <><button onClick={() => setAsking('rejected')}>Reject</button><button className="primary" onClick={() => move('approved')}>Approve</button></>}
        <button className={b.status === 'approved' ? 'primary' : ''} onClick={() => run(async () => download(await billPdf(b), pdfName(b)))}>
          {b.status === 'approved' ? 'Download PDF' : 'Download marked PDF'}</button>
        {(b.status === 'approved' || b.status === 'void') && <button onClick={() => run(async () => nav(`/documents/${await createRevision(b)}`))}>Create revision</button>}
        <Link className="btn" to={`/create?copy=${id}`}>Duplicate</Link>
        {b.status === 'approved' && <button className="danger" onClick={() => setAsking('void')}>Void</button>}
        {open && <button className="danger" onClick={() => setAsking('delete')}>Delete</button>}
      </Head>
      <ErrorBox text={error} />
      {asking && (
        <div className="card">
          {asking === 'delete' ? <p>Delete this draft? This cannot be undone.</p>
            : <label>Reason for {asking === 'void' ? 'voiding' : 'rejecting'} this document<textarea autoFocus value={note} onChange={(e) => setNote(e.target.value)} /></label>}
          <div className="row" style={{ marginTop: 10 }}>
            <button className="danger" disabled={asking !== 'delete' && !note.trim()}
              onClick={() => (asking === 'delete' ? run(async () => { await deleteDraft(id); nav('/documents') }) : move(asking, note.trim()))}>
              {asking === 'delete' ? 'Delete draft' : asking === 'void' ? 'Void document' : 'Reject'}</button>
            <button onClick={() => setAsking(undefined)}>Cancel</button></div></div>
      )}
      <div className="split">
        <div className="card"><PdfPreview company={b.company} data={b.data} status={b.status} /></div>
        <div>
          <div className="card"><h2>Checks</h2><Issues issues={validate(b.data, b.company.name, false)} /></div>
          <div className="card"><h2>History</h2>
            {b.events.map((e, n) => <p key={n}><b>{e.action}</b> <span className="muted">{new Date(e.at).toLocaleString()}</span>{e.note && <><br />{e.note}</>}</p>)}
            {res.original && <p>Revision of <Link to={`/documents/${res.original.id}`}>{res.original.data.number}</Link></p>}
            {res.revisions.map((r) => <p key={r.id}>Revised by <Link to={`/documents/${r.id}`}>{r.data.number}</Link></p>)}</div>
          {b.source && <div className="card"><h2>Source data</h2><pre>{b.source}</pre></div>}
        </div>
      </div>
    </>
  )
}
