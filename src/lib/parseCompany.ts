import type { Company } from './types'
import { CURRENCIES } from './types'
import { toDecimal } from './calc'

export type CompanyKey = 'name' | 'address' | 'addressPart' | 'taxId' | 'phone' | 'email' | 'website' | 'bank' | 'prefix'
  | 'nextNumber' | 'currency' | 'taxMode' | 'taxPct' | 'halfTax'

const LABELS: Record<CompanyKey, string[]> = {
  name: ['name', 'business name', 'company name', 'company', 'business', 'firm name', 'firm', 'trade name', 'shop name', 'legal name', 'seller', 'seller name', 'supplier', 'supplier name'],
  address: ['address', 'office address', 'registered address', 'office', 'location'],
  addressPart: ['city', 'state', 'district', 'pin', 'pincode', 'pin code', 'zip', 'zip code', 'postal code', 'country', 'street', 'landmark'],
  taxId: ['tax id', 'gstin', 'gst', 'gst no', 'gst number', 'gstin no', 'gstin number', 'gstin/uin', 'vat', 'vat no', 'vat number', 'ein', 'tax number', 'trn'],
  phone: ['phone', 'phone no', 'phone number', 'mobile', 'mobile no', 'mobile number', 'contact', 'contact no', 'contact number', 'tel', 'telephone', 'ph', 'ph no', 'whatsapp', 'cell'],
  email: ['email', 'e-mail', 'email id', 'email address', 'mail', 'mail id'],
  website: ['website', 'web', 'site', 'url', 'web site'],
  bank: ['bank', 'bank name', 'bank details', 'payment details', 'account name', 'account holder', 'account holder name', 'account no', 'account number', 'a/c', 'a/c no', 'a/c number', 'a/c name', 'acc no', 'ifsc', 'ifsc code', 'branch', 'branch name', 'bank branch', 'swift', 'swift code', 'iban', 'routing number', 'sort code', 'upi', 'upi id', 'account type'],
  prefix: ['prefix', 'number prefix', 'invoice prefix'],
  nextNumber: ['next number', 'next invoice number', 'next invoice no', 'invoice number', 'invoice no', 'starting number'],
  currency: ['currency'],
  taxMode: ['tax type', 'usual tax type', 'gst type'],
  taxPct: ['tax', 'tax %', 'tax rate', 'usual tax', 'usual tax %', 'gst %', 'gst rate', 'vat %', 'vat rate'],
  halfTax: ['cgst rate', 'cgst %', 'sgst rate', 'sgst %'],
}
const LOOKUP = new Map<string, CompanyKey>()
for (const [k, names] of Object.entries(LABELS)) for (const n of names) LOOKUP.set(n, k as CompanyKey)

export const norm = (s: string) => s.toLowerCase().replace(/[._*]/g, ' ').replace(/\s+/g, ' ').trim()
const OURS = /^(?:company|business|seller|supplier|vendor|our|my|firm)\s+/
export const THEIRS = /^(?:customer|client|buyer|bill(?:ed)? to|ship(?:ped)? to|consignee)\b/

/** `ours` is true when the label itself says it is about the issuing company. */
export function companyKey(label: string): { key?: CompanyKey; ours: boolean } {
  const n = norm(label)
  const ours = OURS.test(n)
  return { key: LOOKUP.get(n) ?? (ours ? LOOKUP.get(n.replace(OURS, '')) : undefined), ours }
}

const ACRONYMS = /\b(ifsc|upi|iban|id|po|gst|gstin|hsn|sac|a\/c)\b/g
/** BANK_NAME -> "Bank name". Labels already written normally are kept. */
export const prettyLabel = (s: string) => {
  if (!s.includes('_') && s !== s.toUpperCase()) return s
  const t = s.toLowerCase().replace(/_+/g, ' ').trim().replace(ACRONYMS, (x) => x.toUpperCase())
  return t[0]?.toUpperCase() + t.slice(1)
}

const EMAIL = /[^\s@:;,<>]+@[^\s@:;,<>]+\.[a-z]{2,}/i
export const GSTIN = /\b\d{2}[A-Z]{5}\d{4}[A-Z][A-Z\d]Z[A-Z\d]\b/i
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
  const half: Record<string, string> = {}
  let last: CompanyKey | undefined
  let theirs = false // inside the customer's details

  const once = (k: 'name' | 'taxId' | 'email' | 'website' | 'prefix' | 'currency' | 'taxPct', label: string, v: string) => {
    if (found[k] && found[k] !== v) review.push(`${label} appears twice: "${found[k]}" and "${v}". The first was kept.`)
    else found[k] = v
  }
  const phone = (v: string) => { found.phone = found.phone && found.phone !== v ? `${found.phone}, ${v}` : v }

  const put = (key: CompanyKey, label: string, value: string) => {
    if (key === 'name') once('name', 'Business name', value)
    else if (key === 'address' || key === 'addressPart') address.push(value)
    else if (key === 'phone') {
      if (/\d{5}|\d[\d\s()-]{5,}\d/.test(value)) phone(value)
      else unmatched.push(`${label}: ${value}`)
    } else if (key === 'email') once('email', 'Email', value)
    else if (key === 'website') once('website', 'Website', value)
    else if (key === 'bank') bank.push(/^(bank|payment)[ _]details$/i.test(label) ? value : `${prettyLabel(label)}: ${value}`)
    else if (key === 'prefix') once('prefix', 'Number prefix', value)
    else if (key === 'halfTax') half[norm(label).slice(0, 4)] = value
    else if (key === 'taxId') {
      // "GST: 18%" is a rate, not an ID.
      if (/^\d{1,2}(\.\d+)?\s*%?$/.test(value)) put('taxPct', label, value)
      else once('taxId', 'Tax ID', value)
    } else if (key === 'nextNumber') {
      const m = /^(.*?)(\d{1,12})$/.exec(value)
      if (m && Number(m[2]) > 0) {
        found.nextNumber = Number(m[2])
        found.digits = m[2].startsWith('0') ? m[2].length : 0
        if (m[1]) once('prefix', 'Number prefix', m[1])
      } else review.push(`Invoice number "${value}" does not end in a number, so the next number was not set.`)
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
    const m = /^([^:=\t]{1,40}?)\s*(?::|=|\t|\s[-–—]\s)\s*(.*)$/.exec(line)
    const label = m ? m[1] : line
    const { key, ours } = companyKey(label)
    if (ours) theirs = false
    if (m && THEIRS.test(norm(label))) { theirs = true; last = undefined; unmatched.push(line); continue }
    if (key && theirs && ['name', 'address', 'addressPart', 'taxId', 'phone', 'email', 'website'].includes(key)) {
      last = undefined
      unmatched.push(line)
      continue
    }
    if (key) {
      last = key
      const value = m?.[2].trim()
      if (value) put(key, m![1].trim(), value)
      continue
    }
    // An unknown label is never part of an address or a name.
    if (m && line.includes(':') && /^[\p{L}\p{N}_ .%#&/()-]+$/u.test(m[1])) { unmatched.push(line); last = undefined; continue }
    if (theirs) { unmatched.push(line); continue }
    // No label: recognise the value itself.
    const mail = EMAIL.exec(line)?.[0]
    const gst = GSTIN.exec(line)?.[0]
    const tel = PHONE.exec(line)?.[1]
    if (gst) { put('taxId', '', gst.toUpperCase()); continue }
    if (mail && line.length < mail.length + 12) { put('email', '', mail); continue }
    if (tel && tel.replace(/\D/g, '').length >= 8 && last !== 'bank') { phone(tel.trim()); continue }
    if (last && last !== 'name' && last !== 'address' && last !== 'addressPart' && last !== 'bank') last = undefined
    if (last === 'bank') bank.push(line)
    else if (!found.name) { put('name', '', line); last = 'name' }
    else if (last === 'name' || last === 'address' || last === 'addressPart') { address.push(line); last = 'address' }
    else unmatched.push(line)
  }
  if (address.length) found.address = address.join('\n')
  if (bank.length) found.bankDetails = bank.join('\n')
  const [cgst, sgst] = [toDecimal(half.cgst), toDecimal(half.sgst)]
  if (cgst && sgst && !found.taxPct) {
    found.taxPct = cgst.plus(sgst).toString()
    found.taxMode = 'cgst_sgst'
  }
  if (found.taxPct && found.taxPct !== '0' && !found.taxMode) review.push(`Tax is ${found.taxPct}%. Please choose the usual tax type.`)
  return { found, unmatched, review }
}
