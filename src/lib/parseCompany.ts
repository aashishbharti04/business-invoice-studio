import type { Company } from './types'
import { CURRENCIES } from './types'
import { toDecimal } from './calc'

type Key = 'name' | 'address' | 'addressPart' | 'taxId' | 'phone' | 'email' | 'bank' | 'prefix' | 'nextNumber' | 'currency' | 'taxMode' | 'taxPct'

const LABELS: Record<Key, string[]> = {
  name: ['name', 'business name', 'company name', 'company', 'business', 'firm name', 'firm', 'trade name', 'shop name', 'legal name'],
  address: ['address', 'business address', 'company address', 'office address', 'registered address', 'office', 'location'],
  addressPart: ['city', 'state', 'district', 'pin', 'pincode', 'pin code', 'zip', 'zip code', 'postal code', 'country', 'street', 'landmark'],
  taxId: ['tax id', 'gstin', 'gst', 'gst no', 'gst number', 'gstin no', 'gstin number', 'gstin/uin', 'vat', 'vat no', 'vat number', 'ein', 'tax number', 'trn'],
  phone: ['phone', 'phone no', 'phone number', 'mobile', 'mobile no', 'mobile number', 'contact', 'contact no', 'contact number', 'tel', 'telephone', 'ph', 'ph no', 'whatsapp', 'cell'],
  email: ['email', 'e-mail', 'email id', 'email address', 'mail', 'mail id'],
  bank: ['bank', 'bank name', 'bank details', 'payment details', 'account name', 'account holder', 'account holder name', 'account no', 'account number', 'a/c', 'a/c no', 'a/c number', 'a/c name', 'acc no', 'ifsc', 'ifsc code', 'branch', 'branch name', 'swift', 'swift code', 'iban', 'routing number', 'sort code', 'upi', 'upi id', 'account type'],
  prefix: ['prefix', 'number prefix', 'invoice prefix'],
  nextNumber: ['next number', 'next invoice number', 'next invoice no', 'invoice number', 'invoice no', 'starting number'],
  currency: ['currency'],
  taxMode: ['tax type', 'usual tax type', 'gst type'],
  taxPct: ['tax', 'tax %', 'tax rate', 'usual tax', 'usual tax %', 'gst %', 'gst rate', 'vat %', 'vat rate'],
}
const LOOKUP = new Map<string, Key>()
for (const [k, names] of Object.entries(LABELS)) for (const n of names) LOOKUP.set(n, k as Key)
const norm = (s: string) => s.toLowerCase().replace(/[._*#]/g, ' ').replace(/\s+/g, ' ').trim()

const EMAIL = /[^\s@:;,<>]+@[^\s@:;,<>]+\.[a-z]{2,}/i
const GSTIN = /\b\d{2}[A-Z]{5}\d{4}[A-Z][A-Z\d]Z[A-Z\d]\b/i
const PHONE = /^(?:(?:ph|phone|tel|mob|mobile|call)[\s.:]*)?(\+?[\d(][\d\s()/,-]{7,40}\d)$/i

export interface ParsedCompany {
  found: Partial<Company>
  unmatched: string[]
  review: string[]
}

/** Reads business details, with or without labels. Lines it cannot place are returned, never dropped. */
export function parseCompany(raw: string): ParsedCompany {
  const found: Partial<Company> = {}
  const unmatched: string[] = []
  const review: string[] = []
  const address: string[] = []
  const bank: string[] = []
  let last: Key | undefined

  const once = (k: 'name' | 'taxId' | 'email' | 'prefix' | 'currency' | 'taxPct', label: string, v: string) => {
    if (found[k] && found[k] !== v) review.push(`${label} appears twice: "${found[k]}" and "${v}". The first was kept.`)
    else found[k] = v
  }
  const phone = (v: string) => { found.phone = found.phone && found.phone !== v ? `${found.phone}, ${v}` : v }

  const put = (key: Key, label: string, value: string) => {
    if (key === 'name') once('name', 'Business name', value)
    else if (key === 'address' || key === 'addressPart') address.push(value)
    else if (key === 'phone') phone(value)
    else if (key === 'email') once('email', 'Email', value)
    else if (key === 'bank') bank.push(/^(bank|payment) details$/i.test(label) ? value : `${label}: ${value}`)
    else if (key === 'prefix') once('prefix', 'Number prefix', value)
    else if (key === 'taxId') {
      // "GST: 18%" is a rate, not an ID.
      if (/^\d{1,2}(\.\d+)?\s*%?$/.test(value)) put('taxPct', label, value)
      else once('taxId', 'Tax ID', value)
    } else if (key === 'nextNumber') {
      const m = /^(.*?)(\d{1,12})$/.exec(value)
      if (m && Number(m[2]) > 0) {
        found.nextNumber = Number(m[2])
        const zeros = /^0*/.exec(m[2])![0]
        if (m[1] || zeros) once('prefix', 'Number prefix', m[1] + zeros)
      } else review.push(`Next number "${value}" is not a number.`)
    } else if (key === 'currency') {
      const c = value.toUpperCase()
      const code = CURRENCIES.find((x) => c.includes(x)) ?? (/₹|RUPEE/.test(c) ? 'INR' : undefined)
      if (code) once('currency', 'Currency', code)
      else review.push(`Currency "${value}" is not supported.`)
    } else if (key === 'taxPct') {
      const p = toDecimal(value)
      if (p && p.gte(0) && p.lte(100)) once('taxPct', 'Tax %', p.toString())
      else review.push(`Tax rate "${value}" is not a percentage.`)
    } else if (key === 'taxMode') {
      if (/cgst|sgst/i.test(value)) found.taxMode = 'cgst_sgst'
      else if (/igst/i.test(value)) found.taxMode = 'igst'
      else if (/^(no|none|no tax)$/i.test(value)) found.taxMode = 'none'
      else if (/single|vat|sales/i.test(value)) found.taxMode = 'single'
      else review.push(`Tax type "${value}" was not understood. Please choose it.`)
    }
  }

  for (const line of raw.replace(/\r/g, '').split('\n').map((l) => l.trim())) {
    if (!line) { if (last !== 'name') last = undefined; continue }
    const m = /^([^:=\t]{1,30}?)\s*(?::|=|\t|\s[-–—]\s)\s*(.*)$/.exec(line)
    const key = m ? LOOKUP.get(norm(m[1])) : LOOKUP.get(norm(line))
    if (key) {
      last = key
      const value = m?.[2].trim()
      if (value) put(key, m![1].trim(), value)
      continue
    }
    // No label: recognise the value itself.
    const mail = EMAIL.exec(line)?.[0]
    const gst = GSTIN.exec(line)?.[0]
    const tel = PHONE.exec(line)?.[1]
    if (gst) { put('taxId', '', gst.toUpperCase()); continue }
    if (mail && line.length < mail.length + 12) { put('email', '', mail); continue }
    if (tel && tel.replace(/\D/g, '').length >= 8 && last !== 'bank') { phone(tel.trim()); continue }
    if (m && /^[\p{L} ]+$/u.test(m[1]) && line.includes(':')) { unmatched.push(line); last = undefined; continue }
    if (last && last !== 'name' && last !== 'address' && last !== 'addressPart' && last !== 'bank') last = undefined
    if (last === 'bank') bank.push(line)
    else if (!found.name) { put('name', '', line); last = 'name' }
    else if (last === 'name' || last === 'address' || last === 'addressPart') { address.push(line); last = 'address' }
    else unmatched.push(line)
  }
  if (address.length) found.address = address.join('\n')
  if (bank.length) found.bankDetails = bank.join('\n')
  if (found.taxPct && found.taxPct !== '0' && !found.taxMode) review.push(`Tax is ${found.taxPct}%. Please choose the usual tax type.`)
  return { found, unmatched, review }
}
