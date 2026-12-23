import { expect, it } from 'vitest'
import { calculate } from './calc'
import { blankCompany, blankDoc } from './db'
import { rowsToRecords } from './files'
import { parseText, toDocData } from './parse'
import { parseCompany } from './parseCompany'
import { looksLikeUtilityBill, readPaste, UTILITY_MESSAGE } from './tidy'

const now = new Date(2026, 11, 24)
const read = (s: string) => {
  const { docs, text } = readPaste(s, now)
  const r = toDocData(docs[0], { ...blankDoc(blankCompany()), date: '2026-12-24' })
  const d = r.data
  return {
    n: docs.length, company: docs[0].fields.company, co: parseCompany(text).found, d, left: docs[0].unmatched, review: r.review,
    items: d.items.map((i) => [i.description, i.quantity, i.rate, i.taxPct].join(' | ')), total: calculate(d).total.toString(),
  }
}
const CASES: Record<string, string> = {
  chat: 'Hi, please make an invoice for John Smith for website design $500 and 2 months SEO at $150 each, add 6% tax, due by 7 January. Thanks!',
  whatsapp: '[24/12/26, 10:15:32 AM] Ravi: Hello sir 🙏\n[24/12/26, 10:16:01 AM] Ravi: Invoice bana do\n[24/12/26, 10:16:20 AM] Ravi: Customer name Aman Verma\n[24/12/26, 10:16:40 AM] Ravi: +91 90000 00000\n[24/12/26, 10:17:02 AM] Ravi: Logo design 2 x 1500\n[24/12/26, 10:17:20 AM] Ravi: Hosting 3,000/-\n[24/12/26, 10:17:40 AM] Ravi: GST 18%',
  list: '*Invoice details*\nInvoice No: 25\n\nBill To:\nAcme Stores\n12 Market Road\nDelhi 110001\n98765 43210\n\nServices:\n- Website design - Rs. 12,000\n- SEO (3 months) - Rs. 5,000\n• Hosting: 2000\n\nTotal: Rs. 19,000\nPayment due in 15 days',
  pdf: 'Bright Web Studio\n100 Example Street\nBaltimore, MD 21201\nbilling@example.com\n\nINVOICE\nInvoice Number\nINV-0042\nInvoice Date\nDecember 20, 2026\n\nBill To\nSample Customer Inc.\n200 Sample Avenue\nBaltimore, MD 21202\n\n# Description Qty Rate Tax Amount\n1 Website design 1 $500.00 6% $500.00\n2 Monthly SEO service 2 $150.00 6% $300.00\nSubtotal $800.00\nTax 6% $48.00\nTotal $848.00\nThank you for your business.',
  email: 'From: Priya <priya@example.com>\nSent: 23 December 2026\nSubject: Bill\n\nHello,\n\nMy company is Example Studio LLC. Please send a bill to Green Cafe.\n5 hours consulting at $40/hr\n$120 for logo changes\nDiscount 10%\n\nRegards\nPriya',
  sections: '1. Company Details\n- Company Name: Example Cleaning Co.\n- Address: 5 Example Road\n- City: Pune\n- Phone: +91 90000 00000\n\n2. Customer Details\n- Name: Sample Office\n- Address: 9 Sample Lane\n- City: Mumbai\n- Phone: +91 91111 11111\n\n3. Charges\nDescription | Amount\nOffice cleaning | ₹4,000\nWindow cleaning | ₹1,000\n\nTotal Amount: ₹5,000',
}

it('reads a sentence', () => {
  const r = read(CASES.chat)
  expect(r.d).toMatchObject({ customerName: 'John Smith', dueDate: '2027-01-07', currency: 'USD' })
  expect(r.items).toEqual(['website design | 1 | 500 | 6', 'SEO | 2 | 150 | 6'])
  expect(r.total).toBe('848')
  expect(r.review.join()).toContain('John Smith')
})
it('reads a chat export', () => {
  const r = read(CASES.whatsapp)
  expect(r.d).toMatchObject({ customerName: 'Aman Verma', customerAddress: 'Phone: +91 90000 00000', currency: 'INR' })
  expect(r.items).toEqual(['Logo design | 2 | 1500 | 18', 'Hosting | 1 | 3000 | 18'])
  expect(r.left).toEqual(['Hello sir', 'Invoice bana do'])
})
it('reads a list', () => {
  const r = read(CASES.list)
  expect(r.d).toMatchObject({ number: '25', customerName: 'Acme Stores', customerAddress: '12 Market Road, Delhi 110001\nPhone: 98765 43210', dueDate: '2027-01-08', suppliedTotal: '19000' })
  expect(r.items).toEqual(['Website design | 1 | 12000 | 0', 'SEO (3 months) | 1 | 5000 | 0', 'Hosting | 1 | 2000 | 0'])
})
it('reads text copied from a PDF', () => {
  const r = read(CASES.pdf)
  expect(r.co).toMatchObject({ name: 'Bright Web Studio', address: '100 Example Street, Baltimore, MD 21201', email: 'billing@example.com' })
  expect(r.d).toMatchObject({ number: 'INV-0042', date: '2026-12-20', customerName: 'Sample Customer Inc.', customerAddress: '200 Sample Avenue, Baltimore, MD 21202' })
  expect(r.items).toEqual(['Website design | 1 | 500 | 6', 'Monthly SEO service | 2 | 150 | 6'])
  expect(r.total).toBe('848')
})
it('reads an email', () => {
  const r = read(CASES.email)
  expect([r.company, r.d.customerName, r.total]).toEqual(['Example Studio LLC', 'Green Cafe', '288'])
  expect(r.items).toEqual(['consulting | 5 | 40 | 0', 'logo changes | 1 | 120 | 0'])
})
it('reads numbered sections with a table', () => {
  const r = read(CASES.sections)
  expect(r.co).toMatchObject({ name: 'Example Cleaning Co.', address: '5 Example Road, Pune', phone: '+91 90000 00000' })
  expect(r.d).toMatchObject({ customerName: 'Sample Office', customerAddress: '9 Sample Lane, Mumbai\nPhone: +91 91111 11111' })
  expect([r.items.length, r.total, r.review]).toEqual([2, '5000', []])
})
it('does not take an address or a phone number for an item', () => {
  const r = read('Customer: Sample Office\nHouse 12, Sector 17\nMohali - 160055\n+91 90000 00000\n\nCleaning 500')
  expect(r.d.customerAddress).toBe('House 12, Sector 17, Mohali - 160055\nPhone: +91 90000 00000')
  expect(r.items).toEqual(['Cleaning | 1 | 500 | 0'])
})
it('gives the same result as before for labelled data', () => {
  const s = 'COMPANY_NAME: Your Company LLC\nCOMPANY_ADDRESS: 100 Example Street, Baltimore, MD 21201\nCUSTOMER_NAME: Your Customer Inc.\nCUSTOMER_ADDRESS: 200 Sample Avenue\nCUSTOMER_EMAIL: customer@example.com\nCUSTOMER_ID: C-1\nINVOICE_NUMBER: INV-001\nINVOICE_DATE: December 23, 2026\nDUE_DATE: January 7, 2027\nCURRENCY: USD\nITEM_1_DESCRIPTION: Website design\nITEM_1_QUANTITY: 1\nITEM_1_RATE: 500\nITEM_2_DESCRIPTION: SEO\nITEM_2_QUANTITY: 2\nITEM_2_RATE: 150\nTAX_RATE: 6%\nBANK_NAME: Your Bank\nACCOUNT_NUMBER: 000111222\nNOTES: Thank you.'
  const base = blankDoc(blankCompany())
  const { docs, text } = readPaste(s, now)
  expect(toDocData(docs[0], base)).toEqual(toDocData(parseText(s)[0], base))
  expect(parseCompany(text).found).toEqual(parseCompany(s).found)
})
it('stops utility bills, however they are labelled', () => {
  const a = 'COMPANY: X\nMETER_NUMBER: 1\nMETER_USAGE: 500 kWh\nTRANSMISSION_ENERGY_CHARGE: $3\nGROSS_RECEIPTS_TAX: $1'
  const b = 'Facility invoice\nEnergy Service Charge| $30\nGrid Resiliency Charge| $1\nTransmission Charge| $3\nRecorded Usage: 500 kWh'
  expect(() => readPaste(a)).toThrow(UTILITY_MESSAGE)
  expect(() => readPaste(b)).toThrow(UTILITY_MESSAGE)
  expect(() => rowsToRecords([['Description', 'Amount'], ['Generation Charge', '30'], ['Franchise Tax', '1'], ['Usage 500 kWh', '3']])).toThrow(UTILITY_MESSAGE)
  expect(looksLikeUtilityBill('Meter installation 500\nWiring 200\nSolar battery 10 kWh 4000')).toBe(false)
})

it.each([
  ['make bill of Rahul Sharma\nwebsite 15000\nseo monthly 5000\nadvance paid 5000', { customerName: 'Rahul Sharma' }, undefined, ['website | 1 | 15000 | 0', 'seo monthly | 1 | 5000 | 0']],
  ['Client: Blue Dental Clinic\nAddress: 45 Oak Street, Austin, TX 78701\nWe did banner design for $75, 3 flyers at $20 each and brochure printing $130.50\nSales tax 8.25%\nTotal $287.41',
    { customerName: 'Blue Dental Clinic', customerAddress: '45 Oak Street, Austin, TX 78701', suppliedTotal: '287.41' }, undefined, ['banner design | 1 | 75 | 8.25', 'flyers | 3 | 20 | 8.25', 'brochure printing | 1 | 130.5 | 8.25']],
  ['Invoice for Mr. David Lee dated 20 Dec 2026\nLawn mowing, qty 4, rate $35\nTree trimming: $200\nPay within 10 days',
    { customerName: 'Mr. David Lee', date: '2026-12-20', dueDate: '2026-12-30' }, undefined, ['Lawn mowing | 4 | 35 | 0', 'Tree trimming | 1 | 200 | 0']],
  ['Quotation\nTo: Sunrise School\n1) CCTV camera 4 nos x 2500\n2) Installation - 3000/-\n3) Cable 100 mtr - 1500\nGST 18% extra',
    { customerName: 'Sunrise School', docType: 'QUOTATION' }, undefined, ['CCTV camera | 4 | 2500 | 18', 'Installation | 1 | 3000 | 18', 'Cable 100 mtr | 1 | 1500 | 18']],
  ['I need invoice from Star Movers LLC to Emma Brown for moving 2 bedroom apartment $650, packing supplies $80',
    { customerName: 'Emma Brown' }, 'Star Movers LLC', ['moving 2 bedroom apartment | 1 | 650 | 0', 'packing supplies | 1 | 80 | 0']],
  ['Bill to Emma Brown from Star Movers LLC for packing $80 and storage $40', { customerName: 'Emma Brown' }, 'Star Movers LLC', ['packing | 1 | 80 | 0', 'storage | 1 | 40 | 0']],
])('reads: %s', (s, want, company, items) => {
  const r = read(s)
  expect(r.d).toMatchObject(want)
  expect([r.company, r.items]).toEqual([company, items])
})
it('finds nothing in small talk', () => expect(readPaste('Hey, can you send me the photos from yesterday?').docs).toEqual([]))
