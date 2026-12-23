import { useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { audit, blankCompany, db, nextNumberOf, removeCompany } from '../lib/db'
import { readLogo } from '../lib/files'
import type { Company, TaxMode } from '../lib/types'
import { CURRENCIES, TAX_MODES } from '../lib/types'
import { parseCompany } from '../lib/parseCompany'
import { DropFile, ErrorBox, Head, message } from '../ui'

const EXAMPLE = 'Business Name: ABC Services\nAddress: 10 Example Street, Mumbai\nGSTIN: 27ABCDE1234F1Z5\nPhone: 90000 00000\nEmail: hello@example.com\nBank Name: Example Bank\nA/C No: 000111222333'

const FIELD_NAMES = {
  name: 'business name', address: 'address', taxId: 'tax ID', phone: 'phone', email: 'email', bankDetails: 'payment details',
  prefix: 'number prefix', nextNumber: 'next number', digits: '', website: 'website', currency: 'currency', taxMode: 'tax type', taxPct: 'tax %',
}

export default function Companies() {
  const list = useLiveQuery(() => db.companies.toArray())
  const [c, setC] = useState<Company>()
  const [error, setError] = useState('')
  const [text, setText] = useState('')
  const [removing, setRemoving] = useState<number>()
  const [result, setResult] = useState<{ filled: string[]; review: string[]; unmatched: string[] }>()
  if (!list) return null
  const edit = c ?? (list.length ? undefined : blankCompany())
  const set = (p: Partial<Company>) => setC({ ...edit!, ...p })

  const close = () => { setC(undefined); setError(''); setText(''); setResult(undefined) }

  const fill = (raw: string) => {
    setError('')
    const { found, review, unmatched } = parseCompany(raw)
    const filled = (Object.keys(found) as (keyof typeof FIELD_NAMES)[]).map((k) => FIELD_NAMES[k]).filter(Boolean)
    if (!filled.length) { setResult(undefined); setError('No business details were found in that text.'); return }
    set(found)
    setResult({ filled, review, unmatched })
  }

  const save = async () => {
    setError('')
    if (list.some((x) => x.id !== edit!.id && x.name.trim().toLowerCase() === edit!.name.trim().toLowerCase())) {
      setError('You already have a company with this name.')
      return
    }
    try {
      await db.companies.put({ ...edit!, name: edit!.name.trim() })
      await audit('Saved company', edit!.name)
      close()
    } catch (e) { setError(message(e)) }
  }

  return (
    <>
      <Head title="Companies">{!edit && <button className="primary" onClick={() => setC(blankCompany())}>Add company</button>}</Head>
      <ErrorBox text={error} />
      {edit ? (
        <form className="card" onSubmit={(e) => { e.preventDefault(); void save() }}>
          <h2>{edit.id ? 'Edit company' : 'Your business details'}</h2>
          <label>Paste all your details here, and each one goes into its field
            <textarea rows={5} value={text} placeholder={EXAMPLE} onChange={(e) => setText(e.target.value)}
              onPaste={(e) => {
                // Fill straight away when pasting into the empty box.
                if (text.trim()) return
                const pasted = e.clipboardData.getData('text')
                if (pasted.trim()) { e.preventDefault(); setText(pasted); fill(pasted) }
              }} /></label>
          <div className="row" style={{ margin: '10px 0 16px' }}>
            <button type="button" className="primary" disabled={!text.trim()} onClick={() => fill(text)}>Fill the form</button>
            <button type="button" disabled={!text} onClick={() => { setText(''); setResult(undefined) }}>Clear text</button></div>
          {result && (
            <div style={{ marginBottom: 16 }} role="status">
              <div className="issue passed"><b>Filled:</b> {result.filled.join(', ')}. Check them below, then save.</div>
              {result.review.map((r) => <div key={r} className="issue warning"><b>Check:</b> {r}</div>)}
              {result.unmatched.length > 0 && <div className="issue warning"><b>Not used:</b><pre>{result.unmatched.join('\n')}</pre></div>}
            </div>
          )}
          <div className="grid">
            <label>Business name<input required value={edit.name} onChange={(e) => set({ name: e.target.value })} /></label>
            <label>Tax ID (GSTIN, VAT, EIN)<input value={edit.taxId} onChange={(e) => set({ taxId: e.target.value })} /></label>
            <label>Phone<input value={edit.phone} onChange={(e) => set({ phone: e.target.value })} /></label>
            <label>Website<input value={edit.website ?? ''} onChange={(e) => set({ website: e.target.value })} /></label>
            <label>Email<input type="email" value={edit.email} onChange={(e) => set({ email: e.target.value })} /></label>
            <label className="wide">Address<textarea value={edit.address} onChange={(e) => set({ address: e.target.value })} /></label>
            <label className="wide">Payment details printed on documents<textarea value={edit.bankDetails} onChange={(e) => set({ bankDetails: e.target.value })} /></label>
            <label>Number prefix<input value={edit.prefix} onChange={(e) => set({ prefix: e.target.value })} /></label>
            <label>Next number<input type="number" min={1} required value={edit.nextNumber || ''} onChange={(e) => set({ nextNumber: Number(e.target.value) })} /></label>
            <label>Digits in the number<input type="number" min={0} max={12} value={edit.digits || ''} placeholder="3 gives 001" onChange={(e) => set({ digits: Number(e.target.value) })} /></label>
            <label>Currency<select value={edit.currency} onChange={(e) => set({ currency: e.target.value })}>{CURRENCIES.map((x) => <option key={x}>{x}</option>)}</select></label>
            <label>Usual tax type<select value={edit.taxMode} onChange={(e) => set({ taxMode: e.target.value as TaxMode })}>
              {Object.entries(TAX_MODES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
            <label>Usual tax %<input type="number" min={0} max={100} step="any" required value={edit.taxPct} onChange={(e) => set({ taxPct: e.target.value })} /></label>
            <label>Document color<input type="color" value={edit.accent} onChange={(e) => set({ accent: e.target.value })} /></label>
          </div>
          <div style={{ margin: '14px 0' }}>
            {edit.logo && <div className="row" style={{ marginBottom: 8 }}><img src={edit.logo} alt="Your logo" style={{ maxHeight: 60, maxWidth: 200 }} />
              <button type="button" onClick={() => set({ logo: '' })}>Remove logo</button></div>}
            <DropFile accept="image/*" onFile={async (f) => { try { set({ logo: await readLogo(f) }); setError('') } catch (e) { setError(message(e)) } }}>
              Your logo</DropFile>
          </div>
          <div className="row"><button className="primary">Save company</button>
            {list.length > 0 && <button type="button" onClick={close}>Cancel</button>}</div>
        </form>
      ) : list.map((x) => (
        <div className="card row" key={x.id} style={{ justifyContent: 'space-between' }}>
          <div><b>{x.name}</b><div className="muted">Next number {nextNumberOf(x)} · {x.currency} · {TAX_MODES[x.taxMode]}</div></div>
          {removing === x.id ? (
            <div className="row" role="alert"><span>Remove this company and its logo? Bills you already made stay.</span>
              <button className="danger" onClick={async () => { try { await removeCompany(x.id!); setRemoving(undefined) } catch (e) { setError(message(e)) } }}>Yes, remove</button>
              <button onClick={() => setRemoving(undefined)}>Cancel</button></div>
          ) : (
            <div className="row"><button onClick={() => setC(x)}>Edit</button>
              <button className="danger" onClick={() => setRemoving(x.id)}>Remove</button></div>
          )}</div>
      ))}
    </>
  )
}
