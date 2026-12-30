# H.M TRADERS — Workspace Engineering Rules

> **Business:** H.M TRADERS ("Deals In Asli Shahbaz Industry") — Wholesale Sanitary, Pipes, Conduits & Fittings, Gujranwala, Pakistan  
> **Stack:** Vite 8 + React 19 + TypeScript + Tailwind v4 + PWA + Firebase (Auth & Firestore) + Vercel Serverless AI (Gemini)  
> **Firebase Project:** `gen-lang-client-0957663697` · **Live URL:** https://h-m-traders.vercel.app/  
> **Autonomous Pipeline Skill:** `.agents/skills/hm-agents-orchestrator/SKILL.md`  
> **Studio Operations Skill:** `.agents/skills/hm-studio-operations/SKILL.md`  
> **Software Architect Skill:** `.agents/skills/hm-software-architect/SKILL.md`  
> **Memory Bank:** `project-docs/memory-bank.md`

## 1. Security & Access Control (Non-Negotiable)
- **Whitelisted Admin Emails:** Only `hajimunawwargroup@gmail.com` (Primary Admin) and `mustafaischoolpakistan@gmail.com` (Sub-Admin) are allowed in `src/utils/adminWhitelist.ts` and `firestore.rules`. Never add or restore `asi@industry.com`.
- **Multi-Department RBAC (`admin`, `market`, `office`, `shop`, legacy `staff`):**
  - Always check roles with `isStaffRole(role)` or `role === 'admin'` — never write `role !== 'staff'` or `role === 'staff'`, which accidentally elevates `market`/`office`/`shop` to Admin.
  - **Strict Zero-Delete for Non-Admins:** Only `admin` may delete records across UI, `App.tsx`, `cloudSync.ts`, and `firestore.rules`.
  - **Pending-by-Default Approval Workflow:** Non-admin creates tag `createdBy`, `createdByName`, `createdByRole`, and `approvalStatus: 'pending'`. Only `admin` can approve/reject records via `setRecordApprovalStatus`. Legacy records without `approvalStatus` default to `'approved'`.
  - **Confidential Cost Isolation:** Product purchase costs (`costPrice`, `defaultPurchaseDiscount`) live exclusively in Admin-only `workspaces/{wsId}/productCosts/{productId}`. Never expose costs or profits in Staff UI or H.M AI Assistant Staff Mode.
- **Firestore Rules Authoring:** Always delegate edits to `firestore.rules` to the `firestore-rules-author` subagent and verify with `npx.cmd eslint firestore.rules` (`0` errors required).

## 2. Data Sync & Invoicing Contracts
- **Walk-in Customers:** Use `WALK_IN_CUSTOMER_ID` (`'walk-in'`) in `src/store/stateActions.ts`. Never add unregistered walk-in buyers to `state.parties` unless `saveAsNewCustomer: true` — and when `saveAsNewCustomer: true`, persist `createdParty` atomically inside `commitInvoiceTransaction` (`src/store/firestoreTransactions.ts`).
- **Minimal Firestore Update Diffs:** Always route delta updates in `src/store/cloudSync.ts` through `computeMinimalFirestoreUpdateFields` (`src/utils/firestoreUpdateDiff.ts`) so approval-only and cheque `Cleared`/`Bounced` updates strictly satisfy `affectedKeys().hasOnly(...)`.
- **A4 Single-Page (25-Row) Invoice Layout:** Keep `@page { size: A4 portrait; margin: 7mm 8mm; }`, 4:1 banner `max-height: 46mm`, zero scrollbars (`.invoice-pdf-capturing`), CSS custom properties `--invoice-font-size` and `--invoice-font-family`, Title Case Pakistani currency words via live `numberToWords(invoice.total)`, and call `prepareCleanSheetForOutput()` before any Print/PDF/WhatsApp/Email action.
- **Product Names:** Always run `sanitizeProductName()` (`src/utils/wholesaleProduct.ts`) on import and display to strip stray leading/trailing quotes while keeping inch marks (`4"`, `1/2"`).

## 3. Vercel & Serverless AI Rules
- Keep `/api/` excluded from the SPA catch-all rewrite in `vercel.json` (`/((?!api/).*)` -> `/index.html`).
- Keep explicit `.js` ESM extensions on relative imports inside `api/` (`../../server/assistant.js`, `../../server/aiHandlers.js`) because `package.json` uses `"type": "module"`.
- Never commit `.env` or print `GEMINI_API_KEY` or Firebase credentials in logs or replies.

## 4. Windows PowerShell 5.1 Tooling Conventions
- Never use `&&` or `||` command chaining; use `;` and check `$LASTEXITCODE`.
- Always prepend Node to `PATH` and invoke `.cmd` wrappers:
  ```powershell
  $env:Path = "C:\Program Files\nodejs;" + $env:Path; npm.cmd run lint
  ```
- Run the project QA gate script before shipping any task:
  ```powershell
  powershell -ExecutionPolicy Bypass -File .agents\skills\hm-agents-orchestrator\scripts\qa-gate.ps1
  ```
- Never break Tailwind v4 light/dark mode styling, Urdu/English bilingual search/rendering, or mobile bottom navigation (`lg:hidden`).

## 5. Branching & Fast-Track Resume
- **Feature / Sandbox Branch Rule:** For any new feature, refactor, or multi-file change, create a short-lived branch (`feat/<topic>` or `fix/<topic>`) instead of committing directly to `main`. Run `qa-gate.ps1` + `ops-status.ps1` on that branch, and only merge/push to `origin/main` (triggering Vercel production deploy) after explicit user approval. Tiny 1-line doc/typo fixes may commit directly to `main` if approved.
- **Fast-Track Resume:** At the start of a new or compacted session, read `project-docs/memory-bank.md` first to restore context immediately, and update it only after an approved task completes. Never store secrets, API keys, passwords, or `.env` values in `project-docs/memory-bank.md`.
