import { companyKey, GSTIN, norm, THEIRS } from './parseCompany'
import { cellsOf, headerFields, matchField, parseText, splitLine, type Parsed } from './parse'
import { DOC_TYPES } from './types'
import { toDecimal } from './calc'

// Turns ordinary text (a chat message, an email, text copied from a PDF) into "Label: value" lines
// that parse.ts and parseCompany.ts understand. What it cannot use is returned, never dropped silently.

const UTILITY_SIGNS = [
  /\b\d[\d,.]*\s*(?:kwh|therms?|ccf|mcf)\b/i, /\bmeter (?:number|no|read|reading|usage)/i, /\b(?:generation|transmission|supply|distribution)\b[a-z ]*\b(?:charges?|cost|tax)\b/i,
  /\b(?:utility provider|electric(?:ity)? (?:bill|charges?|utility|delivery|supply)|gas bill|water bill)\b/i, /\b(?:franchise|gross receipts|county (?:energy|service)) tax\b/i,
  /\b(?:grid resiliency|universal service|energy(?: service)?|empower\w*(?: md)?) charge\b/i, /\b(?:reading|read) (?:period|start|end|date)/i, /\boutage\b/i,
]
export const UTILITY_MESSAGE = 'This looks like an electricity, gas or water bill. This app makes invoices for your own work, so it cannot create one from this data.'
/** Several signs are needed, so an electrician can still invoice for "Meter installation". */
export const looksLikeUtilityBill = (raw: string) => {
  const s = raw.replace(/_/g, ' ')
  return UTILITY_SIGNS.filter((r) => r.test(s)).length >= 3
}

const MON = '(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\\.?'
const DATE = `(?:\\d{4}-\\d{1,2}-\\d{1,2}|\\d{1,2}[-/.]\\d{1,2}[-/.]\\d{2,4}|\\d{1,2}(?:st|nd|rd|th)?[ -]${MON}(?:,?[ -]\\d{4})?|${MON} \\d{1,2}(?:st|nd|rd|th)?\\b(?:,? \\d{4})?)`
const MONEY = '(-?[₹$€£]?\\s?\\d+(?:\\.\\d+)?)'
const UNIT = '(?:nos?|pcs|pieces?|units?|hours?|hrs?|days?|weeks?|months?|years?|visits?|sq\\.? ?ft)'
const re = (s: string) => new RegExp(s, 'i')

const FILLER = /^(?:(?:hi|hello|hey|dear|sir|madam|please|pls|plz|kindly|thanks|thank you|ok|okay|and|also|then|add|plus|for|of|the|we did|i did|charge|with|a|an|to|is|make|create|send|generate|prepare|me|new|invoice|bill|i need|need|i want|want|extra)\b[\s,:]*)+/i
const NOT_ITEM = /\b(?:no|number|code|id|ref|reference|hsn|sac|pin|zip|phone|mobile|fax|ext|age|page|sub ?total|total|balance|paid|received|advance|account|days?|due|date)\b/i
const ADDRESS = /\b(?:street|st|road|rd|avenue|ave|lane|sector|phase|plot|house|flat|floor|block|near|nagar|city|colony|suite|unit|apt|building|po box|district|area)\b|,|\b[A-Z]{2} \d{5}\b|\b\d{6}\b/i
const BUSINESS = /\b(?:llc|inc|ltd|limited|pvt|corp|co|llp|gmbh|services|solutions|studio|agency|enterprises|traders|group|company|associates|industries)\b\.?$/i

interface Item { description: string; quantity?: string; rate?: string; amount?: string; tax?: string }

/** `sure` means a currency sign or a quantity was given, so it cannot be part of an address. */
function asItem(text: string): { item: Item; sure: boolean } | null {
  const s = text.replace(FILLER, '').trim()
  if (re(`\\b${DATE}`).test(s)) return null
  const good = (d: string) => /\p{L}{2}/u.test(d) && !NOT_ITEM.test(d)
  const clean = (d: string) => d.replace(/^[\s:=,.–—-]+|[\s:=,.–—-]+$/g, '').replace(/\s+(?:for|is|costs?|at|of|will be|charges? is)$/i, '').trim()
  const sign = (v: string) => /[₹$€£]/.test(v)
  // A table row from a PDF: "1 Website design 2 $500.00 6% $1000.00". Only when the numbers agree.
  let m = re(`^(?:\\d{1,3}\\s+)?(.+?)\\s+(\\d+(?:\\.\\d+)?)\\s+${MONEY}(?:\\s+(\\d+(?:\\.\\d+)?)%)?\\s+${MONEY}$`).exec(s)
  if (m && good(m[1]) && toDecimal(m[2])?.times(toDecimal(m[3]) ?? 0).toDecimalPlaces(2).equals(toDecimal(m[5]) ?? -1)) {
    return { sure: true, item: { description: clean(m[1]), quantity: m[2], rate: m[3], tax: m[4], amount: m[5] } }
  }
  const each = '\\s*(?:each|/\\s?\\w+|per \\w+|a (?:month|day|week|year))?'
  // "Logo design 2 x 1500", "SEO 3 months at $200", "SEO, qty 2, rate 500"
  m = re(`^(.+?)[\\s:=,–—-]+(?:qty\\s*)?(\\d+(?:\\.\\d+)?)\\s*${UNIT}?\\s*(?:x|×|\\*|@|at|,?\\s*rate)\\s*${MONEY}${each}$`).exec(s)
  if (m && good(m[1])) return { sure: true, item: { description: clean(m[1]), quantity: m[2], rate: m[3] } }
  // "5 hours consulting at $40/hr", "2 x logo @ 50", "2 logos $50 each"
  m = re(`^(\\d+(?:\\.\\d+)?)\\s*(?:(?:x|×|\\*)\\s*)?(${UNIT}\\s+(?:of\\s+)?)?(.+?)\\s*(@|\\bat\\b|\\bx\\b|×|\\bfor\\b|[-–—:=]|\\s)\\s*${MONEY}(${each})$`).exec(s)
  if (m && good(m[3])) {
    const perUnit = /^(?:@|at|x|×)$/i.test(m[4].trim()) || !!m[6].trim()
    if (perUnit || sign(m[5])) return { sure: true, item: { description: clean(m[3]), quantity: m[1], [perUnit ? 'rate' : 'amount']: m[5] } }
  }
  // "$500 for website design"
  m = re(`^${MONEY}\\s*(?:for|[-–—:])\\s*(.+)$`).exec(s)
  if (m && sign(m[1]) && good(m[2])) return { sure: true, item: { description: clean(m[2]), rate: m[1] } }
  // "Website design - $500", "Website design 500"
  m = re(`^(.+?)(\\s*[:=–—-]\\s*|\\s+)${MONEY}$`).exec(s)
  if (m && good(m[1])) return { sure: sign(m[3]), item: { description: clean(m[1]), rate: m[3] } }
  return null
}

const cleanLine = (l: string) => l
  .replace(/[\u200b-\u200f\ufeff]/g, '').replace(/\u00a0/g, ' ')
  .replace(/^\s*\[?\d{1,2}[/.]\d{1,2}[/.]\d{2,4},?\s+\d{1,2}:\d{2}(?::\d{2})?\s*(?:[ap]m)?\]?\s*[-–]?\s*[^:]{1,40}:\s*/i, '') // WhatsApp sender
  .replace(/\*(\S(?:[^*]*\S)?)\*/g, '$1').replace(/^\s*(?:[-•●▪◦*>✓✔➤→]|#{1,6})\s+/, '').replace(/^\s*\d{1,2}[.)]\s+/, '')
  .replace(/\p{Extended_Pictographic}\ufe0f?/gu, '')
  .replace(/(\d),(?=\d{2,3}(?!\d))/g, '$1')
  .replace(/(\S)[,\s–—-]+qty[.: ]*(\d+(?:\.\d+)?)[,\s]*(?:rate|price|@|at)[.: ]*(?=\D{0,4}\d)/i, '$1 $2 x ')
  .replace(/\b(?:Rs\.?|INR|rupees)\s*(?=\d)/gi, '₹').replace(/(\d)\s*(?:\/-|rupees|rs\b\.?|inr\b)/gi, '$1₹')
  .replace(/\b(?:USD|US\$)\s*(?=\d)/gi, '$').replace(/(\d)\s*(?:dollars?|usd|bucks)\b/gi, '$1$$')
  .replace(/(\d)\s*(?:euros?|eur)\b/gi, '$1€').replace(/(\d)\s*(?:pounds?|gbp)\b/gi, '$1£')
  .replace(/(?<![\w₹$€£.])(\d+(?:\.\d+)?)([₹$€£])/g, '$2$1')
  .replace(/([₹$€£]\s?\d+(?:\.\d+)?)k\b/gi, (_, v: string) => v[0] + Number(v.slice(1)) * 1000)

export interface Tidy { text: string; ignored: string[]; review: string[] }

export function tidy(raw: string, now = new Date()): Tidy {
  const out: string[] = []
  const ignored: string[] = []
  const review: string[] = []
  const lines = raw.replace(/\r/g, '').split('\n')
  let who: 'ours' | 'theirs' | undefined
  let wantName = false
  let addressAt = -1 // the address line that following lines still belong to
  let addressStart = false // the line after a name is normally the address
  let keep = false // following plain lines continue a description, note or bank detail
  let table = false
  let items = 100

  const say = (label: string, value: string) => out.push(`${label}: ${value}`)
  const putItem = (i: Item) => {
    items++
    say(`Item ${items} description`, i.description)
    if (i.quantity) say(`Item ${items} quantity`, i.quantity)
    if (i.rate) say(`Item ${items} rate`, i.rate)
    if (i.amount) say(`Item ${items} amount`, i.amount)
    if (i.tax) say(`Item ${items} tax`, `${i.tax}%`)
  }
  /** Adds the year when a message leaves it out. A due date is never in the past. */
  const year = (d: string, due: boolean) => {
    if (/\d{4}|[-/.]\d+[-/.]\d/.test(d)) return d
    const t = d.replace(/(\d)(?:st|nd|rd|th)\b/i, '$1').replace(/\./g, '')
    const at = new Date(`${t} ${now.getFullYear()}`)
    const y = now.getFullYear() + (due && at.getTime() < now.getTime() - 864e5 ? 1 : 0)
    review.push(`"${d}" has no year. ${y} was used. Please confirm.`)
    return `${t} ${y}`.replace(/^([A-Za-z]+ \d+) /, '$1, ')
  }
  const party = (key: string, value: string) => {
    const p = who === 'ours' ? 'Company' : 'Customer'
    if (key === 'address') {
      if (addressAt >= 0) { out[addressAt] += `, ${value}`; return }
      addressAt = out.length
    }
    say(`${p} ${key}`, value)
  }

  /** Takes the known facts out of a sentence, then looks for items in the rest. */
  const sentence = (line: string): boolean => {
    let s = ` ${line} `
    let used = false
    const take = (r: string, f: (m: RegExpExecArray) => void | false) => {
      const m = re(r).exec(s)
      if (!m || f(m) === false) return
      s = `${s.slice(0, m.index)} , ${s.slice(m.index + m[0].length)}`
      used = true
    }
    take(`\\b(?:invoice|inv|bill|quotation|quote|receipt)\\s*(?:number|num|no\\b\\.?|#)\\s*(?:is|:|#)?\\s*([a-z\\d/-]*\\d[a-z\\d/-]*)`, (m) => { say('Invoice number', m[1]) })
    take(`\\b(?:invoice|inv|bill)\\s+([a-z]{2,6}[-/]\\d[\\w/-]*)`, (m) => { say('Invoice number', m[1]) })
    take(`\\b(?:payment\\s+)?(?:is\\s+)?(?:due|payable|pay)\\s*(?:date)?\\s*(?:is|by|on|before)?\\s*:?\\s*(${DATE})`, (m) => { say('Due date', year(m[1], true)) })
    take('\\b(?:payment\\s+)?(?:is\\s+)?(?:due|payable|net|pay)\\s*(?:in|within|after)?\\s*(\\d{1,3})\\s*days\\b', (m) => { say('Payment terms', `Due within ${m[1]} days`) })
    take(`\\b(?:invoice date|dated?|date is)\\s*(?:is|on|:)?\\s*(${DATE})`, (m) => { say('Invoice date', year(m[1], false)) })
    take('\\b(cgst|sgst)\\s*(?:@|at|\\()?\\s*(\\d+(?:\\.\\d+)?)\\s*%\\)?\\s*' + `(?:${MONEY})?(?=\\s|,|$)`, (m) => { say(`${m[1]} rate`, `${m[2]}%`); if (m[3]) say(`${m[1]} amount`, m[3]) })
    const kind = '(gst|igst|vat|sales tax|tax)'
    take(`\\b${kind}\\s*(?:of|is|@|at|=|:|\\()?\\s*(\\d+(?:\\.\\d+)?)\\s*%\\)?\\s*(?:extra)?\\s*(?:${MONEY})?(?=\\s|,|$)`, (m) => { say(/igst/i.test(m[1]) ? 'IGST' : 'Tax rate', `${m[2]}%`); if (m[3]) say('Tax amount', m[3]) })
    take(`(?:\\b(?:add|plus|with|and)\\b|\\+)?\\s*\\b(\\d+(?:\\.\\d+)?)\\s*%\\s*${kind}\\b(?:\\s*extra)?`, (m) => { say(/igst/i.test(m[2]) ? 'IGST' : 'Tax rate', `${m[1]}%`) })
    take(`\\b(?:discount|less)\\s*(?:of|is|:|-)?\\s*(${MONEY.slice(1, -1)}%?)`, (m) => { say('Discount', m[1].trim()) })
    take(`(\\d+(?:\\.\\d+)?%|[₹$€£]\\s?\\d+(?:\\.\\d+)?)\\s*(?:discount|off)\\b`, (m) => { say('Discount', m[1]) })
    take(`\\bsub ?total\\s*(?:is|=)?\\s*${MONEY}`, (m) => { say('Subtotal', m[1]) })
    take(`\\b(?:grand |net )?(?:total|amount due)(?: amount)?(?: due)?\\s*(?:is|will be|=|comes to)?\\s*${MONEY}`, (m) => { say('Total', m[1]) })
    take(`\\b(?:advance(?: paid)?|already paid|paid(?: advance)?)\\s*(?:of|is)?\\s*${MONEY}`, (m) => { say('Payment received', m[1]) })
    const stop = `(?=\\s+(?:for|from|to|of|at|dated?|due|with)\\b|\\s*[,;](?:\\s|$)|(?<!\\b(?:mrs?|ms|dr|st))\\.(?:\\s|$)|\\s+[-–—]\\s|\\s*$)`
    const named = (label: 'Company name' | 'Customer name') => (m: RegExpExecArray): void | false => {
      const n = m[1].trim()
      if (/[₹$€£]|\d{2}/.test(n) || !/\p{L}{2}/u.test(n) || n.split(/\s+/).length > 7 || /^(?:me|us|my|our|the|this|him|her|them)\b/i.test(n)) return false
      say(label, n)
      review.push(`${label === 'Company name' ? 'Your company' : 'The customer'} was read from a sentence as "${n}". Please confirm.`)
      who = label === 'Company name' ? 'ours' : 'theirs'
      addressAt = -1
    }
    take(`\\b(?:my|our) (?:company|business|firm)(?: name)?\\s*(?:is|:)?\\s+(.+?)${stop}`, named('Company name'))
    take(`\\b(?:invoice|bill|quotation|quote|receipt|estimate)\\s+from\\s+(.+?)${stop}`, named('Company name'))
    take(`\\b(?:the )?(?:customer|client)(?:'s)?(?: name)?\\s*(?:is|:)?\\s+(.+?)${stop}`, named('Customer name'))
    take(`\\b(?:invoice|bill|quotation|quote|receipt|estimate)\\s+to\\s+(.+?)${stop}`, named('Customer name'))
    // "invoice for John Smith" but not "invoice for website design": a name starts with a capital.
    take(`\\b(?:invoice|bill|quotation|quote|receipt|estimate)\\s+(?:for|of)\\s+(.+?)${stop}`, (m) => (/^\s*(?:M[rs]s?\.?\s+)?\p{Lu}/u.test(m[1]) ? named('Customer name')(m) : false))
    const capital = (m: RegExpExecArray) => used && /^\p{Lu}/u.test(m[1])
    take(`\\bfrom\\s+(.+?)${stop}`, (m) => (capital(m) ? named('Company name')(m) : false))
    take(`\\bto\\s+(.+?)${stop}`, (m) => (capital(m) ? named('Customer name')(m) : false))

    let carry = ''
    const rest: string[] = []
    for (const part of s.split(/[,;]|(?<=[\p{L}\d]{2})\.\s|\s(?=(?:and|&|\+)\s)/u)) {
      const joined = /^\s*(?:and|&|\+)\s/.test(part)
      const p = part.replace(/^\s*(?:and|&|\+)\s+/, '').trim()
      if (!joined && carry) { rest.push(carry); carry = '' }
      if (!p) continue
      const found = asItem(carry ? `${carry} and ${p}` : p)
      if (found) { putItem(found.item); used = true; carry = '' } else carry = carry ? `${carry} and ${p}` : p
    }
    if (carry) rest.push(carry)
    const left = rest.map((x) => x.replace(FILLER, '').replace(/^[\s.!-]+|[\s.!-]+$/g, '')).filter((x) => /[\p{L}\d]{3}/u.test(x))
    if (used && left.length) ignored.push(...left)
    return used
  }

  const valueOf = (l?: string) => (l && l.trim() && !splitLine(cleanLine(l))?.field && !matchField(cleanLine(l)) ? cleanLine(l).trim() : '')
  const hasCompany = lines.some((l) => { const k = splitLine(cleanLine(l)); return !!k?.label && k.field === 'company' }) || /^\s*(?:from|seller|our details|company details)\s*:?\s*$/im.test(raw)
  const hasCustomer = /\b(?:bill(?:ed)? to|invoice to|customer|client)\b/i.test(raw)
  let first = true

  for (let i = 0; i < lines.length; i++) {
    if (!lines[i].trim()) { out.push(''); wantName = wantName && !!who; if (!wantName) addressAt = -1; addressStart = false; keep = false; table = false; continue }
    const cells = cellsOf(lines[i])
    if (headerFields(cells)) { table = true; out.push(lines[i]); continue }
    if (table && cells.length > 1) { out.push(lines[i]); continue }
    table = false
    let line = cleanLine(lines[i]).trim()
    if (cells.length === 2) line = line.replace(/\s*[|\t]\s*/, ': ')
    if (!line || /^[\s\-|:=+_*]+$/.test(line)) continue
    if (/^(?:from|sent|subject|to|cc|bcc|reply-to):\s.*(?:@|\d{4}|re:|fwd:)/i.test(line) || /^-+\s*(?:original|forwarded) message/i.test(line)) { ignored.push(line); continue }
    const to = /^(to|from|m\/s\.?|attn)\s*:?\s+(.+)$/i.exec(line)
    if (to && (line.includes(':') || /^m\/s/i.test(line)) && !asItem(to[2])) {
      who = /^from/i.test(to[1]) ? 'ours' : 'theirs'
      addressAt = -1
      party('name', to[2])
      wantName = false
      addressStart = true
      first = false
      continue
    }
    const wasFirst = first
    first = false

    // Headings
    const head = norm(line.replace(/:$/, ''))
    if (DOC_TYPES.some((t) => t.toLowerCase() === head)) { if (head !== 'invoice') say('Document type', line.replace(/:$/, '')); continue }
    if (/^(?:from|(?:invoice|bill) from|(?:company|our|seller|supplier|business|my) details|my company|seller)$/.test(head)) { who = 'ours'; wantName = true; addressAt = -1; continue }
    if (/^(?:to|(?:invoice|bill|billed|ship) to|(?:customer|client|buyer|billing) details|customer|client|buyer)$/.test(head)) { who = 'theirs'; wantName = true; addressAt = -1; continue }
    if (/^(?:invoice|payment|bank|item|service|order|project|other|tax)s? (?:details|summary|information|info)$|^(?:items?|services?|charges|description|particulars|work done|totals?|summary|notes?|terms)$/.test(head)) {
      if (/^(?:notes?|terms)$/.test(head)) { out.push(`${line.replace(/:$/, '')}:`); keep = true } else keep = false
      who = undefined; wantName = false; addressAt = -1
      continue
    }
    if (/^(?:#|sr|sl|no|s no|item|description|particulars|qty|quantity|rate|price|unit|tax|amount|total|gst|%|\s)+$/.test(head) && head.includes(' ')) continue // column titles of a copied table

    // A label on its own line, with its value on the next one, as in text copied from a PDF.
    const alone = matchField(line.replace(/:$/, ''))
    if (alone && ['number', 'date', 'dueDate', 'suppliedTotal', 'subtotal'].includes(alone)) {
      const next = valueOf(lines[i + 1])
      if (alone.endsWith('ate') ? re(`^${DATE}$`).test(next) : alone === 'number' ? /^\S*\d\S*$/.test(next) : !!toDecimal(next)) {
        say(line.replace(/:$/, ''), alone.endsWith('ate') ? year(next, alone === 'dueDate') : next)
        i++
        continue
      }
    }

    // "Label: value"
    const kv = splitLine(line)
    const { key, ours } = kv?.label ? companyKey(kv.label) : {}
    if (kv?.label && (kv.field || key || THEIRS.test(norm(kv.label)))) {
      const label = kv.label
      const value = kv.value
      wantName = false
      addressStart = false
      keep = false
      if (ours || kv.field === 'company') who = 'ours'
      else if (THEIRS.test(norm(label)) || kv.field?.startsWith('customer')) { if (who !== 'ours' || THEIRS.test(norm(label))) who = 'theirs' }
      if (/^name$/i.test(label)) { who ??= 'theirs'; if (value) party('name', value); addressAt = -1; continue }
      if (kv.field === 'number') who = undefined
      if ((kv.field === 'date' || kv.field === 'dueDate') && value) {
        const days = /(\d{1,3})\s*days/i.exec(value)
        if (days) say('Payment terms', `Due within ${days[1]} days`)
        else say(label, re(`^${DATE}$`).test(value) ? year(value, kv.field === 'dueDate') : value)
        continue
      }
      if (kv.field === 'taxPct' && /^[₹$€£]/.test(value)) { say('Tax amount', value); continue }
      if (kv.field === 'description' && value && kv.index === undefined) {
        // "Services: website $500, SEO $200"
        const parts = value.split(/[,;]|\s+(?:and|&|\+)\s+/).map((p) => asItem(p.trim()))
        if (parts.every((p) => p && (p.sure || parts.length > 1))) { parts.forEach((p) => putItem(p!.item)); continue }
      }
      // Address lines that follow, and plain "City: ..." lines, stay with the right party.
      if ((key === 'address' || kv.field === 'customerAddress') && who && value) { addressAt = -1; party('address', value); continue }
      if (key === 'addressPart' && who && value) { party('address', value); continue }
      if (['phone', 'email', 'taxId', 'website'].includes(key ?? '') && who === 'ours' && !ours && kv.field !== 'taxPct') { party(key === 'taxId' ? 'gstin' : key!, value); continue }
      if (['phone', 'email'].includes(key ?? '') && !kv.field && !ours) { party(key!, value); continue }
      if ((kv.field === 'company' || kv.field === 'customerName') && value) addressAt = -1
      keep = kv.field === 'description' || kv.field === 'notes' || key === 'bank' || (kv.field === 'company' || kv.field === 'customerName')
      if (kv.field === 'company' || kv.field === 'customerName') { keep = false; wantName = !value; addressStart = !!value }
      out.push(line)
      continue
    }
    if (kv?.field && !/\s(?:to|for|from|in|is|and)\s/i.test(` ${kv.value} `) && kv.value.split(/\s+/).length <= 4) { // "Bill No. INV-1025"
      const isDate = kv.field !== 'number'
      say(isDate ? (kv.field === 'dueDate' ? 'Due date' : 'Invoice date') : 'Invoice number', isDate && re(`^${DATE}$`).test(kv.value) ? year(kv.value, kv.field === 'dueDate') : kv.value)
      continue
    }

    // Values that explain themselves
    const mail = /[^\s@:;,<>]+@[^\s@:;,<>]+\.[a-z]{2,}/i.exec(line)?.[0]
    const tel = /^(?:(?:ph|phone|tel|mob|mobile|call|contact|whatsapp)(?: no| number)?[\s.:]*)?(\+?[\d(][\d\s().-]{7,20}\d)$/i.exec(line)?.[1]
    const isDate = re(`^${DATE}$`).test(line)
    if (mail && line.length < mail.length + 15) { party('email', mail); continue }
    if (tel && !isDate && tel.replace(/\D/g, '').length >= 8) { party('phone', tel); continue }
    if (GSTIN.test(line) && line.length < 30) { party('gstin', GSTIN.exec(line)![0].toUpperCase()); continue }
    if (isDate) { say('Invoice date', year(line, false)); continue }
    const plain = /^(qty|quantity|rate|price|amount|delivery|shipping|freight)\s+(\S+)$/i.exec(line)
    if (plain && toDecimal(plain[2])) { say(plain[1], plain[2]); continue }
    const addr = /^(?:address|addr)\s+(?:is\s+)?(.{6,})$/i.exec(line)
    if (addr) { addressAt = -1; party('address', addr[1]); continue }

    if (wantName) { party('name', line); wantName = false; addressAt = -1; keep = false; addressStart = true; continue }
    if (wasFirst && !hasCompany && hasCustomer && line.length <= 60 && BUSINESS.test(line)) { who = 'ours'; party('name', line); addressStart = true; continue }

    const request = /\b(?:invoice|bill|quotation|quote|receipt|estimate)\s+(?:for|to|from|of)\b/i.test(line)
    const item = request ? null : asItem(line)
    if (item && !/[,;]|\s(?:and|&|\+)\s/.test(line) && !/%/.test(line) && (item.sure || !(who && (addressAt >= 0 || addressStart)) || !ADDRESS.test(line))) {
      putItem(item.item)
      keep = false
      continue
    }
    if (who && (addressAt >= 0 || addressStart) && (ADDRESS.test(line) || addressAt < 0 || line.split(/\s+/).length <= 4) && !request && !/[₹$€£%]|\b(?:please|invoice|thanks?|total|tax|qty)\b/i.test(line)) {
      party('address', line)
      addressStart = false
      continue
    }
    if (keep) { out.push(line); continue }
    if (kv && line.includes(':') && !(item?.sure)) { if (item && !NOT_ITEM.test(kv.value)) putItem(item.item); else ignored.push(line); continue }
    if (!sentence(line)) ignored.push(line)
  }
  return { text: out.join('\n'), ignored, review }
}

/** Reads any pasted text. `text` is the tidied version, for reading the company from. */
export function readPaste(raw: string, now?: Date): { docs: Parsed[]; text: string } {
  if (looksLikeUtilityBill(raw)) throw new Error(UTILITY_MESSAGE)
  const t = tidy(raw, now)
  const docs = parseText(t.text)
  if (docs[0]) {
    docs[0].unmatched = [...docs[0].unmatched, ...t.ignored]
    docs[0].review = [...t.review, ...docs[0].review]
  }
  return { docs, text: t.text }
}
