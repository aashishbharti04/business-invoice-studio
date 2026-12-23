import Decimal from 'decimal.js'
import type { DocData } from './types'

const ZERO = new Decimal(0)

/** Accepts "₹5,000.50", "Rs. 500", "18%". Returns null when it is not a number. */
export function toDecimal(v: string | number | null | undefined): Decimal | null {
  const s = String(v ?? '').trim()
    .replace(/^(-?)\s*(?:₹|\$|€|£|Rs\.?|INR|USD|EUR|GBP|CAD|AUD|AED)\s*/i, '$1')
    .replace(/\s*(?:%|\/-|INR|USD|EUR|GBP|CAD|AUD|AED)$/i, '')
    .replace(/(\d),(?=\d)/g, '$1')
    .trim()
  return /^-?(\d+\.?\d*|\.\d+)$/.test(s) ? new Decimal(s) : null
}

const num = (v: string) => toDecimal(v) ?? ZERO
const r2 = (d: Decimal) => d.toDecimalPlaces(2, Decimal.ROUND_HALF_UP)

export interface TaxLine { label: string; amount: Decimal }
export interface Totals {
  lines: Decimal[]
  subtotal: Decimal
  discount: Decimal
  taxable: Decimal
  taxes: TaxLine[]
  charges: Decimal
  rounding: Decimal
  total: Decimal
}

type CalcInput = Pick<DocData, 'items' | 'taxMode' | 'discount' | 'charges' | 'roundOff'>

/** The document discount is spread over lines by value before tax. Charges are added after tax. */
export function calculate(d: CalcInput): Totals {
  const lines = d.items.map((i) =>
    r2(num(i.quantity).times(num(i.rate)).times(new Decimal(100).minus(num(i.discountPct))).div(100)))
  const subtotal = lines.reduce((a, b) => a.plus(b), ZERO)
  const discount = r2(num(d.discount))
  const taxable = subtotal.minus(discount)

  const byRate = new Map<string, Decimal>()
  if (d.taxMode !== 'none') {
    d.items.forEach((i, n) => {
      const share = subtotal.isZero() ? ZERO : lines[n].times(taxable).div(subtotal)
      const key = num(i.taxPct).toString()
      byRate.set(key, (byRate.get(key) ?? ZERO).plus(share))
    })
  }
  const taxes: TaxLine[] = []
  for (const [rate, base] of [...byRate].sort((a, b) => Number(a[0]) - Number(b[0]))) {
    if (rate === '0') continue
    if (d.taxMode === 'cgst_sgst') {
      const half = new Decimal(rate).div(2)
      const amount = r2(base.times(half).div(100))
      taxes.push({ label: `CGST ${half}%`, amount }, { label: `SGST ${half}%`, amount })
    } else {
      taxes.push({ label: `${d.taxMode === 'igst' ? 'IGST' : 'Tax'} ${rate}%`, amount: r2(base.times(rate).div(100)) })
    }
  }
  const charges = r2(num(d.charges))
  const exact = taxes.reduce((a, t) => a.plus(t.amount), taxable).plus(charges)
  const total = d.roundOff ? exact.toDecimalPlaces(0, Decimal.ROUND_HALF_UP) : exact
  return { lines, subtotal, discount, taxable, taxes, charges, rounding: total.minus(exact), total }
}

const SYMBOLS: Record<string, string> = { INR: '₹', USD: '$', EUR: '€', GBP: '£', CAD: 'C$', AUD: 'A$', AED: 'AED ' }

export function formatMoney(v: Decimal.Value, currency?: string): string {
  const d = r2(new Decimal(v))
  const [whole, frac] = d.abs().toFixed(2).split('.')
  const grouped = currency === 'INR'
    ? whole.replace(/\B(?=(\d\d)*\d{3}$)/g, ',')
    : whole.replace(/\B(?=(\d{3})+$)/g, ',')
  const symbol = currency ? SYMBOLS[currency] ?? `${currency} ` : ''
  return `${d.isNegative() && !d.isZero() ? '-' : ''}${symbol}${grouped}.${frac}`
}
