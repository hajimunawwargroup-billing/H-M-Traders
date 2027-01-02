# H.M TRADERS — Memory Bank (Fast-Track Resume)

> Read this file first at the start of any new or compacted session. Update ONLY after an approved task completes. **Never store API keys, `.env` values, passwords, or secrets here.**

## Production & Hosting
- **Live URL:** https://h-m-traders.vercel.app/ (strictly Vercel; legacy Netlify leftovers removed in `10222f7`)
- **Firebase Project:** `gen-lang-client-0957663697` (Firestore **Spark** free tier; Auth: Google Sign-In + Email/Password)
- **Vercel Invariants:** `vercel.json` excludes `/api/` from SPA rewrite (`/((?!api/).*)` -> `/index.html`); `/api/*.js` / `/api/*.ts` keep explicit `.js` ESM relative imports; active AI endpoints: `/api/health`, `/api/ai/assistant`, `/api/ai/[action]`, `/api/scan-bill`, `/api/admin-agent`, `/api/scan-order-slip` (last two strictly double-locked by `verifyFirebaseAdminRequest` against named DB `ai-studio-hmtradersinvento-34ec143c-517d-4086-bfc0-e21e0c06d1b3`).

## Active 5-Role RBAC Contract
- **`admin` (`hajimunawwargroup@gmail.com`, `mustafaischoolpakistan@gmail.com`):** Full CRUD, approvals, deletes, user/role assignment (`office`/`shop`/`market`), bulk pricing, settings, backup/restore, resolves `ceoDirectives`, processes `billPhotoSubmissions`.
- **`ceo` (`sathanasshahbaz@gmail.com` / `VITE_CEO_EMAIL`):** Executive **Read-Only Watch** (`CeoDashboardView.tsx`) across all records, profit/cost, `fieldVisits`, `staffMessages`, `billPhotoSubmissions`; **only** mutation allowed is creating `'open'` `ceoDirectives` (zero edits/approvals/deletes).
- **`office`:** Creation across all 8 core collections (pending Admin approval); full record visibility when `canViewAllRecords: true`; zero delete.
- **`shop` (legacy `staff`):** `invoices`, `parties`, `salesReturns`, `expenses`, `payments`, `cheques` (pending); `canCreatePurchase`/`canCreateProduct` = `false`; zero delete.
- **`market`:** Field sales (`invoices`, `parties`, `expenses`, `payments`, `cheques`, `fieldVisits` GPS/manual check-ins, `billPhotoSubmissions`, `staffMessages` own thread); `canCreatePurchase`/`canCreateProduct`/`canRecordReturn` = `false`; zero delete.

## Active Firestore Collections
- **Top-level:** `users/{uid}`, `workspaces/{wsId}`, `agent_logs/{logId}` (Admin-only immutable audit trail; tracks `subAgents` + 16 `proposalKind` values; `update, delete: if false`)
- **Core 8 operational:** `invoices`, `purchases`, `payments`, `salesReturns`, `expenses`, `cheques`, `parties`, `products`
- **Admin + CEO cost isolation:** `productCosts/{productId}`
- **Field Ops & Directives:** `fieldVisits`, `staffMessages`, `ceoDirectives`, `billPhotoSubmissions`, `orderSlips` (`market`/`office`/`admin` create, Admin HITL side-by-side AI review & invoice gen, `delete: if false`)

## Key Technical Guardrails
- **Bundle & PWA:** Keep main `index-*.js` well `< 1000 KB` via `React.lazy` & Rolldown `codeSplitting`; keep `dist/sw.js` intact.
- **Minimal Firestore Diffs:** Route approvals, cheque `Cleared`/`Bounced`, `ceoDirectives` resolve, and `billPhotoSubmissions` status updates through `computeMinimalFirestoreUpdateFields` (`src/utils/firestoreUpdateDiff.ts`).
- **Spark-Plan Bill Photos:** Compress client-side via `compressBillPhotoForFirestore` (`< 300 KB` JPEG data URL; no Firebase Storage).
- **Zero Non-Admin Delete & Rules:** Always delegate `firestore.rules` edits to `firestore-rules-author`; require `npx.cmd eslint firestore.rules` = `0` errors.
- **WhatsApp & Print Contracts:** WhatsApp shares crisp Canvas2D PNG picture (`src/utils/invoiceImageExport.ts` + desktop `Ctrl+V` clipboard copy); formal A4 print/PDF preserves `7mm 8mm` 25-row layout, live `numberToWords`, no GST/FBR or GL codes.
- **Tooling:** Windows PowerShell 5.1 (no `&&`/`||`; prepend `C:\Program Files\nodejs`, use `.cmd` wrappers); `.vscode/` is gitignored.

## Latest Verified Baseline
- **Branch / Latest Release:** `main` (Multi-Agent Orchestrator + 4 Specialist Sub-Agents: `inventory_agent`, `billing_purchases_agent`, `accounts_cfo_agent`, `field_team_ops_agent`; `subAgents` + 16 `proposalKind` values in `agent_logs`; `firestore.rules` deployed to `gen-lang-client-0957663697`)
- **QA Gate (`qa-gate.ps1`):** `firestore.rules` ESLint `0` errors · `tsc --noEmit` `0` errors · **`136/136`** tests passing (`22` test files) · Vite + PWA build `PASS`
- **Bundle Sizes:** `index-BilZhXL3.js` = **`709.1 KB`** (`0.69 MB`) · lazy `AiAssistantDrawer` = **`95.4 KB`** (Admin-only) · lazy `OrderSlipsView` = **`31.5 KB`** · `sw.js` present (`dist/index.html + dist/sw.js`)
- **Open Backlog (`project-tasks/hm-traders-tasklist.md`):** `0` open (`9` completed)

## Existing Skills & Scripts
- Orchestrator: `.agents/skills/hm-agents-orchestrator/SKILL.md` (`scripts/qa-gate.ps1`)
- Studio Ops: `.agents/skills/hm-studio-operations/SKILL.md` (`scripts/ops-status.ps1`)
- Software Architect: `.agents/skills/hm-software-architect/SKILL.md`
