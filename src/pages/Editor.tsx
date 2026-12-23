import { useEffect, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { Plus, Trash2 } from 'lucide-react'
import { blankDoc, db, isDuplicate, saveDraft, setStatus } from '../lib/db'
import type { Company, DocData, Item, TaxMode } from '../lib/types'
import { CURRENCIES, DESIGNS, DOC_TYPES, TAX_MODES, newItem } from '../lib/types'
import { calculate, formatMoney } from '../lib/calc'
import { parseText, toDocData, type Parsed } from '../lib/parse'
import { readRows, rowsToRecords } from '../lib/files'
import { hasErrors, validate, type Issue } from '../lib/validate'
import { DropFile, ErrorBox, Head, Issues, PdfPreview, message } from '../ui'

const EXAMPLE = 'Company: ABC Services\nInvoice Number: INV-1025\nInvoice Date: 15/12/2026\nCustomer Name: John Smith\nDescription: Professional Services\nQuantity: 2\nRate: 5000\nTax: 18%\nTotal: 11800'

export default function Editor() {
  const [params] = useSearchParams()
  const nav = useNavigate()
  const editId = Number(params.get('edit')) || undefined
  const copyId = Number(params.get('copy')) || undefined
  const companies = useLiveQuery(() => db.companies.toArray())
  const customers = useLiveQuery(() => db.customers.toArray()) ?? []
  const [company, setCompany] = useState<Company>()
  const [data, setData] = useState<DocData>()
  const [source, setSource] = useState('')
  const [review, setReview] = useState<string[]>([])
  const [unmatched, setUnmatched] = useState<string[]>([])
  const [many, setMany] = useState<Parsed[]>([])
  const [dup, setDup] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [preview, setPreview] = useState(false)

  useEffect(() => {
    if (!companies || data) return
    void (async () => {
      const from = editId ?? copyId
      const bill = from ? await db.bills.get(from) : undefined
      const c = (bill && companies.find((x) => x.id === bill.companyId)) ?? companies[0]
      setCompany(c)
      if (!bill) { setData(blankDoc(c)); return }
      setSource(bill.source)
      const fresh = blankDoc(c)
      setData(editId ? bill.data : { ...bill.data, number: fresh.number, date: fresh.date, dueDate: '', suppliedTotal: '' })
    })()
  }, [companies, data, editId, copyId])

  const number = data?.number
  useEffect(() => {
    let live = true
    if (company?.id && number !== undefined) void isDuplicate(company.id, number, editId).then((d) => live && setDup(d))
    return () => { live = false }
  }, [company?.id, number, editId])

  if (!companies || !data) return null
  if (!companies.length || !company) {
    return <><Head title="Create document" /><div className="card"><p>Add your company first. Its details go on every document.</p>
      <Link className="btn primary" to="/companies">Add your company</Link></div></>
  }

  const set = (p: Partial<DocData>) => setData((d) => ({ ...d!, ...p }))
  const setItem = (n: number, p: Partial<Item>) => set({ items: data.items.map((x, i) => (i === n ? { ...x, ...p } : x)) })
  const t = calculate(data)
  const money = (v: Parameters<typeof formatMoney>[0]) => formatMoney(v, data.currency)
  const issues: Issue[] = [
    ...validate(data, company.name, dup),
    ...review.map((m): Issue => ({ level: 'warning', message: m })),
  ]
  const blocked = hasErrors(issues)

  const pickCompany = (id: number) => {
    const c = companies.find((x) => x.id === id)!
    const [was, now] = [blankDoc(company), blankDoc(c)]
    // Only values still at the old company's defaults follow the change.
    set({
      number: data.number === was.number ? now.number : data.number,
      currency: data.currency === was.currency ? now.currency : data.currency,
      taxMode: data.taxMode === was.taxMode ? now.taxMode : data.taxMode,
    })
    setCompany(c)
  }

  const apply = (p: Parsed) => {
    const named = p.fields.company?.trim().toLowerCase()
    const match = named ? companies.find((c) => c.name.trim().toLowerCase() === named) : undefined
    const c = match ?? company
    const res = toDocData(p, { ...blankDoc(c), design: data.design, docType: data.docType, number: editId ? data.number : blankDoc(c).number })
    const notes = [...res.review]
    if (named && !match) notes.unshift(`"${p.fields.company}" is not in your companies. This document uses ${c.name}.`)
    if (!p.fields.number) notes.push(`No invoice number was found. ${res.data.number} is suggested.`)
    if (!p.fields.date) notes.push('No invoice date was found. Today’s date is suggested.')
    setCompany(c)
    setData(res.data)
    setReview(notes)
    setUnmatched(p.unmatched)
    setMany([])
  }
  const analyze = (found: Parsed[]) => {
    setError('')
    if (!found.length) { setError('No known fields were found. Use lines such as "Invoice No: 1001".'); return }
    if (found.length > 1) setMany(found)
    else apply(found[0])
  }

  const save = async (submit: boolean) => {
    setBusy(true)
    setError('')
    try {
      const id = await saveDraft(company, data, source, editId)
      if (submit) await setStatus(id, 'submitted')
      nav(`/documents/${id}`)
    } catch (e) { setError(message(e)); setBusy(false) }
  }

  return (
    <>
      <Head title={editId ? `Edit ${data.number}` : 'Create document'}>
        <button disabled={busy || !data.number.trim() || dup} onClick={() => save(false)}>Save draft</button>
        <button className="primary" disabled={busy || blocked} onClick={() => save(true)}>Submit for approval</button>
      </Head>
      <ErrorBox text={error} />
      <div className="split">
        <div>
          <section className="card"><h2>1. Paste or upload data</h2>
            <textarea aria-label="Source data" rows={8} value={source} placeholder={EXAMPLE} onChange={(e) => setSource(e.target.value)} />
            <div className="row" style={{ margin: '10px 0' }}>
              <button className="primary" disabled={!source.trim()} onClick={() => analyze(parseText(source))}>Analyze data</button>
              <button onClick={async () => {
                try { setSource(await navigator.clipboard.readText()); setError('') } catch { setError('The browser blocked clipboard access. Click the box and press Ctrl+V.') }
              }}>Paste</button>
              <button onClick={() => setSource(EXAMPLE)}>Use example</button>
              <button onClick={() => { setSource(''); setUnmatched([]); setMany([]) }}>Clear</button>
            </div>
            <DropFile accept=".xlsx,.csv,.txt" onFile={async (f) => {
              try {
                if (f.name.toLowerCase().endsWith('.txt')) { const s = await f.text(); setSource(s); analyze(parseText(s)); return }
                const rows = await readRows(f)
                setSource(rows.map((r) => r.join('\t')).join('\n'))
                analyze(rowsToRecords(rows))
              } catch (e) { setError(message(e)) }
            }}>Drop an Excel, CSV or text file here</DropFile>
            {many.length > 1 && (
              <div className="issue warning" style={{ marginTop: 12 }}><b>{many.length} documents were found.</b>
                <div className="row" style={{ marginTop: 6 }}>
                  <button className="primary" onClick={() => nav('/bulk', { state: { records: many, source } })}>Review all in Bulk import</button>
                  <button onClick={() => apply(many[0])}>Use only the first</button></div></div>
            )}
            {unmatched.length > 0 && (
              <div className="issue warning" style={{ marginTop: 12 }}><b>Not used</b><small>These parts of your data did not match a field:</small>
                <pre>{unmatched.join('\n')}</pre></div>
            )}
          </section>

          <section className="card"><h2>2. Review the details</h2>
            <div className="grid">
              <label>Company<select value={company.id} onChange={(e) => pickCompany(Number(e.target.value))}>
                {companies.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
              <label>Document type<select value={data.docType} onChange={(e) => set({ docType: e.target.value as DocData['docType'] })}>
                {DOC_TYPES.map((x) => <option key={x}>{x}</option>)}</select></label>
              <label>Design<select value={data.design} onChange={(e) => set({ design: e.target.value as DocData['design'] })}>
                {DESIGNS.map((x) => <option key={x}>{x}</option>)}</select></label>
              <label>Number<input value={data.number} onChange={(e) => set({ number: e.target.value })} /></label>
              <label>Date<input type="date" value={data.date} onChange={(e) => set({ date: e.target.value })} /></label>
              <label>{data.docType === 'QUOTATION' ? 'Valid until' : 'Due date'}<input type="date" value={data.dueDate} onChange={(e) => set({ dueDate: e.target.value })} /></label>
              <label>Customer name<input list="customers" value={data.customerName} onChange={(e) => {
                const c = customers.find((x) => x.name === e.target.value)
                set({ customerName: e.target.value, ...(c && !data.customerAddress ? { customerAddress: c.address, customerTaxId: c.taxId } : {}) })
              }} /></label>
              <datalist id="customers">{customers.map((c) => <option key={c.id} value={c.name} />)}</datalist>
              <label>Customer tax ID<input value={data.customerTaxId} onChange={(e) => set({ customerTaxId: e.target.value })} /></label>
              <label>Currency<select value={data.currency} onChange={(e) => set({ currency: e.target.value })}>
                {CURRENCIES.map((x) => <option key={x}>{x}</option>)}</select></label>
              <label className="wide">Customer address<textarea value={data.customerAddress} onChange={(e) => set({ customerAddress: e.target.value })} /></label>
            </div>
          </section>

          <section className="card"><h2>3. Line items</h2>
            <div className="scroll"><table className="items"><thead><tr>
              <th style={{ width: '38%' }}>Description</th><th>Qty</th><th>Rate</th><th>Disc. %</th><th>Tax %</th><th className="num">Amount</th><th /></tr></thead>
              <tbody>{data.items.map((x, n) => (
                <tr key={n}>
                  <td><textarea aria-label={`Line ${n + 1} description`} value={x.description} onChange={(e) => setItem(n, { description: e.target.value })} /></td>
                  {(['quantity', 'rate', 'discountPct', 'taxPct'] as const).map((k) => (
                    <td key={k}><input aria-label={`Line ${n + 1} ${k}`} inputMode="decimal" value={x[k]} onChange={(e) => setItem(n, { [k]: e.target.value })} /></td>
                  ))}
                  <td className="num" style={{ paddingTop: 13 }}>{money(t.lines[n])}</td>
                  <td><button className="icon" aria-label={`Remove line ${n + 1}`} disabled={data.items.length === 1}
                    onClick={() => set({ items: data.items.filter((_, i) => i !== n) })}><Trash2 size={16} /></button></td>
                </tr>))}</tbody></table></div>
            <button onClick={() => set({ items: [...data.items, newItem(data.items.at(-1)?.taxPct)] })}><Plus size={16} aria-hidden />Add line</button>
            <div className="grid" style={{ marginTop: 14 }}>
              <label>Tax type<select value={data.taxMode} onChange={(e) => set({ taxMode: e.target.value as TaxMode })}>
                {Object.entries(TAX_MODES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
              <label>Discount amount<input inputMode="decimal" value={data.discount} onChange={(e) => set({ discount: e.target.value })} /></label>
              <label>Extra charges label<input value={data.chargesLabel} onChange={(e) => set({ chargesLabel: e.target.value })} /></label>
              <label>Extra charges (after tax)<input inputMode="decimal" value={data.charges} onChange={(e) => set({ charges: e.target.value })} /></label>
              <label>Total stated in your data<input inputMode="decimal" value={data.suppliedTotal} placeholder="Optional check" onChange={(e) => set({ suppliedTotal: e.target.value })} /></label>
              <label className="check"><input type="checkbox" checked={data.roundOff} onChange={(e) => set({ roundOff: e.target.checked })} />Round off the total</label>
              <label className="wide">Notes<textarea value={data.notes} onChange={(e) => set({ notes: e.target.value })} /></label>
            </div>
          </section>
        </div>

        <div className="sticky">
          <section className="card"><h2>Calculated totals</h2>
            <div className="sums">
              <span>Subtotal</span><span>{money(t.subtotal)}</span>
              {!t.discount.isZero() && <><span>Discount</span><span>{money(t.discount.negated())}</span></>}
              {t.taxes.map((x) => [<span key={x.label}>{x.label}</span>, <span key={`${x.label}v`}>{money(x.amount)}</span>])}
              {!t.charges.isZero() && <><span>{data.chargesLabel || 'Charges'}</span><span>{money(t.charges)}</span></>}
              {!t.rounding.isZero() && <><span>Round off</span><span>{money(t.rounding)}</span></>}
              <span className="total">Total</span><span className="total">{money(t.total)}</span>
            </div></section>
          <section className="card"><h2>Checks</h2><Issues issues={issues} />
            {review.length > 0 && <button onClick={() => setReview([])}>I have checked these</button>}</section>
          <section className="card"><div className="head" style={{ marginBottom: 10 }}><h2 style={{ margin: 0 }}>Preview</h2>
            <button onClick={() => setPreview(!preview)}>{preview ? 'Hide' : 'Show preview'}</button></div>
            {preview && <PdfPreview company={company} data={data} status="draft" />}</section>
        </div>
      </div>
    </>
  )
}
