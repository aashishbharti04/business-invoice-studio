import Dexie, { type EntityTable } from 'dexie'
import type { AuditEntry, Bill, Company, Customer, DocData, Status } from './types'
import { newItem } from './types'
import { calculate } from './calc'
import { hasErrors, validate } from './validate'

// All storage goes through this file, so it is the only one to change when moving to Supabase.
export const db = new Dexie('invoice-studio') as Dexie & {
  companies: EntityTable<Company, 'id'>
  customers: EntityTable<Customer, 'id'>
  bills: EntityTable<Bill, 'id'>
  audit: EntityTable<AuditEntry, 'id'>
}
db.version(1).stores({
  companies: '++id, name',
  customers: '++id, name',
  bills: '++id, companyId, status, [companyId+data.number]',
  audit: '++id',
})

const now = () => new Date().toISOString()
export const audit = (action: string, detail: string) => db.audit.add({ at: now(), action, detail })

export const today = () => {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

export const blankCompany = (): Company => ({
  name: '', address: '', taxId: '', email: '', phone: '', bankDetails: '', logo: '', accent: '#1d4ed8',
  prefix: 'INV-', nextNumber: 1001, currency: 'INR', taxMode: 'none', taxPct: '0',
})

export const nextNumberOf = (c: Company) => `${c.prefix}${String(c.nextNumber).padStart(c.digits ?? 0, '0')}`

export const blankDoc = (c?: Company): DocData => ({
  docType: 'INVOICE', design: 'Classic', number: c ? nextNumberOf(c) : '', date: today(), dueDate: '',
  currency: c?.currency ?? 'INR', customerName: '', customerAddress: '', customerTaxId: '',
  items: [newItem(c?.taxPct)], taxMode: c?.taxMode ?? 'none', discount: '0', charges: '0', chargesLabel: 'Charges',
  roundOff: false, notes: '', suppliedTotal: '',
})

/** Companies that are not saved, or were removed, are recognised by name. */
export async function isDuplicate(company: Company, number: string, exceptId?: number): Promise<boolean> {
  const plain = (s: string) => s.trim().toLowerCase()
  if (!plain(number)) return false
  const hits = await db.bills.filter((b) => b.id !== exceptId && plain(b.data.number) === plain(number)
    && ((!!company.id && b.companyId === company.id) || plain(b.company.name) === plain(company.name))).count()
  return hits > 0
}

/** Adds or updates a company. Nothing is written when nothing changed. */
export async function saveCompany(c: Company): Promise<Company> {
  const company = { ...c, name: c.name.trim() }
  const old = c.id ? await db.companies.get(c.id) : undefined
  if (old && JSON.stringify(old) === JSON.stringify(company)) return old
  company.id = Number(await db.companies.put(company))
  await audit(old ? 'Updated company' : 'Added company', company.name)
  return company
}

/** Documents keep their own copy of the company, so they are not affected. */
export async function removeCompany(id: number) {
  await db.transaction('rw', db.companies, db.audit, async () => {
    await db.companies.delete(id)
    await audit('Removed company', '')
  })
}

const editable = (s: Status) => s === 'draft' || s === 'rejected'

export async function saveDraft(
  company: Company, data: DocData, source: string, id?: number, revisionOf?: number, action = 'Created',
): Promise<number> {
  return db.transaction('rw', db.bills, db.companies, db.customers, db.audit, async () => {
    const total = calculate(data).total.toFixed(2)
    const old = id ? await db.bills.get(id) : undefined
    if (id && !old) throw new Error('This document no longer exists.')
    if (old && !editable(old.status)) throw new Error('This document is locked. Create a revision instead.')
    const bill: Bill = {
      ...(old ?? { createdAt: now(), events: [], revisionOf }),
      companyId: company.id ?? 0, company, data, source: source || old?.source || '', total, status: 'draft', updatedAt: now(),
      events: [...(old?.events ?? []), { at: now(), action: old ? 'Edited' : action }],
    }
    const saved = Number(await db.bills.put(bill))

    // Move the number series on when its next number has been used.
    const c = company.id ? await db.companies.get(company.id) : undefined
    if (c && data.number === nextNumberOf(c)) await db.companies.update(c.id!, { nextNumber: c.nextNumber + 1 })

    const name = data.customerName.trim()
    if (name && !(await db.customers.where('name').equals(name).count())) {
      await db.customers.add({ name, address: data.customerAddress, taxId: data.customerTaxId })
    }
    await audit(old ? 'Edited' : action, data.number || '(no number)')
    return saved
  })
}

const NEXT: Record<Status, Status[]> = {
  draft: ['submitted'], submitted: ['approved', 'rejected'], rejected: [], approved: ['void'], void: [],
}
const VERB: Record<Status, string> = {
  draft: 'Returned to draft', submitted: 'Submitted', approved: 'Approved', rejected: 'Rejected', void: 'Voided',
}

export async function setStatus(id: number, status: Status, note?: string) {
  await db.transaction('rw', db.bills, db.audit, async () => {
    const b = await db.bills.get(id)
    if (!b) throw new Error('This document no longer exists.')
    if (!NEXT[b.status].includes(status)) throw new Error(`A document that is ${b.status} cannot become ${status}.`)
    if (status === 'submitted' || status === 'approved') {
      const issues = validate(b.data, b.company.name, await isDuplicate(b.company, b.data.number, id))
      if (hasErrors(issues)) throw new Error(`Fix this first: ${issues.find((i) => i.level === 'error')!.message}`)
    }
    await db.bills.update(id, { status, updatedAt: now(), events: [...b.events, { at: now(), action: VERB[status], note }] })
    await audit(VERB[status], b.data.number + (note ? `: ${note}` : ''))
  })
}

export async function deleteDraft(id: number) {
  await db.transaction('rw', db.bills, db.audit, async () => {
    const b = await db.bills.get(id)
    if (!b) return
    if (!editable(b.status)) throw new Error('Only drafts can be deleted. Void issued documents instead.')
    await db.bills.delete(id)
    await audit('Deleted draft', b.data.number)
  })
}

/** Issued documents never change. A revision is a new draft linked to the original. */
export async function createRevision(b: Bill): Promise<number> {
  const root = b.data.number.replace(/-R\d+$/, '')
  let n = 1
  while (await isDuplicate(b.company, `${root}-R${n}`)) n++
  return saveDraft(b.company, { ...b.data, number: `${root}-R${n}` }, b.source, undefined, b.id, `Revision of ${b.data.number}`)
}

export async function exportBackup(): Promise<Blob> {
  const [companies, customers, bills, log] = await Promise.all(
    [db.companies.toArray(), db.customers.toArray(), db.bills.toArray(), db.audit.toArray()])
  return new Blob([JSON.stringify({ app: 'invoice-studio', version: 1, companies, customers, bills, audit: log })], { type: 'application/json' })
}

export async function importBackup(text: string) {
  const d = JSON.parse(text)
  if (d?.app !== 'invoice-studio' || ![d.companies, d.customers, d.bills, d.audit].every(Array.isArray)) {
    throw new Error('This is not an Invoice Studio backup file.')
  }
  await db.transaction('rw', db.companies, db.customers, db.bills, db.audit, async () => {
    await Promise.all([db.companies.clear(), db.customers.clear(), db.bills.clear(), db.audit.clear()])
    await db.companies.bulkAdd(d.companies)
    await db.customers.bulkAdd(d.customers)
    await db.bills.bulkAdd(d.bills)
    await db.audit.bulkAdd(d.audit)
    await audit('Restored backup', `${d.bills.length} documents`)
  })
}
