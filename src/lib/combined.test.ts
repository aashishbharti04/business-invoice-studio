import { expect, it } from 'vitest'
import { calculate } from './calc'
import { blankCompany, blankDoc, nextNumberOf } from './db'
import { parseText, toDocData } from './parse'
import { parseCompany } from './parseCompany'
import { hasErrors, validate } from './validate'

const ALL = `COMPANY_NAME: Example Facility Services Pvt. Ltd.
COMPANY_ADDRESS: Unit 4, Example Park, Chandigarh, India
COMPANY_PHONE: +91 90000 00000
COMPANY_EMAIL: billing@example.com
GSTIN: 03ABCDE1234F1Z5
WEBSITE: www.example.com
CUSTOMER_NAME: Sample Customer
CUSTOMER_ID: CUST-1001
CUSTOMER_ADDRESS: House 1, Sample Town, Punjab
CUSTOMER_PHONE: +91 91111 11111
CUSTOMER_EMAIL: customer@example.com
INVOICE_NUMBER: EFS-2026-001
INVOICE_DATE: 23-12-2026
BILLING_PERIOD: 01-11-2026 to 30-11-2026
DUE_DATE: 07-01-2027
PAYMENT_TERMS: Due within 15 days
PAYMENT_STATUS: Unpaid
ITEM_1_DESCRIPTION: Monthly Maintenance
ITEM_1_QUANTITY: 1
ITEM_1_RATE: 4500
ITEM_1_AMOUNT: 4500
ITEM_2_DESCRIPTION: Inspection
ITEM_2_QUANTITY: 2
ITEM_2_RATE: 750
ITEM_2_AMOUNT: 1500
SUBTOTAL: 6000
CGST_RATE: 9%
CGST_AMOUNT: 540
SGST_RATE: 9%
SGST_AMOUNT: 540
TOTAL_CURRENT_CHARGES: 7080
PREVIOUS_BALANCE: 1000
PAYMENT_RECEIVED: 1000
TOTAL_AMOUNT_DUE: 7080
CURRENCY: INR
BANK_NAME: Example Bank
ACCOUNT_NUMBER: 000111222333
IFSC_CODE: EXMP0000001
NOTES: Thank you for choosing us.`

it('takes the company from a combined paste', () => {
  const { found, review } = parseCompany(ALL)
  expect(review).toEqual([])
  expect(found).toEqual({
    name: 'Example Facility Services Pvt. Ltd.', address: 'Unit 4, Example Park, Chandigarh, India', phone: '+91 90000 00000',
    email: 'billing@example.com', taxId: '03ABCDE1234F1Z5', website: 'www.example.com', prefix: 'EFS-2026-', nextNumber: 1, digits: 3,
    currency: 'INR', taxPct: '18', taxMode: 'cgst_sgst', bankDetails: 'Bank name: Example Bank\nAccount number: 000111222333\nIFSC code: EXMP0000001',
  })
  expect(nextNumberOf({ ...blankCompany(), ...found })).toBe('EFS-2026-001')
  expect(nextNumberOf({ ...blankCompany(), ...found, nextNumber: 12 })).toBe('EFS-2026-012')
})

it('takes the invoice from the same paste', () => {
  const docs = parseText(ALL)
  expect(docs).toHaveLength(1)
  expect(docs[0].unmatched).toEqual([])
  const { data, review } = toDocData(docs[0], blankDoc())
  expect(review).toEqual([])
  expect(data).toMatchObject({
    number: 'EFS-2026-001', date: '2026-12-23', dueDate: '2027-01-07', customerName: 'Sample Customer', customerTaxId: '', taxMode: 'cgst_sgst',
    customerAddress: 'House 1, Sample Town, Punjab\nPhone: +91 91111 11111\nEmail: customer@example.com', suppliedTotal: '7080',
    extra: 'Customer ID: CUST-1001\nBilling period: 01-11-2026 to 30-11-2026\nPayment terms: Due within 15 days\nPayment status: Unpaid',
    notes: 'Thank you for choosing us.',
  })
  expect(data.items.map((i) => [i.description, i.quantity, i.rate, i.taxPct])).toEqual([['Monthly Maintenance', '1', '4500', '18'], ['Inspection', '2', '750', '18']])
  expect(calculate(data).total.toString()).toBe('7080')
  expect(hasErrors(validate(data, 'X', false))).toBe(false)
})

const read = (s: string) => toDocData(parseText(s)[0], blankDoc())

it('knows whose address and tax ID a plain label is about', () => {
  const s = 'Company: A\nAddress: Ours\nGSTIN: 03ABCDE1234F1Z5\nCustomer: B\nAddress: Theirs\nPhone: 90000 00000\nGSTIN: 27ABCDE1234F1Z5'
  expect(read(s).data).toMatchObject({ customerAddress: 'Theirs\nPhone: 90000 00000', customerTaxId: '27ABCDE1234F1Z5' })
  expect(parseCompany(s).found).toEqual({ name: 'A', address: 'Ours', taxId: '03ABCDE1234F1Z5' })
})
it('leaves out an old balance and says so', () => {
  const r = read('Invoice No: 1\nItem 1: Work\nItem 1 rate: 100\nPrevious balance: 50\nTotal amount due: 150')
  expect(r.data.suppliedTotal).toBe('100')
  expect(r.review.join()).toContain('previous balance')
})
it('reports amounts that do not add up', () => {
  const r = read('Invoice No: 1\nItem 1: Work\nItem 1 rate: 100\nSubtotal: 90\nCGST: 9%\nSGST: 9%\nCGST amount: 5\nSGST amount: 5')
  expect(r.review).toHaveLength(2)
})
it('uses a clear date to settle an unclear one', () => {
  expect(read('Date: 12/23/2026\nDue date: 01/07/2027').data.dueDate).toBe('2027-01-07')
})
it('reads IGST', () => expect(read('Description: X\nRate: 100\nIGST: 18%').data.taxMode).toBe('igst'))
