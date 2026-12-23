import { describe, expect, it } from 'vitest'
import { calculate, formatMoney, toDecimal } from './calc'
import { parseDate, parseText, toDocData } from './parse'
import { amountInWords } from './words'
import { hasErrors, validate } from './validate'
import type { DocData } from './types'
import { newItem } from './types'

const base = (over: Partial<DocData> = {}): DocData => ({
  docType: 'INVOICE', design: 'Classic', number: '', date: '', dueDate: '', currency: 'INR', customerName: '',
  customerAddress: '', customerTaxId: '', items: [newItem()], taxMode: 'none', discount: '0', charges: '0',
  chargesLabel: 'Charges', roundOff: false, notes: '', suppliedTotal: '', ...over,
})
const item = (quantity: string, rate: string, taxPct = '0', discountPct = '0') => ({ description: 'x', quantity, rate, taxPct, discountPct })

const BRIEF = `Company: ABC Services

Invoice Number: INV-1025

Invoice Date: 15/12/2026

Customer Name: John Smith

Description: Professional Services

Quantity: 2

Rate: 5000

Tax: 18%

Total: 11800`

describe('parser', () => {
  it('reads the example from the brief', () => {
    const [p, ...rest] = parseText(BRIEF)
    expect(rest).toHaveLength(0)
    expect(p.unmatched).toEqual([])
    const { data, review } = toDocData(p, base())
    expect(review).toEqual([])
    expect(data).toMatchObject({ number: 'INV-1025', date: '2026-12-15', customerName: 'John Smith', suppliedTotal: '11800', taxMode: 'single' })
    expect(data.items).toEqual([{ description: 'Professional Services', quantity: '2', rate: '5000', taxPct: '18', discountPct: '0' }])
    expect(calculate(data).total.toString()).toBe('11800')
    expect(hasErrors(validate(data, 'ABC', false))).toBe(false)
  })
  it.each(['Invoice No: INV-1025', 'Invoice Number - INV-1025', 'Bill No. INV-1025', 'INVOICE  NO.   :  INV-1025', 'Bill No\tINV-1025', 'Invoice #: INV-1025'])(
    'finds the number in %s', (s) => expect(parseText(s)[0].fields.number).toBe('INV-1025'))
  it('keeps hyphenated names intact', () => {
    expect(parseText('Customer: Smith - Jones Ltd')[0].fields.customerName).toBe('Smith - Jones Ltd')
  })
  it('reads multi-line descriptions and addresses', () => {
    const [p] = parseText('Address: 10 Main St\nMumbai\nDescription: Design\nThree revisions\nQty: 1\nRate: 10')
    expect(p.fields.customerAddress).toBe('10 Main St\nMumbai')
    expect(p.items[0].description).toBe('Design\nThree revisions')
  })
  it('reads an Excel-style item table with a footer', () => {
    const [p] = parseText('Invoice No: A1\nDescription\tQty\tRate\nLogo\t1\t100\nSite\t2\t2,500.50\n\t\tTotal\t5101')
    expect(p.items).toHaveLength(2)
    expect(p.items[1]).toEqual({ description: 'Site', quantity: '2', rate: '2,500.50' })
    expect(p.fields.suppliedTotal).toBe('5101')
  })
  it('groups table rows into documents', () => {
    const docs = parseText('Invoice\tCustomer\tQuantity\tRate\nI-1\tA\t2\t5000\nI-1\tA\t1\t10\nI-2\tB\t3\t2500')
    expect(docs.map((d) => [d.fields.number, d.items.length])).toEqual([['I-1', 2], ['I-2', 1]])
  })
  it('does not merge a row that lost its number into the row above', () => {
    expect(parseText('Invoice\tCustomer\tRate\nI-1\tA\t5\n\tB\t6')).toHaveLength(2)
  })
  it('splits several key/value documents', () => {
    const docs = parseText('Company: C\nInvoice No: 1\nCustomer: A\n\nCompany: C\nInvoice No: 2\nCustomer: B')
    expect(docs.map((d) => d.fields.customerName)).toEqual(['A', 'B'])
  })
  it('splits documents without a company line', () => {
    const docs = parseText('Invoice No: 1\nCustomer: A\nInvoice No: 2\nCustomer: B')
    expect(docs.map((d) => [d.fields.number, d.fields.customerName])).toEqual([['1', 'A'], ['2', 'B']])
  })
  it('asks about unclear values instead of guessing', () => {
    const { data, review } = toDocData(parseText('Date: 05/06/2026\nQty: two\nRate: 5')[0], base())
    expect(data.date).toBe('2026-06-05')
    expect(review.join()).toContain('could be day/month')
    expect(review.join()).toContain('"two" is not a number')
  })
  it('reports lines it does not understand', () => {
    expect(parseText('Invoice No: 1\nVehicle: MH12')[0].unmatched).toEqual(['Vehicle: MH12'])
  })
})

describe('dates and numbers', () => {
  it.each([['2026-12-23', '2026-12-23'], ['23.12.26', '2026-12-23'], ['12/23/2026', '2026-12-23'], ['23rd Dec 2026', '2026-12-23'], ['December 23, 2026', '2026-12-23']])(
    'date %s', (a, b) => expect(parseDate(a)?.iso).toBe(b))
  it('rejects impossible dates', () => expect(parseDate('31/02/2026')).toBeNull())
  it.each([['₹5,000.50', '5000.5'], ['Rs. 1,00,000', '100000'], ['18%', '18'], ['$-5', '-5'], ['500/-', '500']])(
    'number %s', (a, b) => expect(toDecimal(a)?.toString()).toBe(b))
  it('rejects text', () => expect(toDecimal('12abc')).toBeNull())
})

describe('calculation', () => {
  it('splits CGST and SGST', () => {
    const t = calculate(base({ items: [item('2', '5000', '18')], taxMode: 'cgst_sgst' }))
    expect(t.taxes.map((x) => [x.label, x.amount.toFixed(2)])).toEqual([['CGST 9%', '900.00'], ['SGST 9%', '900.00']])
    expect(t.total.toFixed(2)).toBe('11800.00')
  })
  it('has no floating point drift', () => {
    expect(calculate(base({ items: [item('3', '0.1'), item('1', '1.005')] })).total.toFixed(2)).toBe('1.31')
  })
  it('spreads the discount across tax rates', () => {
    const t = calculate(base({ items: [item('1', '100', '10'), item('1', '300', '20')], taxMode: 'single', discount: '40', charges: '5' }))
    expect(t.taxes.map((x) => x.amount.toString())).toEqual(['9', '54'])
    expect(t.total.toString()).toBe('428')
  })
  it('rounds off', () => {
    const t = calculate(base({ items: [item('1', '99.5', '0', '10')], roundOff: true }))
    expect(t.total.toString()).toBe('90')
    expect(t.rounding.toString()).toBe('0.45')
  })
  it('flags a wrong stated total', () => {
    const d = base({ number: '1', date: '2026-01-01', customerName: 'A', items: [item('2', '5')], suppliedTotal: '11' })
    expect(validate(d, 'C', false).some((i) => i.level === 'error' && i.message.includes('₹11.00'))).toBe(true)
  })
  it('flags duplicates', () => {
    const d = base({ number: '1', date: '2026-01-01', customerName: 'A', items: [item('2', '5')] })
    expect(hasErrors(validate(d, 'C', false))).toBe(false)
    expect(hasErrors(validate(d, 'C', true))).toBe(true)
  })
})

describe('formatting', () => {
  it('groups by currency', () => {
    expect(formatMoney('1234567.5', 'INR')).toBe('₹12,34,567.50')
    expect(formatMoney('100000', 'INR')).toBe('₹1,00,000.00')
    expect(formatMoney('1234567.5', 'USD')).toBe('$1,234,567.50')
    expect(formatMoney('-999', 'INR')).toBe('-₹999.00')
  })
  it('writes amounts in words', () => {
    expect(amountInWords('11800', 'INR')).toBe('Rupees Eleven Thousand Eight Hundred Only')
    expect(amountInWords('12345678.05', 'INR')).toBe('Rupees One Crore Twenty Three Lakh Forty Five Thousand Six Hundred Seventy Eight and Five Paise Only')
    expect(amountInWords('1000001', 'USD')).toBe('US Dollars One Million One Only')
    expect(amountInWords('0', 'GBP')).toBe('Pounds Zero Only')
  })
})
