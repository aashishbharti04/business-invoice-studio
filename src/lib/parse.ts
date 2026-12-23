import type { DocData, Item } from './types'
import { CURRENCIES, DOC_TYPES } from './types'
import { calculate, toDecimal } from './calc'
import { GSTIN, THEIRS, companyKey, norm, prettyLabel } from './parseCompany'

export type Field =
  | 'company' | 'docType' | 'number' | 'date' | 'dueDate' | 'customerName' | 'customerAddress' | 'customerTaxId'
  | 'description' | 'quantity' | 'rate' | 'lineAmount' | 'discountPct' | 'taxPct' | 'discount' | 'charges'
  | 'suppliedTotal' | 'currency' | 'notes' | 'customerPhone' | 'customerEmail' | 'extra' | 'subtotal' | 'cgst' | 'sgst'
  | 'taxAmount' | 'taxKind' | 'previousBalance' | 'paymentReceived' | 'amountDue'

export const FIELD_LABELS: Record<Field, string> = {
  company: 'Company', docType: 'Document type', number: 'Invoice number', date: 'Invoice date', dueDate: 'Due date',
  customerName: 'Customer name', customerAddress: 'Customer address', customerTaxId: 'Customer tax ID',
  description: 'Description', quantity: 'Quantity', rate: 'Rate', lineAmount: 'Line amount', discountPct: 'Line discount %',
  taxPct: 'Tax %', discount: 'Discount amount', charges: 'Extra charges', suppliedTotal: 'Total', currency: 'Currency', notes: 'Notes',
  customerPhone: 'Customer phone', customerEmail: 'Customer email', extra: 'Extra details', subtotal: 'Subtotal', cgst: 'CGST', sgst: 'SGST',
  taxAmount: 'Tax amount', taxKind: 'Tax type', previousBalance: 'Previous balance', paymentReceived: 'Payment received', amountDue: 'Total amount due',
}

const ALIASES: Record<Field, string[]> = {
  company: ['company', 'company name', 'business', 'business name', 'seller', 'supplier'],
  docType: ['document type', 'doc type', 'type'],
  number: ['invoice number', 'invoice no', 'invoice num', 'invoice id', 'invoice #', 'invoice', 'inv no', 'inv #', 'bill number', 'bill no', 'bill #', 'document number', 'document no', 'doc no', 'quotation no', 'quote no', 'receipt no'],
  date: ['invoice date', 'bill date', 'issue date', 'document date', 'date', 'dated'],
  dueDate: ['due date', 'payment due', 'pay by', 'due'],
  customerName: ['customer name', 'customer', 'client name', 'client', 'bill to', 'billed to', 'buyer', 'buyer name'],
  customerAddress: ['customer address', 'client address', 'billing address', 'bill to address', 'address'],
  customerTaxId: ['customer gstin', 'customer gst', 'client gstin', 'buyer gstin', 'customer tax id', 'gstin', 'vat no'],
  description: ['description', 'item description', 'item', 'items', 'particulars', 'product', 'service', 'details'],
  quantity: ['quantity', 'qty', 'qnty', 'units', 'hours', 'nos'],
  rate: ['rate', 'unit price', 'price', 'unit rate', 'unit cost', 'price per unit'],
  lineAmount: ['amount', 'line total', 'line amount', 'taxable value'],
  discountPct: ['discount %', 'discount percent', 'disc %', 'line discount'],
  taxPct: ['tax', 'tax %', 'tax rate', 'tax percentage', 'gst', 'gst %', 'gst rate', 'igst', 'igst %', 'igst rate', 'vat', 'vat %', 'vat rate', 'sales tax', 'sales tax %'],
  discount: ['discount', 'discount amount'],
  charges: ['charges', 'additional charges', 'extra charges', 'shipping', 'freight', 'delivery'],
  suppliedTotal: ['grand total', 'total', 'total amount', 'amount due', 'net total', 'invoice total', 'net payable', 'total current charges', 'current charges'],
  currency: ['currency'],
  notes: ['notes', 'note', 'remarks', 'terms'],
  customerPhone: ['customer phone', 'customer phone number', 'customer mobile', 'customer contact', 'client phone', 'client mobile', 'buyer phone'],
  customerEmail: ['customer email', 'customer email id', 'client email', 'buyer email'],
  extra: [], // see EXTRA
  subtotal: ['subtotal', 'sub total', 'taxable amount'],
  cgst: ['cgst', 'cgst %', 'cgst rate', 'cgst amount'],
  sgst: ['sgst', 'sgst %', 'sgst rate', 'sgst amount'],
  taxAmount: ['tax amount', 'gst amount', 'igst amount', 'vat amount', 'total tax'],
  taxKind: [],
  previousBalance: ['previous balance', 'opening balance', 'balance forward'],
  paymentReceived: ['payment received', 'payments received', 'amount paid', 'advance', 'advance paid'],
  amountDue: ['total amount due', 'total due', 'balance due'],
}
/** Printed in the header of the document as they are. */
const EXTRA = new Set(['customer id', 'client id', 'customer number', 'customer no', 'billing period', 'service period', 'period', 'payment terms',
  'payment status', 'payment method', 'po number', 'po no', 'purchase order', 'reference', 'reference no', 'ref no', 'order number', 'order no',
  'order date', 'project', 'project name', 'place of supply'])

const LOOKUP = new Map<string, Field>()
for (const [f, names] of Object.entries(ALIASES)) for (const n of names) LOOKUP.set(n, f as Field)
const BARE = [...LOOKUP].filter(([, f]) => f === 'number' || f === 'date' || f === 'dueDate').sort((a, b) => b[0].length - a[0].length)

export const matchField = (label: string): Field | undefined =>
  LOOKUP.get(norm(label)) ?? LOOKUP.get(norm(label).replace(/\s*\(.*\)$/, ''))

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']

export interface ParsedDate { iso: string; ambiguous: boolean }

/** `monthFirst` is set when another date in the same data proves the order. */
export function parseDate(s: string, monthFirst?: boolean): ParsedDate | null {
  const make = (y: number, m: number, d: number, ambiguous = false): ParsedDate | null => {
    if (y < 100) y += 2000
    const t = new Date(Date.UTC(y, m - 1, d))
    if (t.getUTCMonth() !== m - 1 || t.getUTCDate() !== d) return null
    return { iso: t.toISOString().slice(0, 10), ambiguous }
  }
  const month = (w: string) => MONTHS.indexOf(w.slice(0, 3).toLowerCase()) + 1
  const t = s.trim().replace(/(\d)(st|nd|rd|th)\b/i, '$1')
  let m = t.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:T.*)?$/)
  if (m) return make(+m[1], +m[2], +m[3])
  m = t.match(/^(\d{1,2})[-/. ](\d{1,2})[-/. ](\d{4}|\d{2})$/)
  if (m) {
    const [a, b, y] = [+m[1], +m[2], +m[3]]
    if (a <= 12 && b > 12) return make(y, a, b)
    if (monthFirst && a <= 12) return make(y, a, b)
    return make(y, b, a, monthFirst === undefined && a <= 12 && b <= 12 && a !== b) // day first; flagged when unclear
  }
  m = t.match(/^(\d{1,2})[-/ ]+([A-Za-z]{3,9})[-/, ]+(\d{4}|\d{2})$/)
  if (m && month(m[2])) return make(+m[3], month(m[2]), +m[1])
  m = t.match(/^([A-Za-z]{3,9})\.?[ -]+(\d{1,2}),?[ -]+(\d{4})$/)
  if (m && month(m[1])) return make(+m[3], month(m[1]), +m[2])
  return null
}

export type RawItem = Partial<Record<'description' | 'quantity' | 'rate' | 'lineAmount' | 'discountPct' | 'taxPct', string>>

export interface Parsed {
  fields: Partial<Record<Field, string>>
  items: RawItem[]
  /** Things a person must confirm. */
  review: string[]
  unmatched: string[]
}

const ITEM_FIELDS = new Set<Field>(['description', 'quantity', 'rate', 'lineAmount', 'discountPct', 'taxPct'])
const empty = (): Parsed => ({ fields: {}, items: [], review: [], unmatched: [] })

interface Split { field?: Field; label?: string; index?: number; value: string }

export function splitLine(line: string): Split | null {
  const sep = line.match(/^\s*([^:=\t]{1,40}?)\s*(?::|=|\t|\s[-–—]\s)\s*(.*)$/)
  if (sep) {
    const [label, value] = [sep[1].trim(), sep[2].trim()]
    // ITEM_1_RATE, "Item 2 description", "Item 3"
    const numbered = /^(?:item|line|product|service)\s*(\d{1,3})(?:\s+(.+))?$/.exec(norm(label))
    if (numbered) {
      const part = numbered[2]
      const f = !part || part === 'name' ? 'description' : part === 'total' ? 'lineAmount' : matchField(part)
      if (f && ITEM_FIELDS.has(f)) return { field: f, label, index: Number(numbered[1]), value }
    }
    if (EXTRA.has(norm(label))) return { field: 'extra', label, value }
    const field = matchField(label)
    if (field || companyKey(label).key) return { field, label, value }
  }
  // "Bill No. INV-1025": known label, no separator, and a value that contains a digit.
  const n = line.trim().toLowerCase().replace(/[._*]/g, ' ')
  for (const [alias, field] of BARE) {
    if (!n.startsWith(`${alias} `)) continue
    const value = line.trim().slice(alias.length).replace(/^[\s.:#-]+/, '')
    if (/\d/.test(value)) return { field, value }
  }
  return sep ? { value: sep[2].trim() } : null
}

export const cellsOf = (line: string) =>
  (line.includes('\t') ? line.split('\t') : line.includes('|') ? line.replace(/^\s*\||\|\s*$/g, '').split('|') : [line]).map((c) => c.trim())

export function headerFields(cells: string[]): (Field | undefined)[] | null {
  if (cells.length < 2) return null
  const fields = cells.map(matchField)
  const hits = fields.filter(Boolean)
  return hits.length >= 2 && hits.length >= cells.length / 2 && new Set(hits).size === hits.length ? fields : null
}

/** Groups table rows into documents. Consecutive rows with one invoice number are items of that document. */
export function recordsFromRows(header: (Field | undefined)[], rows: string[][], headerNames: string[] = []): Parsed[] {
  const out: Parsed[] = []
  for (const row of rows) {
    if (row.every((c) => !c)) continue
    const f: Partial<Record<Field, string>> = {}
    header.forEach((k, i) => { if (k && row[i]) f[k] = row[i] })
    const item: RawItem = {}
    for (const k of ITEM_FIELDS) if (f[k]) item[k as keyof RawItem] = f[k]
    let rec = out.at(-1)
    if (!rec || (header.includes('number') && f.number !== rec.fields.number)) {
      rec = empty()
      rec.unmatched = headerNames.filter((h, i) => h && !header[i])
      out.push(rec)
    }
    for (const [k, v] of Object.entries(f) as [Field, string][]) {
      if (ITEM_FIELDS.has(k)) continue
      const old = rec.fields[k]
      if (old && old !== v) rec.review.push(`${FIELD_LABELS[k]} differs between rows: "${old}" and "${v}". The first was kept.`)
      else rec.fields[k] = v
    }
    if (Object.keys(item).length) rec.items.push(item)
  }
  return out
}

export function parseText(raw: string): Parsed[] {
  const lines = raw.replace(/\r/g, '').split('\n')
  const docs: Parsed[] = []
  let cur = empty()
  let last: Field | 'ours' | undefined
  let section: 'ours' | 'theirs' | undefined // whose address, phone or tax ID a plain label is about
  let numbered = new Map<number, RawItem>()
  const push = () => {
    if (Object.keys(cur.fields).length || cur.items.length) docs.push(cur)
    cur = empty()
    numbered = new Map()
  }

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]
    if (!line.trim()) { last = undefined; continue }
    if (/^[\s\-|:=+]+$/.test(line)) continue

    const names = cellsOf(line)
    const header = headerFields(names)
    if (header) {
      const rows: string[][] = []
      while (i + 1 < lines.length) {
        const cells = cellsOf(lines[i + 1])
        if (cells.length < 2) break
        const label = matchField(cells.find(Boolean) ?? '')
        if (label && !ITEM_FIELDS.has(label)) break // "Total<TAB>11800" footer
        i++
        if (!cells.every((c) => /^[-:=+]*$/.test(c))) rows.push(cells)
      }
      const recs = recordsFromRows(header, rows, names)
      if (header.includes('number')) {
        push()
        docs.push(...recs)
      } else {
        for (const r of recs) {
          cur.items.push(...r.items)
          cur.review.push(...r.review)
          cur.unmatched.push(...r.unmatched)
          for (const [k, v] of Object.entries(r.fields) as [Field, string][]) cur.fields[k] ??= v
        }
      }
      last = undefined
      section = undefined
      continue
    }

    const kv: Split | null = splitLine(line.replace(/^\t+/, ''))
    if (kv?.label) {
      const { key, ours } = companyKey(kv.label)
      const personal = key === 'address' || key === 'addressPart' || key === 'phone' || key === 'email' || key === 'taxId'
      const isTaxId = kv.field === 'taxPct' && GSTIN.test(kv.value)
      // The issuer's own details belong to the company record, not to the document.
      if ((ours && !!key && kv.field !== 'company') || (section === 'ours' && (isTaxId || (personal && kv.field !== 'taxPct')))
        || (!kv.field && (key === 'bank' || key === 'website' || key === 'prefix'))) {
        if (ours) section = 'ours'
        last = 'ours'
        continue
      }
      if (isTaxId) kv.field = 'customerTaxId'
      else if (!kv.field && personal) {
        if (key === 'addressPart') {
          cur.fields.customerAddress = [cur.fields.customerAddress, kv.value].filter(Boolean).join('\n')
          last = 'customerAddress'
          continue
        }
        kv.field = key === 'phone' ? 'customerPhone' : key === 'email' ? 'customerEmail' : key === 'taxId' ? 'customerTaxId' : 'customerAddress'
      }
      if (kv.field === 'company') section = 'ours'
      else if (THEIRS.test(norm(kv.label)) || kv.field?.startsWith('customer')) section = 'theirs'
      else if (kv.field === 'number') section = undefined
    }
    if (kv?.field === 'extra') {
      last = 'extra'
      if (kv.value) cur.fields.extra = [cur.fields.extra, `${prettyLabel(kv.label!)}: ${kv.value}`].filter(Boolean).join('\n')
      continue
    }
    if (kv?.field && kv.index !== undefined) {
      let item = numbered.get(kv.index)
      if (!item) { numbered.set(kv.index, (item = {})); cur.items.push(item) }
      if (kv.value) item[kv.field as keyof RawItem] = kv.value
      last = undefined
      continue
    }
    if (kv?.field) {
      const { field } = kv
      let { value } = kv
      last = field
      if (kv.label && /^igst/.test(norm(kv.label))) cur.fields.taxKind = 'igst'
      if (field === 'cgst' || field === 'sgst') {
        // Kept apart as "9%" for a rate and "720" for an amount.
        const rate = / (rate|%)$/.test(norm(kv.label ?? '')) || value.trim().endsWith('%')
        if (rate && value) value = `${value.replace(/%/g, '').trim()}%`
        if (value) cur.fields[field] = [cur.fields[field], value].filter(Boolean).join('|')
        continue
      }
      if (!value) continue
      // A second invoice number, or a company line after one, starts the next document.
      if (cur.fields.number && ((field === 'number' && cur.fields.number !== value) || (field === 'company' && cur.fields.company))) push()
      if (ITEM_FIELDS.has(field)) {
        const key = field as keyof RawItem
        let item = cur.items.at(-1)
        if (!item || (item[key] !== undefined && key !== 'taxPct')) cur.items.push((item = {}))
        if (key === 'taxPct' && item.taxPct && item.taxPct !== value) {
          cur.review.push(`More than one tax rate was given for a line: "${item.taxPct}" and "${value}". The first was kept.`)
        } else item[key] = value
      } else if (cur.fields[field] && cur.fields[field] !== value) {
        cur.review.push(`${FIELD_LABELS[field]} appears twice: "${cur.fields[field]}" and "${value}". The first was kept.`)
      } else cur.fields[field] = value
      continue
    }
    if (!kv && last === 'ours') continue // second line of the company's address or bank details
    // Continuation of a multi-line value.
    if (!kv && last && ['description', 'customerAddress', 'notes'].includes(last)) {
      const text = line.trim()
      if (last === 'description') {
        if (!cur.items.length) cur.items.push({})
        const item = cur.items.at(-1)!
        item.description = item.description ? `${item.description}\n${text}` : text
      } else {
        const k = last as 'customerAddress' | 'notes'
        cur.fields[k] = cur.fields[k] ? `${cur.fields[k]}\n${text}` : text
      }
      continue
    }
    cur.unmatched.push(line.trim())
    last = undefined
  }
  push()
  return docs
}

/** Turns extracted text into document data. Gaps and doubts go to `review` instead of being guessed silently. */
export function toDocData(p: Parsed, base: DocData): { data: DocData; review: string[] } {
  const review = [...p.review]
  const f = p.fields
  const data: DocData = { ...base }
  const number = (v: string | undefined, label: string, fallback: string) => {
    if (v === undefined) return fallback
    const d = toDecimal(v)
    if (d) return d.toString()
    review.push(`${label} "${v}" is not a number. Please correct it.`)
    return v
  }
  // One clear date, such as 23-12-2026, settles the order for the others.
  const numeric = [f.date, f.dueDate, ...(f.extra?.match(/\b\d{1,2}[-/.]\d{1,2}[-/.]\d{2,4}\b/g) ?? [])]
    .map((v) => /^\s*(\d{1,2})[-/. ](\d{1,2})[-/. ]\d{2,4}\s*$/.exec(v ?? '')).filter((m) => !!m)
  const dayFirst = numeric.some((m) => Number(m[1]) > 12)
  const monthLeads = numeric.some((m) => Number(m[2]) > 12)
  const order = dayFirst === monthLeads ? undefined : monthLeads
  const date = (v: string | undefined, label: string, fallback: string) => {
    if (v === undefined) return fallback
    const d = parseDate(v, order)
    if (!d) { review.push(`${label} "${v}" is not a date I can read.`); return '' }
    if (d.ambiguous) review.push(`${label} "${v}" could be day/month or month/day. It was read as day first: ${d.iso}. Please confirm.`)
    return d.iso
  }

  if (f.docType) {
    const t = DOC_TYPES.find((x) => x === f.docType!.toUpperCase())
    if (t) data.docType = t
    else review.push(`Document type "${f.docType}" is not one of: ${DOC_TYPES.join(', ')}.`)
  }
  if (f.number) data.number = f.number
  data.date = date(f.date, 'Invoice date', base.date)
  data.dueDate = date(f.dueDate, 'Due date', base.dueDate)
  const days = Number(/^Payment terms: .*?(\d{1,3}) days/im.exec(f.extra ?? '')?.[1])
  if (days && !data.dueDate && data.date) data.dueDate = new Date(Date.parse(data.date) + days * 864e5).toISOString().slice(0, 10)
  data.customerName = f.customerName ?? base.customerName
  const contact = [f.customerPhone && `Phone: ${f.customerPhone}`, f.customerEmail && `Email: ${f.customerEmail}`].filter(Boolean)
  data.customerAddress = [f.customerAddress ?? base.customerAddress, ...contact].filter(Boolean).join('\n')
  data.extra = f.extra ?? base.extra
  data.customerTaxId = f.customerTaxId ?? base.customerTaxId
  data.notes = f.notes ?? base.notes
  data.charges = number(f.charges, 'Extra charges', base.charges)
  data.suppliedTotal = number(f.suppliedTotal, 'Total', '')
  const carried = (toDecimal(f.previousBalance) ?? toDecimal(0)!).minus(toDecimal(f.paymentReceived)?.abs() ?? 0)
  if (!carried.isZero()) {
    review.push(carried.lt(0)
      ? `A payment of ${carried.abs().toFixed(2)} was found. It is not taken off the total on this document.`
      : `A previous balance less payments of ${carried.toFixed(2)} was found. This document shows only the current charges.`)
  }
  if (f.amountDue && !f.suppliedTotal) {
    const due = toDecimal(f.amountDue)
    data.suppliedTotal = due ? due.minus(carried).toString() : number(f.amountDue, 'Total amount due', '')
  }

  // CGST and SGST are given for the whole document.
  const part = (v: string | undefined, rate: boolean) => toDecimal(v?.split('|').find((x) => x.endsWith('%') === rate))
  const [cgst, sgst] = [part(f.cgst, true), part(f.sgst, true)]
  let documentTax: string | undefined
  if (cgst && sgst) {
    documentTax = cgst.plus(sgst).toString()
    data.taxMode = 'cgst_sgst'
    if (!cgst.equals(sgst)) review.push(`CGST is ${cgst}% but SGST is ${sgst}%. They are normally equal. Please correct the tax.`)
  } else if (cgst || sgst) review.push('Only one of CGST and SGST has a rate. Please check the tax.')
  else if (f.cgst && f.sgst) data.taxMode = 'cgst_sgst'
  if (f.taxKind === 'igst') data.taxMode = 'igst'

  const amounts = [f.suppliedTotal, ...p.items.flatMap((i) => [i.rate, i.lineAmount])].join(' ')
  if (f.currency) {
    const c = f.currency.toUpperCase()
    if (CURRENCIES.includes(c)) data.currency = c
    else review.push(`Currency "${f.currency}" is not supported.`)
  } else if (/₹|\bRs\b/i.test(amounts)) data.currency = 'INR'
  else if (/€/.test(amounts)) data.currency = 'EUR'
  else if (/£/.test(amounts)) data.currency = 'GBP'
  else if (/\$/.test(amounts) && !['USD', 'CAD', 'AUD'].includes(base.currency)) {
    data.currency = 'USD'
    review.push('Amounts use "$", so the currency was set to USD. Please confirm.')
  }

  if (p.items.length) {
    // A tax rate given before the first item is about all of them.
    const real = p.items.filter((i) => i.description || i.quantity || i.rate || i.lineAmount)
    const list = real.length ? real : p.items
    const defaultTax = base.items[0]?.taxPct ?? '0'
    const sharedTax = documentTax ?? p.items.find((i) => i.taxPct)?.taxPct
    data.items = list.map((i, n): Item => {
      const line = `Line ${n + 1}`
      const quantity = number(i.quantity, `${line} quantity`, '1')
      let rate = number(i.rate, `${line} rate`, '')
      const amount = i.lineAmount === undefined ? null : toDecimal(i.lineAmount)
      const q = toDecimal(quantity)
      const r = toDecimal(rate)
      if (!rate && amount && q && !q.isZero()) {
        rate = amount.div(q).toDecimalPlaces(4).toString()
        if (i.quantity !== undefined) review.push(`${line} has no rate. ${rate} was worked out from the amount. Please confirm.`)
      } else if (amount && q && r && !i.discountPct && !q.times(r).toDecimalPlaces(2).equals(amount)) {
        review.push(`${line}: quantity × rate is ${q.times(r).toFixed(2)}, but the data says ${amount.toFixed(2)}.`)
      }
      return {
        description: i.description ?? '', quantity, rate,
        discountPct: number(i.discountPct, `${line} discount`, '0'),
        taxPct: number(i.taxPct ?? sharedTax, `${line} tax`, defaultTax),
      }
    })
    if (sharedTax && !documentTax && list.some((i) => !i.taxPct)) review.push(`Tax ${sharedTax} was applied to lines without their own tax rate. Please confirm.`)
    // Excel stores 18% as 0.18.
    data.items.forEach((i, n) => {
      const t = toDecimal(i.taxPct)
      if (t && t.gt(0) && t.lt(1)) review.push(`Line ${n + 1} tax is ${i.taxPct}%. If you meant ${t.times(100)}%, please correct it.`)
    })
    if (sharedTax && data.taxMode === 'none' && data.items.some((i) => toDecimal(i.taxPct)?.gt(0))) data.taxMode = 'single'
  }
  if (f.discount) {
    const pct = f.discount.trim().endsWith('%') ? toDecimal(f.discount) : null
    if (pct) {
      data.items = data.items.map((i) => ({ ...i, discountPct: pct.toString() }))
      review.push(`Discount ${pct}% was applied to every line. Please confirm.`)
    } else data.discount = number(f.discount, 'Discount', base.discount)
  }
  // Compare the other amounts in the data with the calculation.
  const t = calculate(data)
  const compare = (v: string | undefined, label: string, actual: typeof t.total) => {
    const d = toDecimal(v)
    if (d && !d.equals(actual)) review.push(`Your data says ${label} is ${d.toFixed(2)}, but it calculates to ${actual.toFixed(2)}.`)
  }
  const taxSum = t.taxes.reduce((a, x) => a.plus(x.amount), t.total.minus(t.total))
  if (f.subtotal && !toDecimal(f.subtotal)?.equals(t.taxable)) compare(f.subtotal, 'the subtotal', t.subtotal)
  compare(f.taxAmount, 'the tax', taxSum)
  const [ca, sa] = [part(f.cgst, false), part(f.sgst, false)]
  if (ca && sa) compare(ca.plus(sa).toString(), 'CGST plus SGST', taxSum)
  return { data, review }
}
