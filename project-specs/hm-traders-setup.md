# H.M TRADERS — Production Specification

## 1. Identity & Hosting
- **Business Name:** H.M TRADERS ("Deals In Asli Shahbaz Industry")
- **Domain:** Wholesale sanitary ware, PVC/UPVC/PPR-C pipes, conduits, valves & fittings (Gujranwala, Pakistan)
- **Live Production URL:** https://h-m-traders.vercel.app/
- **Repository:** https://github.com/hajimunawwargroup-billing/H-M-Traders (branch: `main`)
- **Firebase Project:** `gen-lang-client-0957663697` (Firestore DB + Firebase Auth)
- **Authorized Admin Emails:**
  - `hajimunawwargroup@gmail.com` (Primary Admin)
  - `mustafaischoolpakistan@gmail.com` (Sub-Admin)

## 2. Core Production Requirements
1. **Landing Page & Strict Auth Gate (`/`):**
   - Public landing page with Admin Login (Google Sign-In + Email/Password) and Staff Login (Email/Password for Market, Office & Shop staff).
   - No public Sign-Up. Unauthenticated refreshes MUST always redirect to `/`.
2. **Multi-Department RBAC & Approval Workflow:**
   - Roles: `admin`, `market`, `office`, `shop`, legacy `staff`.
   - Non-admin staff entries default to `approvalStatus: 'pending'` with `createdBy`, `createdByName`, `createdByRole`.
   - Only `admin` can approve/reject records via Dashboard **Pending Approvals Queue**.
   - **Zero non-admin delete** across UI, state actions, cloud sync, and `firestore.rules`.
   - `productCosts` collection is Admin-only; Staff never see purchase costs, profit margins, or Company Settings.
   - `maxStaffDiscountPercent` enforced both client-side and server-side in `firestore.rules`.
3. **Operational Modules:**
   - Dashboard (KPIs, Overdue Aging, Upcoming PDC Alerts, Admin Approvals Queue)
   - Inventory & Products (Urdu/English search, Excel/CSV import with `sanitizeProductName`, inline Unit Price edit, bulk track quantity, `"Create Invoice (N selected)"`, safe PIN+`DELETE` Clear All Products inside Settings)
   - Sales & Invoices (registered + Walk-in/free-text Customer ComboBox with optional `"Save to Customers"`, Delivery Challan/Gate Pass, Sales Returns, oversell protection)
   - Purchases (Stock-In bills, supplier tracking)
   - Accounts Ledger (customer/supplier statements, FIFO overdue aging, PDC cheques, WhatsApp/Email sharing)
   - Cash Book & Reports (daily Roznamcha, expenses, Admin-only Profit reports)
   - H.M AI Assistant (draggable FAB on desktop & mobile, Staff Mode cost/profit redaction, Bill Scanner & Product Detection via `/api/ai/*`)
   - Interactive Manual Firebase Sync Control Panel (network status, pending write count, last synced time, Sync Now, error log & retry, offline cache reset)
4. **Compact 25-Row A4 Sales Invoice & PDF Export:**
   - Margins `7mm 8mm`, 4:1 header banner `max-height: 46mm`, zero scrollbars, bordered metadata strip with `Account No:` pill + 2x2 grid, 7-column fixed table (`5.5% / 47.5% / 10.5% / 9.5% / 6.5% / 8.5% / 12%`), 2-decimal rates, `0%` zero discount, single-line English+RTL Urdu cell.
   - Pakistani currency Title Case `numberToWords`.
   - `"Edit on Preview"` inline editing + live Font Size (`8px`–`13px`, default `9.8px`) & Font Family controls persisted in `localStorage`.
5. **Responsive Multi-Device UX:**
   - Clean display from `360px` mobile phones through tablets and `1280px+` desktops, with mobile bottom navigation bar (`lg:hidden`), safe-area padding, and zero horizontal page overflow.
