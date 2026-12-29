# H.M TRADERS — Orchestrator Task List

## Completed Production Milestones

### [x] Auth Landing Page, Mandatory Guard & Clean Production Start
- Public Landing Page at `/`, strict Firebase Auth redirect, zero automatic demo-data seeding, user-scoped `localStorage`.

### [x] Multi-Department RBAC (`Market`, `Office`, `Shop`, `Admin`) & Approval Queue
- Department roles, Admin-only Approvals Queue (`ApprovalsPanel.tsx`), pending-by-default non-admin writes, strict zero-delete for non-admins, and deployed `firestore.rules`.

### [x] Vercel Deployment, Serverless AI & Header Caching
- Live on https://h-m-traders.vercel.app/, `/api/` rewrite exclusion, explicit `.js` ESM imports, `/api/health`, security headers, and 24h edge cache on `/hm-traders-header.jpg`.

### [x] Compact 25-Row A4 Invoice, Inline Preview Edit & Live Font Controls
- `7mm 8mm` margins, zero-scrollbar capture, Title Case Pakistani currency words, `Edit on Preview`, live `--invoice-font-size` / `--invoice-font-family` persisted in `localStorage`, clean print/PDF/WhatsApp/Email guard.

### [x] Walk-in Customers, Draggable AI FAB & Inventory Safety Upgrades
- Editable Searchable Customer ComboBox, atomic `createdParty` sync on `Save to Customers`, draggable mobile-safe AI launcher, `"Create Invoice (N selected)"`, inline Unit Price edit, `sanitizeProductName`, and PIN+`DELETE` protected Clear All Products in Settings.

### [x] Tool Evaluator Audit & Minimal Firestore Diff Fix
- Added `computeMinimalFirestoreUpdateFields` (`src/utils/firestoreUpdateDiff.ts`), fixed email `numberToWords`, verified `93/93` unit tests and live Vercel probes (`01c7f35`).

---

## Next Backlog Tasks (Ready for `hm-agents-orchestrator`)

### [x] Task 1: Code-Split Heavy Export Libraries (`xlsx`, `jspdf`, `html2canvas`)
- **Owner:** `hm-frontend-dev` / `hm-backend-sync-dev`
- **Requirement:** Replace eager top-level imports of `xlsx`, `jspdf`, and `html-to-image` (used by `pdfExport.ts`) and configure `build.rolldownOptions.output.codeSplitting` in `vite.config.ts` so the initial main JS bundle drops well below `2.57 MB` and improves mobile load speed.
- **QA Acceptance:** `PASS` — main `index-*.js` reduced from `2636.3 KB` to `655.9 KB` (`-75.1%`); largest chunk is `vendor-pdf` (`675.0 KB`).

### [x] Task 2: Add Multi-Role Approval & Offline Minimal-Diff Regression Suite
- **Owner:** `hm-backend-sync-dev`
- **Requirement:** Add comprehensive unit tests covering `market`, `office`, and `shop` pending creates across all 8 collections (`invoices`, `purchases`, `payments`, `salesReturns`, `expenses`, `cheques`, `parties`, `products`), Admin approval/rejection minimal-diff payloads, and zero-delete enforcement.
- **QA Acceptance:** `PASS` — `src/utils/multiRoleApproval.test.ts` (`5/5` passed; total suite `103/103` pass; `firestore.rules` ESLint = `0` errors).

### [x] Task 3: Add Structured Client Error Telemetry Hook (`ErrorBoundary` & `SyncControlPanel`)
- **Owner:** `hm-frontend-dev`
- **Requirement:** Add a clean, privacy-safe (no secrets/PII/cost prices) client error ring-buffer helper used by `ErrorBoundary.tsx` and `SyncControlPanel.tsx` so Admin can copy/export recent diagnostic logs when reporting an issue.
- **QA Acceptance:** `PASS` — `src/utils/clientDiagnostics.ts` + `src/utils/clientDiagnostics.test.ts` (`5/5` passed); Admin-only Diagnostics UI gated via `isAdmin={userRole === 'admin'}`.
