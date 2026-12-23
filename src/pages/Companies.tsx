import { useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { audit, blankCompany, db } from '../lib/db'
import type { Company, TaxMode } from '../lib/types'
import { CURRENCIES, TAX_MODES } from '../lib/types'
import { DropFile, ErrorBox, Head, message } from '../ui'

const readImage = (f: File) => new Promise<string>((ok, fail) => {
  if (!['image/png', 'image/jpeg'].includes(f.type)) return fail(new Error('The logo must be a PNG or JPEG image.'))
  if (f.size > 1024 * 1024) return fail(new Error('The logo must be smaller than 1 MB.'))
  const r = new FileReader()
  r.onload = () => ok(String(r.result))
  r.onerror = () => fail(new Error('The logo could not be read.'))
  r.readAsDataURL(f)
})

export default function Companies() {
  const list = useLiveQuery(() => db.companies.toArray())
  const [c, setC] = useState<Company>()
  const [error, setError] = useState('')
  if (!list) return null
  const edit = c ?? (list.length ? undefined : blankCompany())
  const set = (p: Partial<Company>) => setC({ ...edit!, ...p })

  const save = async () => {
    setError('')
    if (list.some((x) => x.id !== edit!.id && x.name.trim().toLowerCase() === edit!.name.trim().toLowerCase())) {
      setError('You already have a company with this name.')
      return
    }
    try {
      await db.companies.put({ ...edit!, name: edit!.name.trim() })
      await audit('Saved company', edit!.name)
      setC(undefined)
    } catch (e) { setError(message(e)) }
  }

  return (
    <>
      <Head title="Companies">{!edit && <button className="primary" onClick={() => setC(blankCompany())}>Add company</button>}</Head>
      <ErrorBox text={error} />
      {edit ? (
        <form className="card" onSubmit={(e) => { e.preventDefault(); void save() }}>
          <h2>{edit.id ? 'Edit company' : 'Your business details'}</h2>
          <div className="grid">
            <label>Business name<input required value={edit.name} onChange={(e) => set({ name: e.target.value })} /></label>
            <label>Tax ID (GSTIN, VAT, EIN)<input value={edit.taxId} onChange={(e) => set({ taxId: e.target.value })} /></label>
            <label>Phone<input value={edit.phone} onChange={(e) => set({ phone: e.target.value })} /></label>
            <label>Email<input type="email" value={edit.email} onChange={(e) => set({ email: e.target.value })} /></label>
            <label className="wide">Address<textarea value={edit.address} onChange={(e) => set({ address: e.target.value })} /></label>
            <label className="wide">Payment details printed on documents<textarea value={edit.bankDetails} onChange={(e) => set({ bankDetails: e.target.value })} /></label>
            <label>Number prefix<input value={edit.prefix} onChange={(e) => set({ prefix: e.target.value })} /></label>
            <label>Next number<input type="number" min={1} required value={edit.nextNumber || ''} onChange={(e) => set({ nextNumber: Number(e.target.value) })} /></label>
            <label>Currency<select value={edit.currency} onChange={(e) => set({ currency: e.target.value })}>{CURRENCIES.map((x) => <option key={x}>{x}</option>)}</select></label>
            <label>Usual tax type<select value={edit.taxMode} onChange={(e) => set({ taxMode: e.target.value as TaxMode })}>
              {Object.entries(TAX_MODES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
            <label>Usual tax %<input type="number" min={0} max={100} step="any" required value={edit.taxPct} onChange={(e) => set({ taxPct: e.target.value })} /></label>
            <label>Document color<input type="color" value={edit.accent} onChange={(e) => set({ accent: e.target.value })} /></label>
          </div>
          <div style={{ margin: '14px 0' }}>
            {edit.logo && <div className="row" style={{ marginBottom: 8 }}><img src={edit.logo} alt="Your logo" style={{ maxHeight: 60, maxWidth: 200 }} />
              <button type="button" onClick={() => set({ logo: '' })}>Remove logo</button></div>}
            <DropFile accept="image/png,image/jpeg" onFile={async (f) => { try { set({ logo: await readImage(f) }); setError('') } catch (e) { setError(message(e)) } }}>
              Drop your logo here (PNG or JPEG, up to 1 MB)</DropFile>
          </div>
          <div className="row"><button className="primary">Save company</button>
            {list.length > 0 && <button type="button" onClick={() => { setC(undefined); setError('') }}>Cancel</button>}</div>
        </form>
      ) : list.map((x) => (
        <div className="card row" key={x.id} style={{ justifyContent: 'space-between' }}>
          <div><b>{x.name}</b><div className="muted">Next number {x.prefix}{x.nextNumber} · {x.currency} · {TAX_MODES[x.taxMode]}</div></div>
          <button onClick={() => setC(x)}>Edit</button></div>
      ))}
    </>
  )
}
