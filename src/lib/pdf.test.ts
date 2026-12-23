import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { crc32, deflateSync } from 'node:zlib'
import { PDFDocument } from 'pdf-lib'
import { expect, it } from 'vitest'
import { renderPdf } from './pdf'
import { DESIGNS, type Company, type DocData } from './types'

const dir = 'node_modules/dejavu-fonts-ttf/ttf/'
const fonts = { regular: readFileSync(`${dir}DejaVuSans.ttf`), bold: readFileSync(`${dir}DejaVuSans-Bold.ttf`) }
const company: Company = {
  name: 'Example Studio', address: '10 Example Street\nMumbai 400001', taxId: '', email: 'hello@example.com', phone: '000 000 0000',
  bankDetails: 'Pay by bank transfer.', logo: '', accent: '#1d4ed8', prefix: 'INV-', nextNumber: 1, currency: 'INR', taxMode: 'cgst_sgst', taxPct: '18',
}
const doc = (lines: number, over: Partial<DocData> = {}): DocData => ({
  docType: 'TAX INVOICE', design: 'Classic', number: 'INV-1025', date: '2026-12-15', dueDate: '2026-12-30', currency: 'INR',
  customerName: 'John Smith', customerAddress: '22 Sample Road\nPune', customerTaxId: '',
  items: Array.from({ length: lines }, (_, n) => ({ description: `Professional services, part ${n + 1}, including review and handover of all agreed files`, quantity: '2', rate: '5000', discountPct: '0', taxPct: '18' })),
  taxMode: 'cgst_sgst', discount: '100', charges: '50', chargesLabel: 'Delivery', roundOff: true, notes: 'Thank you for your business.', suppliedTotal: '', ...over,
})
// Set PDF_OUT to a folder to keep the files and look at them.
const keep = (name: string, b: Uint8Array) => {
  if (!process.env.PDF_OUT) return
  mkdirSync(process.env.PDF_OUT, { recursive: true })
  writeFileSync(`${process.env.PDF_OUT}/${name}.pdf`, b)
}

it.each(DESIGNS)('%s fits one page', async (design) => {
  const bytes = await renderPdf(company, doc(3, { design }), design === 'Modern' ? 'draft' : 'approved', fonts)
  keep(design, bytes)
  expect((await PDFDocument.load(bytes)).getPageCount()).toBe(1)
})
it('continues over pages, with long and unusual text', async () => {
  const d = doc(40)
  d.items[1].description = 'Long text '.repeat(700)
  d.items[2].description = 'x'.repeat(300)
  d.items[3].description = 'Ünïcode, Ελληνικά, Кириллица 漢字 😀'
  const bytes = await renderPdf(company, d, 'void', fonts)
  keep('long', bytes)
  const pages = (await PDFDocument.load(bytes)).getPageCount()
  expect(pages).toBeGreaterThan(3)
  expect(pages).toBeLessThan(10)
})

// A plain 300 x 100 PNG, standing in for a logo.
const png = () => {
  const chunk = (type: string, body: Buffer) => {
    const head = Buffer.alloc(4)
    head.writeUInt32BE(body.length)
    const data = Buffer.concat([Buffer.from(type), body])
    const crc = Buffer.alloc(4)
    crc.writeUInt32BE(crc32(data))
    return Buffer.concat([head, data, crc])
  }
  const size = Buffer.from([0, 0, 1, 44, 0, 0, 0, 100, 8, 2, 0, 0, 0])
  const row = Buffer.concat([Buffer.from([0]), Buffer.concat(Array.from({ length: 300 }, () => Buffer.from([10, 125, 90])))])
  const rows = Buffer.concat(Array.from({ length: 100 }, () => row))
  return `data:image/png;base64,${Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', size), chunk('IDAT', deflateSync(rows)), chunk('IEND', Buffer.alloc(0))]).toString('base64')}`
}
it.each(['Classic', 'Modern'] as const)('%s shows a logo and extra details', async (design) => {
  const c = { ...company, name: 'Example Facility Services Pvt. Ltd.', website: 'www.example.com', email: 'billing@example.com', taxId: '03ABCDE1234F1Z5', logo: png() }
  const bytes = await renderPdf(c, doc(4, {
    design, docType: 'INVOICE', customerAddress: 'House 1, Sample Town, Punjab, India\nPhone: +91 91111 11111\nEmail: customer@example.com',
    extra: 'Customer ID: CUST-1001\nBilling period: 01-11-2026 to 30-11-2026\nPayment terms: Due within 15 days\nPayment status: Unpaid',
  }), 'approved', fonts)
  keep(`logo-${design}`, bytes)
  expect((await PDFDocument.load(bytes)).getPageCount()).toBe(1)
})
