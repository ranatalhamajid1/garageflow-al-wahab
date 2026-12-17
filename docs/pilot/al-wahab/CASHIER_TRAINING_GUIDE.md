# Al Wahab Workshop — Cashier Training Guide

**Role Permissions (`cashier`):** View customers, job cards, invoices, payment history, and operational collection reports; record partial/full payments and print counter receipts. (Cannot alter workshop settings, team roles, inventory adjustments, or backups.)

---

## Daily Billing & Collection Workflow

1. **Locate Ready / Completed Jobs (`/invoices` or `/job-cards`):**
   - Open an existing invoice, or generate an invoice from a completed job card (`Generate Invoice`).
   - Verify customer name, vehicle plate, labour charges, spare parts, discount (if approved), and tax before finalizing.
2. **Record Full or Partial Payment (`/invoices/:id` → Record Payment):**
   - Enter the exact **PKR** amount received today. Partial payments are fully supported and automatically leave the remaining balance open on the invoice and customer ledger.
   - Select the payment method (`Cash Counter`, `Bank Transfer (IBFT / Raast)`, `JazzCash / Easypaisa`, or `POS Card`) and enter bank/transaction reference numbers for IBFT/wallet transfers.
   - GarageFlow issues a unique receipt number (`RCP-YYYY-XXXX`) and blocks accidental overpayment above the remaining balance.
3. **Print Counter Receipt (`/print/invoice/:id`):**
   - Click **Print Receipt** for a clean A4/thermal-friendly customer copy showing itemized labour, parts, paid amount, and remaining balance.
4. **End-of-Day Reconciliation (`/reports`):**
   - Compare physical cash drawer + bank/wallet transfer screenshots against **Today's Collected** and **Collections by Payment Method** before closing.
