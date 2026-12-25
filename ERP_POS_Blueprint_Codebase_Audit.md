# ERP/POS Blueprint: Codebase Audit

## Overview

The blueprint maps well to the current app. The web POS already handles checkout, cashier sessions, drafts, quotations, invoice payments, transaction history, and credit notes. Inventory, Sales Orders, Finance, and Purchasing also have separate screens and backend services.

## Blueprint-to-app map

| Area | Current state |
|---|---|
| Login and cashier sessions | **Mostly present.** POS requires sessions for regular cashiers and supports opening, closing, and reconciliation. The session model has no terminal or assigned warehouse fields. See `backend/prisma/schema.prisma` (`CashierSession`, around line 713). |
| Sales workspace, drafts, quotations, invoices | **Present, with two paths.** The web POS has Sale, Draft, and Quote modes; drafts and quotes can convert to invoices. See `frontend/app/dashboard/pos/page.tsx` and `backend/src/modules/pos/services/sales.service.ts`. |
| Payments, credit, customer statements | **Partly present.** Invoice payment supports partial payments and multiple methods, and customer statements are built from invoices, payments, and credit notes. The payment dialog submits split methods sequentially. See `frontend/components/pos/POSMenuBar.tsx` and `backend/src/modules/customers/customer-ledger.service.ts`. |
| Returns and credit notes | **Partly present.** Credit notes link to invoices, support account credit or cash settlement, and can restore stock. The current flow has no returned-goods condition such as saleable, damaged, or quarantined. See `backend/src/modules/pos/services/sales.service.ts`. |
| Inventory and procurement | **Strong foundation.** The app has warehouse stock, FIFO batches, stock movements, transfers, purchase requisitions, purchase orders, and goods receipts. A POS-originated replenishment request is not apparent in the reviewed flow. See `backend/src/modules/pos/services/stock-validation.service.ts` and `backend/src/modules/purchasing/purchasing.service.ts`. |
| Transaction explorer, reports, audit | **Partly present.** The POS explorer filters sales documents by type, date, and search; Finance and audit tools are separate. The explorer does not combine every payment, return, stock movement, and fulfillment event in one view. See `frontend/app/dashboard/pos/transactions/page.tsx`. |

## Main risks to resolve before implementation

### 1. Sales has two separate document flows

The POS uses `SalesDocument`; Sales Orders use a separate `SalesOrder` and dispatch flow without a direct invoice link. The Sales Order service also uses a fixed 16% VAT calculation, while the POS document path uses product tax rates. That can produce different totals or make the full quotation → order → invoice trail hard to follow.

Relevant files:

- `backend/src/modules/sales/sales.service.ts`
- `backend/src/modules/pos/services/sales.service.ts`
- `backend/prisma/schema.prisma` (`SalesDocument`, `SalesOrder`)

### 2. Receivables have conflicting data sources

The receivables service treats invoices and customer balances as the source of truth, but dashboard code still aggregates the legacy `AccountReceivable` table. Some AR dashboard totals may therefore disagree with the invoice screens.

Relevant files:

- `backend/src/modules/finance/services/receivables.service.ts`
- `backend/src/modules/dashboards/dashboards.service.ts`
- `backend/prisma/schema.prisma` (`AccountReceivable`)

### 3. Fiscal-period handling differs by POS route

The web POS calls `/v1/pos/sales`; the accounting service can let that sale complete while skipping its journal entry when the period is unavailable. A separate sales-documents POS route has fiscal-period validation. These paths should have one consistent posting rule.

Relevant files:

- `frontend/lib/api-config.ts` (`POS_SALES`)
- `backend/src/modules/finance/services/accounting.service.ts`
- `backend/src/routes/index.ts` (primary POS route)
- `backend/src/routes/sales.routes.ts` (sales-documents POS route)
- `backend/src/middleware/fiscal-period.middleware.ts`

### 4. Payment allocation is incomplete

A payment belongs to one invoice, and there is no allocation model for applying one payment across several invoices. The immediate checkout also submits one method per sale. Existing-invoice payments can be split across methods, but the UI sends each payment sequentially.

Relevant files:

- `backend/prisma/schema.prisma` (`Payment`)
- `backend/src/modules/pos/services/sales.service.ts` (`recordPayment`)
- `frontend/components/pos/POSMenuBar.tsx` (`submitPayments`)

### 5. Money uses floating-point fields in core sales records

Sales documents, line items, payments, and several related records store amounts as `Float`; the blueprint calls for decimal money storage and consistent rounding. This needs a deliberate migration plan.

Relevant file: `backend/prisma/schema.prisma` (`SalesDocument`, `SalesDocumentItem`, `Payment`, `Product`).

### 6. POS warehouse selection is implicit

Stock validation considers active branch warehouses in a fixed order, and checkout depletes from that set. The model has no cashier-selected or terminal-assigned default warehouse.

Relevant files:

- `backend/src/modules/pos/services/stock-validation.service.ts`
- `backend/src/modules/pos/services/sales.service.ts`
- `backend/prisma/schema.prisma` (`Warehouse`, `CashierSession`)

## Frontend coverage

The web app has the main POS workspace, transaction explorer, sales document screens, Sales Order and dispatch screens, Finance screens, Purchasing screens, and Inventory screens.

Flutter has POS, transaction, quotation, invoice, and Finance routes. Its workflow coverage differs from the web app, so feature parity should be checked before treating both interfaces as complete.

Relevant Flutter file: `flutter/lib/app.dart`.

## Suggested next sequence

1. Pick the canonical sales and receivables sources, then align the duplicate flows and dashboard reads.
2. Write down the state transitions and payment allocation rules, including what happens when posting fails.
3. Standardize POS fiscal-period checks and define warehouse selection and returned-stock disposition.
4. Use the blueprint’s phases to choose the next user-facing features.

## Review scope

This was a read-only source review. No code changes were made and no tests were run.
