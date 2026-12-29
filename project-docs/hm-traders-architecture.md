# H.M TRADERS — Technical Architecture

## 1. High-Level Architecture
```text
Browser / Mobile PWA (Vite 8 + React 19 + Tailwind v4 + Workbox SW)
  ├── Strict Auth Guard (LandingPage @ /  <-->  AppShell @ /dashboard, /inventory, /sales, /purchases, /ledger, /reports, /settings)
  ├── State Layer: App.tsx -> src/store/stateActions.ts (pure reducers, stock/ledger/RBAC/approval math)
  ├── Local Cache: src/store/repository.ts (user-scoped hm_traders_prod_v4_<wsId>_<uid>)
  ├── Cloud Layer: Firebase Auth + Cloud Firestore (persistentLocalCache, multi-tab)
  │     ├── Atomic Transactions: src/store/firestoreTransactions.ts (invoice + optional createdParty + payment + stock)
  │     ├── Delta Sync: src/store/cloudSync.ts + src/utils/firestoreUpdateDiff.ts
  │     └── Security Rules: firestore.rules (gen-lang-client-0957663697)
  └── Serverless AI Layer (Vercel Node ESM Functions)
        ├── api/health.ts          -> GET health + aiConfigured flag
        ├── api/ai/assistant.ts    -> POST -> server/assistant.js (Gemini Flash-Lite)
        └── api/ai/[action].ts     -> POST scan-bill / detect-product -> server/aiHandlers.js
```

## 2. Key Directory Map
- `src/components/`: UI views & modals (`AppShell`, `LandingPage`, `DashboardView`, `ApprovalsPanel`, `InventoryView`, `SalesView`, `InvoiceBuilder`, `InvoicePrintView`, `PurchasesView`, `AccountsView`, `ReportsView`, `SettingsModal`, `SyncControlPanel`, `AiAssistantDrawer`).
- `src/store/`: `stateActions.ts`, `cloudSync.ts`, `firestoreTransactions.ts`, `firestoreAdminOps.ts`, `firebaseUsers.ts`, `repository.ts`, `seedData.ts`.
- `src/utils/`: pure business logic + unit tests (`calculations.ts`, `numberToWords.ts`, `accessControl.ts`, `adminWhitelist.ts`, `firestoreUpdateDiff.ts`, `invoiceTypography.ts`, `wholesaleProduct.ts`, `pdfExport.ts`, `customerSend.ts`, `productImport.ts`, `reports.ts`, `aging.ts`, `aiBusinessContext.ts`).
- `api/` & `server/`: Vercel serverless entrypoints & shared Gemini handlers (`package.json` `"type": "module"` — keep `.js` relative import extensions inside `api/`).
- `.agents/skills/hm-agents-orchestrator/`: Project-specific autonomous pipeline skill, specialist roster, and `scripts/qa-gate.ps1`.

## 3. Firestore Collections & Security Invariants
- `/users/{uid}`: `{ uid, name, email, role, workspaceId, active, canViewAllRecords, createdAt, updatedAt }` — no delete allowed.
- `/workspaces/{workspaceId}`: company settings, `ownerPin`, `maxStaffDiscountPercent` — Admin-only write, no delete.
- `/workspaces/{workspaceId}/productCosts/{productId}`: Admin-only confidential purchase cost & discount isolation.
- Operational subcollections: `products`, `parties`, `invoices`, `salesReturns`, `purchases`, `payments`, `expenses`, `cheques`:
  - Staff creates require `createdBy == request.auth.uid`, `createdByName`, and `approvalStatus == 'pending'` (or unset).
  - Admin-only approvals update strictly `['approvalStatus', 'approvedBy', 'approvedByName', 'approvedAt', 'rejectionReason', 'updatedAt']`.
  - **Delete:** strictly `isWorkspaceAdmin(workspaceId)` on every operational collection.

## 4. Print, PDF & Responsive Guarantees
- **Mobile (`360px+`):** compact single-row header, thumb-friendly bottom nav bar (`lg:hidden`), safe-area padding, `overflow-x: hidden` on `html, body` (tables scroll inside `overflow-x-auto`), draggable compact `AI` FAB.
- **A4 Print & PDF:** `210mm × 297mm`, `7mm 8mm` margins, `max-height: 46mm` banner, single-line flex English+RTL Urdu product row, live `--invoice-font-size` / `--invoice-font-family`, `.invoice-pdf-capturing` forces `overflow: visible !important`, and `prepareCleanSheetForOutput()` ensures zero edit inputs leak into outputs.
