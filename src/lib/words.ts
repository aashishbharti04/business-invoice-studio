import Decimal from 'decimal.js'

const ONES = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve',
  'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen']
const TENS = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety']
const UNITS: Record<string, [string, string]> = {
  INR: ['Rupees', 'Paise'], USD: ['US Dollars', 'Cents'], EUR: ['Euros', 'Cents'], GBP: ['Pounds', 'Pence'],
  CAD: ['Canadian Dollars', 'Cents'], AUD: ['Australian Dollars', 'Cents'], AED: ['Dirhams', 'Fils'],
}

function under1000(n: number): string {
  const out: string[] = []
  if (n >= 100) out.push(ONES[Math.floor(n / 100)], 'Hundred')
  const r = n % 100
  if (r >= 20) out.push(TENS[Math.floor(r / 10)], ONES[r % 10])
  else out.push(ONES[r])
  return out.filter(Boolean).join(' ')
}

export function integerWords(n: number, indian: boolean): string {
  if (n === 0) return 'Zero'
  const scales: [number, string][] = indian
    ? [[1e7, 'Crore'], [1e5, 'Lakh'], [1e3, 'Thousand']]
    : [[1e12, 'Trillion'], [1e9, 'Billion'], [1e6, 'Million'], [1e3, 'Thousand']]
  const out: string[] = []
  for (const [size, name] of scales) {
    const q = Math.floor(n / size)
    if (q) out.push(q < 1000 ? under1000(q) : integerWords(q, indian), name)
    n %= size
  }
  if (n) out.push(under1000(n))
  return out.join(' ')
}

export function amountInWords(amount: Decimal.Value, currency: string): string {
  const d = new Decimal(amount).toDecimalPlaces(2, Decimal.ROUND_HALF_UP)
  const abs = d.abs()
  const whole = abs.floor()
  const cents = abs.minus(whole).times(100).toNumber()
  const [major, minor] = UNITS[currency] ?? [currency, 'Cents']
  const indian = currency === 'INR'
  return [
    d.isNegative() && !d.isZero() ? 'Minus' : '', major, integerWords(whole.toNumber(), indian),
    cents ? `and ${integerWords(cents, indian)} ${minor}` : '', 'Only',
  ].filter(Boolean).join(' ')
}
