import Papa from 'papaparse'
import regularUrl from 'dejavu-fonts-ttf/ttf/DejaVuSans.ttf?url'
import boldUrl from 'dejavu-fonts-ttf/ttf/DejaVuSans-Bold.ttf?url'
import type { Bill, Company, DocData, Status } from './types'
import { FIELD_LABELS, headerFields, recordsFromRows, type Parsed } from './parse'
import type { Fonts } from './pdf'

let fonts: Promise<Fonts> | undefined
const loadFonts = () => (fonts ??= Promise.all([regularUrl, boldUrl].map(async (u) => {
  const r = await fetch(u)
  if (!r.ok) throw new Error('The PDF fonts could not be loaded. Check your connection and try again.')
  return r.arrayBuffer()
})).then(([regular, bold]) => ({ regular, bold })).catch((e) => { fonts = undefined; throw e }))

export async function makePdf(company: Company, data: DocData, status: Status): Promise<Blob> {
  const [{ renderPdf }, f] = await Promise.all([import('./pdf'), loadFonts()])
  return new Blob([(await renderPdf(company, data, status, f)) as BlobPart], { type: 'application/pdf' })
}
export const billPdf = (b: Bill) => makePdf(b.company, b.data, b.status)

const safe = (s: string) => s.replace(/[^\p{L}\p{N}._-]+/gu, '_') || 'document'
export const pdfName = (b: Bill) => `${safe(b.data.number)}${b.status === 'approved' ? '' : `_${b.status}`}.pdf`

export function download(blob: Blob, name: string) {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 30_000)
}

export async function zipBills(bills: Bill[], onProgress: (n: number) => void): Promise<Blob> {
  const { default: JSZip } = await import('jszip')
  const zip = new JSZip()
  const used = new Set<string>()
  for (const [i, b] of bills.entries()) {
    let name = pdfName(b)
    if (used.has(name.toLowerCase())) name = name.replace(/\.pdf$/, `_${b.id}.pdf`)
    used.add(name.toLowerCase())
    zip.file(name, await billPdf(b))
    onProgress(i + 1)
  }
  return zip.generateAsync({ type: 'blob' })
}

/** Quotes cells and stops spreadsheet programs from running text as a formula. */
export function toCsv(rows: string[][]): Blob {
  const text = Papa.unparse(rows, { escapeFormulae: true })
  return new Blob(['\ufeff', text], { type: 'text/csv' })
}

const MAX_BYTES = 10 * 1024 * 1024

export async function readRows(file: File): Promise<string[][]> {
  if (file.size > MAX_BYTES) throw new Error('The file is larger than 10 MB.')
  const ext = file.name.split('.').pop()?.toLowerCase()
  if (ext === 'xlsx') {
    const { readSheet } = await import('read-excel-file/browser')
    const rows = await readSheet(file)
    return rows.map((r) => r.map((c) => (c instanceof Date ? c.toISOString().slice(0, 10) : String(c ?? '').trim())))
  }
  if (ext === 'csv' || ext === 'txt') {
    const bytes = await file.arrayBuffer()
    let text: string
    try { text = new TextDecoder('utf-8', { fatal: true }).decode(bytes) } catch { text = new TextDecoder('windows-1252').decode(bytes) }
    const { data } = Papa.parse<string[]>(text, { skipEmptyLines: 'greedy' })
    return data.map((r) => r.map((c) => c.trim()))
  }
  throw new Error('Please choose an .xlsx or .csv file.')
}

/** The header may sit below a title, so the first ten rows are searched for it. */
export function rowsToRecords(rows: string[][]): Parsed[] {
  for (let i = 0; i < Math.min(rows.length, 10); i++) {
    const header = headerFields(rows[i].map((c) => c.replace(/_/g, ' ')))
    if (header) return recordsFromRows(header, rows.slice(i + 1), rows[i])
  }
  throw new Error(`No column headings were recognised. Use names such as: ${[FIELD_LABELS.number, FIELD_LABELS.customerName, FIELD_LABELS.description, FIELD_LABELS.quantity, FIELD_LABELS.rate].join(', ')}.`)
}
