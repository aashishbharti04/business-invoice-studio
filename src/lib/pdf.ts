import { PDFDocument, degrees, rgb, type PDFFont, type PDFImage, type PDFPage, type RGB } from 'pdf-lib'
import fontkit from '@pdf-lib/fontkit'
import type { Company, DocData, Status } from './types'
import { calculate, formatMoney } from './calc'
import { amountInWords } from './words'

export interface Fonts { regular: ArrayBuffer | Uint8Array; bold: ArrayBuffer | Uint8Array }

const PAGE: [number, number] = [595.28, 841.89] // A4
const M = 42
const BOTTOM = 56
const INK = rgb(0.12, 0.16, 0.22)
const MUTED = rgb(0.4, 0.45, 0.52)
const LINE = rgb(0.82, 0.85, 0.89)
const WHITE = rgb(1, 1, 1)

const hex = (h: string): RGB => {
  const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(h)
  return m ? rgb(parseInt(m[1], 16) / 255, parseInt(m[2], 16) / 255, parseInt(m[3], 16) / 255) : rgb(0.11, 0.31, 0.85)
}
const clean = (s: string) => s.replace(/[\t\r]/g, ' ').replace(/[\u0000-\u0009\u000b-\u001f]/g, '')

// Measuring whole strings again and again is slow, so character widths are remembered per font.
const widths = new WeakMap<PDFFont, Map<string, number>>()
function measure(s: string, font: PDFFont, size: number): number {
  let known = widths.get(font)
  if (!known) widths.set(font, (known = new Map()))
  let sum = 0
  for (const ch of s) {
    let w = known.get(ch)
    if (w === undefined) known.set(ch, (w = font.widthOfTextAtSize(ch, 1000)))
    sum += w
  }
  return (sum * size) / 1000
}

function wrap(text: string, font: PDFFont, size: number, width: number): string[] {
  const out: string[] = []
  for (const para of clean(text).split('\n')) {
    let line = ''
    for (let word of para.split(/ +/)) {
      const next = line ? `${line} ${word}` : word
      if (measure(next, font, size) <= width) { line = next; continue }
      if (line) out.push(line)
      while (measure(word, font, size) > width && word.length > 1) {
        let n = word.length - 1
        while (n > 1 && measure(word.slice(0, n), font, size) > width) n--
        out.push(word.slice(0, n))
        word = word.slice(n)
      }
      line = word
    }
    out.push(line)
  }
  return out
}

const longDate = (iso: string) => {
  const d = new Date(`${iso}T00:00:00Z`)
  return isNaN(+d) ? '' : d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' })
}

export async function renderPdf(company: Company, d: DocData, status: Status, fonts: Fonts): Promise<Uint8Array> {
  const pdf = await PDFDocument.create()
  pdf.registerFontkit(fontkit)
  const regular = await pdf.embedFont(fonts.regular, { subset: true })
  const bold = await pdf.embedFont(fonts.bold, { subset: true })
  pdf.setTitle(`${d.docType} ${d.number}`)
  pdf.setAuthor(company.name)
  pdf.setCreator('Business Invoice Studio')

  const t = calculate(d)
  const accent = hex(company.accent)
  const compact = d.design === 'Compact'
  const modern = d.design === 'Modern'
  const S = compact ? 8 : 9
  const LH = S * 1.42
  const W = PAGE[0] - 2 * M
  const right = PAGE[0] - M

  let page!: PDFPage
  let y = 0
  const addPage = () => { page = pdf.addPage(PAGE); y = PAGE[1] - M }
  const text = (s: string, x: number, yy: number, size = S, font = regular, color = INK) =>
    page.drawText(clean(s), { x, y: yy, size, font, color })
  const textR = (s: string, x: number, yy: number, size = S, font = regular, color = INK) =>
    text(s, x - font.widthOfTextAtSize(clean(s), size), yy, size, font, color)
  const rule = (yy: number, color = LINE, thickness = 0.7) =>
    page.drawLine({ start: { x: M, y: yy }, end: { x: right, y: yy }, color, thickness })
  const block = (lines: string[], x: number, yy: number, font = regular, color = INK, size = S) => {
    for (const l of lines) { text(l, x, yy - size, size, font, color); yy -= size * 1.42 }
    return yy
  }
  const need = (h: number) => { if (y - h < BOTTOM) { addPage(); return true } return false }

  // --- Header
  addPage()
  let logo: PDFImage | undefined
  if (company.logo.startsWith('data:image/png')) logo = await pdf.embedPng(company.logo)
  else if (company.logo.startsWith('data:image/jpeg')) logo = await pdf.embedJpg(company.logo)

  const contact = [
    ...wrap(company.address, regular, S, 260), ...wrap([company.phone, company.email, company.website].filter(Boolean).join('  ·  '), regular, S, 290),
    company.taxId ? `Tax ID: ${company.taxId}` : '',
  ].filter(Boolean)
  const nameSize = compact ? 13 : 17
  const nameLines = wrap(company.name, bold, nameSize, 290)
  const titleSize = compact ? 13 : 19
  const leftHeight = nameLines.length * nameSize * 1.25 + contact.length * LH

  if (modern) {
    const h = Math.max(leftHeight, logo ? 84 : 60) + 44
    page.drawRectangle({ x: 0, y: PAGE[1] - h, width: PAGE[0], height: h, color: accent })
    y = PAGE[1] - 26
  }
  const headInk = modern ? WHITE : INK
  const top = y
  let ly = top
  for (const l of nameLines) { text(l, M, ly - nameSize, nameSize, bold, modern ? WHITE : accent); ly -= nameSize * 1.25 }
  ly = block(contact, M, ly - 3, regular, modern ? WHITE : MUTED)
  textR(d.docType, right, top - titleSize, titleSize, bold, headInk)
  let ry = top - titleSize - (modern ? 14 : 8)
  if (logo) {
    const s = Math.min(130 / logo.width, 52 / logo.height, 1)
    const [w, h] = [logo.width * s, logo.height * s]
    if (modern) page.drawRectangle({ x: right - w - 8, y: ry - h - 4, width: w + 8, height: h + 8, color: WHITE })
    page.drawImage(logo, { x: right - w - (modern ? 4 : 0), y: ry - h, width: w, height: h })
    ry -= h + 8
  }
  y = modern ? PAGE[1] - (Math.max(leftHeight, logo ? 84 : 60) + 44) - 22 : Math.min(ly, ry) - 10
  if (!modern) { rule(y, accent, compact ? 0.8 : 1.6); y -= compact ? 12 : 20 }

  // --- Customer and document details
  const billTo = [...wrap(d.customerAddress, regular, S, 260), d.customerTaxId ? `Tax ID: ${d.customerTaxId}` : ''].filter(Boolean)
  text('BILL TO', M, y - 7, 7, bold, modern ? accent : MUTED)
  let by = block(wrap(d.customerName, bold, S + 1.5, 260), M, y - 12, bold, INK, S + 1.5)
  by = block(billTo, M, by - 1)
  const meta: [string, string][] = [['Number', d.number], ['Date', longDate(d.date)]]
  if (d.dueDate) meta.push([d.docType === 'QUOTATION' ? 'Valid until' : 'Due date', longDate(d.dueDate)])
  meta.push(['Currency', d.currency])
  for (const l of (d.extra ?? '').split('\n').filter((x) => x.trim())) {
    const i = l.indexOf(':')
    meta.push(i > 0 ? [l.slice(0, i).trim(), l.slice(i + 1).trim()] : ['', l.trim()])
  }
  let my = y
  for (const [k, v] of meta) {
    text(wrap(k, regular, S, 84)[0], 350, my - S, S, regular, MUTED)
    const vs = wrap(v, bold, S, right - 438)
    for (const l of vs) { textR(l, right, my - S, S, bold); my -= LH + 1 }
  }
  y = Math.min(by, my) - (compact ? 10 : 20)

  // --- Items
  const taxed = d.taxMode !== 'none'
  const discounted = d.items.some((i) => Number(i.discountPct) > 0)
  const cols: { h: string; w: number; v: (n: number) => string }[] = [
    { h: 'Qty', w: 48, v: (n) => d.items[n].quantity },
    { h: 'Rate', w: 82, v: (n) => rate(d.items[n].rate) },
    ...(discounted ? [{ h: 'Disc.', w: 42, v: (n: number) => `${d.items[n].discountPct || 0}%` }] : []),
    ...(taxed ? [{ h: 'Tax', w: 40, v: (n: number) => `${d.items[n].taxPct || 0}%` }] : []),
    { h: 'Amount', w: 92, v: (n) => formatMoney(t.lines[n], d.currency) },
  ]
  function rate(v: string) {
    const extra = /\.\d{2}(\d{1,2})/.exec(v)?.[1].replace(/0+$/, '')
    return extra ? v : formatMoney(Number.isFinite(Number(v)) && v ? v : 0, d.currency)
  }
  const NUM_W = 24
  const descW = W - NUM_W - cols.reduce((a, c) => a + c.w, 0) - 12
  const PAD = compact ? 4 : 6
  const row = (yy: number, cells: string[], font: PDFFont, color: RGB) => {
    let x = right - 6
    for (let i = cols.length - 1; i >= 0; i--) {
      let size = S
      while (size > 5 && font.widthOfTextAtSize(cells[i], size) > cols[i].w - 5) size -= 0.5
      textR(cells[i], x, yy, size, font, color)
      x -= cols[i].w
    }
  }
  const tableHead = () => {
    const h = S + 2 * PAD
    if (!compact) page.drawRectangle({ x: M, y: y - h, width: W, height: h, color: modern ? rgb(0.94, 0.96, 0.98) : accent })
    const c = compact ? MUTED : modern ? accent : WHITE
    const yy = y - PAD - S + 1
    text('#', M + 6, yy, S, bold, c)
    text('Description', M + 6 + NUM_W, yy, S, bold, c)
    row(yy, cols.map((x) => x.h), bold, c)
    y -= h
    if (compact) rule(y, INK, 0.8)
  }
  tableHead()
  d.items.forEach((item, n) => {
    const lines = wrap(item.description, regular, S, descW)
    let first = true
    // A very long description may continue on the next page.
    while (lines.length) {
      const minimum = Math.min(lines.length, 3)
      if (y - (minimum * LH + 2 * PAD) < BOTTOM) { addPage(); tableHead() }
      const fit = Math.max(1, Math.floor((y - BOTTOM - 2 * PAD) / LH))
      const part = lines.splice(0, fit)
      const yy = y - PAD - S + 1
      if (first) {
        text(String(n + 1), M + 6, yy, S, regular, MUTED)
        row(yy, cols.map((c) => c.v(n)), regular, INK)
        first = false
      }
      block(part, M + 6 + NUM_W, y - PAD + 1)
      y -= part.length * LH + 2 * PAD
      rule(y)
    }
  })

  // --- Totals
  const money = (v: Parameters<typeof formatMoney>[0]) => formatMoney(v, d.currency)
  const sums: [string, string][] = [['Subtotal', money(t.subtotal)]]
  if (!t.discount.isZero()) sums.push(['Discount', money(t.discount.negated())])
  if (!t.discount.isZero() && t.taxes.length) sums.push(['Taxable amount', money(t.taxable)])
  for (const x of t.taxes) sums.push([x.label, money(x.amount)])
  if (!t.charges.isZero()) sums.push([d.chargesLabel || 'Charges', money(t.charges)])
  if (!t.rounding.isZero()) sums.push(['Round off', money(t.rounding)])
  const words = wrap(amountInWords(t.total, d.currency), regular, S, 260)
  y -= 10
  need(Math.max(sums.length * (LH + 3) + 34, 60))
  const sumTop = y
  const sx = 350
  for (const [k, v] of sums) {
    text(k, sx, y - S, S, regular, MUTED)
    textR(v, right - 6, y - S)
    y -= LH + 3
  }
  const th = S + 14
  if (compact) page.drawLine({ start: { x: sx, y }, end: { x: right, y }, color: INK, thickness: 0.8 })
  else page.drawRectangle({ x: sx - 8, y: y - th, width: right - sx + 8, height: th, color: accent })
  const tc = compact ? INK : WHITE
  text('Total', sx, y - 7 - S + 1, S + 1, bold, tc)
  textR(money(t.total), right - 6, y - 7 - S + 1, S + 1, bold, tc)
  y -= th
  text('AMOUNT IN WORDS', M, sumTop - 7, 7, bold, MUTED)
  y = Math.min(y, block(words, M, sumTop - 12)) - 16

  // --- Notes and payment details
  for (const [label, body] of [['PAYMENT DETAILS', company.bankDetails], ['NOTES', d.notes]]) {
    if (!body.trim()) continue
    const lines = wrap(body, regular, S, W)
    need(12 + Math.min(lines.length, 3) * LH)
    text(label, M, y - 7, 7, bold, MUTED)
    y -= 12
    for (const l of lines) { need(LH); text(l, M, y - S); y -= LH }
    y -= 10
  }

  // --- Footer and watermark on every page
  const pages = pdf.getPages()
  const mark = status === 'void' ? 'VOID' : status === 'approved' ? '' : 'DRAFT'
  pages.forEach((p, i) => {
    page = p
    rule(40)
    text(wrap(`${company.name}  ·  ${d.docType} ${d.number}`, regular, 7, W - 80)[0], M, 28, 7, regular, MUTED)
    textR(`Page ${i + 1} of ${pages.length}`, right, 28, 7, regular, MUTED)
    if (mark) {
      const size = 110
      const w = bold.widthOfTextAtSize(mark, size)
      const a = (40 * Math.PI) / 180
      p.drawText(mark, {
        x: PAGE[0] / 2 - (w / 2) * Math.cos(a) + (size / 3) * Math.sin(a),
        y: PAGE[1] / 2 - (w / 2) * Math.sin(a) - (size / 3) * Math.cos(a),
        size, font: bold, color: rgb(0.85, 0.15, 0.15), opacity: 0.1, rotate: degrees(40),
      })
    }
  })
  return pdf.save()
}
