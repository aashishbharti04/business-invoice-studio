# Business Invoice Studio

Creates your own business's invoices, tax invoices, quotations, receipts and credit notes from pasted or uploaded data. It runs entirely in the browser, so GitHub Pages can host it.

**Scope:** documents your business issues under its own name. It does not reproduce bills or statements from utilities, insurers, banks or other companies.

## Run it

```
npm install
npm run dev      # http://localhost:5180
npm test
npm run build    # output in dist/
```

## Put it on GitHub Pages

1. Push this folder to a GitHub repository, on the `main` branch.
2. In the repository, open Settings > Pages and set Source to **GitHub Actions**.
3. `.github/workflows/deploy.yml` tests, builds and publishes the site on every push.

The site is public, but each visitor's data stays in their own browser.

## Import columns

`Invoice No, Invoice Date, Customer, Address, Description, Quantity, Rate, Tax %`. Common variations and the names in the original CSV (`doc_no`, `issue_date` and so on) also work. Rows with the same invoice number become lines of one document.

## Code

| File | Purpose |
|---|---|
| `src/lib/parse.ts` | Finds fields, tables and separate documents in text |
| `src/lib/calc.ts`, `words.ts` | Decimal calculation, tax split, amount in words |
| `src/lib/validate.ts` | Errors and warnings |
| `src/lib/pdf.ts` | The Classic, Modern and Compact designs |
| `src/lib/db.ts` | Storage, status rules, revisions, backup. Replace this file's internals to move to Supabase |

## Status

| Roadmap area | Status |
|---|---|
| Text, CSV and Excel (first sheet) import, multiple lines and documents | Completed |
| Discounts, charges, CGST/SGST/IGST, round-off, amount in words | Completed |
| Validation, duplicate check, stated-total check | Completed |
| Draft, submit, approve, reject, void, revisions | Completed, without separate user accounts |
| Bulk import, ZIP export, error report, search, activity log, backup | Completed |
| Login and administrator/operator/approver roles | Not started, needs Supabase |
| Shared online database | Not started, needs Supabase |
| Own Word/Excel templates, Word/Excel output | Not started |
| Saved column mappings, reports with charts, OCR, email | Not started |

Approval is a workflow step here, not a security control: anyone using the browser can approve. Have tax settings reviewed by your accountant.
