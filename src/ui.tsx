import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Upload } from 'lucide-react'
import type { Issue } from './lib/validate'
import type { Company, DocData, Status } from './lib/types'
import { makePdf } from './lib/files'

export const Head = ({ title, children }: { title: string; children?: ReactNode }) => (
  <div className="head"><h1>{title}</h1><div className="row">{children}</div></div>
)

export const Pill = ({ status }: { status: Status }) => <span className={`pill ${status}`}>{status[0].toUpperCase() + status.slice(1)}</span>

const ICON = { error: 'Error', warning: 'Check', passed: 'Passed' }
export const Issues = ({ issues }: { issues: Issue[] }) => (
  <div>{issues.map((i, n) => (
    <div key={n} className={`issue ${i.level}`}><b>{ICON[i.level]}:</b> {i.message}{i.fix && <small>{i.fix}</small>}</div>
  ))}</div>
)

export const ErrorBox = ({ text }: { text: string }) =>
  text ? <div className="issue error" role="alert">{text}</div> : null

export const message = (e: unknown) => (e instanceof Error ? e.message : String(e))

export function DropFile({ accept, onFile, children }: { accept: string; onFile: (f: File) => void; children: ReactNode }) {
  const [over, setOver] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  return (
    <div className={`drop ${over ? 'over' : ''}`}
      onDragOver={(e) => { e.preventDefault(); setOver(true) }} onDragLeave={() => setOver(false)}
      onDrop={(e) => { e.preventDefault(); setOver(false); const f = e.dataTransfer.files[0]; if (f) onFile(f) }}>
      <p>{children}</p>
      <button type="button" onClick={() => input.current?.click()}><Upload size={16} aria-hidden />Choose file</button>
      <input ref={input} type="file" accept={accept} hidden
        onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) onFile(f) }} />
    </div>
  )
}

/** Shows the same PDF that is downloaded. */
export function PdfPreview({ company, data, status }: { company: Company; data: DocData; status: Status }) {
  const [url, setUrl] = useState('')
  const [error, setError] = useState('')
  const key = JSON.stringify([company, data, status])
  useEffect(() => {
    let live = true
    let made = ''
    const timer = setTimeout(async () => {
      try {
        const blob = await makePdf(company, data, status)
        if (!live) return
        made = URL.createObjectURL(blob)
        setUrl(made)
        setError('')
      } catch (e) { if (live) setError(message(e)) }
    }, 500)
    return () => { live = false; clearTimeout(timer); if (made) setTimeout(() => URL.revokeObjectURL(made), 5000) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])
  if (error) return <ErrorBox text={`The preview could not be made: ${error}`} />
  // Most phone browsers cannot show a PDF inside a page, so they get a link to open it.
  if (url && !navigator.pdfViewerEnabled) {
    return <p><a className="btn primary" href={url} target="_blank" rel="noreferrer">Open PDF preview</a></p>
  }
  return url ? <iframe className="pdf" title="Document preview" src={url} /> : <p className="muted">Preparing preview…</p>
}
