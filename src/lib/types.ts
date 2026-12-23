export type TaxMode = 'none' | 'single' | 'cgst_sgst' | 'igst'
export type DocType = 'INVOICE' | 'TAX INVOICE' | 'QUOTATION' | 'RECEIPT' | 'CREDIT NOTE'
export type Design = 'Classic' | 'Modern' | 'Compact'
export type Status = 'draft' | 'submitted' | 'approved' | 'rejected' | 'void'

export const DOC_TYPES: DocType[] = ['INVOICE', 'TAX INVOICE', 'QUOTATION', 'RECEIPT', 'CREDIT NOTE']
export const DESIGNS: Design[] = ['Classic', 'Modern', 'Compact']
export const CURRENCIES = ['INR', 'USD', 'EUR', 'GBP', 'CAD', 'AUD', 'AED']
export const TAX_MODES: Record<TaxMode, string> = {
  none: 'No tax',
  single: 'Single tax',
  cgst_sgst: 'CGST + SGST',
  igst: 'IGST',
}

/** All numbers are kept as decimal strings; arithmetic happens in calc.ts. */
export interface Item {
  description: string
  quantity: string
  rate: string
  discountPct: string
  taxPct: string
}

export interface Company {
  id?: number
  name: string
  address: string
  taxId: string
  email: string
  website?: string
  phone: string
  bankDetails: string
  logo: string // data URL, '' when none
  accent: string
  prefix: string
  nextNumber: number
  /** Pads the number with zeros: 3 gives 001. */
  digits?: number
  currency: string
  taxMode: TaxMode
  taxPct: string
}

export interface Customer {
  id?: number
  name: string
  address: string
  taxId: string
}

export interface DocData {
  docType: DocType
  design: Design
  number: string
  date: string // ISO yyyy-mm-dd
  dueDate: string
  currency: string
  customerName: string
  customerAddress: string
  customerTaxId: string
  items: Item[]
  taxMode: TaxMode
  discount: string
  charges: string
  chargesLabel: string
  roundOff: boolean
  notes: string
  /** More details for the document header, one "Label: value" per line. */
  extra?: string
  /** Total stated in the source data, compared with the calculated one. */
  suppliedTotal: string
}

export interface HistoryEvent {
  at: string
  action: string
  note?: string
}

export interface Bill {
  id?: number
  companyId: number
  /** Copy of the company at the last save, so issued documents never change. */
  company: Company
  data: DocData
  source: string
  status: Status
  total: string
  revisionOf?: number
  createdAt: string
  updatedAt: string
  events: HistoryEvent[]
}

export interface AuditEntry {
  id?: number
  at: string
  action: string
  detail: string
}

export const newItem = (taxPct = '0'): Item => ({ description: '', quantity: '1', rate: '', discountPct: '0', taxPct })
