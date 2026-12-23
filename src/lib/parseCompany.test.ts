import { expect, it } from 'vitest'
import { parseCompany } from './parseCompany'

it('reads labelled details', () => {
  const r = parseCompany(`Business Name: ABC Services
Address: 10 Example Street
Near City Park
City: Mumbai
Pincode: 400001
GSTIN: 27ABCDE1234F1Z5
Phone: +91 90000 00000
Email: hello@example.com
Bank Name: Example Bank
A/C No: 000111222333
IFSC: EXMP0000001
UPI ID: abc@examplebank
Next Invoice Number: ABC/26-0042
Currency: INR
GST: 18%
Tax type: CGST + SGST`)
  expect(r).toEqual({
    found: {
      name: 'ABC Services', address: '10 Example Street\nNear City Park\nMumbai\n400001', taxId: '27ABCDE1234F1Z5',
      phone: '+91 90000 00000', email: 'hello@example.com',
      bankDetails: 'Bank Name: Example Bank\nA/C No: 000111222333\nIFSC: EXMP0000001\nUPI ID: abc@examplebank',
      nextNumber: 42, prefix: 'ABC/26-00', currency: 'INR', taxPct: '18', taxMode: 'cgst_sgst',
    }, unmatched: [], review: [],
  })
})
it('reads details without labels', () => {
  const r = parseCompany('ABC Services\n10 Example Street, Suite 4\nKolkata - 700001\n(555) 010-0199\nhello@example.com\n27ABCDE1234F1Z5')
  expect(r.found).toEqual({
    name: 'ABC Services', address: '10 Example Street, Suite 4\nKolkata - 700001', phone: '(555) 010-0199', email: 'hello@example.com', taxId: '27ABCDE1234F1Z5',
  })
  expect(r.unmatched).toEqual([])
})
it('takes headings with values on the next lines', () => {
  const r = parseCompany('Company: ABC\nAddress:\n1 Road\nTown\n\nBank Details:\nExample Bank\n000111222333')
  expect(r.found.address).toBe('1 Road\nTown')
  expect(r.found.bankDetails).toBe('Example Bank\n000111222333')
})
it('shows what it cannot place, and asks about gaps', () => {
  const r = parseCompany('Company: ABC\nWebsite: example.com\nTax: 5%\nName: Other')
  expect(r.unmatched).toEqual(['Website: example.com'])
  expect(r.review).toHaveLength(2)
  expect(r.found.name).toBe('ABC')
})
it('finds nothing in empty text', () => expect(parseCompany(' \n').found).toEqual({}))
