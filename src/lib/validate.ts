import { calculate, formatMoney, toDecimal } from './calc'
import type { DocData } from './types'

export type Level = 'error' | 'warning' | 'passed'
export interface Issue { level: Level; message: string; fix?: string }

export function validate(d: DocData, companyName: string, isDuplicate: boolean): Issue[] {
  const out: Issue[] = []
  const err = (message: string, fix: string) => out.push({ level: 'error', message, fix })
  const warn = (message: string, fix: string) => out.push({ level: 'warning', message, fix })
  const pass = (message: string) => out.push({ level: 'passed', message })

  let n = out.length
  if (!companyName.trim()) err('Your company is missing.', 'Choose a company, or add one under Companies.')
  if (!d.number.trim()) err('Invoice number is missing.', 'Enter a number.')
  else if (isDuplicate) err(`Number ${d.number} is already used by this company.`, 'Use a new number, or open the existing document and revise it.')
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d.date)) err('Invoice date is missing or invalid.', 'Pick a date.')
  if (!d.customerName.trim()) err('Customer name is missing.', 'Enter the customer name.')
  if (d.date && d.dueDate && d.dueDate < d.date) err('Due date is before the invoice date.', 'Correct one of the dates.')
  if (out.length === n) pass('Required fields and dates')
  if (!d.customerAddress.trim()) warn('Customer address is empty.', 'Add it if your invoices need it.')

  n = out.length
  if (!d.items.length) err('There are no line items.', 'Add at least one line.')
  d.items.forEach((i, k) => {
    const line = `Line ${k + 1}`
    if (!i.description.trim()) err(`${line} has no description.`, 'Describe the product or service.')
    const q = toDecimal(i.quantity)
    if (!q || q.lte(0)) err(`${line} quantity must be more than 0.`, 'Correct the quantity.')
    const r = toDecimal(i.rate)
    if (!r || r.lt(0)) err(`${line} rate is not a valid amount.`, 'Enter a rate.')
    for (const [v, name] of [[i.discountPct, 'discount'], [i.taxPct, 'tax']]) {
      const p = toDecimal(v || '0')
      if (!p || p.lt(0) || p.gt(100)) err(`${line} ${name} must be from 0 to 100%.`, `Correct the ${name}.`)
    }
  })
  for (const [v, name] of [[d.discount, 'Discount'], [d.charges, 'Extra charges']]) {
    const x = toDecimal(v || '0')
    if (!x || x.lt(0)) err(`${name} is not a valid amount.`, 'Enter a number, or 0.')
  }
  if (out.length === n) pass('Line items')

  const t = calculate(d)
  if (t.taxable.lt(0)) err('Discount is larger than the subtotal.', 'Lower the discount.')
  if (d.suppliedTotal) {
    const s = toDecimal(d.suppliedTotal)
    if (!s) err(`Total "${d.suppliedTotal}" in your data is not a number.`, 'Correct or clear it.')
    else if (!s.equals(t.total)) {
      err(`Your data says the total is ${formatMoney(s, d.currency)}, but it calculates to ${formatMoney(t.total, d.currency)}.`,
        'Check quantity, rate, tax and discount, or clear the stated total if it was wrong.')
    } else pass('Stated total matches the calculation')
  }
  if (t.total.isZero()) warn('The total is zero.', 'Check the rates.')
  if (d.docType === 'TAX INVOICE' && d.taxMode === 'none') warn('This is a tax invoice, but no tax is set.', 'Choose a tax type or change the document type.')
  return out
}

export const hasErrors = (issues: Issue[]) => issues.some((i) => i.level === 'error')
