import { useEffect, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { Plus, Trash2 } from 'lucide-react'
import { blankCompany, blankDoc, db, isDuplicate, nextNumberOf, saveCompany, saveDraft, setStatus } from '../lib/db'
import type { Company, DocData, Item, TaxMode } from '../lib/types'
import { CURRENCIES, DESIGNS, DOC_TYPES, TAX_MODES, newItem } from '../lib/types'
import { calculate, formatMoney } from '../lib/calc'
import { toDocData, type Parsed } from '../lib/parse'
import { readPaste } from '../lib/tidy'
import { parseCompany } from '../lib/parseCompany'
import { readLogo, readRows, rowsToRecords } from '../lib/files'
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
  const [chosen, setCompany] = useState<Company>()
  const [data, setData] = useState<DocData>()
  const [source, setSource] = useState('')
  const [logo, setLogo] = useState<string>() // chosen on this page
  const [cleaned, setCleaned] = useState('') // the source as labelled lines
  const [read, setRead] = useState(false)
  const [remember, setRemember] = useState(false)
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
      const c = bill
        ? companies.find((x) => x.id === bill.companyId) ?? { ...bill.company, id: undefined }
        : companies.at(-1) ?? blankCompany()
      setCompany(c)
      if (!bill) { setData(blankDoc(c)); return }
      setSource(bill.source)
      const fresh = blankDoc(c)
      setData(editId ? bill.data : { ...bill.data, number: fresh.number, date: fresh.date, dueDate: '', suppliedTotal: '' })
    })()
  }, [companies, data, editId, copyId])

  const company = chosen && logo !== undefined ? { ...chosen, logo } : chosen
  const number = data?.number
  useEffect(() => {
    let live = true
    if (company && number !== undefined) void isDuplicate(company, number, editId).then((d) => live && setDup(d))
    return () => { live = false }
  }, [company?.id, company?.name, number, editId])

  if (!companies || !data || !company) return null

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
    setLogo(undefined)
    setCompany(c)
  }

  const apply = (p: Parsed, raw: string) => {
    const notes: string[] = []
    const name = p.fields.company?.trim()
    let c = chosen!
    if (name) {
      // The company is set up from the same data, so nothing has to be added beforehand.
      const details = parseCompany(raw).found
      const found = details.name?.trim() === name ? details : { name }
      const match = companies.find((x) => x.name.trim().toLowerCase() === name.toLowerCase())
      if (match) {
        // The numbering of a known company stays, unless this is its next number written more exactly.
        const { prefix, nextNumber, digits, ...rest } = found
        const same = p.fields.number === nextNumberOf(match) && nextNumber ? { prefix: prefix ?? '', nextNumber, digits } : {}
        c = { ...match, ...rest, name: match.name, ...same }
        const changed = (['address', 'taxId', 'phone', 'email', 'website', 'bankDetails'] as const).filter((k) => match[k] && c[k] !== match[k])
        if (changed.length) notes.push(`Your saved details for ${match.name} will be updated from this data: ${changed.map((k) => ({ address: 'address', taxId: 'tax ID', phone: 'phone', email: 'email', website: 'website', bankDetails: 'payment details' })[k]).join(', ')}.`)
      } else c = { ...blankCompany(), logo: chosen!.id ? '' : chosen!.logo, ...found }
    }
    const res = toDocData(p, { ...blankDoc(c), design: data.design, docType: data.docType, number: editId ? data.number : blankDoc(c).number })
    if (name && !c.id) c = { ...c, taxMode: res.data.taxMode, currency: res.data.currency }
    notes.push(...res.review)
    if (!p.fields.number) notes.push(`No invoice number was found. ${res.data.number} is suggested.`)
    if (!p.fields.date) notes.push('No invoice date was found. Today’s date is suggested.')
    setCompany(c)
    setData(res.data)
    setReview(notes)
    setUnmatched(p.unmatched)
    setMany([])
    setRead(true)
  }
  const analyze = (found: Parsed[], raw: string) => {
    setError('')
    setRead(false)
    if (!found.length) { setError('No known fields were found. Use lines such as "Invoice No: 1001".'); return }
    if (found.length > 1) setMany(found)
    else apply(found[0], raw)
  }

  const readText = (s: string) => {
    try {
      const { docs, text } = readPaste(s)
      setCleaned(text)
      analyze(docs, text)
    } catch (e) { setRead(false); setMany([]); setUnmatched([]); setReview([]); setError(message(e)) }
  }

  const save = async (create: boolean) => {
    setBusy(true)
    setError('')
    try {
      const id = await saveDraft(company.id || remember ? await saveCompany(company) : { ...company, name: company.name.trim() }, data, source, editId)
      if (create) {
        await setStatus(id, 'submitted')
        await setStatus(id, 'approved')
      }
      nav(`/documents/${id}`)
    } catch (e) { setError(message(e)); setBusy(false) }
  }
  const createButton = <button className="primary" disabled={busy || blocked} onClick={() => save(true)}>Create bill</button>
  const errors = issues.filter((i) => i.level === 'error')

  return (
    <>
      <Head title={editId ? `Edit ${data.number}` : 'Create document'}>
        <button disabled={busy || !data.number.trim() || !company.name.trim() || dup} onClick={() => save(false)}>Save draft</button>
        {createButton}
      </Head>
      <ErrorBox text={error} />
      <div className="split">
        <div>
          <section className="card"><h2>1. Paste all your data</h2>
            <p className="muted">Paste a message, an email or text from a file. The app takes only what the bill needs.</p>
            <textarea aria-label="Source data" rows={8} value={source} placeholder={EXAMPLE} onChange={(e) => setSource(e.target.value)}
              onPaste={(e) => {
                // Read it straight away when pasting into the empty box.
                const pasted = e.clipboardData.getData('text')
                if (source.trim() || !pasted.trim()) return
                e.preventDefault()
                setSource(pasted)
                readText(pasted)
              }} />
            <div className="row" style={{ margin: '10px 0' }}>
              <button className="primary" disabled={!source.trim()} onClick={() => readText(source)}>Read data</button>
              <button onClick={async () => {
                let s = ''
                try { s = await navigator.clipboard.readText() } catch { setError('The browser blocked access to your clipboard. Paste into the box instead.'); return }
                if (s.trim()) { setSource(s); readText(s) }
              }}>Paste</button>
              <button onClick={() => setSource(EXAMPLE)}>Use example</button>
              <button onClick={() => { setSource(''); setUnmatched([]); setMany([]); setReview([]); setRead(false); setError('') }}>Clear</button>
            </div>
            <DropFile accept=".xlsx,.csv,.txt" onFile={async (f) => {
              try {
                if (f.name.toLowerCase().endsWith('.txt')) { const s = await f.text(); setSource(s); readText(s); return }
                const rows = await readRows(f)
                const s = rows.map((r) => r.join('\t')).join('\n')
                const found = rowsToRecords(rows)
                setSource(s)
                setCleaned(s)
                analyze(found, s)
              } catch (e) { setError(message(e)) }
            }}>Or use an Excel, CSV or text file</DropFile>
            <div className="logo">
              {company.logo ? <img src={company.logo} alt="Your logo" /> : <span className="muted">No logo yet</span>}
              <label className="btn">{company.logo ? 'Change logo' : 'Add your logo'}<input type="file" accept="image/*" hidden onChange={async (e) => {
                const f = e.target.files?.[0]
                e.target.value = ''
                if (f) try { setLogo(await readLogo(f)); setError('') } catch (x) { setError(message(x)) }
              }} /></label>
              {company.logo && <button onClick={() => setLogo('')}>Remove</button>}
            </div>
            {!company.id && <label className="check" style={{ margin: '0 0 12px' }}><input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} />Remember my company and logo for next time</label>}
            {read && (
              <div className={`issue ${errors.length ? 'error' : 'passed'}`} role="status">
                <b>{company.name || 'Your business'} to {data.customerName || 'customer missing'}</b>
                <div>{data.number}, {data.items.length} {data.items.length === 1 ? 'item' : 'items'}, total {money(t.total)}</div>
                {errors.map((i) => <small key={i.message}>{i.message}</small>)}
                <div style={{ marginTop: 8 }}>{createButton}</div>
              </div>
            )}
            {many.length > 1 && (
              <div className="issue warning" style={{ marginTop: 12 }}><b>{many.length} documents were found.</b>
                <div className="row" style={{ marginTop: 6 }}>
                  <button className="primary" onClick={() => nav('/bulk', { state: { records: many, source } })}>Review all in Bulk import</button>
                  <button onClick={() => apply(many[0], cleaned)}>Use only the first</button></div></div>
            )}
            {unmatched.length > 0 && (
              <details className="left-out"><summary>Left out: {unmatched.length} {unmatched.length === 1 ? 'part' : 'parts'} of your text</summary>
                <pre>{unmatched.join('\n')}</pre></details>
            )}
          </section>

          <section className="card"><h2>2. Review the details</h2>
            <div className="grid">
              {companies.length > 0 && <label>Company<select value={company.id ?? 0} onChange={(e) => pickCompany(Number(e.target.value))}>
                {!company.id && <option value={0}>{company.name || 'New company'} (new)</option>}
                {companies.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>}
              {!company.id && <>
                <label>Your business name<input value={company.name} onChange={(e) => setCompany({ ...chosen!, name: e.target.value })} /></label>
                <label>Your tax ID<input value={company.taxId} onChange={(e) => setCompany({ ...chosen!, taxId: e.target.value })} /></label>
                <label className="wide">Your business address<textarea value={company.address} onChange={(e) => setCompany({ ...chosen!, address: e.target.value })} /></label>
              </>}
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
                  <td data-l="Description"><textarea aria-label={`Line ${n + 1} description`} value={x.description} onChange={(e) => setItem(n, { description: e.target.value })} /></td>
                  {(['quantity', 'rate', 'discountPct', 'taxPct'] as const).map((k) => (
                    <td key={k} data-l={{ quantity: 'Qty', rate: 'Rate', discountPct: 'Disc. %', taxPct: 'Tax %' }[k]}><input aria-label={`Line ${n + 1} ${k}`} inputMode="decimal" value={x[k]} onChange={(e) => setItem(n, { [k]: e.target.value })} /></td>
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
              <label className="wide">Extra details, one “Label: value” per line<textarea value={data.extra ?? ''} placeholder="Billing period: 1 to 30 November 2026" onChange={(e) => set({ extra: e.target.value })} /></label>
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
            {review.length > 0 && <button onClick={() => setReview([])}>I have checked these</button>}
            <div style={{ marginTop: 12 }}>{createButton}</div></section>
          <section className="card"><div className="head" style={{ marginBottom: 10 }}><h2 style={{ margin: 0 }}>Preview</h2>
            <button onClick={() => setPreview(!preview)}>{preview ? 'Hide' : 'Show preview'}</button></div>
            {preview && <PdfPreview company={company} data={data} status="draft" />}</section>
        </div>
      </div>
    </>
  )
}
